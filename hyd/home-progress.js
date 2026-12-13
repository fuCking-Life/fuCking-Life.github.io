(() => {
  const note = document.getElementById('hyd-progress-home');
  if (!note) return;
  const current = document.getElementById('exchange-home');
  if (current) fetch('/hyd/exchange.json',{cache:'no-cache'}).then(r=>r.ok?r.json():null).then(d=>{
    if (!d?.count) return;
    current.querySelector('a').textContent = `交易所盘后 ${d.day} · 固定样本 ${d.count}/${d.total} 只 · 下方为集思录 ${note.dataset.complete} 盘前榜`;
    current.hidden=false;
  }).catch(()=>{});
  fetch('/hyd/progress.json', {cache: 'no-cache'})
    .then(response => response.ok ? response.json() : null)
    .then(data => {
      const complete = note.dataset.complete;
      if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(data.day) || data.day <= complete ||
          !Number.isInteger(data.count) || !Number.isInteger(data.total) ||
          data.count < 1 || data.count > data.total) return;
      note.querySelector('a').textContent = `最新份额初报：${data.day} 盘前，已核验 ${data.count}/${data.total} 只。下方完整榜单截至 ${complete}。`;
      note.hidden = false;
    }).catch(() => {});
})();
