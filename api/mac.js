// MAC — authenticated read/write proxy. Vercel is the only browser-facing endpoint.
const auth=require('../lib/hcu-portal-auth');
const DEFAULT_APPS_SCRIPT_URL='https://script.google.com/macros/s/AKfycbygUVZjmB6kwpSG43OYMStr_KxJbuzyXPRxsdytHaLxR0rSXgkxkfeyOTfaVXlgVP8Q/exec';
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');res.setHeader('Vary','Cookie');
 const method=String(req.method||'').toUpperCase();
 if(!['GET','POST'].includes(method))return res.status(405).json({success:false,message:'Metode tidak diizinkan.'});
 const session=await auth.requireSession(req,res,method==='POST');if(!session)return;
 const token=process.env.HCU_DATABASE_API_TOKEN||process.env.HCU_LHU_API_TOKEN||'';
 const url=process.env.HCU_DATABASE_APPS_SCRIPT_URL||process.env.HCU_LHU_APPS_SCRIPT_URL||DEFAULT_APPS_SCRIPT_URL;
 if(!token)return res.status(500).json({success:false,message:'API token database belum diatur.'});
 try{
  let upstream;
  if(method==='GET'){
   const qs=new URLSearchParams({action:'listmacactions',token});
   upstream=await fetch(url+'?'+qs,{method:'GET',redirect:'follow',cache:'no-store'});
  }else{
   let b;
   try{b=typeof req.body==='string'?JSON.parse(req.body):req.body;}catch(_){return res.status(400).json({success:false,message:'Payload tidak valid.'});}
   if(!b||typeof b!=='object'||Array.isArray(b)||b.action!=='savemacaction'||!b.record||typeof b.record!=='object'||Array.isArray(b.record))return res.status(400).json({success:false,message:'Action atau payload tidak valid.'});
   if(JSON.stringify(b.record).length>12000)return res.status(400).json({success:false,message:'Payload terlalu besar.'});
   upstream=await fetch(url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action:'savemacaction',record:b.record,expectedRevision:b.expectedRevision,updatedBy:session.role,token}),redirect:'follow'});
  }
  const body=await upstream.text();let parsed;
  try{parsed=JSON.parse(body);}catch(_){return res.status(502).json({success:false,message:'Apps Script belum menggunakan versi MAC atau respons tidak valid.'});}
  return res.status(parsed?.conflict?409:upstream.ok&&parsed?.success?200:502).json(parsed);
 }catch(e){return res.status(502).json({success:false,message:e?.message||'Gagal menghubungkan Fy_Database.'});}
};
