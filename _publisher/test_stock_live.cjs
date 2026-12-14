const assert = require('node:assert/strict');
const test = require('node:test');
const {now,readPool,measure,matchesWatch,movement} = require('../stock-review/live.js');

test('Shanghai sessions, lunch, closing auction and weekend',()=>{
  const at=time=>now(Date.parse(`2026-12-14T${time}:00+08:00`));
  assert.equal(at('09:29').session,false);
  assert.equal(at('09:30').open,true);
  assert.equal(at('11:30').open,false);
  assert.equal(at('11:30').session,true);
  assert.equal(at('13:00').open,true);
  assert.equal(at('14:57').open,false);
  assert.equal(at('15:00').session,false);
  assert.equal(now(Date.parse('2026-12-13T14:00:00+08:00')).session,false);
});

const a={c:'000001',n:'A',lbc:2,zdp:10}, b={c:'000002',n:'B',lbc:1,zdp:10};
const prior=[{...a,ylbc:1},{...b,ylbc:1,zdp:-3}];
test('reject stale dates, duplicates, truncated pools and invalid levels',()=>{
  const pool=(rows,tc=rows.length,date='20261214')=>readPool({rc:0,data:{qdate:20261214,pool:rows,tc}},date,'up');
  assert.deepEqual(pool([a]),[a]);
  assert.throws(()=>pool([a],1,'20261215'));
  assert.throws(()=>pool([a,a]));
  assert.throws(()=>pool([a],2));
  assert.throws(()=>pool([{...a,lbc:null}]));
});
test('promotions require the same ticker and next tier; conflicts are not zero',()=>{
  const f=measure([a],[b],[],prior);
  assert.equal(f.brokenRate,50);
  assert.equal(f.med,3.5);
  assert.equal(f.levels[0].rate,50);
  assert.equal(measure([a,b],[],[],prior).levels[0].pass,1);
  assert.equal(measure([a],[a],[],prior).brokenRate,null);
  assert.equal(measure([a],null,null,null).med,null);
  assert.equal(measure([],[],[],[]).brokenRate,null);
});
test('only compare a pre-open lock against a matching prior cohort',()=>{
  const old=new Map(prior.map(x=>[x.c,x.ylbc]));
  const check=(created,rows=prior)=>matchesWatch({day:'2026-12-14',prior:rows},'2026-12-11',old,{day:'2026-12-11',created});
  assert.ok(check('2026-12-14T09:14:00+08:00'));
  assert.ok(!check('2026-12-14T09:15:00+08:00'));
  assert.ok(!check('2026-12-11T15:59:00+08:00'));
  assert.ok(!check('2026-12-14T09:14:00+08:00',[prior[0],{...prior[1],ylbc:2}]));
});
test('window differences require two complete snapshots, not interpolated history',()=>{
  const start={at:1000,u:{a:'A'},b:{b:'B'}},end={at:301000,u:{b:'B'},b:{a:'A'}};
  assert.deepEqual(movement([start,end],end,5),{added:['b'],failed:['a'],lost:['a']});
  assert.equal(movement([start,end],end,15),null);
  assert.equal(movement([start],{...end,b:null},5),null);
  assert.equal(movement([],undefined,5),null);
});
