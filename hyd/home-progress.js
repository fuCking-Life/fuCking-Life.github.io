(() => {
  const note = document.getElementById('hyd-progress-home');
  if (!note) return;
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
