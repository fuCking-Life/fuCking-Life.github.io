// The dated close report is never mutated by intraday observations.
(() => {
  'use strict';
  const now = (stamp=Date.now()) => {
    const date = new Date(stamp+8*3600000), iso=date.toISOString();
    const minute=date.getUTCHours()*60+date.getUTCMinutes();
    const day=iso.slice(0,10), tradingDay=![0,6].includes(date.getUTCDay());
    const phase=!tradingDay?'周末':minute<570?'开盘前':minute<690?'上午盘':minute<780?'午间休市':minute<897?'下午盘':minute<900?'收盘竞价':'已收盘';
    return {day,date:day.replaceAll('-',''),time:iso.slice(11,19),minute,phase,
      open:phase==='上午盘'||phase==='下午盘',session:tradingDay&&minute>=570&&minute<900};
  };
  const ratio=(n,d)=>d>0 && Number.isFinite(n)?n*100/d:null;
  const median=values=>{
    if(!values.length)return null;
    const a=values.slice().sort((x,y)=>x-y),i=a.length>>1;
    return a.length%2?a[i]:(a[i-1]+a[i])/2;
  };
  function readPool(response,date,kind){
    const data=response?.data, pool=data?.pool;
    if(response?.rc!==0||String(data?.qdate)!==date||!Array.isArray(pool)||data.tc!==pool.length||
      new Set(pool.map(x=>x.c)).size!==pool.length||pool.some(x=>!/^\d{6}$/.test(x.c)||!x.n||!Number.isFinite(x.zdp)))throw Error('池子日期或覆盖异常');
    const board=kind==='up'?'lbc':kind==='prior'?'ylbc':null;
    if(board&&pool.some(x=>!Number.isInteger(x[board])||x[board]<1))throw Error('缺连板数');
    return pool;
  }
  function measure(up,broken,down,prior){
    const current=new Map(up.map(x=>[x.c,x]));
    if(broken?.some(x=>current.has(x.c)))broken=null;
    const levels=[];
    for(const n of [...new Set((prior||[]).map(x=>x.ylbc))].sort((a,b)=>a-b)){
      const sample=prior.filter(x=>x.ylbc===n), pass=sample.filter(x=>current.get(x.c)?.lbc===n+1).length;
      levels.push({n,total:sample.length,pass,rate:ratio(pass,sample.length),med:median(sample.map(x=>x.zdp))});
    }
    return {up,broken,down,prior,current,levels,first:up.filter(x=>x.lbc===1).length,
      height:up.length?Math.max(...up.map(x=>x.lbc)):null,
      brokenRate:broken?ratio(broken.length,up.length+broken.length):null,
      med:prior?median(prior.map(x=>x.zdp)):null};
  }
  function matchesWatch(frame,reportDay,old,watch){
    const sample=frame.prior;
    return !!(sample?.length&&reportDay<frame.day&&watch.day===reportDay&&watch.created&&
      Date.parse(watch.created)>=Date.parse(reportDay+'T16:00:00+08:00')&&
      Date.parse(watch.created)<Date.parse(frame.day+'T09:15:00+08:00')&&sample.length===old.size&&
      sample.every(x=>old.get(x.c)===x.ylbc));
  }
  function movement(history,latest,minutes){
    if(!latest)return null;
    const t=latest.at-minutes*60000;
    const before=history.findLast(v=>v.at<=t+15000&&v.at>=t-45000);
    if(!before||!before.b||!latest.b)return null;
    const diff=(a,b)=>Object.keys(a).filter(code=>!(code in b));
    return {added:diff(latest.u,before.u),failed:diff(latest.b,before.b),lost:diff(before.u,latest.u)};
  }
  if(typeof module!=='undefined'&&module.exports){module.exports={now,readPool,measure,matchesWatch,movement};return;}

  const main=document.querySelector('main'), header=main.querySelector('header'),dateLabel=header.querySelector('time');
  const close=document.createElement('div'),live=document.createElement('section'),modes=document.createElement('div');
  while(header.nextSibling)close.append(header.nextSibling);
  modes.id='modes';live.id='live';close.id='close-report';
  modes.innerHTML=`<button data-mode="live">盘中监控</button><button data-mode="close">盘后复盘 · ${esc(s.day.slice(5))}</button>`;
  live.innerHTML=`<div class="livebar"><h1>盘中情绪</h1><small id="asof" role="status"></small><button id="refresh" title="刷新盘中数据" aria-label="刷新盘中数据"><svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9 9 0 0 1 6.74 3.03L21 9m0-6v6h-6m6 3a9 9 0 0 1-9 9 9 9 0 0 1-6.74-3.03L3 15m6 0H3v6"/></svg></button></div>
    <p id="warning" class="notice" hidden></p><div id="live-data" hidden>
    <div id="metrics"></div><div id="ladder" class="strip"></div>
    <div class="tabs" id="panes"></div><div id="filters" class="strip"></div><div id="reading"></div>
    <div id="graph" hidden></div><div id="grid" class="scroll"></div></div>
    <footer><span>东方财富 · 腾讯 · 同花顺</span><span>盘中快照，非收盘结论</span></footer>
    <details><summary>盘中统计口径</summary><p>首板晋级为昨日首板中此刻封住二板的比例。炸板率按未回封家数除以已封与未回封合计。昨日表现取昨日涨停股当下涨幅中位数。封单是挂单金额，不是资金净流入。</p><p>曲线只记录本浏览器当日实采快照。异动按两个时点名单的差集计算，不累计两次采样间的开板与回封。行业取自东财，题材取自同花顺涨停原因，二者分列。观察条件沿用上期锁定名单，最终结果以盘后对账为准。</p></details>`;
  const style=document.createElement('style');style.textContent=`
    #modes,.livebar,#metrics{display:flex;align-items:center}#modes{gap:24px;border-bottom:1px solid #dcdad4}
    #modes button{padding:12px 0 9px;border-bottom:3px solid transparent;color:#626269;font-size:16px}
    #modes [aria-pressed=true]{border-color:#b4532a;font-weight:700;color:#191a1d}
    .livebar{gap:10px;margin:15px 0;flex-wrap:wrap}.livebar h1{margin:0;font-size:24px;margin-right:auto}
    #refresh{display:grid;place-items:center;width:32px;height:32px;color:#96401c}
    #metrics{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px;border-block:1px solid #dededb;padding:14px 0}
    #metrics b{font-size:23px;display:block}#metrics small{display:block}#ladder{margin:14px 0 22px}
    #live .strip button{padding:3px 0}#live .strip button[aria-pressed=true]{color:#944018}#live .tabs{margin-bottom:8px}
    #live td:last-child{min-width:95px}#live .name{font-weight:600}#live .name small{font-weight:400}
    #reading{font-size:13px;color:#63636a;margin:10px 0}#graph{height:280px}#live .sticky{white-space:normal;min-width:95px;max-width:160px}
    #live .tag{display:inline-block;margin-right:8px}#live .scroll{max-height:64vh}#grid th{position:sticky;top:0;background:#f3f2ee;z-index:1}#grid th:first-child{z-index:2}
    @media(max-width:740px){#metrics{grid-template-columns:repeat(3,1fr);gap:14px 6px}#metrics b{font-size:19px}#metrics small{font-size:12px}.livebar h1{font-size:19px}.livebar{gap:4px}.livebar small{font-size:12px}#modes button{font-size:15px}#live .tabs button{font-size:14px}#live table{font-size:13px}#live td,#live th{padding:8px 5px}#live .name{min-width:82px}#ladder{margin:9px 0 15px}}
  `;
  document.head.append(style);main.append(modes,close,live);
  const el=id=>document.getElementById(id),watch=sh.verification.watch;
  const old=new Map(rows.filter(r=>r.boards).map(r=>[r.code,r.boards]));
  const panes=['涨停梯队','炸板与跌停','昨日涨停','板块异动','观察兑现','情绪曲线'];
  let frame=null,history=[],pane=0,filter='all',period=5,chart,loading=false,day='',lastAttempt=0,manual=false,auto=false;
  let tags=null,tagTime=0,quotes=new Map(),quoteTime=0;
  const safe=async fn=>{try{return await fn()}catch{return null}};
  async function request(url,text=false){
    const r=await fetch(url,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(7000)});
    if(!r.ok)throw Error('行情不可用');return text?r.text():r.json();
  }
  async function pool(kind,date){
    const [endpoint,sort]={up:['getTopicZTPool','fbt:asc'],broken:['getTopicZBPool','fbt:asc'],down:['getTopicDTPool','fund:asc'],prior:['getYesterdayZTPool','zs:desc']}[kind];
    // Public web client identifier from quote.eastmoney.com/ztb/newstatic/build/detail.js.
    const q=new URLSearchParams({ut:'7eea3edcaed734bea9cbfc24409ed989',dpt:'wz.ztzt',Pageindex:0,pagesize:10000,sort,date});
    return readPool(await request('https://push2ex.eastmoney.com/'+endpoint+'?'+q),date,kind);
  }
  async function getQuotes(t){
    const ids=watch.checks.filter(c=>c.kind==='org').map(c=>c.target);
    if(!ids.length)return new Map();
    const body=await request('https://qt.gtimg.cn/q='+ids.map(id=>(id.startsWith('6')?'sh':id.startsWith('9')?'bj':'sz')+id).join(','),true);
    const result=new Map();
    for(const line of body.split(';')){
      const a=line.split('~'),stamp=a[30];
      if(!ids.includes(a[2])||!stamp?.startsWith(t.date)||!a[32]||!Number.isFinite(+a[32]))continue;
      const minute=Number(stamp.slice(8,10))*60+Number(stamp.slice(10,12));
      const cutoff=t.phase==='午间休市'?690:Math.min(t.minute,900);
      if(minute>=cutoff-3&&minute<=cutoff+1)result.set(a[2],+a[32]);
    }
    return result;
  }
  async function getTags(t){
    const q=new URLSearchParams({page:1,limit:200,field:'199112,10,9001,330323,330324,330325,9002,330329,133971,133970,1968584,3475914,9003,9004',filter:'HS,GEM2STAR',order_field:'330324',order_type:0,date:t.date});
    const j=await request('https://data.10jqka.com.cn/dataapi/limit_up/limit_up_pool?'+q),items=j.data.info;
    if(j.status_code!==0||items.length!==j.data.page.total)return null;
    const map=new Map();
    for(const x of items){
      if(now(Number(x.first_limit_up_time)*1000).day!==t.day||!x.reason_type||['-','暂无'].includes(x.reason_type))continue;
      const labels=x.reason_type.split(/[+,，]/).map(s=>s.trim()).filter(Boolean).slice(0,4);
      map.set(x.code,[...new Set(labels)]);
    }
    return map;
  }
  const cacheKey='stock-review:session:1';
  const industry=x=>x.hybk||'未分类';
  const names=list=>Object.fromEntries(list.map(x=>[x.c,industry(x)]));
  function loadHistory(f){
    try{
      const saved=JSON.parse(localStorage.getItem(cacheKey));
      if(saved?.day===f.day&&Array.isArray(saved.points))history=saved.points.filter(x=>x?.u&&Number.isFinite(x.at)&&x.at<=f.at&&
        x.at>f.at-86400000&&now(x.at).day===f.day&&Number.isInteger(x.n)&&
        ['failed','promotion','med','rate'].every(k=>x[k]===null||Number.isFinite(x[k])));
    }catch{/* Storage may be disabled in private browsing. */}
  }
  function remember(f){
    const point={at:f.at,u:names(f.up),b:f.broken?names(f.broken):null,n:f.up.length,failed:f.broken?.length??null,
      rate:f.brokenRate,med:f.med,height:f.height,promotion:f.levels.find(x=>x.n===1)?.rate??null};
    history=history.filter(x=>x.at<f.at-15000).slice(-499).concat(point);
    try{localStorage.setItem(cacheKey,JSON.stringify({day:f.day,points:history}));}catch{/* Keep this tab's samples. */}
  }
  const button=(key,id,label,on)=>`<button data-${key}="${esc(id)}" aria-pressed="${on}">${esc(label)}</button>`;
  const ticker=x=>`<div class="name">${esc(x.n)}<small>${esc(x.c)}</small></div>`;
  const hm=v=>v?clock(String(v).padStart(6,'0')):'–';
  const money=v=>Number.isFinite(v)?num(v/1e8):'–';
  const sector=x=>esc(industry(x))+(tags?.has(x.c)?`<small>${esc(tags.get(x.c).join(' · '))}</small>`:'');
  function grid(head,list,empty='暂无符合条件的股票'){
    el('grid').innerHTML=list.length?`<table><thead><tr>${head.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${list.map(row=>`<tr>${row.map(v=>`<td>${v??'–'}</td>`).join('')}</tr>`).join('')}</tbody></table>`:`<p>${esc(empty)}</p>`;
  }
  function filters(items){el('filters').innerHTML=items.map(([k,v])=>button('filter',k,v,filter===k)).join('')}
  function showBoards(f){
    filters([['all','全部'],['first','首板'],['again','连板'],['sealed','未开板'],['back','回封']]);
    const list=f.up.filter(x=>filter==='all'||({first:x.lbc===1,again:x.lbc>1,sealed:x.zbc===0,back:x.zbc>0})[filter]);
    list.sort((a,b)=>b.lbc-a.lbc||b.fund-a.fund);
    el('reading').textContent=`当前封板 ${list.length} 只 · 按连板高度、封单金额排序`;
    grid(['股票','连板','涨幅','封单 / 亿','首封','末封','开板次数','成交 / 亿',tags?'行业及题材':'行业'],
      list.map(x=>[ticker(x),x.lbc,signed(x.zdp,'%'),money(x.fund),hm(x.fbt),hm(x.lbt),esc(x.zbc??'–'),money(x.amount),sector(x)]));
  }
  function showBroken(f){
    filters([['all',`炸板 ${f.broken?.length??'–'}`],['down',`跌停 ${f.down?.length??'–'}`]]);
    const isDown=filter==='down',list=isDown?f.down:f.broken;
    grid(['股票','涨跌幅',isDown?'末封':'首封','开板次数',isDown?'封单 / 亿':'换手率','成交 / 亿','行业'],
      (list||[]).slice().sort((a,b)=>a.zdp-b.zdp).map(x=>[ticker(x),signed(x.zdp,'%'),hm(isDown?x.lbt:x.fbt),esc((isDown?x.oc:x.zbc)??'–'),isDown?money(x.fund):num(x.hs,'%'),money(x.amount),esc(industry(x))]),list?'当前无记录':'本轮数据缺失或与涨停池冲突，待核');
  }
  function showPrior(f){
    filters([['all','全部'],...f.levels.map(x=>[String(x.n),`昨日 ${x.n} 板`])]);
    const list=(f.prior||[]).filter(x=>filter==='all'||String(x.ylbc)===filter).sort((a,b)=>b.zdp-a.zdp);
    const passed=list.filter(x=>f.current.get(x.c)?.lbc===x.ylbc+1).length;
    el('reading').innerHTML=list.length?`晋级 ${passed} / ${list.length} · 晋级率 ${num(ratio(passed,list.length),'%')} · 涨跌幅中位数 ${signed(median(list.map(x=>x.zdp)),'%')}`:'';
    grid(['股票','今日涨跌','昨日连板','当前状态','成交 / 亿','行业'],list.map(x=>{
      const board=f.current.get(x.c)?.lbc;
      return [ticker(x),signed(x.zdp,'%'),x.ylbc,board?`${board} 板`:f.broken?.some(v=>v.c===x.c)?'炸板':'未封板',money(x.amount),esc(industry(x))];
    }),f.prior?'暂无样本':'昨日涨停池待核');
  }
  function showSectors(f){
    el('filters').innerHTML=[5,15,30].map(n=>button('period',n,`近 ${n} 分钟`,period===n)).join('');
    const diff=movement(history,{at:f.at,u:names(f.up),b:f.broken?names(f.broken):null},period), groups=new Map();
    const group=name=>{
      if(!groups.has(name))groups.set(name,{name,up:[],broken:0,added:0,failed:0});
      return groups.get(name);
    };
    for(const x of f.up){const g=group(industry(x));g.up.push(x);if(diff?.added.includes(x.c))g.added++}
    for(const x of f.broken||[]){const g=group(industry(x));g.broken++;if(diff?.failed.includes(x.c))g.failed++}
    el('reading').textContent=diff?`与 ${period} 分钟前相比 · 新封或回封 ${diff.added.length} 只 · 新增未回封 ${diff.failed.length} 只 · 退出涨停池 ${diff.lost.length} 只`:`当前按行业汇总 · 缺少 ${period} 分钟对照样本，增量暂缺`;
    const list=[...groups.values()].sort((a,b)=>b.added-a.added||b.up.length-a.up.length||b.broken-a.broken);
    grid(['行业','涨停','新封或回封','炸板','新增炸板','高度','最高板个股'],list.map(g=>{
      const h=Math.max(0,...g.up.map(x=>x.lbc));
      return [esc(g.name),g.up.length,diff?g.added:null,f.broken?g.broken:null,diff?g.failed:null,h||'–',esc(g.up.filter(x=>x.lbc===h).map(x=>x.n).join('、'))||'–'];
    }));
  }
  function showWatch(f){
    const ok=matchesWatch(f,s.day,old,watch),complete=tags&&f.up.every(x=>tags.has(x.c));
    el('reading').textContent=ok?`${s.day} 锁定 · 盘中暂判，收盘后对账${complete?'':' · 题材覆盖不足，待核'}`:'上一期名单与昨日涨停池或锁定时间不匹配，暂不判定';
    grid(['观察对象','验证条件','当前表现','暂判'],watch.checks.map(c=>{
      let pass=null,value='–';
      if(ok&&c.kind==='board'){
        const n=f.current.get(c.target)?.lbc;
        value=n?`${n} 板`:'未封板';pass=n===c.threshold;
      }else if(ok&&c.kind==='theme'&&complete){
        const n=f.up.filter(x=>tags.get(x.c).includes(c.target)).length;
        value=n+' 只';pass=n>=c.threshold;
      }else if(ok&&c.kind==='org'&&quotes.has(c.target)){
        const pct=quotes.get(c.target);value=signed(pct,'%');pass=pct*c.threshold>0;
      }
      return [`<div class="sticky">${esc(c.label)}</div>`,esc(c.condition),value,pass==null?'待核':pass?'<b class="up">暂达标</b>':'未达标'];
    }),'暂无事前观察名单');
  }
  let chartLoader;
  function showCurve(){
    const graph=el('graph');
    if(!history.length){
      el('grid').textContent='本浏览器今日暂无盘中采样。';return;
    }
    el('reading').textContent=`本机今日实采 ${history.length} 次 · ${now(history[0].at).time} 起 · 最近 20 次明细`;
    grid(['采样时间','涨停','炸板','炸板率','首板晋级','昨涨停中位数'],history.slice(-20).reverse().map(x=>
      [now(x.at).time,x.n,x.failed,num(x.rate,'%'),num(x.promotion,'%'),signed(x.med,'%')]));
    if(!window.echarts){
      if(chartLoader)return;
      chartLoader=document.createElement('script');chartLoader.src='/gjd/echarts.min.js';
      chartLoader.onload=()=>{if(!live.hidden&&pane===5)showCurve()};
      chartLoader.onerror=()=>{el('reading').textContent+=' · 图表未加载';chartLoader=null};
      document.head.append(chartLoader);return;
    }
    graph.hidden=false;
    if(!chart)chart=window.echarts.init(graph);
    chart.resize();
    const points=[];
    for(const x of history){
      if(x.at-points.at(-1)?.at>90000)points.push({});
      points.push(x);
    }
    chart.setOption({animation:false,color:['#bf372e','#137652','#36578d'],legend:{top:2},
      tooltip:{trigger:'axis',confine:true},grid:{left:38,right:48,bottom:28,top:48},
      xAxis:{type:'category',data:points.map(x=>x.at?now(x.at).time:'断档')},
      yAxis:[{type:'value',min:0,minInterval:1},{type:'value',min:0,max:100,axisLabel:{formatter:'{value}%'},splitLine:{show:false}}],
      series:[['涨停','n'],['炸板','failed'],['首板晋级率','promotion']].map(([name,key],i)=>({name,type:'line',
        yAxisIndex:i===2?1:0,showSymbol:history.length<30,data:points.map(x=>x[key]==null?null:+x[key].toFixed(2)),
        tooltip:{valueFormatter:v=>v==null?'–':v+(i===2?'%':' 只')}}))});
  }
  function renderLive(){
    if(!frame||live.hidden)return;
    const f=frame,first=f.levels.find(x=>x.n===1);
    const stats=[['涨停',f.up.length,`首板 ${f.first}`],['炸板',f.broken?.length??'–',`炸板率 ${num(f.brokenRate,'%')}`],
      ['跌停',f.down?.length??'–',`回封 ${f.up.filter(x=>x.zbc>0).length}`],['最高板',f.height??'–',`连板 ${f.up.length-f.first}`],
      ['首板晋级',num(first?.rate,'%'),first?`${first.pass} / ${first.total}`:'无样本'],['昨涨停中位数',signed(f.med,'%'),`样本 ${f.prior?.length??'–'}`]];
    el('metrics').innerHTML=stats.map(([k,v,n])=>`<div><small>${k}</small><b>${v}</b><small>${n}</small></div>`).join('');
    el('ladder').innerHTML=f.levels.map(x=>button('tier',x.n,`${x.n} 进 ${x.n+1}　${x.pass}/${x.total}`,pane===2&&filter===String(x.n))).join('');
    el('panes').innerHTML=panes.map((v,i)=>button('pane',i,v,pane===i)).join('');
    el('live-data').hidden=false;el('graph').hidden=true;el('filters').replaceChildren();el('reading').replaceChildren();
    [showBoards,showBroken,showPrior,showSectors,showWatch,showCurve][pane](f);
  }
  function warning(text){el('warning').textContent=text;el('warning').hidden=!text}
  function status(t){
    const paused=!t.open, idle=t.phase==='开盘前'||t.phase==='周末';
    el('refresh').disabled=loading||idle;
    if(live.hidden)return;
    dateLabel.textContent=t.day+' · '+t.phase;
    el('asof').textContent=(frame?`采样 ${frame.time} · `:'')+(loading?'正在更新':paused?'暂停自动更新':'30 秒刷新');
    if(idle)warning('尚无当日交易快照，可查看盘后复盘。');
  }
  async function refresh(t){
    if(live.hidden||loading||document.hidden||t.phase==='周末'||t.phase==='开盘前')return;
    loading=true;lastAttempt=Date.now();status(t);
    try{
      const [up,broken,down,prior]=await Promise.all(['up','broken','down','prior'].map(k=>safe(()=>pool(k,t.date))));
      const end=now();
      if(t.day!==end.day)return;
      if(!up||(!up.length&&!prior?.length&&!down?.length&&!broken?.length)){
        warning(frame?'刷新失败，保留上次采样。':'未取得当日有效行情，可能是休市或数据源暂不可用。可切换盘后复盘。');return;
      }
      frame={...measure(up,broken,down,prior),day:t.day,time:end.time,at:Date.now()};
      const missing=[!frame.broken&&'炸板',!down&&'跌停',!prior?.length&&'昨日涨停'].filter(Boolean);
      warning(missing.length?`${missing.join('、')}数据暂缺或不同步，相关指标待核。`:'');
      loadHistory(frame);
      if(t.open&&end.open)remember(frame);
      if(Date.now()-quoteTime>90000)quotes.clear();
      if(Date.now()-tagTime>90000)tags=null;
      renderLive();
      if(matchesWatch(frame,s.day,old,watch)&&Date.now()-quoteTime>=60000){
        quoteTime=Date.now();
        safe(()=>getQuotes(end)).then(result=>{if(day===t.day){quotes=result||new Map();if(pane===4)renderLive()}});
      }
      if(!tagTime||(tags&&Date.now()-tagTime>=60000)){
        tagTime=Date.now();
        safe(()=>getTags(end)).then(result=>{if(day===t.day){tags=result;if(result&&(pane===0||pane===4))renderLive()}});
      }
    }catch{warning('本轮行情解析失败，稍后重试或查看盘后复盘。')}
    finally{loading=false;status(now())}
  }
  function setMode(active,t){
    live.hidden=!active;close.hidden=active;
    for(const b of modes.children)b.setAttribute('aria-pressed',String((b.dataset.mode==='live')===active));
    if(!active){dateLabel.textContent=s.day+' · A 股收盘';return}
    status(t);renderLive();
    if(!frame||Date.now()-lastAttempt>=30000)refresh(t);
  }
  modes.onclick=e=>{
    e.stopPropagation();const b=e.target.closest('button');if(!b)return;
    const active=b.dataset.mode==='live';manual=active!==auto;setMode(active,now());
  };
  live.onclick=e=>{
    e.stopPropagation();const b=e.target.closest('button');if(!b)return;
    if(b.id==='refresh')return refresh(now());
    const a=b.dataset;
    if(a.pane){pane=+a.pane;filter='all'}
    if(a.filter)filter=a.filter;
    if(a.period)period=+a.period;
    if(a.tier){pane=2;filter=a.tier}
    el('grid').scrollTo(0,0);renderLive();
  };
  function tick(){
    if(document.hidden)return;
    const t=now();
    if(day!==t.day){
      day=t.day;manual=false;auto=t.session;frame=null;history=[];quotes.clear();tags=null;tagTime=quoteTime=lastAttempt=0;
      el('live-data').hidden=true;warning('');setMode(auto,t);
    }else if(auto!==t.session){auto=t.session;if(!manual)setMode(auto,t);manual=false}
    status(t);
    if(t.open&&Date.now()-lastAttempt>=30000)refresh(t);
  }
  document.addEventListener('visibilitychange',tick);
  window.addEventListener('resize',()=>{if(!live.hidden&&pane===5)chart?.resize()});
  tick();setInterval(tick,2000);
})();
