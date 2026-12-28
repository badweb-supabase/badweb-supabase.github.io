/* ============================================================================
   BAD WEB — bracket-category-switcher.js
   แถบสลับประเภทแบบย่อในหน้าสายการแข่งขัน (โหลดเป็นไฟล์ท้ายสุด)
   ใช้สไตล์ .cat-top-switcher / .cat-top-btn ที่มีอยู่แล้วใน styles.css
   ============================================================================ */
(function () {
  const page = document.getElementById('bracketPage');
  const overview = document.getElementById('bracketOverviewWrap');
  const detail = document.getElementById('bracketDetailBar');
  if (!page || !overview || !detail) return;

  const cache = new Map();   // รหัสประเภท -> ข้อมูลจากการ์ดหน้าเลือกประเภท
  let activeCode = '';
  let lastSig = '';

  const bar = document.createElement('div');
  bar.id = 'bracketTopSwitcher';
  bar.className = 'cat-top-switcher';
  bar.style.display = 'none';
  detail.parentNode.insertBefore(bar, detail);

  function text(root, sel) {
    const el = root.querySelector(sel);
    return el ? el.textContent.trim() : '';
  }

  function readCards() {
    overview.querySelectorAll('.lux-cat-card').forEach(function (card) {
      const code = text(card, '.lux-cat-code');
      if (!code) return;
      const stats = card.querySelectorAll('.lux-cat-stat b');
      cache.set(code, {
        code: code,
        name: text(card, '.lux-cat-title'),
        meta: stats.length >= 2
          ? stats[0].textContent.trim() + ' ทีม, แข่ง ' + stats[1].textContent.trim()
          : ''
      });
    });
  }

  // จำว่ากำลังดูประเภทไหน
  overview.addEventListener('click', function (e) {
    const card = e.target.closest('.lux-cat-card');
    if (card) activeCode = text(card, '.lux-cat-code');
  }, true);

  function findCard(code) {
    return Array.from(overview.querySelectorAll('.lux-cat-card'))
      .find(function (c) { return text(c, '.lux-cat-code') === code; });
  }

  // สลับประเภท = กด "กลับ" แล้วกดการ์ดประเภทใหม่ให้อัตโนมัติ
  function switchTo(code) {
    if (code === activeCode) return;
    const back = Array.from(detail.querySelectorAll('button'))
      .find(function (b) { return b.textContent.indexOf('กลับ') !== -1; });
    if (back) back.click();

    let tries = 0;
    (function open() {
      const card = findCard(code);
      if (card) {
        activeCode = code;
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
    const show = inDetail && cache.size > 1;
    const display = show ? 'flex' : 'none';
    if (bar.style.display !== display) bar.style.display = display;
    if (!show) return;

    const items = Array.from(cache.values());
    const sig = activeCode + JSON.stringify(items);
    if (sig === lastSig) return;
    lastSig = sig;

    bar.textContent = '';
    items.forEach(function (c) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cat-top-btn' + (c.code === activeCode ? ' is-active' : '');
      btn.setAttribute('aria-pressed', c.code === activeCode ? 'true' : 'false');
      btn.title = c.name;

      const code = document.createElement('span');
      code.className = 'cat-top-code';
      code.textContent = c.code;
      btn.appendChild(code);

      if (c.name && c.name !== c.code) {
        const name = document.createElement('span');
        name.textContent = c.name;
        btn.appendChild(name);
      }
      if (c.meta) {
        const meta = document.createElement('small');
        meta.style.opacity = '0.7';
        meta.textContent = c.meta;
        btn.appendChild(meta);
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