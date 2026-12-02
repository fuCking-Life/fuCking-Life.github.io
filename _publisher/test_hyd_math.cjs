const assert=require('node:assert/strict');
const {fundWindow,sectorStats}=require('../hyd/review-math.js');
const s=Array.from({length:21},(_,i)=>[10000*(i+1),i+1]);
assert.deepEqual(fundWindow(s,20,20),{flow:20,cash:210});
assert.deepEqual(fundWindow(s,20,5),{flow:5,cash:90});
assert.deepEqual(fundWindow(s,20,1),{flow:1,cash:20});
const gap=s.slice();gap[18]=null;assert.deepEqual(fundWindow(gap,20,5),{flow:null,cash:null});
const noPrice=s.slice();noPrice[19]=[200000,null];assert.deepEqual(fundWindow(noPrice,20,1),{flow:1,cash:null});
const stat=sectorStats({sectors:{X:[['a','A'],['b','B']]},series:{a:s,b:gap}},'X',20);
assert.equal(stat.w[20].flowN,1);assert.equal(stat.up,2);assert.equal(stat.priceN,1);console.log('HYD window, valuation and missing-data checks passed');
const {marketStats}=require('../hyd/review-math.js');
{
  const series=Array.from({length:22},(_,i)=>[10000,1.01,i===20?30000:10000,1]);
  const data={series:{x:series,y:series.map((r,i)=>i===1?[10000,1.01,null,1]:i===20?[10000,1.01,90000,null]:r)}};
  const a=marketStats(data,{funds:[{code:'x',ret:1},{code:'y',ret:-1}]},21);
  if(a.multiple!==3 || a.multipleN!==1 || a.amount!==12 || a.premiumN!==1 || Math.abs(a.premium-1)>1e-9 || a.advancing!==1)throw Error('market date, units, coverage or premium mismatch');
}
