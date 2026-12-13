(() => {
  const $=id=>document.getElementById(id), data=JSON.parse($('records').textContent), dates=data.dates;
  const el=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n};
  const fmt=v=>!Number.isFinite(v)?'缺数':(v>0?'+':'')+v.toFixed(2);
  const tone=v=>v>0?'pos':v<0?'neg':'';
  let end=dates.length-1,stats=[],sorted=1,dir=-1,key='flow',chart,market=false,metric='multiple',marketDir=-1;
  for(let i=end;i>=20;i--)$('day').add(new Option(dates[i],i));
  const progress=el('section','');progress.hidden=true;$('archive-title').closest('section').before(progress);
  const exchange=el('section','');exchange.id='exchange';exchange.hidden=true;progress.before(exchange);
  fetch('/hyd/exchange.json',{cache:'no-cache'}).then(r=>r.ok?r.json():null).then(d=>{
    if(!d?.count)return;
    const title=el('div',''),status=el('a','数据状态');status.href='/status/';title.className='tools';
    title.append(el('h2','交易所盘后 · '+d.day),status);
    exchange.append(title,el('p',`沿用 ${d.roster} 名单 · 沪深交易所份额 ${d.count}/${d.total} 只可比 · 单位：亿份`));
    const all=[...d.sectors].sort((a,b)=>(b[1].flow??-Infinity)-(a[1].flow??-Infinity));
    const full=all.filter(r=>r[1].count===r.total);
    for(const [label,rows] of [['净增',full.filter(r=>r[1].flow>0)],['净减',full.filter(r=>r[1].flow<0).reverse()]]){
      const line=el('p','');line.append(el('strong',label+'：'),el('span',rows.slice(0,3).map(r=>r.name+' '+fmt(r[1].flow)).join('、')||'暂无'));exchange.append(line);
    }
    const more=el('details',''),wrap=el('div',''),table=el('table',''),head=el('tr','');wrap.className='scroll';
    more.append(el('summary',`全部 ${all.length} 个板块 · 当日及近 5、20 日净变化`));
    for(const text of ['板块','当日','近 5 日','近 20 日'])head.append(el('th',text));table.append(head);
    for(const item of all){const row=el('tr','');row.append(el('td',item.name));for(const n of [1,5,20])num(row,item[n].flow,'',item[n].count===item.total?'':`${item[n].count}/${item.total} 可比`);table.append(row);}
    wrap.append(table);more.append(wrap);exchange.append(more);exchange.hidden=end!==dates.length-1;
    $('day').addEventListener('change',()=>{exchange.hidden=end!==dates.length-1;});
  }).catch(()=>{});
  let progressDay='';
  function showProgress(){progress.hidden=!(end===dates.length-1 && progressDay>dates[end]);}
  fetch('/hyd/progress.json',{cache:'no-cache'}).then(r=>r.ok?r.json():null).then(p=>{
    if(!p?.count||!Array.isArray(p.sectors))return;
    progressDay=p.day;progress.append(el('h2',p.count===p.total?'行业份额已齐':'行业份额初报'),el('p',`盘前快照 ${p.day} · 约对应 ${p.previous} 盘后 · 已核验 ${p.count}/${p.total} 只 ETF`));
    const groups=p.sectors.filter(s=>s.count===s.total).sort((a,b)=>b.flow-a.flow);
    for(const [label,list] of [['已齐板块净增',groups.filter(s=>s.flow>0)],['已齐板块净减',groups.filter(s=>s.flow<0).reverse()]]){
      const line=el('p','');line.append(el('strong',label+'：'),el('span',list.slice(0,3).map(s=>`${s.name} ${fmt(s.flow)} 亿份`).join('、')||'暂无'));progress.append(line);
    }
    const details=el('details',''),wrap=el('div',''),table=el('table',''),head=el('tr','');wrap.className='scroll';
    details.append(el('summary',`板块明细 · ${p.sectors.length-groups.length} 个板块待补`));
    for(const title of ['板块','净变化（亿份）','核验只数','缺失代码'])head.append(el('th',title));table.append(head);
    for(const s of [...p.sectors].sort((a,b)=>Number(!!b.missing.length)-Number(!!a.missing.length)||a.name.localeCompare(b.name,'zh'))){const tr=el('tr','');for(const text of [s.name,s.flow==null?'暂无':(s.missing.length?'已到小计 ':'')+fmt(s.flow),`${s.count}/${s.total}`,s.missing.join('、')||'无'])tr.append(el('td',text));table.append(tr);}
    wrap.append(table);details.append(wrap);progress.append(details);showProgress();
  }).catch(()=>{});
  function num(row,value,suffix='',note='') {const td=el('td',fmt(value)+(value!=null?suffix:''));td.className=tone(value);if(note)td.append(el('small',note));row.append(td);}
  function button(text,fn){const b=el('button',text);b.onclick=fn;return b;}
  function metricCell(tr,v,unit,n,total,signed=false){const td=el('td',Number.isFinite(v)?(signed?fmt(v):v.toFixed(2))+unit:'缺数');if(signed)td.className=tone(v);if(n!==total)td.append(el('small',`${n}/${total} 可比`));tr.append(td);}
  function view(which){market=which;$('market-head').hidden=!market;$('flow-head').hidden=market;$('unit').closest('label').hidden=market;$('market-view').setAttribute('aria-pressed',market);$('flow-view').setAttribute('aria-pressed',!market);table();}
  function table(){
    const query=$('find').value.trim().toLowerCase(),body=$('rank');body.replaceChildren();
    document.querySelectorAll('[data-sort]').forEach(b=>b.closest('th').setAttribute('aria-sort',+b.dataset.sort===sorted?(dir===1?'ascending':'descending'):'none'));
    document.querySelectorAll('[data-metric]').forEach(b=>b.closest('th').setAttribute('aria-sort',b.dataset.metric===metric?(marketDir===1?'ascending':'descending'):'none'));
    const rows=stats.filter(s=>!query||s.name.includes(query)||s.funds.some(f=>(f.code+f.name).toLowerCase().includes(query))).sort((a,b)=>{
      const x=market?a.market[metric]:a.w[sorted][key],y=market?b.market[metric]:b.w[sorted][key];return x==null?Number(y!=null):y==null?-1:(market?marketDir:dir)*(x-y)||a.name.localeCompare(b.name,'zh');});
    for(const s of rows){const tr=el('tr',''),td=el('td','');td.append(button(s.name,()=>open(s)),el('small',s.funds.length+' 只 ETF'));tr.append(td);
      if(market){const m=s.market,n=s.funds.length;metricCell(tr,m.multiple,'×',m.multipleN,n);metricCell(tr,m.amount,'',m.amountN,n);tr.append(el('td',`${m.advancing} / ${m.priceN}`));metricCell(tr,m.premium,'%',m.premiumN,n,true);num(tr,s.w[1].flow,'',s.w[1].flowN===n?'':s.w[1].flowN+'/'+n);body.append(tr);continue;}
      num(tr,s.ret,'%',s.priceN===s.funds.length?'':s.priceN+'/'+s.funds.length);
      for(const n of [1,5,20]){const count=s.w[n][key+'N'];num(tr,s.w[n][key],'',count===s.funds.length?'':count+'/'+s.funds.length);}
      tr.append(el('td',`${s.up} / ${s.down} / ${s.flat}`));body.append(tr);}
    if(!rows.length){const tr=el('tr',''),td=el('td','没有匹配的板块或 ETF');td.colSpan=6;tr.append(td);body.append(tr);}
  }
  function briefs(){
    const box=$('briefs');box.replaceChildren();const unit=' 亿份';
    function pick(label,condition,rank,describe){const s=stats.filter(condition).sort((a,b)=>rank(b)-rank(a))[0],line=el('div','');line.append(el('span',label));if(s){line.append(button(s.name,()=>open(s)),el('p',describe(s)));}else line.append(el('p','没有覆盖完整且符合条件的板块'));box.append(line);}
    pick('长短期反向',s=>s.w[20].flowN===s.funds.length&&s.w[5].flow*s.w[20].flow<0,s=>Math.abs(s.w[5].flow),s=>`近5日 ${fmt(s.w[5].flow)}，近20日 ${fmt(s.w[20].flow)}${unit}。`);
    pick('价量背离',s=>s.priceN===s.funds.length&&s.w[1].flowN===s.funds.length&&s.ret*s.w[1].flow<0,s=>Math.abs(s.w[1].flow),s=>`同期价格 ${fmt(s.ret)}%，份额 ${fmt(s.w[1].flow)}${unit}。`);
    function top(s){return s.funds.map(f=>f.w[1].flow).sort((a,b)=>b-a).slice(0,2).reduce((a,b)=>a+b,0);}
    pick('增加集中',s=>s.funds.length>=3&&s.w[1].flowN===s.funds.length&&s.w[1].flow>0&&s.up>=2&&s.up<=s.funds.length/2&&top(s)>s.w[1].flow,s=>s.w[1].flow,s=>`净增 ${fmt(s.w[1].flow)}${unit}，前两只合计 ${fmt(top(s))}；${s.up} 只增、${s.down} 只减。`);
  }
  function archive(day){
    const available=Object.keys(data.reports||{}).filter(d=>d<=day).sort().at(-1),r=data.reports?.[available],box=$('archive-ranks'),link=$('archive-link');box.replaceChildren();link.hidden=!r;
    $('archive-summary').textContent=r?`${available===day?'原日报':'最近完整全市场日报'} ${available} ｜ ${r.overview}`:`${day} 暂无归档日报`;
    if(!r){link.removeAttribute('href');return;}link.href=r.path;
    for(const h of r.highlights){const group=el('div',''),a=el('a',`${h.title}（${h.count}）`);a.href=r.path+'#'+h.anchor;group.append(a);
      for(const [name,value] of h.leaders){const line=el('p',name),v=el('strong',`${value} 亿份`);v.className=tone(Number(value));line.append(v);group.append(line);}box.append(group);}
  }
  function refresh(){end=+$('day').value;archive(dates[end]);stats=Object.keys(data.sectors).map(k=>{const s=sectorStats(data,k,end);s.market=marketStats(data,s,end);return s;});$('scope').textContent=`行业与主题样本 ${stats.length} 个板块 · ${Object.keys(data.series).length} 只 ETF ｜ 份额约归属 ${dates[end-1]}，同期行情 ${dates[end-1]}`;briefs();table();}
  function open(s){const dlg=$('detail');$('detail-title').textContent=s.name;$('stamp').textContent=`快照 ${dates[end]} · 同期价格 ${dates[end-1]} · ${s.funds.length} 只 ETF · ${key==='flow'?'亿份':'估算亿元'}`;if(!dlg.open)dlg.showModal();
    const body=$('funds');body.replaceChildren();for(const f of [...s.funds].sort((a,b)=>Math.abs(b.w[1][key]??0)-Math.abs(a.w[1][key]??0))){const tr=el('tr',''),td=el('td',f.name);td.append(el('small',f.code));tr.append(td,el('td',f.p?.toFixed(3)??'缺数'));num(tr,f.ret,'%');for(const n of [1,5,20])num(tr,f.w[n][key]);body.append(tr);}
    const marketBox=$('market-funds');marketBox.replaceChildren();for(const f of [...s.market.funds].sort((a,b)=>(b.amount??-1)-(a.amount??-1))){const tr=el('tr','');tr.append(el('td',f.code+' '+s.funds.find(v=>v.code===f.code).name));metricCell(tr,f.amount,'',1,1);metricCell(tr,f.avg>0&&f.amount!==null?f.amount/f.avg:null,'×',1,1);tr.append(el('td',f.nav?.toFixed(4)??'缺数'));metricCell(tr,f.premium,'%',1,1,true);marketBox.append(tr);}$('market-breakdown').open=market;
    const labels=[],price=[],flow=[];for(let i=Math.max(2,end-19);i<=end;i++){const a=sectorStats(data,s.name,i,[1]);labels.push(dates[i-1]);price.push(a.priceN===a.funds.length?+a.ret.toFixed(2):null);flow.push(a.w[1][key+'N']===a.funds.length?+a.w[1][key].toFixed(3):null);}
    const root=getComputedStyle(dlg),text=root.color,accent=root.getPropertyValue('--accent').trim()||'#35655c';chart=echarts.init($('chart'));const seriesName=key==='flow'?'份额变化（亿份）':'估算申赎（亿元）';
    chart.setOption({animation:false,textStyle:{color:text},tooltip:{trigger:'axis',confine:true},axisPointer:{link:[{xAxisIndex:'all'}]},grid:[{top:30,height:'28%',left:55,right:18},{top:'63%',height:'22%',left:55,right:18}],xAxis:[0,1].map(i=>({gridIndex:i,type:'category',data:labels,axisLabel:{show:!!i,color:text,formatter:v=>v.slice(5)}})),yAxis:[0,1].map((i)=>({gridIndex:i,type:'value',name:i?seriesName:'等权涨跌（%）',nameLocation:'end',nameGap:8,axisLabel:{color:text},splitNumber:3})),series:[{name:'等权涨跌（%）',type:'line',data:price,symbolSize:4,itemStyle:{color:accent}},{name:seriesName,type:'bar',xAxisIndex:1,yAxisIndex:1,data:flow,itemStyle:{color:p=>p.value<0?'#338367':'#bd534b'}}]});}
  $('close').onclick=()=>$('detail').close();$('detail').addEventListener('close',()=>{chart?.dispose();chart=null;});window.addEventListener('resize',()=>chart?.resize());$('find').oninput=table;$('day').onchange=()=>{refresh();showProgress();};$('unit').onchange=()=>{key=$('unit').value;table();};
  $('flow-view').onclick=()=>view(false);$('market-view').onclick=()=>view(true);document.querySelectorAll('[data-metric]').forEach(b=>b.onclick=()=>{marketDir=metric===b.dataset.metric?-marketDir:-1;metric=b.dataset.metric;table();});
  document.querySelectorAll('[data-sort]').forEach(b=>b.onclick=()=>{let n=+b.dataset.sort;dir=n===sorted?-dir:-1;sorted=n;table();});refresh();
  try {const s=stats.find(s=>s.name===decodeURIComponent(location.hash.slice(1)));if(s)open(s);}catch{}
})();
