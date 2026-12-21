// V9.08.1 — Validasi dan update CSS berdasarkan NPP (bukan nama).
let cssImportRows=[], cssImportBusy=false;
const CSS_IMPORT_READ_STEPS=['Baca File','Baca Database','Validasi NPP','Preview'];
const CSS_IMPORT_SAVE_STEPS=['Validasi Pilihan','Simpan CSS','Sinkronisasi','Selesai'];
function cssImportProgress(state,step,title,detail,steps=CSS_IMPORT_READ_STEPS){
 hcuEnsureFormProgress('cssImport','cssImportModal',steps);
 hcuSetFormProgress('cssImport',{state,step,title,detail,steps});
}
function cssImportUiFrame(){return hcuYieldUi();}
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
function cssImportOpen(){if(!hcuWriteGuard())return;
 if(cssImportBusy)return;
 cssImportRows=[];cssImportBusy=false;document.getElementById('cssImportFile').value='';
 cssImportStatus('Pilih file CSS Report (.xls hasil ekspor aplikasi kantor).');
 document.getElementById('cssImportModal').classList.add('show');
 cssImportProgress('idle',0,'Siap membaca file','Pilih CSS Report untuk memulai validasi.');cssImportRender();
}
function cssImportClose(){if(!cssImportBusy)document.getElementById('cssImportModal').classList.remove('show');}
function cssImportRender(){
 const rows=cssImportRows,sel=rows.filter(r=>r.checked&&r.eligible).length;
 document.getElementById('cssImportSummary').textContent=rows.length+' data sumber • '+sel+' dipilih • '+rows.filter(r=>!r.eligible).length+' dilewati • '+rows.filter(r=>r.status.startsWith('Nama berbeda')).length+' perlu verifikasi nama';
 document.getElementById('cssImportTable').innerHTML=rows.map((r,i)=>'<tr><td><input type="checkbox" aria-label="Pilih '+esc(r.npp)+'" '+(r.checked?'checked ':'')+(!r.eligible||cssImportBusy?'disabled ':'')+'onchange="cssImportRows['+i+'].checked=this.checked;cssImportRender()"></td><td>'+esc(r.npp)+'</td><td>'+esc(r.sourceName)+'</td><td>'+esc(r.dbName||'—')+'</td><td>'+esc(r.old||'—')+'</td><td><b>'+esc(r.score)+'</b></td><td>'+esc(r.status)+'</td></tr>').join('');
 document.getElementById('cssImportSave').disabled=cssImportBusy||!sel;
 document.getElementById('cssImportFile').disabled=cssImportBusy;
 document.getElementById('cssImportCloseBtn').disabled=cssImportBusy;
 document.getElementById('cssImportSave').textContent=cssImportBusy&&cssImportRows.length?'Memproses…':'Konfirmasi Update CSS';
}
async function cssImportRead(file){if(!hcuWriteGuard())return;
 if(!file||cssImportBusy)return;
 cssImportRows=[];cssImportBusy=true;cssImportRender();
 let step=1;
 cssImportStatus('Membaca file CSS Report…');
 cssImportProgress('loading',step,'Membaca file CSS Report','Memeriksa ukuran dan mengambil isi file.');
 try{
  await cssImportUiFrame();
  if(file.size>10*1024*1024)throw new Error('Ukuran file maksimum 10 MB.');
  const text=await file.text();if(!/<table\b/i.test(text))throw new Error('Format belum didukung. Gunakan .xls hasil ekspor CSS Report (tabel HTML).');
  const raw=cssParseReport(text);if(!raw.length)throw new Error('Tidak ada data pegawai di file.');
  step=2;
  cssImportStatus('Menghubungkan ke Fy_Database…');
  cssImportProgress('loading',step,'Membaca Fy_Database',raw.length+' baris dari file terbaca. Mengambil NPP, nama dan nilai CSS lama.');
  await cssImportUiFrame();
  const db=await employeeApiGet('listEmployees');if(db.databaseReady!==true||!Array.isArray(db.data))throw new Error('Database Pegawai belum tersedia.');
  step=3;
  cssImportProgress('loading',step,'Validasi NPP','Mencocokkan nama, nilai CSS lama dan baru, serta memeriksa duplikasi.');
  await cssImportUiFrame();
  cssImportRows=cssMatchRows(raw,db.data);
  cssImportStatus('Periksa nama sumber dan nama database. NPP merupakan primary key; baris dengan nama berbeda tidak dipilih otomatis.');
  cssImportProgress('success',4,'Pembacaan dan validasi selesai',raw.length+' baris siap diperiksa pada preview.');
 }catch(e){
  const msg=e.message||'Gagal membaca file.';
  cssImportStatus(msg);cssImportProgress('error',step,'Pembacaan gagal',msg);
 }
 finally{cssImportBusy=false;cssImportRender();}
}
async function cssImportSave(){if(!hcuWriteGuard())return;
 if(cssImportBusy)return;const selected=cssImportRows.filter(r=>r.checked&&r.eligible);
 if(!selected.length||!confirm('Update Nilai CSS untuk '+selected.length+' pegawai berdasarkan NPP? Kolom lain tidak diubah.'))return;
 cssImportBusy=true;cssImportRender();
 let step=1;
 cssImportStatus('Menyiapkan data terpilih…');
 cssImportProgress('loading',step,'Validasi pilihan',selected.length+' baris terpilih. Menyiapkan NPP dan nilai lama untuk verifikasi server.',CSS_IMPORT_SAVE_STEPS);
 let result,updated;
 try{
  await cssImportUiFrame();
  step=2;
  cssImportProgress('loading',step,'Menyimpan ke Fy_Database','Menunggu database memvalidasi dan menyimpan '+selected.length+' baris.',CSS_IMPORT_SAVE_STEPS);
  cssImportStatus('Menyimpan perubahan ke Fy_Database…');
  await cssImportUiFrame();
  result=await employeeApiPost({action:'bulkUpdateCss',rows:selected.map(r=>({npp:r.npp,score:r.score,expectedOld:r.old,expectedName:r.dbName})),updatedBy:'Bulk Update CSS Portal'});
  // API V9.08 mengembalikan jumlah perubahan aktual, bukan jumlah checkbox yang dikirim.
  if(!Number.isInteger(result.updated)||result.updated<0||result.updated>selected.length)throw new Error('Jumlah baris yang tersimpan belum dapat diverifikasi dari respons database.');
  updated=result.updated;
 }catch(e){
  cssImportRows=[];document.getElementById('cssImportFile').value='';
  const msg=(e.message||'Gagal menyimpan.')+' Baca ulang file dan database sebelum mencoba kembali.';
  cssImportStatus(msg);cssImportProgress('error',step,'Update belum terverifikasi',msg,CSS_IMPORT_SAVE_STEPS);
  cssImportBusy=false;cssImportRender();return;
 }
 // Penyimpanan telah dikonfirmasi. Kegagalan refresh bukan alasan mengulangi POST.
 step=3;
 cssImportProgress('loading',step,'Sinkronisasi data',updated+' baris tersimpan. Membaca ulang data pegawai.',CSS_IMPORT_SAVE_STEPS);
 cssImportStatus('Update selesai, menyinkronkan Grid List Pegawai…');
 let refreshed=false;
 try{
  await cssImportUiFrame();
  refreshed=await employeeLoadRemote(true);
  if(refreshed)await show('pegawai',{skipDatabaseSync:true});
 }catch(e){refreshed=false;}
 const message='Berhasil! '+updated+' baris data telah diupdate.';
 const detail=refreshed?message:message+' Refresh portal untuk melihat data terbaru.';
 cssImportRows=[];document.getElementById('cssImportFile').value='';
 cssImportStatus(detail);
 cssImportProgress('success',4,'Update CSS selesai',detail,CSS_IMPORT_SAVE_STEPS);
 await new Promise(resolve=>setTimeout(resolve,400));
 cssImportBusy=false;cssImportRender();
 cssImportClose();
 toast(detail,'success');
}
