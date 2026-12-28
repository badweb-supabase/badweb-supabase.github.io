(function () {
  const page = document.getElementById('bracketPage');
  const overview = document.getElementById('bracketOverviewWrap');
  const detail = document.getElementById('bracketDetailBar');
  if (!page || !overview || !detail) return;

  const cache = new Map();
  let activeCode = '';
  let lastSig = '';

  const bar = document.createElement('div');
  bar.id = 'bracketTopSwitcher';
  bar.className = 'cat-top-switcher';
  bar.style.display = 'none';
  detail.parentNode.insertBefore(bar, detail);

  const norm = (v) => String(v || '').trim().toUpperCase();

  function text(root, sel) {
    const el = root && root.querySelector(sel);
    return el ? el.textContent.trim() : '';
  }

  function readCards() {
    overview.querySelectorAll('.lux-cat-card').forEach(function (card) {
      const code = norm(text(card, '.lux-cat-code'));
      if (!code) return;
      const stats = card.querySelectorAll('.lux-cat-stat b');
      cache.set(code, {
        code: code,
        name: text(card, '.lux-cat-title') || code,
        meta: stats.length >= 2
          ? stats[0].textContent.trim() + ' ทีม, แข่ง ' + stats[1].textContent.trim()
          : ''
      });
    });
  }

  function detectActiveCode() {
    if (typeof currentBracketViewCat === 'string' && currentBracketViewCat && currentBracketViewCat !== 'ALL') {
      return norm(currentBracketViewCat);
    }
    const titleTxt = text(detail, '.cat-detail-title');
    const m = titleTxt.match(/ประเภท\s+([A-Za-z0-9ก-๙_-]+)/);
    if (m) return norm(m[1]);
    return norm(activeCode);
  }

  overview.addEventListener('click', function (e) {
    const card = e.target.closest('.lux-cat-card');
    if (card) activeCode = norm(text(card, '.lux-cat-code'));
  }, true);

  function findCard(code) {
    const target = norm(code);
    return Array.from(overview.querySelectorAll('.lux-cat-card'))
      .find(function (c) { return norm(text(c, '.lux-cat-code')) === target; });
  }

  function switchTo(code) {
    const target = norm(code);
    if (!target || target === detectActiveCode()) return;

    if (typeof brSelectCategory === 'function') {
      activeCode = target;
      brSelectCategory(target);
      setTimeout(update, 40);
      return;
    }

    const back = Array.from(detail.querySelectorAll('button'))
      .find(function (b) { return b.textContent.indexOf('กลับ') !== -1; });
    if (back) back.click();

    let tries = 0;
    (function open() {
      const card = findCard(target);
      if (card) {
        activeCode = target;
        card.click();
        update();
      } else if (++tries < 20) {
        setTimeout(open, 50);
      }
    })();
  }

  function update() {
    readCards();
    const inDetail = window.getComputedStyle(detail).display !== 'none';
    const current = detectActiveCode();
    if (current) activeCode = current;

    const show = inDetail && cache.size > 1;
    const display = show ? 'flex' : 'none';
    if (bar.style.display !== display) bar.style.display = display;
    if (!show) return;

    const items = Array.from(cache.values());
    const sig = activeCode + '|' + JSON.stringify(items);
    if (sig === lastSig) return;
    lastSig = sig;

    bar.textContent = '';
    items.forEach(function (c) {
      const isAct = c.code === activeCode;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cat-top-btn' + (isAct ? ' is-active' : '');
      btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
      btn.title = c.name;

      const codeEl = document.createElement('span');
      codeEl.className = 'cat-top-code';
      codeEl.textContent = c.code;
      btn.appendChild(codeEl);

      if (c.name && norm(c.name) !== c.code) {
        const nameEl = document.createElement('span');
        nameEl.textContent = c.name;
        btn.appendChild(nameEl);
      }
      if (c.meta) {
        const metaEl = document.createElement('small');
        metaEl.style.opacity = '0.7';
        metaEl.textContent = c.meta;
        btn.appendChild(metaEl);
      }
      btn.addEventListener('click', function () { switchTo(c.code); });
      bar.appendChild(btn);
    });
  }

  new MutationObserver(update).observe(page, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class']
  });
  update();
})();