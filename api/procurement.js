const auth=require('../lib/hcu-portal-auth');
const DEFAULT_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbygUVZjmB6kwpSG43OYMStr_KxJbuzyXPRxsdytHaLxR0rSXgkxkfeyOTfaVXlgVP8Q/exec';

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control','private, no-store');res.setHeader('Vary','Cookie');
  const hcuMethod=String(req.method||'').toUpperCase();
  if(!['GET','POST'].includes(hcuMethod))return res.status(405).json({success:false,message:'Metode tidak diizinkan.'});
  const session=await auth.requireSession(req,res,hcuMethod==='POST');if(!session)return;
  let hcuInput={};
  try{if(hcuMethod==='POST')hcuInput=typeof req.body==='string'?JSON.parse(req.body):req.body||{};}catch(_){return res.status(400).json({success:false,message:'Payload tidak valid.'});}
  if(hcuMethod==='POST'&&(!hcuInput||typeof hcuInput!=='object'||Array.isArray(hcuInput)))return res.status(400).json({success:false,message:'Payload tidak valid.'});
  const hcuAction=String(hcuMethod==='GET'?(req.query?.action||'health'):hcuInput.action||'').toLowerCase().trim();
  const hcuAllowed=hcuMethod==='GET'?['health', 'listprocurements', 'listprocurement', 'getprocurement']:['saveprocurement', 'bulkupsertprocurements', 'migrateprocurements'];
  if(!hcuAllowed.includes(hcuAction))return res.status(400).json({success:false,message:'Action tidak dikenal.'});
  if(hcuMethod==='POST')req.body={...hcuInput,action:hcuAction,updatedBy:session.role,uploadedBy:session.role};

  const appsScriptUrl = process.env.HCU_DATABASE_APPS_SCRIPT_URL || process.env.HCU_LHU_APPS_SCRIPT_URL || DEFAULT_APPS_SCRIPT_URL;
  const token = process.env.HCU_DATABASE_API_TOKEN || process.env.HCU_LHU_API_TOKEN || '';

  try {
    if (req.method === 'GET') {
      const action = String(req.query.action || 'health');
      if (action.toLowerCase() !== 'health' && !token) {
        return res.status(500).json({
          success: false,
          message: 'API token database belum diatur pada Environment Variables Vercel.'
        });
      }

      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(req.query || {})) {
        if (value !== undefined && value !== null && key !== 'token') {
          params.set(key, Array.isArray(value) ? value[0] : String(value));
        }
      }
      if (action.toLowerCase() !== 'health') params.set('token', token);

      const upstream = await fetch(`${appsScriptUrl}?${params.toString()}`, {
        method: 'GET',
        redirect: 'follow',
        cache: 'no-store'
      });
      const text = await upstream.text();
      let parsed;
      try { parsed = JSON.parse(text); }
      catch (_) {
        return res.status(502).json({ success:false, message:`Apps Script mengembalikan respons non-JSON (HTTP ${upstream.status}). Pastikan deployment Web App sudah memakai versi terbaru.` });
      }
      return res.status(upstream.ok && parsed.success !== false ? 200 : 502).json(parsed);
    }

    if (req.method === 'POST') {
      if (!token) {
        return res.status(500).json({
          success: false,
          message: 'API token database belum diatur pada Environment Variables Vercel.'
        });
      }

      const input = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const payload = { ...input, token };
      const upstream = await fetch(appsScriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        redirect: 'follow'
      });
      const text = await upstream.text();
      let parsed;
      try { parsed = JSON.parse(text); }
      catch (_) {
        return res.status(502).json({ success:false, message:`Apps Script mengembalikan respons non-JSON (HTTP ${upstream.status}). Pastikan deployment Web App sudah memakai versi terbaru.` });
      }
      return res.status(upstream.ok && parsed.success !== false ? 200 : 502).json(parsed);
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ success: false, message: 'Method not allowed.' });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error && error.message ? error.message : 'Proxy database Procurement gagal memproses permintaan.'
    });
  }
};
