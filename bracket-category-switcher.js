/* ============================================================================
   BAD WEB — bracket-category-switcher.js (Modern Sports Tab V2)
   แถบปุ่มสลับประเภทด้านบนรายละเอียดรุ่น (รองรับทั้ง Bracket และ ตารางคะแนนกลุ่ม)
   ============================================================================ */
(function () {
  const norm = (v) => String(v || '').trim().toUpperCase();

  function getCategories() {
    const map = new Map();

    // 1) ดึงจากฐานข้อมูลหลักก่อน (ชัวร์สุด)
    const rawList = (typeof getCategoryList === 'function' ? getCategoryList() : null) ||
      (typeof DB !== 'undefined' && Array.isArray(DB.categories) ? DB.categories : []);

    rawList.forEach((c) => {
      const code = norm(c.code);
      if (!code) return;
      const teamCnt = (typeof DB !== 'undefined' && Array.isArray(DB.players))
        ? DB.players.filter((p) => norm(p.category) === code).length
        : 0;
      const matches = (typeof DB !== 'undefined' && Array.isArray(DB.matches))
        ? DB.matches.filter((m) => norm(m.category) === code)
        : [];
      const doneCnt = matches.filter((m) => m.status === 'Finished').length;

      map.set(code, {
        code: code,
        name: String(c.name || code).trim(),
        teams: teamCnt,
        done: doneCnt,
        total: matches.length
      });
    });

    // 2) สำรอง: อ่านจากการ์ดบนหน้าเว็บถ้ายังไม่มีใน DB
    if (map.size === 0) {
      document.querySelectorAll('.lux-cat-card, .cat-picker-card').forEach((card) => {
        const code = norm((card.querySelector('.lux-cat-code, .cat-picker-code') || {}).textContent);
        if (!code || map.has(code)) return;
        const name = String((card.querySelector('.lux-cat-title, .cat-picker-name') || {}).textContent || code).trim();
        map.set(code, { code, name, teams: 0, done: 0, total: 0 });
      });
    }

    return Array.from(map.values());
  }

  function setupSwitcher(cfg) {
    const page = document.getElementById(cfg.pageId);
    const detail = document.getElementById(cfg.detailId);
    if (!page || !detail) return;

    let bar = document.getElementById(cfg.barId);
    if (!bar) {
      bar = document.createElement('div');
      bar.id = cfg.barId;
      bar.className = 'cat-top-switcher';
      bar.style.display = 'none';
      detail.parentNode.insertBefore(bar, detail);
    }

    let lastSig = '';

    function update() {
      const inDetail = detail.style.display !== 'none' && window.getComputedStyle(detail).display !== 'none';
      const cats = getCategories();
      const show = inDetail && cats.length >= 1;
      bar.style.display = show ? 'flex' : 'none';
      if (!show) return;

      const activeCode = norm(cfg.getActive(detail));
      const sig = activeCode + '|' + JSON.stringify(cats);
      if (sig === lastSig) return;
      lastSig = sig;

      bar.textContent = '';
      cats.forEach((c) => {
        const isAct = c.code === activeCode;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cat-top-btn' + (isAct ? ' is-active' : '');
        btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');

        // ฝั่งซ้าย: ป้ายรหัสรุ่น
        const codeEl = document.createElement('span');
        codeEl.className = 'cat-top-code';
        codeEl.textContent = c.code;
        btn.appendChild(codeEl);

        // ฝั่งขวา: ข้อมูล 2 บรรทัด (ชื่อรุ่น + สถิติ)
        const infoEl = document.createElement('span');
        infoEl.className = 'cat-top-info';

        const titleEl = document.createElement('span');
        titleEl.className = 'cat-top-title';
        titleEl.textContent = (c.name && norm(c.name) !== c.code) ? c.name : ('ประเภท ' + c.code);
        infoEl.appendChild(titleEl);

        const metaEl = document.createElement('span');
        metaEl.className = 'cat-top-meta';
        metaEl.textContent = c.teams + ' ทีม • แข่ง ' + c.done + '/' + c.total;
        infoEl.appendChild(metaEl);

        btn.appendChild(infoEl);

        btn.addEventListener('click', () => {
          if (c.code !== activeCode) {
            cfg.onSelect(c.code);
            setTimeout(update, 50);
          }
        });

        bar.appendChild(btn);
      });
    }

    new MutationObserver(update).observe(page, {
      childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class']
    });
    update();
  }

  // 1) หน้าสายการแข่งขัน Bracket
  setupSwitcher({
    pageId: 'bracketPage',
    detailId: 'bracketDetailBar',
    barId: 'bracketTopSwitcher',
    getActive: (detail) => {
      if (typeof currentBracketViewCat === 'string' && currentBracketViewCat && currentBracketViewCat !== 'ALL') {
        return currentBracketViewCat;
      }
      const m = String((detail.querySelector('.cat-detail-title') || {}).textContent || '').match(/ประเภท\s+([A-Za-z0-9ก-๙_-]+)/);
      return m ? m[1] : '';
    },
    onSelect: (code) => { if (typeof brSelectCategory === 'function') brSelectCategory(code); }
  });

  // 2) หน้าตารางคะแนนกลุ่ม
  setupSwitcher({
    pageId: 'standingsPage',
    detailId: 'standingsDetailBar',
    barId: 'standingsTopSwitcher',
    getActive: (detail) => {
      if (typeof currentStandingsCat === 'string' && currentStandingsCat && currentStandingsCat !== 'ALL') {
        return currentStandingsCat;
      }
      const m = String((detail.querySelector('.cat-detail-title') || {}).textContent || '').match(/ประเภท\s+([A-Za-z0-9ก-๙_-]+)/);
      return m ? m[1] : '';
    },
    onSelect: (code) => { if (typeof stSelectCategory === 'function') stSelectCategory(code); }
  });
})();