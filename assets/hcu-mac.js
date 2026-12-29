// HCU Portal V9.11.0 — Management Action Center; read-only source snapshots,
// independent filters, persist only follow-up records to Action_Center.
const MAC_SOURCES=['employee','procurement','finance','inventory','mac'];
const MAC_OFFICES={kanwil:'Loket Kanwil',lahat:'Cabang Lahat',baturaja:'Cabang Baturaja',other:'Belum dipetakan',sumsel:'Kanwil Sumsel (All)'};
const MAC_MODULES={HC:'Human Capital',Finance:'Keuangan',Procurement:'Procurement',Aset:'Master Aset'};
const MAC_STATUS={open:'Open',progress:'On Progress',done:'Done'};
const MAC_PRIO={critical:'Critical',warning:'Warning'};
const macState={rows:[],saved:[],errors:{},notes:[],ready:false,time:0,pending:null,filters:{module:'all',office:'all',status:'all',priority:'all'},selected:null};
function macTxt(v){return String(v??'').trim();}
function macUpper(v){return macTxt(v).toUpperCase().replace(/\s+/g,' ');}
function macOffice(e){return MAC_OFFICES[dashboardEmployeeOffice(e)]||MAC_OFFICES.other;}
function macDay(d){return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/86400000;}
function macTodayISO(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
function macHash(s,seed){let h=seed>>>0;for(let i=0;i<s.length;i++){h=Math.imul(h^s.charCodeAt(i),16777619)>>>0;}return h.toString(36).padStart(7,'0');}
function macId(rule,office,period,keys){const s=JSON.stringify([rule,office,period,keys.slice().sort()]);return 'MAC-'+macHash(s,2166136261)+'-'+macHash(s,2246822519);}
function macBuildAlerts(data){
 const by=new Map(),notes=[];
 const add=(rule,module,office,title,priority,period,key,headers,detail,criteria,suggestion,finding='')=>{
  const k=JSON.stringify([rule,office,period||'']);if(!by.has(k))by.set(k,{rule,module,office,title,priority,period:period||'',headers,details:[],keys:[],criteria,suggestion,finding});
  const g=by.get(k);if(g.keys.includes(key))return;g.keys.push(key);g.details.push(detail);
 };
 const eh=['NPP','Nama Pegawai','Job Grade','Loket kerja','Keterangan'];
 if(data.employee){
  data.employee.filter(e=>macUpper(e.STATUS)==='AKTIF').forEach(e=>{
   const id=macTxt(e.EMP_ID||e.NPP);if(!id)return;
   const office=macOffice(e),grade=macUpper(e['JOB GRADE']),group=profileCssGroup(e),score=profileCssNumeric(e);
   const row=(note)=>[e.NPP,e.NAMA,e['JOB GRADE'],e.Loket_Kerja||e.LOKET,note];
   if(group!=='other'&&score!==null&&score<profileCssLimit(group))add('css-under','HC',office,'CSS di bawah standar','warning','',id,eh,row(score+' / batas '+profileCssLimit(group)),'Grade A–J: 150; K–M: 140. Nilai sama dengan batas adalah Standart, bukan Under.','Review gap CSS dan rencana coaching individu.');
   const t=talentMatrixClassification(e);
   if(t.cell<0)add('talent-gap','HC',office,'Talent mapping belum lengkap','warning','',id,eh,row(t.reason),'Pegawai aktif dengan grade, CSS, atau status asesmen tidak valid/kosong.','Lengkapi dan validasi data kepegawaian.');
   if(macUpper(e['STATUS PEGAWAI'])==='PT'&&['J','K','L'].includes(grade)&&compareTenureToYears(e['SK TERAKHIR'],3)===1)add('mkj-rolling','HC',office,'MKJ lebih dari 3 tahun','warning','',id,eh,row(tenureText(e['SK TERAKHIR'])),'Mengikuti cohort Monitoring MKJ portal: PT aktif, grade J/K/L, MKJ > 3 tahun.','Review rencana rolling atau rotasi jabatan.');
   if(macUpper(usulanGradeFromValues(e.Reminder_CSS,e['Status Tunggu'],e['Product Knowledge']))==='USULKAN')add('grade-usulkan','HC',office,'Review usulan grade','warning','',id,eh,row('Usulkan'),'Status Usulan Grade = Usulkan.','Verifikasi kelayakan serta kelengkapan dokumen.');
  });
 }
 if(data.procurement){
  const ph=['ID Procurement','Nama RUP','Akhir SPK','Sisa hari','Status pekerjaan'];
  data.procurement.forEach(raw=>{
   const p=procurementDerivedRecord(raw);if(macUpper(p.STATUS_KERJA)==='DONE'||procurementBool(p['LPP/BAST'])||p['TGL LPP/BAST']||!p.TGL_AKHIR_SPK||!p.PROC_ID)return;
   const days=p.JML_DAYS;if(!Number.isFinite(days)||days>7)return;
   const overdue=days<0;const office=MAC_OFFICES.other;
   add(overdue?'proc-overdue':'proc-due','Procurement',office,overdue?'SPK melewati batas waktu':'SPK jatuh tempo ≤ 7 hari',overdue?'critical':'warning','',p.PROC_ID,ph,[p.PROC_ID,p['NAMA RUP'],p.TGL_AKHIR_SPK,days,p.STATUS_KERJA],'Pekerjaan belum selesai (LPP/BAST), berdasarkan akhir SPK.','Konfirmasi progres, hambatan, dan target penyelesaian dengan PIC.');
  });
 }
 if(data.finance){
  const {period,units,missing}=data.finance;
  if(!period)notes.push('Keuangan: belum ada periode LHU loket yang tersedia.');
  else{
   if(missing.length)notes.push('LHU '+financePeriodLabel(period)+' belum lengkap: '+missing.join(', ')+'. Rekap Kanwil Sumsel hanya dihitung bila ketiga loket tersedia.');
   const offices={Palembang:MAC_OFFICES.kanwil,Lahat:MAC_OFFICES.lahat,Baturaja:MAC_OFFICES.baturaja,'Kanwil Sumsel':MAC_OFFICES.sumsel};
   [...FINANCE_LOKET_UNITS,'Kanwil Sumsel'].forEach(unit=>{
    const snap=financeRatioSnapshot(units,unit,'month');
    if(!snap){if(unit!=='Kanwil Sumsel'&&units[unit])notes.push('Combine Ratio '+offices[unit]+' tidak dapat dihitung (pendapatan atau data biaya tidak valid).');return;}
    if(snap.ratio>100)add('finance-combine','Finance',offices[unit],'Combine Ratio di atas 100%','critical',period,unit,['Periode','Pendapatan','Biaya','Selisih','Combine Ratio'],[financePeriodLabel(period),financeMoney(snap.rev),financeMoney(snap.cost),financeMoney(snap.rev-snap.cost),financeRatioValueFormat(snap.ratio)],'Biaya total / pendapatan total × 100%, angka bulanan periode LHU terbaru.','Review komponen biaya, tren pendapatan dan rencana perbaikan.',financeRatioValueFormat(snap.ratio)+' • biaya melebihi pendapatan');
   });
  }
 }
 if(data.inventory){
  const ah=['Asset ID','Nama aset','Kondisi','PIC','Lokasi'];
  data.inventory.forEach(a=>{
   const cond=macUpper(a.KONDISI),status=macUpper(a.STATUS_ASET||a.STATUS);if(!a.ASSET_ID||!['RR','RB'].includes(cond)||/LELANG|HILANG/.test(status))return;
   add(cond==='RB'?'asset-rb':'asset-rr','Aset',macOffice({LOKET:a.KANTOR}),'Aset '+(cond==='RB'?'rusak berat':'rusak ringan'),cond==='RB'?'critical':'warning','',macTxt(a.ASSET_ID),ah,[a.ASSET_ID,a.NAMA_ASET,a.KONDISI,a.PIC_NAMA,a.LOKASI_ASET],'Kondisi '+cond+'; aset berstatus lelang/hilang tidak disertakan.','Periksa kondisi fisik dan rencanakan tindak lanjut aset.');
  });
 }
 const rows=[...by.values()].map(g=>({...g,id:macId(g.rule,g.office,g.period,g.keys),finding:g.finding||g.details.length+' '+(g.module==='HC'?'pegawai':g.module==='Aset'?'aset':'pekerjaan')+' perlu review',active:true,status:'open',pic:'',due:'',note:'',revision:0,history:[]}));
 return {rows,notes};
}
async function macApi(record,expectedRevision){
 const init={credentials:'same-origin',cache:'no-store'};
 if(record)Object.assign(init,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'savemacaction',record,expectedRevision})});
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),55000);init.signal=controller.signal;
 try{
  const resp=await fetch('/api/mac',init);const result=await resp.json();
  if(!resp.ok||!result?.success)throw new Error(result?.message||'API Action Center tidak tersedia.');
  return result;
 }catch(e){if(e.name==='AbortError')throw Error('Koneksi Action Center timeout. Muat ulang untuk memeriksa perubahan sebelum mencoba lagi.');throw e;}finally{clearTimeout(timer);}
}
function macLimit(p,ms=65000){let timer;return Promise.race([p,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('Waktu pembacaan database habis.')),ms))]).finally(()=>clearTimeout(timer));}
async function macFinanceRead(){
 const r=await financeApiGet('listLHU');if(!Array.isArray(r.data))throw Error('Daftar LHU tidak valid.');
 const hs=r.data.filter(h=>FINANCE_LOKET_UNITS.includes(h.unit)&&/^\d{4}-(0[1-9]|1[0-2])$/.test(h.period));
 const period=hs.map(x=>x.period).sort().pop()||'',units={},missing=[];
 if(period)await Promise.all(FINANCE_LOKET_UNITS.map(async unit=>{
  if(!hs.some(h=>h.period===period&&h.unit===unit)){missing.push(unit);return;}
  try{const v=await financeApiGet('getLHU',{period,unit});if(!Array.isArray(v.data?.rows))throw Error('Detail tidak valid');units[unit]=v.data;}catch(_){missing.push(unit+' (gagal baca)');}
 }));
 return {period,units,missing};
}
function macMergeRows(fresh,saved){
 const map=new Map(saved.filter(r=>/^MAC-[a-z0-9-]{8,100}$/.test(r.id)).map(r=>[r.id,r]));
 const result=fresh.map(r=>{const s=map.get(r.id);map.delete(r.id);return s?{...r,pic:s.pic,due:s.due,status:s.status,note:s.note,revision:s.revision,history:s.history,updatedAt:s.updatedAt,updatedBy:s.updatedBy}:r;});
 for(const s of map.values())result.push({...s,active:false,details:[],headers:[],criteria:'Temuan tersimpan tidak cocok dengan kelompok indikator saat ini, atau sumbernya tidak tersedia.',suggestion:'Periksa ulang data sumber sebelum menutup tindak lanjut.'});
 return result.sort((a,b)=>(b.active-a.active)||(a.status==='done')-(b.status==='done')||(a.priority==='warning')-(b.priority==='warning')||a.module.localeCompare(b.module)||a.title.localeCompare(b.title)||a.office.localeCompare(b.office));
}
async function macLoadAll(){
 if(macState.pending)return macState.pending;
 macState.pending=(async()=>{
  const data={},errors={};let saved=[],ready=false;
  const wrap=async(key,fn)=>{
   if(currentPage==='mac')hcuSetDbReadStatus(key,'reading');
   try{const value=await macLimit(fn());data[key]=value;if(currentPage==='mac')hcuSetDbReadStatus(key,'ok');}
   catch(e){errors[key]=e.message||'Gagal membaca database.';if(currentPage==='mac')hcuSetDbReadStatus(key,'error',errors[key]);}
  };
  const readRows=async(fn)=>{const r=await fn();if(r.databaseReady!==true||!Array.isArray(r.data))throw Error(r.message||'Sheet sumber belum tersedia.');return r.data;};
  await Promise.all([
   wrap('employee',()=>readRows(()=>employeeApiGet('listEmployees'))),
   wrap('procurement',()=>readRows(()=>procurementApiGet('listProcurements'))),
   wrap('finance',macFinanceRead),
   wrap('inventory',async()=>{const r=await hcuA904Req('listAssetsV904');if(r.source!=='Fy_Database'||!Array.isArray(r.assets))throw Error('Snapshot Master Aset tidak valid.');return r.assets;}),
   wrap('mac',async()=>{const r=await macApi();if(r.databaseReady!==true||!Array.isArray(r.data))throw Error(r.message||'Sheet Action_Center belum siap. Jalankan setupMacDatabase().');saved=r.data;ready=true;return saved;})
  ]);
  const built=macBuildAlerts(data);macState.saved=saved;macState.rows=macMergeRows(built.rows,saved);macState.errors=errors;macState.notes=built.notes;macState.ready=ready;macState.time=Date.now();
 })().finally(()=>{macState.pending=null;});
 return macState.pending;
}
function macBadge(kind,value){const labels=kind==='priority'?MAC_PRIO:MAC_STATUS;return '<span class="mac-badge mac-'+esc(value)+'">'+esc(labels[value]||value)+'</span>';}
function macSelect(key,label,choices){return '<label class="mac-filter"><span>'+esc(label)+'</span><select data-no-search="1" aria-label="'+esc(label)+'" onchange="macSetFilter(\''+key+'\',this.value)">'+[['all','All'],...choices].map(([v,t])=>'<option value="'+esc(v)+'" '+(macState.filters[key]===v?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select></label>';}
function macFilterRows(){const f=macState.filters;return macState.rows.filter(r=>Object.entries(f).every(([k,v])=>v==='all'||r[k]===v));}
function macSetFilter(key,value){if(!Object.hasOwn(macState.filters,key))return;macState.filters[key]=value;macRenderPanel();}
function macRenderPanel(){const el=document.getElementById('macContent');if(el)el.innerHTML=macPanelHtml();}
function macPanelHtml(){
 const rows=macFilterRows(),active=rows.filter(r=>r.active&&r.status!=='done'),nDone=rows.filter(r=>r.status==='done').length;
 const kpis=[['AKTIF',active.length,'Temuan belum selesai','active'],['CRITICAL',active.filter(r=>r.priority==='critical').length,'Prioritas tinggi','critical'],['WARNING',active.filter(r=>r.priority==='warning').length,'Perlu perhatian','warning'],['DONE',nDone,'Tindak lanjut selesai','done']];
 const messages=Object.entries(macState.errors).map(([k,v])=>(HCU_DB_STATUS_LABELS[k]||k)+': '+v).concat(macState.notes);
 return '<div class="kpis mac-kpis">'+kpis.map(([label,v,meta,cls])=>'<div class="kpi mac-kpi-'+cls+'"><div class="label">'+label+'</div><div class="value">'+v+'</div><div class="meta">'+meta+'</div></div>').join('')+'</div>'+
 (messages.length?'<div class="panel mac-notice"><b>Catatan pembacaan database</b><ul>'+messages.map(m=>'<li>'+esc(m)+'</li>').join('')+'</ul><small>Data yang gagal dibaca tidak dianggap nol atau selesai. Periksa sumber sebelum mengambil keputusan.</small></div>':'')+
 '<div class="panel"><div class="mac-heading"><div><h2>Daftar Tindak Lanjut</h2><p>'+rows.length+' kelompok temuan • indikator otomatis dari database</p></div><button class="btn" type="button" onclick="show(\'mac\')">↻ Refresh Data</button></div><div class="mac-filters">'+macSelect('module','Modul',Object.entries(MAC_MODULES))+macSelect('office','Loket Kantor',Object.values(MAC_OFFICES).map(l=>[l,l]))+macSelect('priority','Prioritas',Object.entries(MAC_PRIO))+macSelect('status','Status',Object.entries(MAC_STATUS))+'</div>'+
 '<div class="table-wrap"><table class="tbl mac-table"><thead><tr><th>Temuan / Indikator</th><th>Modul</th><th>Loket Kantor</th><th>Prioritas</th><th>PIC</th><th>Target</th><th>Status</th><th>Aksi</th></tr></thead><tbody>'+
 (rows.length?rows.map(r=>'<tr><td><b>'+esc(r.title)+'</b><small>'+esc(r.finding)+'</small>'+(r.period?'<small>'+esc(financePeriodLabel(r.period))+'</small>':'')+(!r.active?'<span class="mac-historical">Tersimpan • perlu verifikasi</span>':r.status==='done'?'<span class="mac-historical">Indikator masih terdeteksi</span>':'')+'</td><td>'+esc(MAC_MODULES[r.module]||r.module)+'</td><td>'+esc(r.office)+'</td><td>'+macBadge('priority',r.priority)+'</td><td>'+esc(r.pic||'—')+'</td><td>'+esc(r.due||'—')+'</td><td>'+macBadge('status',r.status)+'</td><td><button type="button" class="btn" onclick="macOpen(\''+r.id+'\')">Detail</button></td></tr>').join(''):'<tr><td colspan="8"><div class="empty">Tidak ada temuan yang sesuai dengan filter dari data yang berhasil dibaca.</div></td></tr>')+
 '</tbody></table></div><div class="mac-footnote">PIC, target dan status dikelola di MAC. Temuan historis tetap tersedia; perubahan anggota kelompok dapat menghasilkan temuan baru.</div></div>';
}
function macPage(){return '<div class="hero"><div><h1>Management Action Center</h1><p>Monitoring temuan prioritas dan tindak lanjut operasional HCU Sumsel.</p></div><div class="chip">Fy_Database • '+(hcuCanWrite()?'Admin':'View Only')+(macState.time?' • '+esc(new Date(macState.time).toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta'}))+' WIB':'')+'</div></div><div id="macContent">'+macPanelHtml()+'</div>';}
function macOpen(id){
 const r=macState.rows.find(x=>x.id===id);if(!r||hcuSaveIsBusy('mac'))return;if(macState.pending){toast('Data MAC sedang diperbarui. Mohon tunggu sebentar.','error');return;}
 macState.selected=r;
 document.getElementById('macModal')?.remove();
 const edit=hcuCanWrite()&&macState.ready;
 const controls=edit?'<div class="mac-edit-grid"><label>PIC<input id="macPic" maxlength="100" value="'+esc(r.pic||'')+'" placeholder="Nama PIC"></label><label>Target penyelesaian<input type="date" id="macDue" value="'+esc(r.due||'')+'"></label><label>Status<select data-no-search="1" id="macStatus">'+Object.entries(MAC_STATUS).map(([v,l])=>'<option value="'+v+'" '+(r.status===v?'selected':'')+'>'+l+'</option>').join('')+'</select></label><label class="mac-note">Catatan / tindak lanjut<textarea id="macNote" maxlength="1000" rows="3" placeholder="Jelaskan tindak lanjut">'+esc(r.note||'')+'</textarea></label></div>':'<div class="mac-view-grid"><div><small>PIC</small><b>'+esc(r.pic||'—')+'</b></div><div><small>Target</small><b>'+esc(r.due||'—')+'</b></div><div><small>Status</small>'+macBadge('status',r.status)+'</div><div><small>Catatan</small><span>'+esc(r.note||'—')+'</span></div></div>';
 const details=r.details?.length?'<div class="table-wrap"><table class="tbl mac-table"><thead><tr>'+r.headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+r.details.map(row=>'<tr>'+row.map(v=>'<td>'+esc(macTxt(v)||'—')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<div class="empty">Detail sumber tidak tersedia pada snapshot saat ini.</div>';
 const history=Array.isArray(r.history)?r.history.slice().reverse():[];
 document.body.insertAdjacentHTML('beforeend','<div class="modal show" id="macModal" role="dialog" aria-modal="true" aria-label="Detail Management Action Center"><div class="modal-card mac-modal-card"><div class="modal-head"><div><h2>'+esc(r.title)+'</h2><p>'+esc(MAC_MODULES[r.module]||r.module)+' • '+esc(r.office)+'</p></div><button type="button" class="close" onclick="macClose()" aria-label="Tutup">×</button></div>'+(edit?hcuFormProgressMarkup('mac'):'')+'<div class="modal-body"><div class="panel mac-detail-panel"><div class="mac-heading"><h3>Detail Temuan</h3>'+macBadge('priority',r.priority)+'</div><b>'+esc(r.finding)+'</b><p>'+esc(r.criteria)+'</p>'+details+'<p><b>Rekomendasi:</b> '+esc(r.suggestion)+'</p></div><div class="panel mac-detail-panel"><h3>Tindak Lanjut</h3>'+(!edit?'<p>'+esc(hcuCanWrite()?'Database Action_Center belum siap.':'Akses Manajemen — hanya melihat.')+'</p>':'')+controls+'</div><div class="panel mac-detail-panel"><h3>Riwayat Tindak Lanjut</h3>'+(history.length?history.map(h=>'<div class="mac-history"><b>'+esc(h.actor||h.by||h.updatedBy||'—')+' • '+esc(h.at||h.updatedAt||'—')+'</b><span>'+esc(MAC_STATUS[h.status]||h.status||'')+' • PIC '+esc(h.pic||'—')+' • '+esc(h.due||'—')+'</span><small>'+esc(h.note||'—')+'</small></div>').join(''):'<div class="empty">Belum ada riwayat.</div>')+'</div></div><div class="modal-foot"><button type="button" class="btn" onclick="macClose()">Tutup</button>'+(edit?'<button type="button" class="btn primary" id="macSaveBtn" onclick="macSave()">Simpan Tindak Lanjut</button>':'')+'</div></div></div>');
}
function macClose(){if(hcuSaveIsBusy('mac'))return;document.getElementById('macModal')?.remove();macState.selected=null;}
async function macSave(){
 if(!hcuWriteGuard()||!macState.ready||!macState.selected||!hcuSaveBegin('mac','macSaveBtn'))return;
 const r=macState.selected;let success=false;
 try{
  hcuSetFormProgress('mac',{state:'loading',step:1,title:'Membaca tindak lanjut',detail:'Menyiapkan perubahan.'});
  const record={};['id','rule','module','office','title','finding','priority','period'].forEach(k=>record[k]=r[k]);
  [['pic','macPic'],['due','macDue'],['status','macStatus'],['note','macNote']].forEach(([k,id])=>record[k]=macTxt(document.getElementById(id)?.value));
  if(record.status!=='open'&&(!record.pic||!record.due))throw Error('PIC dan target wajib diisi untuk On Progress / Done.');
  if(record.status==='done'&&!record.note)throw Error('Catatan penyelesaian wajib diisi.');
  hcuSetFormProgress('mac',{state:'loading',step:2,title:'Validasi data',detail:'Data tindak lanjut valid.'});await hcuYieldUi();
  hcuSetFormProgress('mac',{state:'loading',step:3,title:'Menyimpan tindak lanjut',detail:'Sinkronisasi Action_Center • Fy_Database.'});
  const out=await macApi(record,r.revision||0);if(!out.data||out.data.id!==r.id)throw Error('Respons simpan tidak lengkap. Refresh sebelum mengulang.');
  const s=out.data;macState.saved=macState.saved.filter(x=>x.id!==s.id).concat(s);
  macState.rows=macState.rows.map(x=>x.id===s.id?{...x,pic:s.pic,due:s.due,status:s.status,note:s.note,revision:s.revision,history:s.history,updatedAt:s.updatedAt,updatedBy:s.updatedBy}:x);
  hcuSetFormProgress('mac',{state:'success',step:4,title:'Berhasil disimpan',detail:'Tindak lanjut telah diperbarui.'});
  await new Promise(resolve=>setTimeout(resolve,250));success=true;
 }catch(e){hcuSetFormProgress('mac',{state:'error',step:2,title:'Gagal menyimpan',detail:e.message||'Coba lagi.'});toast(e.message||'Gagal menyimpan.','error');}
 finally{hcuSaveEnd('mac','macSaveBtn');if(success){macClose();macRenderPanel();toast('Tindak lanjut MAC berhasil disimpan.','success');}}
}
