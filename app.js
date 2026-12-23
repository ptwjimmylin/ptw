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
function usd(n){
  var x=Number(n||0);
  var sign=x<0?'-':'';
  return sign+'$'+Math.abs(x).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
}
function usdPlain(n){
  if(n==null || n==='') return '—';
  return usd(n);
}
function terms(){return Number(document.getElementById('terms').value);}
function overdueDays(r){return r.ageDays==null?null:r.ageDays-terms();}
function isOverdue(r){var o=overdueDays(r);return o!=null&&o>0;}
function bucket(r){var a=r.ageDays;if(a==null)return 'nodate';if(a<=30)return '0-30';if(a<=60)return '31-60';if(a<=90)return '61-90';if(a<=180)return '91-180';return '180+';}
var BUCKETS=[['0-30','0–30 天'],['31-60','31–60 天'],['61-90','61–90 天'],['91-180','91–180 天'],['180+','180+ 天'],['nodate','無日期']];
function arItems(){return REC.filter(function(r){return r.state==='AR';});}
function sum(a,f){return a.reduce(function(s,x){return s+f(x);},0);}
function chartData(){return D.chart||{};}
function chartAdj(company){
  var adj=((chartData().adjustments)||{})[company]||{};
  return {credit:Number(adj.credit||0), ar_01_01:Number(adj.ar_01_01||0)};
}
function rawArAmount(list){return sum(list||arItems(), function(r){return r.amount;});}
function rawArByCompany(list){
  var m={};
  (list||arItems()).forEach(function(r){m[r.company]=(m[r.company]||0)+r.amount;});
  return m;
}
function netArForCompany(company, rawMap){
  var raw=(rawMap||rawArByCompany())[company]||0;
  var adj=chartAdj(company);
  return raw + adj.credit - adj.ar_01_01;
}
function companiesForNetAr(rawMap){
  rawMap=rawMap||rawArByCompany();
  var names=Object.keys(rawMap);
  Object.keys((chartData().adjustments)||{}).forEach(function(c){
    if(names.indexOf(c)<0 && (rawMap[c]||chartAdj(c).credit||chartAdj(c).ar_01_01)) names.push(c);
  });
  return names;
}
function netArTotal(){
  var rawMap=rawArByCompany();
  return companiesForNetAr(rawMap).reduce(function(s,c){return s+netArForCompany(c, rawMap);},0);
}
function paidItems(list){return (list||REC).filter(function(r){return r.state==='Paid' || r.paid;});}
function paidTotal(list){return sum(paidItems(list), function(r){return r.amount;});}
function baselineNorm(){
  return cloneRecords(BASELINE).map(function(r){return normalizeRecord(r,false);});
}
function chartCategoryKey(r){
  if(r.kind==='open_po_labor' || r.category==='Labor (open PO)') return 'OpenPO';
  if(r.category==='Labor services') return 'Labor';
  if(r.category==='Parts') return 'Parts';
  if(r.category==='Project') return 'Project';
  return 'Other';
}
function emptyChartAgg(){
  return {processed:0, poReceived:0, paid:0};
}
function aggregateCompanyChart(records, company){
  var agg={Labor:emptyChartAgg(), Parts:emptyChartAgg(), Project:emptyChartAgg(), Other:emptyChartAgg(), total:emptyChartAgg(), openPo:{'8F':0,'8D':0,'8S':0, subtotal:0}};
  (records||[]).forEach(function(r){
    if(r.company!==company) return;
    var amt=Number(r.amount||0);
    var key=chartCategoryKey(r);
    if(key==='OpenPO'){
      if(r.state==='AR' || (!r.paid && r.kind==='open_po_labor')){
        var site=String(r.site||'').trim()||'other';
        agg.openPo[site]=(agg.openPo[site]||0)+amt;
        agg.openPo.subtotal+=amt;
      }
      return;
    }
    if(r.processed){ agg[key].processed+=amt; agg.total.processed+=amt; }
    if(r.po){ agg[key].poReceived+=amt; agg.total.poReceived+=amt; }
    if(r.paid || r.state==='Paid'){ agg[key].paid+=amt; agg.total.paid+=amt; }
  });
  return agg;
}
function liveChartValue(baselineChart, liveAgg, baseAgg, bucket, field){
  var baseVal=baselineChart==null?0:Number(baselineChart||0);
  var live=(liveAgg[bucket]||emptyChartAgg())[field]||0;
  var base=(baseAgg[bucket]||emptyChartAgg())[field]||0;
  return baseVal + (live-base);
}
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
  var ar=arItems(), rawTot=rawArAmount(ar), tot=netArTotal();
  var od=ar.filter(isOverdue), odAmt=sum(od,function(r){return r.amount;});
  var rawMap=rawArByCompany(ar);
  var cos=companiesForNetAr(rawMap).filter(function(c){return netArForCompany(c, rawMap)>0 || (rawMap[c]||0)>0;}).sort(function(a,b){return netArForCompany(b, rawMap)-netArForCompany(a, rawMap);});
  var paid=paidTotal();
  var back=sum(REC.filter(function(r){return r.state==='PO received - not started';}),function(r){return r.amount;});
  var cards=[
   ['Total AR Outstanding (USD)',usd(tot),'含 Chart 調整項（明細未收 '+usd(rawTot)+'）','AR','net-ar'],
   ['Overdue AR (Net '+terms()+')',usd(odAmt),od.length+' 筆已逾期 · '+(rawTot?Math.round(odAmt/rawTot*100):0)+'% · 依明細未收計算','OVERDUE','overdue-ar'],
   ['欠款公司數',String(cos.length),cos.join(' / '),'AR','company-count'],
   ['Total Paid Revenue (USD)',usd(paid),'已收款 (Paid) 合計 · 對齊 Excel Chart','Paid','paid-revenue'],
   ['已收 PO 未開工 Backlog',usd(back),'PO received, 尚未 Processed','PO received - not started','backlog']];
  var colors=['#dc2626','#b45309','#2563eb','#059669','#7c3aed'];
  document.getElementById('kpis').innerHTML=cards.map(function(c,i){
    return '<div class="card" style="border-left-color:'+colors[i]+'" onclick="kpiClick(\''+c[3]+'\')"><h3>'+esc(c[0])+'</h3><span class="kpi-value" data-kpi="'+c[4]+'">'+esc(c[1])+'</span><small class="kpi-hint">'+esc(c[2])+'</small></div>';}).join('');
}
function isMobileLayout(){
  return window.matchMedia('(max-width: 768px)').matches;
}
function recordsAnchor(){
  return document.getElementById(isMobileLayout() ? 'mobileRecords' : 'detailTable') || document.getElementById('recordsSection');
}
function kpiClick(t){
  if(t==='OVERDUE'){document.getElementById('fState').value='AR';document.getElementById('fAging').value='OVERDUE';}
  else {document.getElementById('fState').value=t;document.getElementById('fAging').value='ALL';}
  renderTable();
  var target=recordsAnchor();
  if(target) target.scrollIntoView({behavior:'smooth', block:'start'});
}
function adjustmentNote(company, raw){
  var adj=chartAdj(company);
  if(!adj.credit && !adj.ar_01_01) return '<div class="adj-note">明細未收 '+usd(raw)+'</div>';
  var bits=['明細未收 '+usd(raw)];
  if(adj.credit) bits.push('+ Credit '+usd(adj.credit));
  if(adj.ar_01_01) bits.push('− AR 01/01 '+usd(adj.ar_01_01));
  return '<div class="adj-note">'+bits.join(' ')+'</div>';
}
function renderRank(){
  var ar=arItems(), rawTot=rawArAmount(ar), tot=netArTotal(), m={}, rawMap=rawArByCompany(ar);
  ar.forEach(function(r){var c=m[r.company]=m[r.company]||{company:r.company,raw:0,amt:0,od:0,n:0,oldest:null,maxAge:-1};
    c.raw+=r.amount;c.n++;if(isOverdue(r))c.od+=r.amount;if(r.ageDays!=null&&r.ageDays>c.maxAge){c.maxAge=r.ageDays;c.oldest=r.agingDate;}});
  companiesForNetAr(rawMap).forEach(function(company){
    if(!m[company]) m[company]={company:company,raw:0,amt:0,od:0,n:0,oldest:null,maxAge:-1};
  });
  Object.keys(m).forEach(function(company){m[company].amt=netArForCompany(company, rawMap); m[company].raw=rawMap[company]||0;});
  var list=Object.values(m).sort(function(a,b){return b.amt-a.amt;});
  var tb=document.querySelector('#rankTable tbody');
  tb.innerHTML=list.map(function(c,i){
    var share=tot?c.amt/tot*100:0;
    return '<tr class="'+(curCompany===c.company?'sel':'')+'" data-company="'+esc(c.company)+'" data-net-ar="'+c.amt+'" onclick="pickCompany('+attrJs(c.company)+')"><td>'+(i+1)+'</td><td><b>'+esc(c.company)+'</b>'+adjustmentNote(c.company, c.raw)+'</td><td class="red">'+usd(c.amt)+'</td><td><div class="bar"><i style="width:'+Math.max(0,share)+'%"></i></div><small>'+(tot?share.toFixed(1):0)+'%</small></td><td class="'+(c.od>0?'red':'')+'">'+usd(c.od)+'</td><td>'+c.n+'</td><td>'+esc(c.oldest||'—')+'</td><td>'+(c.maxAge>=0?c.maxAge:'—')+'</td></tr>';}).join('')+
    '<tr style="font-weight:700;background:#f1f5f9"><td></td><td>TOTAL<div class="adj-note">明細未收 '+usd(rawTot)+' + Chart 調整後淨額</div></td><td class="red" data-rank-total="'+tot+'">'+usd(tot)+'</td><td></td><td class="red">'+usd(sum(list,function(c){return c.od;}))+'</td><td>'+ar.length+'</td><td></td><td></td></tr>';
  var mobileRank=document.getElementById('mobileRank');
  if(mobileRank){
    mobileRank.innerHTML=list.map(function(c,i){
      var share=tot?c.amt/tot*100:0;
      return '<article class="m-rank'+(curCompany===c.company?' sel':'')+'" data-company="'+esc(c.company)+'" data-net-ar="'+c.amt+'" onclick="pickCompany('+attrJs(c.company)+')">'+
        '<div class="m-rank-top"><b>'+(i+1)+'. '+esc(c.company)+'</b><span class="m-amt">'+usd(c.amt)+'</span></div>'+
        adjustmentNote(c.company, c.raw)+
        '<div class="bar"><i style="width:'+Math.max(0,share)+'%"></i></div>'+
        '<div class="m-rank-share">'+(tot?share.toFixed(1):0)+'% · Overdue '+usd(c.od)+' · '+c.n+' 筆 · 最大帳齡 '+(c.maxAge>=0?c.maxAge+' 天':'—')+'</div>'+
        '</article>';
    }).join('')+
    '<article class="m-rank" data-rank-total="'+tot+'"><div class="m-rank-top"><b>TOTAL</b><span class="m-amt">'+usd(tot)+'</span></div><div class="adj-note">明細未收 '+usd(rawTot)+' + Chart 調整後淨額 · '+ar.length+' 筆</div></article>';
  }
  var mx=0,bk={};BUCKETS.forEach(function(b){bk[b[0]]=0;});
  ar.forEach(function(r){bk[bucket(r)]+=r.amount;});BUCKETS.forEach(function(b){mx=Math.max(mx,bk[b[0]]);});
  document.getElementById('agingChart').innerHTML=BUCKETS.map(function(b){
    var col=b[0]==='0-30'?'#10b981':b[0]==='31-60'?'#f59e0b':b[0]==='nodate'?'#94a3b8':'#dc2626';
    return '<div class="agrow" onclick="pickAging(\''+b[0]+'\')"><span>'+b[1]+'</span><div class="bar"><i style="width:'+(mx?bk[b[0]]/mx*100:0)+'%;background:'+col+'"></i></div><b>'+usd(bk[b[0]])+'</b></div>';}).join('')+
    '<p class="hint">帳齡圖以明細未收金額計。帳齡自 TI date → Delivered date → Work start/PO date → Quote date（取第一個有效日期）起算，至 '+D.meta.referenceDate+'。</p>';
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
var COLS=[['actions','Action'],['quoteDate','Quote Date'],['company','Company'],['site','Site'],['docNo','PTW Doc No'],['poNo','Customer PO'],['category','Category'],['description','Description'],['amount','Amount (USD)'],['state','Status'],['agingDate','Aging Start'],['ageDays','Age (days)'],['overdue','Overdue (days)'],['remark','Remark / Flags']];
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
function actionButtons(r){
  var paidBtn=r.state==='Paid'
    ? '<button type="button" class="paid-btn" onclick="event.stopPropagation();togglePaid('+attrJs(r.id)+')">Unpaid</button>'
    : '<button type="button" class="paid-btn" onclick="event.stopPropagation();togglePaid('+attrJs(r.id)+')">Paid</button>';
  return '<div class="action-btns">'+
    '<button type="button" class="edit-btn" onclick="event.stopPropagation();editRecord('+attrJs(r.id)+')">編輯</button>'+
    paidBtn+
    '<button type="button" class="del-btn" onclick="event.stopPropagation();deleteRecord('+attrJs(r.id)+')">刪除</button>'+
    '</div>';
}
function mobileActionButtons(r){
  var paidLabel=r.state==='Paid' ? 'Mark Unpaid' : 'Mark Paid';
  var paidBtn='<button type="button" class="paid-btn" onclick="event.stopPropagation();togglePaid('+attrJs(r.id)+')">'+paidLabel+'</button>';
  return '<div class="action-btns">'+
    '<button type="button" class="edit-btn" onclick="event.stopPropagation();editRecord('+attrJs(r.id)+')">Edit 編輯</button>'+
    paidBtn+
    '<button type="button" class="del-btn" onclick="event.stopPropagation();deleteRecord('+attrJs(r.id)+')">Delete 刪除</button>'+
    '</div>';
}
function mobileRecordCard(r){
  var ids=[r.docNo, r.poNo].filter(Boolean).join(' · ') || '—';
  var bits=[];
  if(r.site) bits.push(r.site);
  bits.push(ids);
  if(r.category) bits.push(r.category);
  var age=r.state==='AR' ? (r.ageDays==null ? '無日期' : ('帳齡 '+r.ageDays+' 天')) : '';
  var openTag=r.kind==='open_po_labor'?'<div class="openpo-tag">Open-PO labor · 可編輯</div>':'';
  return '<article class="m-card" data-id="'+esc(r.id)+'">'+
    '<div class="m-card-top"><b>'+esc(r.company)+'</b><span class="m-amt">'+usd(r.amount)+'</span></div>'+
    '<div class="m-card-meta">'+esc(bits.join(' · '))+'</div>'+
    '<div class="m-card-desc">'+esc(r.description||'—')+'</div>'+
    openTag+
    '<div class="m-card-status">'+stateBadge(r)+(age?'<span class="m-age">'+esc(age)+'</span>':'')+'</div>'+
    mobileActionButtons(r)+
    '</article>';
}
function renderMobileRecords(list){
  var box=document.getElementById('mobileRecords');
  if(!box) return;
  if(!list.length){
    box.innerHTML='<div class="m-card" style="text-align:center;color:#64748b">找不到符合條件的紀錄</div>';
    return;
  }
  box.innerHTML=list.map(mobileRecordCard).join('');
}
function renderTable(){
  var list=filtered().slice();
  list.sort(function(a,b){var x=val(a,sortKey),y=val(b,sortKey);if(x==null)x=sortDir>0?'\uffff':-1e9;if(y==null)y=sortDir>0?'\uffff':-1e9;return (x>y?1:x<y?-1:0)*sortDir;});
  document.querySelector('#detailTable thead tr').innerHTML=COLS.map(function(c){return '<th class="'+(c[0]==='actions'?'':'sortable')+'" onclick="sortBy(\''+c[0]+'\')">'+c[1]+(sortKey===c[0]?(sortDir>0?' ▲':' ▼'):'')+'</th>';}).join('');
  var total=sum(list,function(r){return r.amount;});
  document.getElementById('recordCountBadge').textContent='顯示 '+list.length+' / '+REC.length+' 筆 · 合計 '+usd(total);
  var tb=document.querySelector('#detailTable tbody');
  if(!list.length){
    tb.innerHTML='<tr><td colspan="14" style="text-align:center;padding:20px;color:#64748b">找不到符合條件的紀錄</td></tr>';
    renderMobileRecords(list);
    renderRank();
    return;
  }
  tb.innerHTML=list.map(function(r){
    var o=overdueDays(r);
    var openTag=r.kind==='open_po_labor'?'<div class="openpo-tag">Open-PO labor · 可編輯</div>':'';
    return '<tr data-id="'+esc(r.id)+'"><td>'+actionButtons(r)+'</td><td>'+esc(r.quoteDate||'')+'</td><td><b>'+esc(r.company)+'</b></td><td>'+esc(r.site)+'</td><td>'+esc(r.docNo)+'</td><td>'+esc(r.poNo)+'</td><td>'+esc(r.category)+openTag+'</td><td class="desc-cell">'+esc(r.description)+'</td><td><b>'+usd(r.amount)+'</b></td><td>'+stateBadge(r)+'</td><td title="'+esc(r.agingBasis||'')+'">'+esc(r.agingDate||'—')+'</td><td>'+(r.ageDays==null?'—':r.ageDays)+'</td><td class="'+(o>0?'red':'')+'">'+(o==null?'—':o)+'</td><td>'+esc(r.remark||'')+((r.flags&&r.flags.length)?'<div class="flagtxt">⚑ '+esc(r.flags.join('; '))+'</div>':'')+'</td></tr>';}).join('');
  renderMobileRecords(list);
  renderRank();
}
function renderAnnual(){
  var y=document.getElementById('yearFilter').value,m={};
  REC.forEach(function(r){var d=r.quoteDate||r.poStartDate;if(!d||String(d).slice(0,4)!==y)return;var c=m[r.company]=m[r.company]||{p:0,a:0,t:0};c.t+=r.amount;if(r.state==='Paid')c.p+=r.amount;if(r.state==='AR')c.a+=r.amount;});
  var ks=Object.keys(m).sort(function(a,b){return m[b].t-m[a].t;});
  document.getElementById('annual').innerHTML=ks.length?ks.map(function(k){return '<tr><td><b>'+esc(k)+'</b></td><td class="green">'+usd(m[k].p)+'</td><td class="amber">'+usd(m[k].a)+'</td><td><b>'+usd(m[k].t)+'</b></td></tr>';}).join(''):'<tr><td colspan="4">無紀錄</td></tr>';
}
function chartCell(v){return v==null?'—':usd(v);}
function renderCompanyChartTable(title, company, baseline, liveAgg, baseAgg){
  var rows=(baseline.rows||[]).map(function(row){
    if(row.key==='Credit'){
      return '<tr><td>'+esc(row.label)+'</td><td>'+chartCell(row.processed)+'</td><td>'+chartCell(row.poReceived)+'</td><td>'+usd(row.paid)+'</td></tr>';
    }
    return '<tr><td>'+esc(row.label)+'</td><td>'+usd(liveChartValue(row.processed, liveAgg, baseAgg, row.key, 'processed'))+'</td><td>'+usd(liveChartValue(row.poReceived, liveAgg, baseAgg, row.key, 'poReceived'))+'</td><td>'+usd(liveChartValue(row.paid, liveAgg, baseAgg, row.key, 'paid'))+'</td></tr>';
  }).join('');
  var tot=baseline.total||{};
  rows+='<tr class="chart-total"><td>Total</td><td data-chart="'+company+'-processed">'+usd(liveChartValue(tot.processed, liveAgg, baseAgg, 'total', 'processed'))+'</td><td data-chart="'+company+'-po">'+usd(liveChartValue(tot.poReceived, liveAgg, baseAgg, 'total', 'poReceived'))+'</td><td data-chart="'+company+'-paid">'+usd(liveChartValue(tot.paid, liveAgg, baseAgg, 'total', 'paid'))+'</td></tr>';
  return '<div class="chart-block"><h3 class="sub">'+esc(title)+'</h3><div class="tscroll chart-scroll"><table class="chart-table"><thead><tr><th></th><th>Job processed</th><th>PO received</th><th>Paid</th></tr></thead><tbody>'+rows+'</tbody></table></div></div>';
}
function liveOpenPo(){
  var m={'8F':0,'8D':0,'8S':0, subtotal:0};
  arItems().forEach(function(r){
    if(r.kind!=='open_po_labor' && r.category!=='Labor (open PO)') return;
    var site=String(r.site||'').trim();
    var amt=Number(r.amount||0);
    if(m[site]==null) m[site]=0;
    m[site]+=amt; m.subtotal+=amt;
  });
  return m;
}
function renderChartSummary(){
  var box=document.getElementById('chartSummary');
  if(!box) return;
  var chart=chartData();
  var base=baselineNorm();
  var liveT=aggregateCompanyChart(REC, 'TSMC');
  var baseT=aggregateCompanyChart(base, 'TSMC');
  var liveU=aggregateCompanyChart(REC, 'UMC');
  var baseU=aggregateCompanyChart(base, 'UMC');
  var rawMap=rawArByCompany();
  var tsmcRaw=rawMap.TSMC||0, umcRaw=rawMap.UMC||0;
  var otherRaw=Object.keys(rawMap).reduce(function(s,c){return s+((c==='TSMC'||c==='UMC')?0:rawMap[c]);},0);
  var tsmcAdj=chartAdj('TSMC'), umcAdj=chartAdj('UMC');
  var row15={TSMC:-(tsmcRaw+tsmcAdj.credit), UMC:-(umcRaw+umcAdj.credit), other:-otherRaw};
  var row16={TSMC:tsmcAdj.ar_01_01, UMC:umcAdj.ar_01_01, other:0};
  var row17={TSMC:row15.TSMC+row16.TSMC, UMC:row15.UMC+row16.UMC, other:row15.other+row16.other};
  var netTotal=-(row17.TSMC+row17.UMC+row17.other);
  var openPo=liveOpenPo();
  var paidNow=paidTotal();
  var paidT=sum(paidItems().filter(function(r){return r.company==='TSMC';}), function(r){return r.amount;});
  var paidU=sum(paidItems().filter(function(r){return r.company==='UMC';}), function(r){return r.amount;});
  var paidO=paidNow-paidT-paidU;
  var html='<div class="chart-grid">'+
    renderCompanyChartTable('TSMC Summary（Chart rows 3–11）','TSMC', chart.tsmc||{rows:[], total:{}}, liveT, baseT)+
    renderCompanyChartTable('UMC Summary（Chart rows 3–11）','UMC', chart.umc||{rows:[], total:{}}, liveU, baseU)+
    '</div>';
  html+='<div class="chart-block"><h3 class="sub">UMC Open PO Labor（DO sent, customer not yet accepted）</h3><div class="tscroll chart-scroll"><table class="chart-table"><thead><tr><th>Site</th><th>Amount (USD)</th></tr></thead><tbody>'+
    ['8F','8D','8S'].map(function(site){return '<tr><td>'+site+'</td><td data-chart="openpo-'+site+'">'+usd(openPo[site]||0)+'</td></tr>';}).join('')+
    '<tr class="chart-total"><td>Subtotal</td><td data-chart="openpo-subtotal">'+usd(openPo.subtotal||0)+'</td></tr></tbody></table></div></div>';
  html+='<div class="chart-block"><h3 class="sub">Outstanding Payment Reconciliation（Chart rows 14–17）</h3><div class="tscroll chart-scroll"><table class="chart-table" id="chartReconTable"><thead><tr><th></th><th>TSMC</th><th>UMC</th><th>other</th><th>Total</th></tr></thead><tbody>'+
    '<tr><td>Paid − Job processed（TSMC 不含 Credit；UMC 含 Open PO Labor）</td><td data-chart="row15-TSMC">'+usd(row15.TSMC)+'</td><td data-chart="row15-UMC">'+usd(row15.UMC)+'</td><td data-chart="row15-other">'+usd(row15.other)+'</td><td>'+usd(row15.TSMC+row15.UMC+row15.other)+'</td></tr>'+
    '<tr><td>AR 01/01</td><td data-chart="row16-TSMC">'+usd(row16.TSMC)+'</td><td data-chart="row16-UMC">'+usd(row16.UMC)+'</td><td data-chart="row16-other">'+usd(row16.other)+'</td><td>'+usd(row16.TSMC+row16.UMC+row16.other)+'</td></tr>'+
    '<tr class="chart-total"><td>Net AR（負數 = 客戶欠款）</td><td data-chart="row17-TSMC">'+usd(row17.TSMC)+'</td><td data-chart="row17-UMC">'+usd(row17.UMC)+'</td><td data-chart="row17-other">'+usd(row17.other)+'</td><td data-chart="net-ar-total">'+usd(-netTotal)+'</td></tr>'+
    '</tbody></table></div>'+
    '<p class="hint">Headline Net AR = −（Net AR 列合計）= <b>'+usd(netTotal)+'</b>。TSMC Net = 明細未收 '+usd(tsmcRaw)+' + Credit '+usd(tsmcAdj.credit)+' − AR 01/01 '+usd(tsmcAdj.ar_01_01)+'；UMC Net = 明細未收 '+usd(umcRaw)+' − AR 01/01 '+usd(umcAdj.ar_01_01)+'；other = Micron + PSMC。</p></div>';
  html+='<div class="chart-block"><h3 class="sub">Paid Revenue 對照（Excel Chart）</h3><div class="tscroll chart-scroll"><table class="chart-table"><thead><tr><th>TSMC</th><th>UMC</th><th>other</th><th>Total Paid</th></tr></thead><tbody><tr>'+
    '<td data-chart="paid-TSMC">'+usd(paidT)+'</td><td data-chart="paid-UMC">'+usd(paidU)+'</td><td data-chart="paid-other">'+usd(paidO)+'</td><td data-chart="paid-total">'+usd(paidNow)+'</td>'+
    '</tr></tbody></table></div></div>';
  var monthly=chart.monthly||{months:[], TSMC:[], UMC:[], other:[], total:[]};
  var liveDelta=rawArAmount()-rawArAmount(baselineNorm().filter(function(r){return r.state==='AR';}));
  html+='<div class="chart-block"><h3 class="sub">Monthly Outstanding Payment History（Chart rows 22–26，25/11–26/12）</h3>';
  html+='<div id="monthlyChart" class="monthly-chart">'+monthly.months.map(function(label,i){
    var total=monthly.total[i];
    var latest=i===monthly.months.length-1;
    var shown=latest && liveDelta ? (total==null?null:total-liveDelta) : total;
    var mag=Math.abs(shown||0);
    var mx=Math.max.apply(null, monthly.total.map(function(v){return Math.abs(v||0);}).concat([1]));
    return '<div class="month-col" title="'+esc(label)+' '+usdPlain(shown)+'"><div class="month-bar-wrap"><i style="height:'+(mag/mx*100)+'%"></i></div><span>'+esc(label)+'</span></div>';
  }).join('')+'</div>';
  html+='<div class="tscroll chart-scroll"><table class="chart-table monthly-table"><thead><tr><th>Month</th>'+monthly.months.map(function(m){return '<th>'+esc(m)+'</th>';}).join('')+'</tr></thead><tbody>';
  [['TSMC', monthly.TSMC],['UMC', monthly.UMC],['other', monthly.other],['total', monthly.total]].forEach(function(pair){
    html+='<tr'+(pair[0]==='total'?' class="chart-total"':'')+'><td>'+pair[0]+'</td>'+pair[1].map(function(v,i){
      var latest=i===pair[1].length-1;
      var shown=v;
      if(latest && liveDelta && v!=null) shown=v-liveDelta;
      return '<td data-month="'+pair[0]+'-'+monthly.months[i]+'">'+chartCell(shown)+'</td>';
    }).join('')+'</tr>';
  });
  html+='</tbody></table></div>';
  html+='<p class="hint">上表為 Excel Chart 歷史未收餘額（負數表示 outstanding）。基準畫面與 Chart 完全一致；若本機新增／收款造成明細未收變動，最新月份 26/12 會加上同一筆 live 差額，其餘歷史月份維持 Chart 原值。</p></div>';
  box.innerHTML=html;
  var hint=document.getElementById('chartHint');
  if(hint){
    hint.textContent=localEditsActive
      ? '目前顯示 Excel Chart 基準值加上本機明細差額。Reset to Excel Baseline 可回到 Chart 原始數字。'
      : '以下數字取自 Excel Chart 工作表基準值。Add / Edit / Delete / Mark Paid 會即時把明細差額套用到 Total、Paid 與 Net AR。';
  }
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
  var rawTot=rawArAmount();
  var netTot=netArTotal();
  var tsmcAdj=chartAdj('TSMC'), umcAdj=chartAdj('UMC');
  h+='<p class="hint">結構差異：舊網頁僅有 TSMC / UMC 共 '+c.web_records+' 筆（資料存於 Google Apps Script），無 Micron / PSMC、無 Paid 紀錄、無 open-PO labor；最新 Excel 包含 TSMC、UMC、other 三張工作表共 '+c.excel_records+' 筆，並含 Processed / PR / PO / Paid 勾選狀態。</p>';
  h+='<p><b>Chart 淨額橋接：</b> 明細未收 '+usd(rawTot)+' + TSMC Credit '+usd(tsmcAdj.credit)+' − TSMC AR 01/01 '+usd(tsmcAdj.ar_01_01)+' − UMC AR 01/01 '+usd(umcAdj.ar_01_01)+' = <b>'+usd(netTot)+'</b>（Excel Chart Net AR）。'+
    ' 公司淨額：UMC '+usd(netArForCompany('UMC'))+'、TSMC '+usd(netArForCompany('TSMC'))+'、Micron '+usd(netArForCompany('Micron'))+'、PSMC '+usd(netArForCompany('PSMC'))+'。</p>';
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
function renderAll(){renderKpis();renderRank();renderTable();renderChartSummary();renderChanges();updateLocalEditUi();}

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

var foldReady=false;
function syncFoldDefaults(){
  var chartFold=document.getElementById('chartFold');
  if(chartFold && chartFold.dataset.userToggled!=='1') chartFold.open=!isMobileLayout();
}
['chartFold','changesFold'].forEach(function(id){
  var el=document.getElementById(id);
  if(!el) return;
  el.addEventListener('toggle', function(){
    if(foldReady) el.dataset.userToggled='1';
  });
});
syncFoldDefaults();
foldReady=true;
window.addEventListener('resize', syncFoldDefaults);

document.getElementById('metaRef').textContent='截至 '+D.meta.referenceDate;
document.getElementById('noteBar').innerHTML='📌 <b>AR 定義：</b>Headline Total AR Outstanding 對齊 Excel Chart 淨額（Net AR）：明細未收（Processed=TRUE 且 Paid≠TRUE，另加 U OPEN PO 的 open-PO labor）+ TSMC Credit − AR 01/01。基準淨額 <b>$314,439.75</b>。幣別：USD。<b>帳齡/Overdue 參考日 '+D.meta.referenceDate+'</b>；Excel 無 due date，Overdue 依上方 Payment Terms 假設計算。';
loadRecords();
fillFilters(false);
renderAll();
renderAnnual();
