function fundWindow(series, end, n) {
  if (end < n) return {flow:null,cash:null};
  let total=0, cash=0;
  for(let i=end-n+1;i<=end;i++) {
    const prev=series[i-1], now=series[i];
    if(prev?.[0]==null || now?.[0]==null) return {flow:null,cash:null};
    const delta=(now[0]-prev[0])/10000;
    total+=delta;
    cash=prev[1]==null || cash===null ? null : cash+delta*prev[1];
  }
  return {flow:total,cash};
}
function sectorStats(data,name,end,windows=[1,5,20]) {
  const funds=data.sectors[name].map(([code,name])=>{
    const s=data.series[code],p=s[end-1]?.[1],prev=s[end-2]?.[1];
    return {code,name,p,ret:p>0&&prev>0?(p/prev-1)*100:null,w:Object.fromEntries(windows.map(n=>[n,fundWindow(s,end,n)]))};
  });
  const w={};for(const n of windows){w[n]={};for(const k of ['flow','cash']){
    const a=funds.map(f=>f.w[n][k]).filter(Number.isFinite);w[n][k]=a.length?a.reduce((s,v)=>s+v,0):null;w[n][k+'N']=a.length;
  }}
  const prices=funds.map(f=>f.ret).filter(Number.isFinite),changes=funds.map(f=>f.w[1].flow).filter(Number.isFinite);
  return {name,funds,w,ret:prices.length?prices.reduce((s,v)=>s+v,0)/prices.length:null,priceN:prices.length,up:changes.filter(v=>v>0).length,down:changes.filter(v=>v<0).length,flat:changes.filter(v=>v===0).length};
}
function marketStats(data,sector,end) {
  const day=end-1, funds=sector.funds.map(f=>{
    const rows=data.series[f.code],r=rows[day]||[],amount=r[2]>0?r[2]/10000:null,nav=r[3]??null;
    const prior=rows.slice(Math.max(0,day-20),day).map(v=>v?.[2]);
    const avg=prior.length===20&&prior.every(v=>v>0)?prior.reduce((a,b)=>a+b,0)/200000:null;
    return {code:f.code,amount,avg,nav,premium:r[1]>0&&nav>0?(r[1]/nav-1)*100:null};
  });
  const known=funds.filter(f=>f.amount!==null), matched=known.filter(f=>f.avg!==null);
  const premiums=funds.map(f=>f.premium).filter(Number.isFinite).sort((a,b)=>a-b),mid=Math.floor(premiums.length/2);
  const pct=sector.funds.filter(f=>Number.isFinite(f.ret));
  return {funds,amount:known.length?known.reduce((a,f)=>a+f.amount,0):null,amountN:known.length,
    multiple:matched.length?matched.reduce((a,f)=>a+f.amount,0)/matched.reduce((a,f)=>a+f.avg,0):null,multipleN:matched.length,
    premium:premiums.length?(premiums[mid]+premiums[Math.floor((premiums.length-1)/2)])/2:null,premiumN:premiums.length,
    advancing:pct.filter(f=>f.ret>0).length,priceN:pct.length};
}
if (typeof module!=='undefined') module.exports={fundWindow,sectorStats,marketStats};
