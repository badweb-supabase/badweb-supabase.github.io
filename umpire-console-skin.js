/* ============================================================================
   BAD WEB — umpire-console-skin.js (v2.1 — ฉบับเต็ม ทับทั้งไฟล์)
   ออกแบบหน้า UMPIRE / REFEREE Console และล้างตัวเองทันทีเมื่อไม่ใช่กรรมการ
   ============================================================================ */
(function() {
  const STYLE_ID = 'bw-umpire-v2-css';
  const SHELL_ID = 'bwUmpireShellV2';

  function injectStyles_() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      body.bw-umpire-mode {
        background: radial-gradient(circle at 20% 0%, #12243b 0%, #090f1a 55%, #05080f 100%) !important;
        color: #e2e8f0 !important;
      }
      body.bw-umpire-mode .topbar,
      body.bw-umpire-mode header,
      body.bw-umpire-mode .app-header {
        background: rgba(9, 15, 26, 0.92) !important;
        backdrop-filter: blur(12px);
        border-bottom: 1px solid rgba(148, 163, 184, 0.16) !important;
        color: #f8fafc !important;
      }
      body.bw-umpire-mode .bw-legacy-hidden {
        display: none !important;
      }
      #${SHELL_ID} {
        max-width: 1240px;
        margin: 20px auto 44px;
        padding: 0 16px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .bw-u2-hero {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        padding: 20px 22px;
        border-radius: 20px;
        background: linear-gradient(135deg, rgba(16, 185, 129, 0.15), rgba(15, 23, 42, 0.95) 52%);
        border: 1px solid rgba(52, 211, 153, 0.28);
        box-shadow: 0 20px 48px rgba(0, 0, 0, 0.35);
      }
      .bw-u2-tag {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 4px 11px;
        border-radius: 999px;
        font-size: 0.72rem;
        font-weight: 800;
        color: #6ee7b7;
        background: rgba(16, 185, 129, 0.16);
        border: 1px solid rgba(52, 211, 153, 0.32);
        margin-bottom: 8px;
      }
      .bw-u2-title {
        margin: 0;
        font-size: 1.38rem;
        font-weight: 900;
        color: #f8fafc;
      }
      .bw-u2-meta {
        margin-top: 6px;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        font-size: 0.83rem;
        color: #94a3b8;
      }
      .bw-u2-pill {
        padding: 2px 9px;
        border-radius: 8px;
        background: rgba(30, 41, 59, 0.9);
        border: 1px solid rgba(148, 163, 184, 0.22);
        color: #cbd5e1;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 0.75rem;
      }
      .bw-u2-btns {
        display: flex;
        gap: 10px;
        align-items: center;
      }
      .bw-u2-btn-ghost {
        background: rgba(30, 41, 59, 0.92) !important;
        color: #e2e8f0 !important;
        border: 1px solid rgba(148, 163, 184, 0.28) !important;
        border-radius: 12px !important;
        padding: 9px 14px !important;
        font-weight: 700 !important;
      }
      .bw-u2-btn-danger {
        background: linear-gradient(135deg, #ef4444, #dc2626) !important;
        color: #fff !important;
        border: none !important;
        border-radius: 12px !important;
        padding: 9px 15px !important;
        font-weight: 800 !important;
      }
      .bw-u2-kpis {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 12px;
      }
      @media (max-width: 680px) {
        .bw-u2-kpis { grid-template-columns: 1fr; }
      }
      .bw-u2-kpi {
        background: rgba(15, 23, 42, 0.82);
        border: 1px solid rgba(148, 163, 184, 0.16);
        border-radius: 16px;
        padding: 15px 18px;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .bw-u2-kpi-label { font-size: 0.78rem; color: #94a3b8; font-weight: 700; }
      .bw-u2-kpi-num { font-size: 1.65rem; font-weight: 900; color: #f8fafc; line-height: 1.1; margin-top: 4px; }
      .bw-u2-kpi-num.live { color: #34d399; }
      .bw-u2-kpi-num.queue { color: #fbbf24; }
      .bw-u2-panel {
        background: rgba(15, 23, 42, 0.78);
        border: 1px solid rgba(148, 163, 184, 0.16);
        border-radius: 20px;
        padding: 20px;
      }
      .bw-u2-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(310px, 1fr));
        gap: 14px;
      }
      .bw-u2-card {
        background: rgba(2, 6, 23, 0.72);
        border: 1px solid rgba(148, 163, 184, 0.2);
        border-radius: 16px;
        padding: 16px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .bw-u2-empty {
        border: 1px dashed rgba(148, 163, 184, 0.28);
        border-radius: 16px;
        padding: 46px 20px;
        text-align: center;
        background: rgba(2, 6, 23, 0.55);
      }
      .bw-u2-empty-title { font-size: 1.02rem; font-weight: 800; color: #f1f5f9; }
      .bw-u2-empty-sub { font-size: 0.84rem; color: #94a3b8; margin-top: 6px; }
    `;
    document.head.appendChild(style);
  }

  function esc_(s) {
    return String(s || '').replace(/[&<>"']/g, function(c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function isUmpire_() {
    const r = (typeof currentUser !== 'undefined' && currentUser)
      ? String(currentUser.role || '').toUpperCase()
      : '';
    return r === 'UMPIRE' || r === 'REFEREE';
  }

  function teardownShell_() {
    document.body.classList.remove('bw-umpire-mode');
    const shell = document.getElementById(SHELL_ID);
    if (shell) shell.remove();
    document.querySelectorAll('.bw-legacy-hidden').forEach(function(el) {
      el.classList.remove('bw-legacy-hidden');
    });
  }

  function hideLegacyDuplicates_(shell) {
    const root = document.querySelector('main, .main-content, #appContent') || document.body;
    Array.from(root.children).forEach(function(el) {
      if (el === shell || el.contains(shell)) return;
      if (/แมตช์ที่ได้รับมอบหมาย/.test(el.textContent || '')) {
        el.classList.add('bw-legacy-hidden');
      }
    });
    Array.from(document.querySelectorAll('.card, .panel, .box')).forEach(function(el) {
      if (shell.contains(el)) return;
      const txt = (el.textContent || '').trim();
      if (txt === 'ยังไม่มีแมตช์ที่ได้รับมอบหมายในขณะนี้') {
        el.classList.add('bw-legacy-hidden');
      }
    });
  }

  function getAssignedMatches_() {
    const u = (typeof currentUser !== 'undefined' && currentUser) ? currentUser : {};
    const uid = String(u.id || '').toLowerCase();
    const uname = String(u.username || '').toLowerCase();
    const pool = (typeof matches !== 'undefined' && Array.isArray(matches))
      ? matches
      : ((typeof state !== 'undefined' && state && Array.isArray(state.matches)) ? state.matches : []);
    if (!pool.length) return [];
    return pool.filter(function(m) {
      const umpId = String(m.umpire_id || m.umpireId || '').toLowerCase();
      const umpName = String(m.umpire_username || m.umpire || '').toLowerCase();
      return (uid && umpId === uid) || (uname && umpName === uname);
    });
  }

  function renderMatchCards_(list) {
    const host = document.getElementById('bwUmpireStage');
    if (!host) return;

    if (!list.length) {
      host.innerHTML =
        '<div class="bw-u2-empty">' +
          '<div style="font-size:1.8rem;margin-bottom:8px;">🏸</div>' +
          '<div class="bw-u2-empty-title">ยังไม่มีแมตช์ที่ได้รับมอบหมายในขณะนี้</div>' +
          '<div class="bw-u2-empty-sub">สนามที่ลงตัดสินจะขึ้นอัตโนมัติทันทีเมื่อแอดมินมอบหมายแมตช์ให้</div>' +
        '</div>';
      return;
    }

    host.innerHTML = '<div class="bw-u2-grid">' + list.map(function(m) {
      const court = m.court_name || m.court || 'รอจัดสนาม';
      const status = String(m.status || 'QUEUED').toUpperCase();
      const p1 = m.player1_name || m.teamA || 'ฝั่ง A';
      const p2 = m.player2_name || m.teamB || 'ฝั่ง B';
      const mid = esc_(m.id || m.match_id || '');
      return (
        '<div class="bw-u2-card">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
            '<span class="bw-u2-pill">' + esc_(court) + '</span>' +
            '<span class="bw-u2-tag" style="margin:0;">' + esc_(status) + '</span>' +
          '</div>' +
          '<div style="font-weight:800;color:#f8fafc;font-size:1rem;">' + esc_(p1) + ' <span style="color:#64748b;">vs</span> ' + esc_(p2) + '</div>' +
          '<div style="display:flex;gap:8px;margin-top:4px;">' +
            '<button type="button" class="btn btn-primary btn-sm" onclick="if(typeof openScoreboard===\'function\')openScoreboard(\'' + mid + '\')">คุมแต้ม</button>' +
            '<button type="button" class="btn bw-u2-btn-ghost btn-sm" onclick="if(typeof openCouponModal===\'function\')openCouponModal(\'' + mid + '\')">ตัดคูปองลูก</button>' +
          '</div>' +
        '</div>'
      );
    }).join('') + '</div>';
  }

  function renderShell_() {
    if (!isUmpire_()) {
      teardownShell_();
      return;
    }
    injectStyles_();
    document.body.classList.add('bw-umpire-mode');

    let shell = document.getElementById(SHELL_ID);
    const u = (typeof currentUser !== 'undefined' && currentUser) ? currentUser : {};
    const name = u.display_name || u.username || 'กรรมการสนาม';
    const role = String(u.role || 'UMPIRE').toUpperCase();
    const shortId = String(u.id || '').slice(0, 8) || 'UMPIRE';

    const mine = getAssignedMatches_();
    const liveCount = mine.filter(function(m) { return /LIVE|PLAYING|IN_PROGRESS/i.test(m.status || ''); }).length;
    const doneCount = mine.filter(function(m) { return /DONE|FINISHED|COMPLETED/i.test(m.status || ''); }).length;
    const queueCount = Math.max(0, mine.length - liveCount - doneCount);

    if (!shell) {
      shell = document.createElement('section');
      shell.id = SHELL_ID;
      const host = document.querySelector('main, .main-content, #appContent') || document.body;
      host.prepend(shell);
    }

    shell.innerHTML =
      '<div class="bw-u2-hero">' +
        '<div>' +
          '<div class="bw-u2-tag">● ' + esc_(role) + ' CONSOLE</div>' +
          '<h1 class="bw-u2-title">แมตช์ที่ได้รับมอบหมายของฉัน</h1>' +
          '<div class="bw-u2-meta">' +
            '<span>กรรมการ: <strong style="color:#f8fafc;">' + esc_(name) + '</strong></span>' +
            '<span class="bw-u2-pill">ID #' + esc_(shortId) + '</span>' +
            '<span>สนามอิงตามการมอบหมายรายแมตช์</span>' +
          '</div>' +
        '</div>' +
        '<div class="bw-u2-btns">' +
          '<button type="button" class="btn bw-u2-btn-ghost" onclick="bwUmpireRefresh_()">↻ รีเฟรชคิว</button>' +
          '<button type="button" class="btn bw-u2-btn-danger" onclick="bwUmpireLogout_()">⎋ ออกจากระบบ</button>' +
        '</div>' +
      '</div>' +
      '<div class="bw-u2-kpis">' +
        '<div class="bw-u2-kpi"><div><div class="bw-u2-kpi-label">กำลังตัดสิน (LIVE)</div><div class="bw-u2-kpi-num live">' + liveCount + '</div></div><span>🏸</span></div>' +
        '<div class="bw-u2-kpi"><div><div class="bw-u2-kpi-label">รอขึ้นสนาม (QUEUE)</div><div class="bw-u2-kpi-num queue">' + queueCount + '</div></div><span>⏳</span></div>' +
        '<div class="bw-u2-kpi"><div><div class="bw-u2-kpi-label">เสร็จสิ้นแล้ว</div><div class="bw-u2-kpi-num">' + doneCount + '</div></div><span>✓</span></div>' +
      '</div>' +
      '<div class="bw-u2-panel" id="bwUmpireStage"></div>';

    hideLegacyDuplicates_(shell);
    renderMatchCards_(mine);
  }

  function patchNavigation_() {
    if (typeof window.navigateTo === 'function' && !window.navigateTo._bwUmpirePatched) {
      const origNav = window.navigateTo;
      window.navigateTo = function() {
        const res = origNav.apply(this, arguments);
        setTimeout(renderShell_, 60);
        return res;
      };
      window.navigateTo._bwUmpirePatched = true;
    }
  }

  window.bwUmpireRefresh_ = function() {
    if (typeof refreshAssignBoard === 'function') refreshAssignBoard();
    else if (typeof forceSyncNow === 'function') forceSyncNow();
    setTimeout(renderShell_, 220);
  };

  window.bwUmpireLogout_ = function() {
    teardownShell_();
    if (typeof logout === 'function') return logout();
    if (typeof handleLogout === 'function') return handleLogout();
    location.reload();
  };

  window.addEventListener('DOMContentLoaded', function() {
    patchNavigation_();
    setTimeout(function() { patchNavigation_(); renderShell_(); }, 250);
    setTimeout(renderShell_, 900);

    const obs = new MutationObserver(function() {
      if (obs._busy) return;
      obs._busy = true;
      requestAnimationFrame(function() {
        if (!isUmpire_()) {
          teardownShell_();
        } else {
          const shell = document.getElementById(SHELL_ID);
          if (shell) hideLegacyDuplicates_(shell);
        }
        obs._busy = false;
      });
    });
    obs.observe(document.body, { childList: true, subtree: true });
  });
})();