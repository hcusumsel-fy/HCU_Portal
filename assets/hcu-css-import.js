// V9.08 — Validasi dan update CSS berdasarkan NPP (bukan nama).
let cssImportRows=[], cssImportBusy=false;
const cssKey=v=>String(v??'').trim().toUpperCase();
const cssNameKey=v=>String(v??'').normalize('NFKC').toUpperCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const cssHead=v=>String(v??'').trim().toLowerCase().replace(/\s+/g,' ');
function cssParseTableRows(tables){
 for(const rows of tables){
  const headerIndex=rows.findIndex(r=>r.map(cssHead).includes('employee no')&&r.map(cssHead).includes('employee name')&&r.map(cssHead).some(x=>x==='total css'||x==='css total'));
  if(headerIndex<0)continue;
  const h=rows[headerIndex].map(cssHead),n=h.indexOf('employee no'),name=h.indexOf('employee name'),score=h.findIndex(x=>x==='total css'||x==='css total');
  return rows.slice(headerIndex+1).filter(r=>r.some(x=>String(x??'').trim())).map(r=>({npp:cssKey(r[n]),sourceName:String(r[name]??'').trim(),score:String(r[score]??'').trim()}));
 }
 throw new Error('Header Employee No, Employee Name, Total CSS tidak ditemukan.');
}
function cssParseReport(text){
 const doc=new DOMParser().parseFromString(text,'text/html');
 return cssParseTableRows([...doc.querySelectorAll('table')].map(t=>[...t.rows].map(r=>[...r.cells].map(c=>c.textContent.trim()))));
}
function cssMatchRows(raw, employees){
 const counts=new Map(),master=new Map();
 raw.forEach(r=>counts.set(r.npp,(counts.get(r.npp)||0)+1));
 employees.forEach(e=>{const k=cssKey(e.NPP);if(!master.has(k))master.set(k,[]);master.get(k).push(e);});
 return raw.map(r=>{
  const matches=master.get(r.npp)||[],e=matches.length===1?matches[0]:null;
  let status='',eligible=false,checked=false;
  const old=String(e?.['Nilai CSS']??'').trim();
  if(!/^[A-Z0-9]+$/.test(r.npp)||!r.sourceName)status='Data identitas tidak lengkap';
  else if(counts.get(r.npp)>1)status='NPP duplikat di file';
  else if(!/^\d+(?:\.\d+)?$/.test(r.score)||!Number.isFinite(Number(r.score)))status='Nilai CSS tidak valid';
  else if(!matches.length)status='NPP tidak ditemukan';
  else if(matches.length>1)status='NPP duplikat di database';
  else if(old!==''&&Number(old)===Number(r.score))status='Tidak berubah';
  else if(cssNameKey(r.sourceName)!==cssNameKey(e.NAMA)){status='Nama berbeda — periksa';eligible=true;}
  else {status='Siap update';eligible=true;checked=true;}
  return {...r,dbName:e?.NAMA||'',old,eligible,checked,status};
 });
}
function cssImportStatus(msg){document.getElementById('cssImportStatus').textContent=msg;}
function cssImportOpen(){
 cssImportRows=[];cssImportBusy=false;document.getElementById('cssImportFile').value='';
 cssImportStatus('Pilih file CSS Report (.xls hasil ekspor aplikasi kantor).');
 document.getElementById('cssImportModal').classList.add('show');cssImportRender();
}
function cssImportClose(){if(!cssImportBusy)document.getElementById('cssImportModal').classList.remove('show');}
function cssImportRender(){
 const rows=cssImportRows,sel=rows.filter(r=>r.checked&&r.eligible).length;
 document.getElementById('cssImportSummary').textContent=rows.length+' data sumber • '+sel+' dipilih • '+rows.filter(r=>!r.eligible).length+' dilewati • '+rows.filter(r=>r.status.startsWith('Nama berbeda')).length+' perlu verifikasi nama';
 document.getElementById('cssImportTable').innerHTML=rows.map((r,i)=>'<tr><td><input type="checkbox" aria-label="Pilih '+esc(r.npp)+'" '+(r.checked?'checked ':'')+(!r.eligible||cssImportBusy?'disabled ':'')+'onchange="cssImportRows['+i+'].checked=this.checked;cssImportRender()"></td><td>'+esc(r.npp)+'</td><td>'+esc(r.sourceName)+'</td><td>'+esc(r.dbName||'—')+'</td><td>'+esc(r.old||'—')+'</td><td><b>'+esc(r.score)+'</b></td><td>'+esc(r.status)+'</td></tr>').join('');
 document.getElementById('cssImportSave').disabled=cssImportBusy||!sel;
 document.getElementById('cssImportFile').disabled=cssImportBusy;
}
async function cssImportRead(file){
 if(!file||cssImportBusy)return;
 cssImportRows=[];cssImportBusy=true;cssImportRender();cssImportStatus('Membaca file dan mencocokkan NPP dengan Fy_Database…');
 try{
  if(file.size>10*1024*1024)throw new Error('Ukuran file maksimum 10 MB.');
  const text=await file.text();if(!/<table\b/i.test(text))throw new Error('Format belum didukung. Gunakan .xls hasil ekspor CSS Report (tabel HTML).');
  const raw=cssParseReport(text);if(!raw.length)throw new Error('Tidak ada data pegawai di file.');
  const db=await employeeApiGet('listEmployees');if(db.databaseReady!==true||!Array.isArray(db.data))throw new Error('Database Pegawai belum tersedia.');
  cssImportRows=cssMatchRows(raw,db.data);
  cssImportStatus('Periksa nama sumber dan nama database. NPP merupakan primary key; baris dengan nama berbeda tidak dipilih otomatis.');
 }catch(e){cssImportStatus(e.message||'Gagal membaca file.');}
 finally{cssImportBusy=false;cssImportRender();}
}
async function cssImportSave(){
 if(cssImportBusy)return;const selected=cssImportRows.filter(r=>r.checked&&r.eligible);
 if(!selected.length||!confirm('Update Nilai CSS untuk '+selected.length+' pegawai berdasarkan NPP? Kolom lain tidak diubah.'))return;
 cssImportBusy=true;cssImportRender();cssImportStatus('Menyimpan perubahan ke Fy_Database…');
 try{
  const result=await employeeApiPost({action:'bulkUpdateCss',rows:selected.map(r=>({npp:r.npp,score:r.score,expectedOld:r.old,expectedName:r.dbName})),updatedBy:'Bulk Update CSS Portal'});
  cssImportRows=[];document.getElementById('cssImportFile').value='';
  const ok=await employeeLoadRemote(true);
  if(ok)await show('pegawai',{skipDatabaseSync:true});
  cssImportStatus(result.message+(ok?' Data portal tersinkron.':' Muat ulang portal untuk memeriksa data.'));
 }catch(e){cssImportRows=[];document.getElementById('cssImportFile').value='';cssImportStatus((e.message||'Gagal menyimpan.')+' Baca ulang file dan database sebelum mencoba kembali.');}
 finally{cssImportBusy=false;cssImportRender();}
}
