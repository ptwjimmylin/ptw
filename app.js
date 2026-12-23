var D = window.AR_DATA;
var BASELINE = cloneRecords(D.records);
var STORAGE_KEY = 'ptw-ar-live-' + (D.meta.generated || D.meta.referenceDate || 'v1');
var REC = [];
var localEditsActive = false;
var curCompany = 'ALL';
var sortKey = 'ageDays', sortDir = -1;
var kpiFilter = null;
var QUICK_COMPANIES = ['TSMC', 'UMC', 'Micron', 'PSMC'];
var AUTO_FLAGS = ['PO not yet received', 'No PO number'];

function cloneRecords(list){
  return JSON.parse(JSON.stringify(list || []));
}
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
function jsStr(s){return JSON.stringify(String(s==null?'':s));}
function attrJs(s){return esc(jsStr(s));}
function refDate(){return D.meta.referenceDate;}
function parseDate(v){
  if(!v) return null;
  var s=String(v).slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  return s;
}
function daysBetween(from, to){
  var a=new Date(from+'T00:00:00Z'), b=new Date(to+'T00:00:00Z');
  return Math.round((b-a)/86400000);
}
function looksLikePr(v){
  var s=String(v||'').trim();
  return /^PR\b/i.test(s) || /^PR\s*No/i.test(s) || /^PR\d/i.test(s);
}

function inferWorkflow(r){
  var flags=r.flags||[];
  var paid = r.paid!=null ? !!r.paid : r.state==='Paid';
  var processed = r.processed!=null ? !!r.processed : (r.state==='AR' || r.state==='Paid' || r.kind==='open_po_labor');
  var po;
  if(r.po!=null) po=!!r.po;
  else if(r.state==='PO received - not started') po=true;
  else if(r.kind==='open_po_labor') po=true;
  else if(r.state==='AR') po=flags.indexOf('PO not yet received')<0;
  else po=!!String(r.poNo||'').trim() && !looksLikePr(r.poNo);
  var pr = r.pr!=null ? !!r.pr : looksLikePr(r.poNo);
  return {processed:processed, pr:pr, po:po, paid:paid};
}

function deriveState(r){
  if(r.paid) return 'Paid';
  if(r.kind==='open_po_labor') return 'AR';
  if(r.processed) return 'AR';
  if(r.po) return 'PO received - not started';
  return 'Quoted / not started';
}

function computeAging(r){
  if(r.state!=='AR' || r.kind==='open_po_labor'){
    return {agingBasis:null, agingDate:null, ageDays:null};
  }
  var ref=refDate();
  var candidates=[
    ['Invoice/TI date', parseDate(r.tiDate)],
    ['Delivered date', parseDate(r.deliveredDate)],
    ['Work start / PO date', parseDate(r.poStartDate)],
    ['Quote date', parseDate(r.quoteDate)]
  ];
  for(var i=0;i<candidates.length;i++){
    var name=candidates[i][0], dt=candidates[i][1];
    if(dt && dt<=ref){
      return {agingBasis:name, agingDate:dt, ageDays:daysBetween(dt, ref)};
    }
  }
  return {agingBasis:null, agingDate:null, ageDays:null};
}

function computeAutoFlags(r){
  var flags=[];
  var ref=refDate();
  var ti=parseDate(r.tiDate), poDt=parseDate(r.poStartDate);
  if(ti && ti>ref) flags.push('TI date in future ('+ti+')');
  if(poDt && poDt>ref) flags.push('Work-start/PO date in future ('+poDt+')');
  if(r.state==='AR' && r.kind!=='open_po_labor'){
    if(!r.po) flags.push('PO not yet received');
    if(!String(r.poNo||'').trim()) flags.push('No PO number');
  }
  return flags;
}

function mergeFlags(existing, autoFlags){
  var keep=(existing||[]).filter(function(f){
    if(AUTO_FLAGS.indexOf(f)>=0) return false;
    if(/^TI date in future /.test(f)) return false;
    if(/^Work-start\/PO date in future /.test(f)) return false;
    return true;
  });
  return keep.concat(autoFlags);
}

function normalizeRecord(raw, recompute){
  var r=Object.assign({}, raw);
  var wf=inferWorkflow(r);
  r.processed=wf.processed; r.pr=wf.pr; r.po=wf.po; r.paid=wf.paid;
  r.company=String(r.company||'').trim();
  r.site=r.site==null?'':String(r.site);
  r.docNo=r.docNo==null?'':String(r.docNo);
  r.poNo=r.poNo==null?'':String(r.poNo);
  r.description=r.description==null?'':String(r.description);
  r.category=r.category==null?'':String(r.category);
  r.remark=r.remark==null?'':String(r.remark);
  r.amount=Number(r.amount||0);
  r.quoteDate=parseDate(r.quoteDate);
  r.poStartDate=parseDate(r.poStartDate);
  r.deliveredDate=parseDate(r.deliveredDate);
  r.tiDate=parseDate(r.tiDate);
  r.flags=Array.isArray(r.flags)?r.flags.slice():[];
  if(recompute){
    r.state=deriveState(r);
    var aging=computeAging(r);
    r.agingBasis=aging.agingBasis; r.agingDate=aging.agingDate; r.ageDays=aging.ageDays;
    r.flags=mergeFlags(r.flags, computeAutoFlags(r));
  }else if(!r.state){
    r.state=deriveState(r);
  }
  return r;
}

function persist(){
  try{
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version:1,
      generated:D.meta.generated,
      referenceDate:D.meta.referenceDate,
      savedAt:new Date().toISOString(),
      records:REC
    }));
    localEditsActive=true;
  }catch(err){
    console.error('localStorage save failed', err);
    alert('無法寫入 localStorage，請確認瀏覽器允許本機儲存。');
  }
  updateLocalEditUi();
}

function loadRecords(){
  try{
    var raw=localStorage.getItem(STORAGE_KEY);
    if(raw){
      var parsed=JSON.parse(raw);
      if(parsed && Array.isArray(parsed.records)){
        REC=parsed.records.map(function(r){return normalizeRecord(r,false);});
        localEditsActive=true;
        return;
      }
    }
  }catch(err){
    console.error('localStorage load failed', err);
  }
  REC=cloneRecords(BASELINE).map(function(r){return normalizeRecord(r,false);});
  localEditsActive=false;
}

function updateLocalEditUi(){
  var bar=document.getElementById('localEditBar');
  if(bar) bar.hidden=!localEditsActive;
}

function findRecord(id){
  return REC.find(function(r){return String(r.id)===String(id);});
}

function refreshAfterChange(){
  fillFilters(true);
  renderAll();
  renderAnnual();
}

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
   ['Total Paid Revenue (USD)',usd(paid),'已收款 (Paid) 合計','Paid'],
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
    return '<tr class="'+(curCompany===c.company?'sel':'')+'" onclick="pickCompany('+attrJs(c.company)+')"><td>'+(i+1)+'</td><td><b>'+esc(c.company)+'</b></td><td class="red">'+usd(c.amt)+'</td><td><div class="bar"><i style="width:'+(tot?c.amt/tot*100:0)+'%"></i></div><small>'+(tot?(c.amt/tot*100).toFixed(1):0)+'%</small></td><td class="'+(c.od>0?'red':'')+'">'+usd(c.od)+'</td><td>'+c.n+'</td><td>'+esc(c.oldest||'—')+'</td><td>'+(c.maxAge>=0?c.maxAge:'—')+'</td></tr>';}).join('')+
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

function fillSelect(id, placeholder, vals, keep){
  var s=document.getElementById(id);
  var prev=keep ? s.value : '';
  s.innerHTML='';
  var first=document.createElement('option');
  first.value=placeholder.value; first.textContent=placeholder.label;
  s.appendChild(first);
  vals.forEach(function(v){var o=document.createElement('option');o.value=v;o.textContent=v;s.appendChild(o);});
  if(keep && prev && Array.from(s.options).some(function(o){return o.value===prev;})) s.value=prev;
}

function fillFilters(keep){
  var counts={};REC.forEach(function(r){counts[r.company]=(counts[r.company]||0)+(r.state==='AR'?1000000:1);});
  fillSelect('fCompany',{value:'ALL',label:'所有客戶 (All Companies)'}, uniq(REC.map(function(r){return r.company;})).sort(function(a,b){return counts[b]-counts[a];}), keep);
  fillSelect('fSite',{value:'ALL',label:'所有廠別 (All Sites)'}, uniq(REC.map(function(r){return r.site;}).filter(Boolean)), keep);
  fillSelect('fCat',{value:'ALL',label:'所有類別 (All Categories)'}, uniq(REC.map(function(r){return r.category;}).filter(Boolean)), keep);
  var ys=uniq(REC.map(function(r){var d=r.quoteDate||r.poStartDate;return d?String(d).slice(0,4):null;}).filter(Boolean));
  var y=document.getElementById('yearFilter');
  var prevY=keep ? y.value : '';
  y.innerHTML='';
  ys.forEach(function(v){var o=document.createElement('option');o.value=v;o.textContent=v;y.appendChild(o);});
  if(keep && prevY && ys.indexOf(prevY)>=0) y.value=prevY;
  else y.value=ys.indexOf('2026')>=0?'2026':ys[ys.length-1]||'';
  fillCompanyChoices();
}

function fillCompanyChoices(){
  var sel=document.getElementById('companySelect');
  if(!sel) return;
  var prev=sel.value;
  var extras=uniq(REC.map(function(r){return r.company;}).filter(function(c){return c && QUICK_COMPANIES.indexOf(c)<0;}));
  sel.innerHTML='<option value="">Select Company</option>';
  QUICK_COMPANIES.concat(extras).forEach(function(c){
    var o=document.createElement('option'); o.value=c; o.textContent=c; sel.appendChild(o);
  });
  var custom=document.createElement('option'); custom.value='__custom__'; custom.textContent='Other / 自訂...'; sel.appendChild(custom);
  if(prev && Array.from(sel.options).some(function(o){return o.value===prev;})) sel.value=prev;
}

function resetFilters(){curCompany='ALL';['fCompany','fSite','fCat','fAging'].forEach(function(i){document.getElementById(i).value='ALL';});document.getElementById('fState').value='AR';document.getElementById('fKeyword').value='';renderRank();renderTable();}
var COLS=[['quoteDate','Quote Date'],['company','Company'],['site','Site'],['docNo','PTW Doc No'],['poNo','Customer PO'],['category','Category'],['description','Description'],['amount','Amount (USD)'],['state','Status'],['agingDate','Aging Start'],['ageDays','Age (days)'],['overdue','Overdue (days)'],['remark','Remark / Flags'],['actions','Action']];
function sortBy(k){if(k==='actions')return;if(sortKey===k)sortDir=-sortDir;else{sortKey=k;sortDir=(k==='amount'||k==='ageDays'||k==='overdue')?-1:1;}renderTable();}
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
    if(kw&&[r.company,r.site,r.docNo,r.poNo,r.category,r.description,r.remark,r.owner,(r.flags||[]).join(' '),r.kind==='open_po_labor'?'open-po labor':''].join(' ').toLowerCase().indexOf(kw)<0)return false;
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
function flagPills(r){
  var bits=[];
  bits.push('<span class="mini-flag'+(r.processed?' on':'')+'">Processed</span>');
  bits.push('<span class="mini-flag'+(r.pr?' on':'')+'">PR</span>');
  bits.push('<span class="mini-flag'+(r.po?' on':'')+'">PO</span>');
  bits.push('<span class="mini-flag'+(r.paid?' on':'')+'">Paid</span>');
  return '<div class="mini-flags">'+bits.join('')+'</div>';
}
function actionButtons(r){
  var paidBtn=r.state==='Paid'
    ? '<button type="button" class="paid-btn" onclick="togglePaid('+attrJs(r.id)+')">Unpaid</button>'
    : '<button type="button" class="paid-btn" onclick="togglePaid('+attrJs(r.id)+')">Paid</button>';
  return '<div class="action-btns">'+
    '<button type="button" class="edit-btn" onclick="editRecord('+attrJs(r.id)+')">編輯</button>'+
    paidBtn+
    '<button type="button" class="del-btn" onclick="deleteRecord('+attrJs(r.id)+')">刪除</button>'+
    '</div>';
}
function renderTable(){
  var list=filtered().slice();
  list.sort(function(a,b){var x=val(a,sortKey),y=val(b,sortKey);if(x==null)x=sortDir>0?'\uffff':-1e9;if(y==null)y=sortDir>0?'\uffff':-1e9;return (x>y?1:x<y?-1:0)*sortDir;});
  document.querySelector('#detailTable thead tr').innerHTML=COLS.map(function(c){return '<th class="'+(c[0]==='actions'?'':'sortable')+'" onclick="sortBy(\''+c[0]+'\')">'+c[1]+(sortKey===c[0]?(sortDir>0?' ▲':' ▼'):'')+'</th>';}).join('');
  var total=sum(list,function(r){return r.amount;});
  document.getElementById('recordCountBadge').textContent='顯示 '+list.length+' / '+REC.length+' 筆 · 合計 '+usd(total);
  var tb=document.querySelector('#detailTable tbody');
  if(!list.length){tb.innerHTML='<tr><td colspan="14" style="text-align:center;padding:20px;color:#64748b">找不到符合條件的紀錄</td></tr>';renderRank();return;}
  tb.innerHTML=list.map(function(r){
    var o=overdueDays(r);
    var openTag=r.kind==='open_po_labor'?'<div class="openpo-tag">Open-PO labor · 可編輯</div>':'';
    return '<tr><td>'+esc(r.quoteDate||'')+'</td><td><b>'+esc(r.company)+'</b></td><td>'+esc(r.site)+'</td><td>'+esc(r.docNo)+'</td><td>'+esc(r.poNo)+'</td><td>'+esc(r.category)+openTag+'</td><td>'+esc(r.description)+'</td><td><b>'+usd(r.amount)+'</b></td><td>'+stateBadge(r)+flagPills(r)+'</td><td title="'+esc(r.agingBasis||'')+'">'+esc(r.agingDate||'—')+'</td><td>'+(r.ageDays==null?'—':r.ageDays)+'</td><td class="'+(o>0?'red':'')+'">'+(o==null?'—':o)+'</td><td>'+esc(r.remark||'')+((r.flags&&r.flags.length)?'<div class="flagtxt">⚑ '+esc(r.flags.join('; '))+'</div>':'')+'</td><td>'+actionButtons(r)+'</td></tr>';}).join('');
  renderRank();
}
function renderAnnual(){
  var y=document.getElementById('yearFilter').value,m={};
  REC.forEach(function(r){var d=r.quoteDate||r.poStartDate;if(!d||String(d).slice(0,4)!==y)return;var c=m[r.company]=m[r.company]||{p:0,a:0,t:0};c.t+=r.amount;if(r.state==='Paid')c.p+=r.amount;if(r.state==='AR')c.a+=r.amount;});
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
  var live=REC.map(function(r){
    return {
      ID:r.id,
      Company:r.company,
      Site:r.site,
      'PTW Doc No':r.docNo,
      'Customer PO':r.poNo,
      Category:r.category,
      Description:r.description,
      'Amount (USD)':r.amount,
      Status:r.state,
      Processed:r.processed?'TRUE':'FALSE',
      PR:r.pr?'TRUE':'FALSE',
      PO:r.po?'TRUE':'FALSE',
      Paid:r.paid?'TRUE':'FALSE',
      'Quote Date':r.quoteDate||'',
      'PO Date':r.poStartDate||'',
      'Delivered Date':r.deliveredDate||'',
      'TI Date':r.tiDate||'',
      'Aging Start':r.agingDate||'',
      'Aging Basis':r.agingBasis||'',
      'Age (days)':r.ageDays==null?'':r.ageDays,
      ['Overdue days (Net '+terms()+')']:overdueDays(r)==null?'':overdueDays(r),
      Remark:r.remark||'',
      Flags:(r.flags||[]).join('; '),
      Kind:r.kind||'invoice'
    };
  });
  var arRows=arItems().map(function(r){return {Company:r.company,Site:r.site,'PTW Doc No':r.docNo,'Customer PO':r.poNo,Category:r.category,Description:r.description,'Amount (USD)':r.amount,'Aging Start':r.agingDate||'','Aging Basis':r.agingBasis||'','Age (days)':r.ageDays==null?'':r.ageDays,['Overdue days (Net '+terms()+')']:overdueDays(r)==null?'':overdueDays(r),Remark:r.remark||'',Flags:(r.flags||[]).join('; ')};});
  var wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(live), 'Live Dataset');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(arRows), 'AR Outstanding');
  XLSX.writeFile(wb,'PTW_AR_Live_'+D.meta.referenceDate+'.xlsx');
}
function renderAll(){renderKpis();renderRank();renderTable();renderChanges();updateLocalEditUi();}

function onCompanySelect(){
  var custom=document.getElementById('companySelect').value==='__custom__';
  var input=document.getElementById('companyCustom');
  input.hidden=!custom;
  if(custom) input.focus();
}
function selectedCompany(){
  var sel=document.getElementById('companySelect').value;
  if(sel==='__custom__') return document.getElementById('companyCustom').value.trim();
  return sel;
}
function setCompanyValue(name){
  var sel=document.getElementById('companySelect');
  fillCompanyChoices();
  if(!name){sel.value=''; document.getElementById('companyCustom').hidden=true; document.getElementById('companyCustom').value=''; return;}
  if(Array.from(sel.options).some(function(o){return o.value===name;})){
    sel.value=name;
    document.getElementById('companyCustom').hidden=true;
    document.getElementById('companyCustom').value='';
  }else{
    sel.value='__custom__';
    document.getElementById('companyCustom').hidden=false;
    document.getElementById('companyCustom').value=name;
  }
}
function resetForm(){
  document.getElementById('recordId').value='';
  setCompanyValue('');
  document.getElementById('site').value='';
  document.getElementById('docNo').value='';
  document.getElementById('poNo').value='';
  document.getElementById('category').value='';
  document.getElementById('amount').value='';
  document.getElementById('description').value='';
  document.getElementById('quoteDate').value=refDate();
  document.getElementById('poStartDate').value='';
  document.getElementById('deliveredDate').value='';
  document.getElementById('tiDate').value='';
  document.getElementById('remark').value='';
  document.getElementById('flagProcessed').checked=true;
  document.getElementById('flagPr').checked=false;
  document.getElementById('flagPo').checked=false;
  document.getElementById('flagPaid').checked=false;
  document.getElementById('openPoHint').hidden=true;
}
function openAddModal(){
  resetForm();
  document.getElementById('modalTitle').innerText='➕ Add New Record (新增紀錄)';
  document.getElementById('submitBtn').innerText='Save Record (儲存)';
  document.getElementById('recordModal').classList.add('show');
}
function closeModal(){
  document.getElementById('recordModal').classList.remove('show');
}
function closeModalOnBackdrop(event){
  if(event.target.id==='recordModal') closeModal();
}
function setModalPaid(isPaid){
  document.getElementById('flagPaid').checked=!!isPaid;
  if(isPaid) document.getElementById('flagProcessed').checked=true;
  syncPaidShortcut();
}
function syncPaidShortcut(){
  if(document.getElementById('flagPaid').checked) document.getElementById('flagProcessed').checked=true;
}
function fillForm(r){
  document.getElementById('recordId').value=r.id||'';
  setCompanyValue(r.company||'');
  document.getElementById('site').value=r.site||'';
  document.getElementById('docNo').value=r.docNo||'';
  document.getElementById('poNo').value=r.poNo||'';
  document.getElementById('category').value=r.category||'';
  document.getElementById('amount').value=r.amount!=null?r.amount:'';
  document.getElementById('description').value=r.description||'';
  document.getElementById('quoteDate').value=r.quoteDate||'';
  document.getElementById('poStartDate').value=r.poStartDate||'';
  document.getElementById('deliveredDate').value=r.deliveredDate||'';
  document.getElementById('tiDate').value=r.tiDate||'';
  document.getElementById('remark').value=r.remark||'';
  document.getElementById('flagProcessed').checked=!!r.processed;
  document.getElementById('flagPr').checked=!!r.pr;
  document.getElementById('flagPo').checked=!!r.po;
  document.getElementById('flagPaid').checked=!!r.paid;
  document.getElementById('openPoHint').hidden=r.kind!=='open_po_labor';
}
function editRecord(id){
  var target=findRecord(id);
  if(!target) return;
  fillForm(target);
  document.getElementById('modalTitle').innerText='✏️ Edit Record (編輯紀錄)';
  document.getElementById('submitBtn').innerText='Update Record (更新)';
  document.getElementById('recordModal').classList.add('show');
}
function readForm(){
  var company=selectedCompany();
  var amount=Number(document.getElementById('amount').value);
  if(!company){alert('Please select a Company / Customer (請選擇客戶)');return null;}
  if(!isFinite(amount) || amount<0){alert('Please enter a valid Amount (USD)');return null;}
  return {
    company:company,
    site:document.getElementById('site').value.trim(),
    docNo:document.getElementById('docNo').value.trim(),
    poNo:document.getElementById('poNo').value.trim(),
    category:document.getElementById('category').value,
    amount:amount,
    description:document.getElementById('description').value.trim(),
    quoteDate:document.getElementById('quoteDate').value||null,
    poStartDate:document.getElementById('poStartDate').value||null,
    deliveredDate:document.getElementById('deliveredDate').value||null,
    tiDate:document.getElementById('tiDate').value||null,
    remark:document.getElementById('remark').value.trim(),
    processed:document.getElementById('flagProcessed').checked,
    pr:document.getElementById('flagPr').checked,
    po:document.getElementById('flagPo').checked,
    paid:document.getElementById('flagPaid').checked
  };
}
function saveRecord(){
  var payload=readForm();
  if(!payload) return;
  var id=document.getElementById('recordId').value;
  if(id){
    var idx=REC.findIndex(function(r){return String(r.id)===String(id);});
    if(idx<0){alert('找不到這筆紀錄');return;}
    REC[idx]=normalizeRecord(Object.assign({}, REC[idx], payload), true);
  }else{
    var rec=normalizeRecord(Object.assign({
      id:'LOCAL-'+Date.now()+'-'+Math.floor(Math.random()*1000),
      owner:'',
      onOldWeb:false,
      oldWebStatus:null,
      excelRef:'local',
      flags:[]
    }, payload), true);
    REC.unshift(rec);
    document.getElementById('fState').value=rec.state;
    document.getElementById('fCompany').value='ALL';
    document.getElementById('fAging').value='ALL';
    curCompany='ALL';
  }
  persist();
  closeModal();
  refreshAfterChange();
}
function deleteRecord(id){
  var target=findRecord(id);
  if(!target) return;
  var label=(target.company||'')+' · '+(target.docNo||target.poNo||target.description||target.id);
  if(!confirm('確定要刪除此紀錄嗎？ Delete this record?\n'+label+' · '+usd(target.amount))) return;
  REC=REC.filter(function(r){return String(r.id)!==String(id);});
  persist();
  refreshAfterChange();
}
function togglePaid(id){
  var target=findRecord(id);
  if(!target) return;
  var next=Object.assign({}, target);
  if(target.state==='Paid' || target.paid){
    next.paid=false;
    if(next.kind!=='open_po_labor') next.processed=true;
  }else{
    next.paid=true;
    next.processed=true;
  }
  var idx=REC.findIndex(function(r){return String(r.id)===String(id);});
  REC[idx]=normalizeRecord(next, true);
  persist();
  refreshAfterChange();
}
function resetToBaseline(){
  if(!confirm('確定要重置回原始 Excel 資料嗎？ Reset to Excel Baseline?\n這會清除本機新增、編輯與刪除的紀錄。')) return;
  try{localStorage.removeItem(STORAGE_KEY);}catch(err){console.error(err);}
  REC=cloneRecords(BASELINE).map(function(r){return normalizeRecord(r,false);});
  localEditsActive=false;
  resetFilters();
  fillFilters(false);
  renderAll();
  renderAnnual();
}

document.addEventListener('keydown', function(e){
  if(e.key==='Escape') closeModal();
});

document.getElementById('metaRef').textContent='截至 '+D.meta.referenceDate;
document.getElementById('noteBar').innerHTML='📌 <b>AR 定義：</b>Excel 中 Processed=TRUE 且 Paid≠TRUE（與 Excel Chart 頁 Processed − Paid 相同），另加 U OPEN PO 的 open-PO labor（已送 DO、客戶尚未驗收）。幣別：USD。<b>帳齡/Overdue 參考日 '+D.meta.referenceDate+'</b>；Excel 無 due date，Overdue 依上方 Payment Terms 假設計算。';
loadRecords();
fillFilters(false);
renderAll();
renderAnnual();
