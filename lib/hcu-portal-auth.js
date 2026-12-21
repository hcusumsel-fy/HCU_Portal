// V9.09: three fixed roles, persistent salted scrypt records in Apps Script Properties.
// Role and session revision are checked server-side, never trusted from request payload.
const crypto=require('crypto');
const {promisify}=require('util');
const scrypt=promisify(crypto.scrypt);
const ROLES=Object.freeze(['HRBP','Staff_HCU','Manajemen']);
const COOKIE='fy_hcu_role_session_v909';
const TTL_SECONDS=8*60*60;
const isAdmin=role=>role==='HRBP'||role==='Staff_HCU';
const validRole=role=>ROLES.includes(role);
const SCRYPT_OPTIONS={N:131072,r:8,p:1,maxmem:192*1024*1024};
function settings(){
 const secret=String(process.env.HCU_PORTAL_SESSION_SECRET||'');
 const token=String(process.env.HCU_DATABASE_API_TOKEN||process.env.HCU_LHU_API_TOKEN||'');
 const endpoint=String(process.env.HCU_DATABASE_APPS_SCRIPT_URL||process.env.HCU_LHU_APPS_SCRIPT_URL||'');
 if(secret.length<6||!token||!endpoint)throw Error('Konfigurasi login belum lengkap.');
 return {secret,token,endpoint};
}
function eq(a,b){const aa=Buffer.from(String(a??'')),bb=Buffer.from(String(b??''));return aa.length===bb.length&&crypto.timingSafeEqual(aa,bb)}
function key(cfg){return crypto.createHmac('sha256',cfg.token).update(JSON.stringify(['fy-hcu-role-v909',cfg.secret])).digest()}
function seal(obj,cfg){const p=Buffer.from(JSON.stringify(obj)).toString('base64url');return p+'.'+crypto.createHmac('sha256',key(cfg)).update(p).digest('base64url')}
function cookieHeader(value,age){return COOKIE+'='+value+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age='+age}
const logout=()=>cookieHeader('',0);
function cookieSession(req,cfg){
 try{
  const raw=String(req.headers?.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1)||'';
  const [body,sig,...rest]=raw.split('.');
  if(rest.length||!body||!sig||!eq(sig,crypto.createHmac('sha256',key(cfg)).update(body).digest('base64url')))return null;
  const o=JSON.parse(Buffer.from(body,'base64url').toString('utf8'));
  if(o.ver!==1||!validRole(o.role)||!Number.isSafeInteger(o.rev)||!Number.isSafeInteger(o.exp)||o.exp<=Math.floor(Date.now()/1000))return null;
  return {user:o.role,role:o.role,rev:o.rev,exp:o.exp,admin:isAdmin(o.role)};
 }catch(_){return null}
}
async function storeRequest(action,data=null){
 const cfg=settings(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 try{
  const url=new URL(cfg.endpoint);
  let opts;
  if(data===null){url.searchParams.set('action',action);url.searchParams.set('token',cfg.token);opts={method:'GET',cache:'no-store',redirect:'follow',signal:controller.signal}}
  else opts={method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({...data,action,token:cfg.token}),redirect:'follow',signal:controller.signal};
  const r=await fetch(url.toString(),opts),v=await r.json();
  if(!r.ok||!v||v.success!==true){const e=Error(v?.rateLimited?'Terlalu banyak percobaan. Coba lagi beberapa menit.':'Penyimpanan akun belum tersedia atau konfigurasi belum lengkap.');if(v?.rateLimited)e.status=429;throw e}
  return v;
 }finally{clearTimeout(timer)}
}
async function verify(req){
 const cfg=settings(),session=cookieSession(req,cfg);if(!session)return null;
 const versions=await storeRequest('portalAuthVersions');
 return versions.revisions?.[session.role]===session.rev?session:null;
}
function isSameOrigin(req){
 const origin=req.headers?.origin;if(!origin)return false;
 try{const p=new URL(origin),host=String(req.headers['x-forwarded-host']||req.headers.host||'').split(',')[0].trim();return p.host.toLowerCase()===host.toLowerCase()&&(p.protocol==='https:'||p.hostname==='localhost')}catch(_){return false}
}
async function requireSession(req,res,write=false){
 if(write&&!isSameOrigin(req)){res.status(403).json({success:false,message:'Permintaan lintas domain ditolak.'});return null}
 try{
  const session=await verify(req);
  if(!session){res.status(401).json({success:false,message:'Sesi login tidak berlaku. Silakan login kembali.'});return null}
  if(write&&!session.admin){res.status(403).json({success:false,message:'Akses Manajemen hanya untuk melihat data.'});return null}
  return session
 }catch(_){res.status(503).json({success:false,message:'Layanan validasi sesi belum tersedia.'});return null}
}
const validPassword=p=>typeof p==='string'&&p.length>=8&&p.length<=128;
async function makeRecord(pass,rev=1){
 if(!validPassword(pass))throw Error('Password wajib 8–128 karakter.');
 const salt=crypto.randomBytes(24).toString('hex');
 const hash=(await scrypt(pass,salt,64,SCRYPT_OPTIONS)).toString('hex');
 return {salt,hash,rev};
}
async function matches(pass,rec){
 if(!validPassword(pass)||!rec||!/^([a-f0-9]{48})$/.test(rec.salt)||!/^([a-f0-9]{128})$/.test(rec.hash))return false;
 return eq((await scrypt(pass,rec.salt,64,SCRYPT_OPTIONS)).toString('hex'),rec.hash)
}
async function checkPassword(role,pass){
 if(!validRole(role)||!validPassword(pass))return null;
 const result=await storeRequest('portalAuthAttempt',{role});
 return await matches(pass,result.record)?result.record:null;
}
async function login(role,pass){
 const rec=await checkPassword(role,pass);if(!rec)return null;
 const exp=Math.floor(Date.now()/1000)+TTL_SECONDS;
 return {cookie:cookieHeader(seal({ver:1,role,rev:rec.rev,exp},settings()),TTL_SECONDS),role,admin:isAdmin(role)};
}
async function changePassword(session,target,currentPassword,newPassword){
 if(!session?.admin||!validRole(target)||!validPassword(newPassword))throw Object.assign(Error('Role atau password baru tidak valid (8–128 karakter).'),{status:400});
 const actor=await checkPassword(session.role,currentPassword);
 if(!actor||actor.rev!==session.rev)throw Object.assign(Error('Password admin saat ini tidak cocok atau sesi telah berubah.'),{status:401});
 const versions=await storeRequest('portalAuthVersions');
 if(versions.revisions?.[session.role]!==session.rev)throw Object.assign(Error('Sesi admin telah berubah.'),{status:401});
 const targetRev=versions.revisions?.[target];
 if(!Number.isSafeInteger(targetRev))throw Error('Akun target belum tersedia.');
 const record=await makeRecord(newPassword,targetRev+1);
 await storeRequest('portalAuthChange',{actor:session.role,actorRev:session.rev,target,targetRev,record});
 return {logout:target===session.role};
}
module.exports={ROLES,isAdmin,validRole,settings,verify,requireSession,isSameOrigin,login,logout,changePassword,makeRecord,validPassword};
