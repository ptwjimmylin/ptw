
var D = window.AR_DATA;
var REC = D.records;
var curCompany = 'ALL';
var sortKey = 'ageDays', sortDir = -1;
var kpiFilter = null;
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
function usd(n){return '$'+Number(n||0).toLocaleString('en-US',{minimumFractionDigits:0,maximumFractionDigits:2});}
function terms(){return Number(document.getElementById('terms').value);}
function overdueDays(r){return r.ageDays==null?null:r.ageDays-terms();}
function isOverdue(r){var o=overdueDays(r);return o!=null&&o>0;}
function bucket(r){var a=r.ageDays;if(a==null)return 'nodate';if(a<=30)return '0-30';if(a<=60)return '31-60';if(a<=90)return '61-90';if(a<=180)return '91-180';return '180+';}
var BUCKETS=[['0-30','0–30 天'],['31-60','31–60 天'],['61-90','61–90 天'],['91-180','91–180 天'],['180+','180+ 天'],['nodate','無日期']];
function arItems(){return REC.filter(function(r){return r.state==='AR';});}
function sum(a,f){return a.reduce(function(s,x){return s+f(x);},0);}
function uniq(a){return Array.from(new Set(a)).sort();}

function renderKpis(){
  var ar=arItems(), tot=sum(ar,function(r){return r.amount;});
  var od=ar.filter(isOverdue), odAmt=sum(od,function(r){return r.amount;});
  var cos=uniq(ar.map(function(r){return r.company;}));
  var paid=sum(REC.filter(function(r){return r.state==='Paid';}),function(r){return r.amount;});
  var back=sum(REC.filter(function(r){return r.state==='PO received - not started';}),function(r){return r.amount;});
  var cards=[
   ['Total AR Outstanding (USD)',usd(tot),ar.length+' 筆未收款（含 open-PO labor）','AR'],
   ['Overdue AR (Net '+terms()+')',usd(odAmt),od.length+' 筆已逾期 · '+(tot?Math.round(odAmt/tot*100):0)+'%','OVERDUE'],
   ['欠款公司數',String(cos.length),cos.join(' / '),'AR'],
   ['Total Paid Revenue (USD)',usd(paid),'Excel 內已收款 (Paid=TRUE) 合計','Paid'],
   ['已收 PO 未開工 Backlog',usd(back),'PO received, 尚未 Processed','PO received - not started']];
  var colors=['#dc2626','#b45309','#2563eb','#059669','#7c3aed'];
  document.getElementById('kpis').innerHTML=cards.map(function(c,i){
    return '<div class="card" style="border-left-color:'+colors[i]+'" onclick="kpiClick(\''+c[3]+'\')"><h3>'+esc(c[0])+'</h3><span class="kpi-value">'+esc(c[1])+'</span><small class="kpi-hint">'+esc(c[2])+'</small></div>';}).join('');
}
function kpiClick(t){
  if(t==='OVERDUE'){document.getElementById('fState').value='AR';document.getElementById('fAging').value='OVERDUE';}
  else {document.getElementById('fState').value=t;document.getElementById('fAging').value='ALL';}
  renderTable();document.getElementById('detailTable').scrollIntoView({behavior:'smooth'});
}
function renderRank(){
  var ar=arItems(), tot=sum(ar,function(r){return r.amount;}), m={};
  ar.forEach(function(r){var c=m[r.company]=m[r.company]||{company:r.company,amt:0,od:0,n:0,oldest:null,maxAge:-1};
    c.amt+=r.amount;c.n++;if(isOverdue(r))c.od+=r.amount;if(r.ageDays!=null&&r.ageDays>c.maxAge){c.maxAge=r.ageDays;c.oldest=r.agingDate;}});
  var list=Object.values(m).sort(function(a,b){return b.amt-a.amt;});
  var tb=document.querySelector('#rankTable tbody');
  tb.innerHTML=list.map(function(c,i){
    return '<tr class="'+(curCompany===c.company?'sel':'')+'" onclick="pickCompany(\''+esc(c.company)+'\')"><td>'+(i+1)+'</td><td><b>'+esc(c.company)+'</b></td><td class="red">'+usd(c.amt)+'</td><td><div class="bar"><i style="width:'+(tot?c.amt/tot*100:0)+'%"></i></div><small>'+(tot?(c.amt/tot*100).toFixed(1):0)+'%</small></td><td class="'+(c.od>0?'red':'')+'">'+usd(c.od)+'</td><td>'+c.n+'</td><td>'+esc(c.oldest||'—')+'</td><td>'+(c.maxAge>=0?c.maxAge:'—')+'</td></tr>';}).join('')+
    '<tr style="font-weight:700;background:#f1f5f9"><td></td><td>TOTAL</td><td class="red">'+usd(tot)+'</td><td></td><td class="red">'+usd(sum(list,function(c){return c.od;}))+'</td><td>'+ar.length+'</td><td></td><td></td></tr>';
  var mx=0,bk={};BUCKETS.forEach(function(b){bk[b[0]]=0;});
  ar.forEach(function(r){bk[bucket(r)]+=r.amount;});BUCKETS.forEach(function(b){mx=Math.max(mx,bk[b[0]]);});
  document.getElementById('agingChart').innerHTML=BUCKETS.map(function(b){
    var col=b[0]==='0-30'?'#10b981':b[0]==='31-60'?'#f59e0b':b[0]==='nodate'?'#94a3b8':'#dc2626';
    return '<div class="agrow" onclick="pickAging(\''+b[0]+'\')"><span>'+b[1]+'</span><div class="bar"><i style="width:'+(mx?bk[b[0]]/mx*100:0)+'%;background:'+col+'"></i></div><b>'+usd(bk[b[0]])+'</b></div>';}).join('')+
    '<p class="hint">帳齡自 TI date → Delivered date → Work start/PO date → Quote date（取第一個有效日期）起算，至 '+D.meta.referenceDate+'。</p>';
}
function pickCompany(c){curCompany=(curCompany===c?'ALL':c);document.getElementById('fCompany').value=curCompany;document.getElementById('fState').value='AR';renderRank();renderTable();}
function pickAging(b){document.getElementById('fState').value='AR';document.getElementById('fAging').value=b;renderTable();}
function fillFilters(){
  function fill(id,vals){var s=document.getElementById(id);vals.forEach(function(v){var o=document.createElement('option');o.value=v;o.textContent=v;s.appendChild(o);});}
  var counts={};REC.forEach(function(r){counts[r.company]=(counts[r.company]||0)+(r.state==='AR'?1000000:1);});
  fill('fCompany',uniq(REC.map(function(r){return r.company;})).sort(function(a,b){return counts[b]-counts[a];}));
  fill('fSite',uniq(REC.map(function(r){return r.site;}).filter(Boolean)));
  fill('fCat',uniq(REC.map(function(r){return r.category;}).filter(Boolean)));
  var ys=uniq(REC.map(function(r){var d=r.quoteDate||r.poStartDate;return d?d.slice(0,4):null;}).filter(Boolean));
  var y=document.getElementById('yearFilter');ys.forEach(function(v){var o=document.createElement('option');o.value=v;o.textContent=v;y.appendChild(o);});
  y.value=ys.indexOf('2026')>=0?'2026':ys[ys.length-1];
}
function resetFilters(){curCompany='ALL';['fCompany','fSite','fCat','fAging'].forEach(function(i){document.getElementById(i).value='ALL';});document.getElementById('fState').value='AR';document.getElementById('fKeyword').value='';renderRank();renderTable();}
var COLS=[['quoteDate','Quote Date'],['company','Company'],['site','Site'],['docNo','PTW Doc No'],['poNo','Customer PO'],['category','Category'],['description','Description'],['amount','Amount (USD)'],['state','Status'],['agingDate','Aging Start'],['ageDays','Age (days)'],['overdue','Overdue (days)'],['remark','Remark / Flags']];
function sortBy(k){if(sortKey===k)sortDir=-sortDir;else{sortKey=k;sortDir=(k==='amount'||k==='ageDays'||k==='overdue')?-1:1;}renderTable();}
function val(r,k){if(k==='overdue')return overdueDays(r);return r[k];}
function filtered(){
  var st=document.getElementById('fState').value,co=document.getElementById('fCompany').value,si=document.getElementById('fSite').value,ca=document.getElementById('fCat').value,ag=document.getElementById('fAging').value,kw=document.getElementById('fKeyword').value.trim().toLowerCase();
  curCompany=co;
  return REC.filter(function(r){
    if(st!=='ALL'&&r.state!==st)return false;
    if(co!=='ALL'&&r.company!==co)return false;
    if(si!=='ALL'&&r.site!==si)return false;
    if(ca!=='ALL'&&r.category!==ca)return false;
    if(ag==='OVERDUE'&&!(r.state==='AR'&&isOverdue(r)))return false;
    if(ag!=='ALL'&&ag!=='OVERDUE'&&(r.state!=='AR'||bucket(r)!==ag))return false;
    if(kw&&[r.company,r.site,r.docNo,r.poNo,r.category,r.description,r.remark,r.owner,(r.flags||[]).join(' ')].join(' ').toLowerCase().indexOf(kw)<0)return false;
    return true;});
}
function stateBadge(r){
  if(r.state==='AR'){var o=overdueDays(r);
    if(o==null)return '<span class="badge b-gray">AR · 無日期</span>';
    if(o>0)return '<span class="badge b-over">🔴 Overdue '+o+'d</span>';
    if(o>-15)return '<span class="badge b-soon">🟡 即將到期</span>';
    return '<span class="badge b-ok">🟢 未到期</span>';}
  if(r.state==='Paid')return '<span class="badge b-ok">✅ Paid</span>';
  return '<span class="badge b-gray">'+esc(r.state)+'</span>';
}
function renderTable(){
  var list=filtered().slice();
  list.sort(function(a,b){var x=val(a,sortKey),y=val(b,sortKey);if(x==null)x=sortDir>0?'\uffff':-1e9;if(y==null)y=sortDir>0?'\uffff':-1e9;return (x>y?1:x<y?-1:0)*sortDir;});
  document.querySelector('#detailTable thead tr').innerHTML=COLS.map(function(c){return '<th class="sortable" onclick="sortBy(\''+c[0]+'\')">'+c[1]+(sortKey===c[0]?(sortDir>0?' ▲':' ▼'):'')+'</th>';}).join('');
  var total=sum(list,function(r){return r.amount;});
  document.getElementById('recordCountBadge').textContent='顯示 '+list.length+' / '+REC.length+' 筆 · 合計 '+usd(total);
  var tb=document.querySelector('#detailTable tbody');
  if(!list.length){tb.innerHTML='<tr><td colspan="13" style="text-align:center;padding:20px;color:#64748b">找不到符合條件的紀錄</td></tr>';renderRank();return;}
  tb.innerHTML=list.map(function(r){
    var o=overdueDays(r);
    return '<tr><td>'+esc(r.quoteDate||'')+'</td><td><b>'+esc(r.company)+'</b></td><td>'+esc(r.site)+'</td><td>'+esc(r.docNo)+'</td><td>'+esc(r.poNo)+'</td><td>'+esc(r.category)+'</td><td>'+esc(r.description)+'</td><td><b>'+usd(r.amount)+'</b></td><td>'+stateBadge(r)+'</td><td title="'+esc(r.agingBasis||'')+'">'+esc(r.agingDate||'—')+'</td><td>'+(r.ageDays==null?'—':r.ageDays)+'</td><td class="'+(o>0?'red':'')+'">'+(o==null?'—':o)+'</td><td>'+esc(r.remark||'')+((r.flags&&r.flags.length)?'<div class="flagtxt">⚑ '+esc(r.flags.join('; '))+'</div>':'')+'</td></tr>';}).join('');
  renderRank();
}
function renderAnnual(){
  var y=document.getElementById('yearFilter').value,m={};
  REC.forEach(function(r){var d=r.quoteDate||r.poStartDate;if(!d||d.slice(0,4)!==y)return;var c=m[r.company]=m[r.company]||{p:0,a:0,t:0};c.t+=r.amount;if(r.state==='Paid')c.p+=r.amount;if(r.state==='AR')c.a+=r.amount;});
  var ks=Object.keys(m).sort(function(a,b){return m[b].t-m[a].t;});
  document.getElementById('annual').innerHTML=ks.length?ks.map(function(k){return '<tr><td><b>'+esc(k)+'</b></td><td class="green">'+usd(m[k].p)+'</td><td class="amber">'+usd(m[k].a)+'</td><td><b>'+usd(m[k].t)+'</b></td></tr>';}).join(''):'<tr><td colspan="4">無紀錄</td></tr>';
}
function renderChanges(){
  var c=D.comparison,b=c.bridge;
  function card(t,v,s){return '<div class="chg">'+esc(t)+'<b>'+v+'</b><small>'+esc(s)+'</small></div>';}
  var h='<div class="chg-grid">'+
   card('舊網頁 Pending AR',usd(c.web_pending_ar),c.web_records+' 筆紀錄（TSMC '+usd(c.web_pending_ar_by_customer.TSMC)+' / UMC '+usd(c.web_pending_ar_by_customer.UMC)+'），Total Revenue '+usd(c.web_revenue))+
   card('最新 Excel AR（invoice 級）',usd(D.meta.invoiceLevelAR),c.excel_records+' 筆紀錄；另加 open-PO labor '+usd(D.meta.openPoLaborAR))+
   card('新增未收款（舊網頁沒有）','+'+usd(c.new_ar_not_on_web_total),c.new_ar_not_on_web.length+' 筆')+
   card('舊網頁 Open → 現已出貨/計入 AR','+'+usd(c.web_open_now_ar_total),c.web_open_now_ar.length+' 筆 (AV1 exchange, Hitachi 4100 retrofit)')+
   card('已收款（舊網頁仍 Pending）','−'+usd(c.cleared_paid_total),c.cleared_paid.length+' 筆已在 Excel 標示 Paid')+
   card('金額更新','−'+usd(-b.amount_delta),c.amount_changes.length+' 筆金額與舊網頁不同')+'</div>';
  h+='<p><b>橋接：</b> '+usd(b.web)+' − '+usd(b.minus_paid)+' (已收款) '+(b.amount_delta<0?'−':'+')+' '+usd(Math.abs(b.amount_delta))+' (金額更新) + '+usd(b.plus_new)+' (新增) + '+usd(b.plus_web_open)+' (Open→AR) = <b>'+usd(b.result)+'</b>（Excel invoice 級 AR）</p>';
  h+='<table><thead><tr><th>項目</th><th>舊網頁</th><th>最新 Excel</th></tr></thead><tbody>'+c.amount_changes.map(function(a){return '<tr><td>'+esc(a.id+' · '+a.desc)+'</td><td>'+usd(a.web)+'</td><td>'+usd(a.excel)+'</td></tr>';}).join('')+'</tbody></table>';
  h+='<p class="hint">結構差異：舊網頁僅有 TSMC / UMC 共 '+c.web_records+' 筆（資料存於 Google Apps Script），無 Micron / PSMC、無 Paid 紀錄、無 open-PO labor；最新 Excel 包含 TSMC、UMC、other 三張工作表共 '+c.excel_records+' 筆，並含 Processed / PR / PO / Paid 勾選狀態。'+
    ' Excel 本身的 Chart 頁報告淨額 AR（扣除年初餘額/credit 後）：TSMC $143,539.75、UMC $155,100、other $15,800，合計 $314,439.75。</p>';
  document.getElementById('changeBox').innerHTML=h;
}
function exportToExcel(){
  if(typeof XLSX==='undefined'){alert('XLSX library not loaded');return;}
  var rows=arItems().map(function(r){return {Company:r.company,Site:r.site,'PTW Doc No':r.docNo,'Customer PO':r.poNo,Category:r.category,Description:r.description,'Amount (USD)':r.amount,'Aging Start':r.agingDate||'','Aging Basis':r.agingBasis||'','Age (days)':r.ageDays==null?'':r.ageDays,['Overdue days (Net '+terms()+')']:overdueDays(r)==null?'':overdueDays(r),Remark:r.remark||''};});
  var ws=XLSX.utils.json_to_sheet(rows),wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'AR Outstanding');XLSX.writeFile(wb,'PTW_AR_Outstanding_'+D.meta.referenceDate+'.xlsx');
}
function renderAll(){renderKpis();renderRank();renderTable();renderChanges();}
document.getElementById('metaRef').textContent='截至 '+D.meta.referenceDate;
document.getElementById('noteBar').innerHTML='📌 <b>AR 定義：</b>Excel 中 Processed=TRUE 且 Paid≠TRUE（與 Excel Chart 頁 Processed − Paid 相同），另加 U OPEN PO 的 open-PO labor（已送 DO、客戶尚未驗收）。幣別：USD。<b>帳齡/Overdue 參考日 '+D.meta.referenceDate+'</b>；Excel 無 due date，Overdue 依上方 Payment Terms 假設計算。';
fillFilters();renderAll();renderAnnual();
