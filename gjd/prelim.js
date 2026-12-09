(() => {
  const box = document.querySelector('[data-gjd-prelim]');
  if (!box) return;
  const home = box.dataset.gjdPrelim;
  const complete = home || JSON.parse(document.getElementById('data-json').textContent).updated;
  const add = (tag, text, parent = box) => {
    const el = document.createElement(tag); el.textContent = text; parent.append(el); return el;
  };
  const signed = n => n == null ? '待补' : `${n > 0 ? '+' : ''}${n.toFixed(2)}`;
  fetch('/gjd/close-prelim.json', {cache:'no-cache'}).then(r => r.ok ? r.json() : null).then(d => {
    if (!d || d.day <= complete || !d.rows.length) return;
    const ok = d.rows.filter(x => x.flow != null), total = d.rows.length;
    add('h2', `${d.day} 盘后初报`);
    add('p', `份额可比 ${ok.length}/${total} 只，已核实部分估算净申赎 ${signed(ok.length ? ok.reduce((v,x)=>v+x.flow,0) : null)} 亿元。完整复盘截至 ${complete}。`);
    if (home) { add('a','查看指数分组、行情及期货席位').href='/gjd/#close-prelim'; }
    else {
      const list = add('ul','');
      for (const name of new Set(d.rows.map(r=>r.index))) {
        const group = d.rows.filter(r=>r.index===name), known = group.filter(r=>r.flow!=null);
        add('li',`${name}：${signed(known.length ? known.reduce((v,r)=>v+r.flow,0) : null)}${known.length?' 亿元':''}（${known.length}/${group.length}）`,list);
      }
      const details = add('details',''); add('summary',`行情与份额明细 · ${total} 只 ETF`,details);
      const ul = add('ul','',details);
      for (const r of d.rows) add('li',`${r.code} ${r.name}：收盘 ${r.close.toFixed(3)} 元，成交 ${r.amount.toFixed(2)} 亿元，份额变化 ${r.delta==null?'待补':signed(r.delta)+' 亿份'}`,ul);
      add('p','中金所各合约前二十名席位：多头增减减去空头增减（手）');
      add('p',Object.entries(d.futures).map(([k,v])=>`${k} ${v>0?'+':''}${v}`).join(' · '));
      add('p','份额来自沪深交易所；估算金额为份额变化乘当日成交均价。缺数不计入小计，不是已确认的国家队成交。');
    }
    box.hidden=false;
  }).catch(()=>{});
})();
