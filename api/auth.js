const auth=require('../lib/hcu-portal-auth');
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');res.setHeader('Vary','Cookie');
 const method=String(req.method||'').toUpperCase();
 if(method==='GET'){
  if(String(req.query?.action||'status').toLowerCase()!=='status')return res.status(400).json({success:false,message:'Action tidak dikenal.'});
  try{const s=await auth.verify(req);return res.status(200).json({success:!!s,authenticated:!!s,role:s?.role||null,admin:!!s?.admin});}
  catch(_){return res.status(503).json({success:false,authenticated:false,message:'Login server belum dikonfigurasi.'})}
 }
 if(method!=='POST')return res.status(405).json({success:false,message:'Metode tidak diizinkan.'});
 if(!auth.isSameOrigin(req))return res.status(403).json({success:false,message:'Permintaan lintas domain ditolak.'});
 let body;try{body=typeof req.body==='string'?JSON.parse(req.body):req.body||{};}catch(_){return res.status(400).json({success:false,message:'Format tidak valid.'})}
 const action=String(body.action||'').toLowerCase();
 if(action==='logout'){res.setHeader('Set-Cookie',auth.logout());return res.status(200).json({success:true})}
 try{
  if(action==='login'){
   const result=await auth.login(String(body.user||''),body.password);
   if(!result)return res.status(401).json({success:false,message:'User atau password tidak cocok.'});
   res.setHeader('Set-Cookie',result.cookie);return res.status(200).json({success:true,role:result.role,admin:result.admin});
  }
  if(action==='changepassword'){
   const s=await auth.requireSession(req,res,true);if(!s)return;
   const result=await auth.changePassword(s,String(body.target||''),body.currentPassword,body.newPassword);
   if(result.logout)res.setHeader('Set-Cookie',auth.logout());
   return res.status(200).json({success:true,logout:result.logout,message:'Password berhasil diperbarui.'});
  }
  return res.status(400).json({success:false,message:'Action tidak dikenal.'});
 }catch(e){return res.status(e.status||503).json({success:false,message:e.status?e.message:'Layanan akun belum siap. Hubungi administrator.'})}
};
