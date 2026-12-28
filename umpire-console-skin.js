/* ============================================================================
   BAD WEB — umpire-console-skin.js (ฉบับเต็ม — ทับทั้งไฟล์)
   ยกระดับหน้า "แมตช์ที่ได้รับมอบหมายของฉัน" (UMPIRE Console) ให้เป็น
   Dark Slate / Emerald Tournament Console พร้อมคงฟังก์ชันเดิมครบถ้วน
   ============================================================================ */
(function() {
  const STYLE_ID = 'bw-umpire-console-skin-css';

  function injectStyles_() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      body.bw-umpire-mode {
        background: radial-gradient(circle at 15% 0%, #132238 0%, #090f1a 55%, #060a12 100%) !important;
        color: #e2e8f0 !important;
      }
      body.bw-umpire-mode .topbar,
      body.bw-umpire-mode header,
      body.bw-umpire-mode .app-header {
        background: rgba(11, 18, 32, 0.9) !important;
        backdrop-filter: blur(12px);
        border-bottom: 1px solid rgba(148, 163, 184, 0.16) !important;
        color: #f8fafc !important;
      }
      .bw-umpire-shell {
        max-width: 1280px;
        margin: 18px auto 36px;
        padding: 0 16px;
      }
      .bw-umpire-hero {
        background: linear-gradient(135deg, rgba(16, 185, 129, 0.14) 0%, rgba(15, 23, 42, 0.94) 48%, rgba(15, 23, 42, 0.98) 100%);
        border: 1px solid rgba(52, 211, 153, 0.28);
        border-radius: 20px;
        padding: 20px 22px;
        box-shadow: 0 20px 50px rgba(0, 0, 0, 0.38);
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
      }
      .bw-umpire-badge {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 4px 11px;
        border-radius: 999px;
        font-size: 0.72rem;
        font-weight: 800;
        letter-spacing: 0.04em;
        background: rgba(16, 185, 129, 0.18);
        color: #6ee7b7;
        border: 1px solid rgba(52, 211, 153, 0.35);
        margin-bottom: 8px;
      }
      .bw-umpire-title {
        margin: 0;
        font-size: 1.35rem;
        font-weight: 900;
        color: #f8fafc;
        letter-spacing: -0.01em;
      }
      .bw-umpire-sub {
        margin-top: 4px;
        font-size: 0.84rem;
        color: #94a3b8;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }
      .bw-umpire-chip {
        background: rgba(30, 41, 59, 0.85);
        border: 1px solid rgba(148, 163, 184, 0.22);
        color: #cbd5e1;
        padding: 2px 9px;
        border-radius: 8px;
        font-size: 0.76rem;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      }
      .bw-umpire-actions {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .bw-btn-refresh {
        background: rgba(30, 41, 59, 0.9) !important;
        color: #e2e8f0 !important;
        border: 1px solid rgba(148, 163, 184, 0.3) !important;
        border-radius: 12px !important;
        padding: 9px 14px !important;
        font-weight: 700 !important;
      }
      .bw-btn-refresh:hover {
        border-color: #34d399 !important;
        color: #6ee7b7 !important;
      }
      .bw-btn-logout {
        background: linear-gradient(135deg, #ef4444, #dc2626) !important;
        color: #fff !important;
        border: none !important;
        border-radius: 12px !important;
        padding: 9px 15px !important;
        font-weight: 800 !important;
        box-shadow: 0 8px 20px rgba(220, 38, 38, 0.28);
      }
      .bw-umpire-stats {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 12px;
        margin-top: 14px;
      }
      @media (max-width: 640px) {
        .bw-umpire-stats { grid-template-columns: 1fr; }
      }
      .bw-stat-card {
        background: rgba(15, 23, 42, 0.78);
        border: 1px solid rgba(148, 163, 184, 0.16);
        border-radius: 16px;
        padding: 14px 16px;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .bw-stat-label { font-size: 0.78rem; color: #94a3b8; font-weight: 600; }
      .bw-stat-val { font-size: 1.45rem; font-weight: 900; color: #f8fafc; line-height: 1.1; }
      .bw-stat-val.emerald { color: #34d399; }
      .bw-stat-val.amber { color: #fbbf24; }
      .bw-umpire-board {
        margin-top: 14px;
        background: rgba(15, 23, 42, 0.72);
        border: 1px solid rgba(148, 163, 184, 0.16);
        border-radius: 20px;
        padding: 20px;
        min-height: 240px;
      }
      .bw-umpire-empty {
        border: 1px dashed rgba(148, 163, 184, 0.28);
        border-radius: 16px;
        padding: 44px 20px;
        text-align: center;
        background: rgba(2, 6, 23, 0.45);
      }
      .bw-umpire-empty-icon {
        width: 52px;
        height: 52px;
        margin: 0 auto 12px;
        border-radius: 14px;
        display: grid;
        place-items: center;
        font-size: 1.5rem;
        background: rgba(16, 185, 129, 0.12);
        border: 1px solid rgba(52, 211, 153, 0.25);
      }
      .bw-umpire-empty-title { font-size: 1rem; font-weight: 800; color: #f1f5f9; }
      .bw-umpire-empty-desc { font-size: 0.84rem; color: #94a3b8; margin-top: 4px; }
    `;
    document.head.appendChild(style);
  }

  function isUmpireRole_() {
    const role = (typeof currentUser !== 'undefined' && currentUser)
      ? String(currentUser.role || '').toUpperCase()
      : '';
    return role === 'UMPIRE' || role === 'REFEREE';
  }

  function buildShellIfNeeded_() {
    if (!isUmpireRole_()) {
      document.body.classList.remove('bw-umpire-mode');
      return;
    }
    document.body.classList.add('bw-umpire-mode');

    const main = document.querySelector('main, .main-content, #appContent') || document.body;
    if (document.getElementById('bwUmpireShell')) return;

    const u = (typeof currentUser !== 'undefined' && currentUser) ? currentUser : {};
    const displayName = u.display_name || u.username || 'กรรมการสนาม';
    const shortId = String(u.id || '').slice(0, 8) || 'UMPIRE';
    const roleLabel = String(u.role || 'UMPIRE').toUpperCase();

    // ซ่อนหัวการ์ดเดิมที่ซ้ำกับ Hero เพื่อความคลีน
    const legacyCards = Array.from(main.querySelectorAll('.card, .page-header, .section-card'));
    const targetHost = legacyCards.find(function(el) {
      return /แมตช์ที่ได้รับมอบหมาย/.test(el.textContent || '');
    }) || main.firstElementChild;

    const shell = document.createElement('section');
    shell.id = 'bwUmpireShell';
    shell.className = 'bw-umpire-shell';
    shell.innerHTML =
      '<div class="bw-umpire-hero">' +
        '<div>' +
          '<div class="bw-umpire-badge">● ' + roleLabel + ' CONSOLE</div>' +
          '<h1 class="bw-umpire-title">แมตช์ที่ได้รับมอบหมายของฉัน</h1>' +
          '<div class="bw-umpire-sub">' +
            '<span>กรรมการ: <strong style="color:#f8fafc;">' + escapeHtml_(displayName) + '</strong></span>' +
            '<span class="bw-umpire-chip">ID #' + escapeHtml_(shortId) + '</span>' +
            '<span>สนามอิงตามการมอบหมายรายแมตช์</span>' +
          '</div>' +
        '</div>' +
        '<div class="bw-umpire-actions">' +
          '<button type="button" class="btn bw-btn-refresh" onclick="bwRefreshUmpireQueue_()">↻ รีเฟรชคิว</button>' +
          '<button type="button" class="btn bw-btn-logout" onclick="bwLogoutUmpire_()">⎋ ออกจากระบบ</button>' +
        '</div>' +
      '</div>' +
      '<div class="bw-umpire-stats">' +
        '<div class="bw-stat-card"><div><div class="bw-stat-label">กำลังตัดสิน (LIVE)</div><div class="bw-stat-val emerald" id="bwStatLive">0</div></div><span>🏸</span></div>' +
        '<div class="bw-stat-card"><div><div class="bw-stat-label">รอขึ้นสนาม (QUEUE)</div><div class="bw-stat-val amber" id="bwStatQueue">0</div></div><span>⏳</span></div>' +
        '<div class="bw-stat-card"><div><div class="bw-stat-label">เสร็จสิ้นแล้ว</div><div class="bw-stat-val" id="bwStatDone">0</div></div><span>✓</span></div>' +
      '</div>' +
      '<div class="bw-umpire-board" id="bwUmpireBoardHost"></div>';

    if (targetHost && targetHost.parentNode) {
      targetHost.parentNode.insertBefore(shell, targetHost);
      // ย้ายเนื้อหาเดิมเข้ามาใน board host แล้วซ่อนปุ่มซ้ำด้านบน
      const boardHost = document.getElementById('bwUmpireBoardHost');
      if (boardHost && targetHost !== shell) {
        boardHost.appendChild(targetHost);
        targetHost.querySelectorAll('button').forEach(function(b) {
          const t = (b.textContent || '').trim();
          if (/รีเฟรชคิว|ออกจากระบบ/.test(t)) b.style.display = 'none';
        });
      }
    } else {
      main.prepend(shell);
    }

    syncEmptyState_();
  }

  function escapeHtml_(s) {
    return String(s || '').replace(/[&<>"']/g, function(c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function syncEmptyState_() {
    const host = document.getElementById('bwUmpireBoardHost');
    if (!host) return;
    const raw = (host.textContent || '').replace(/\s+/g, ' ').trim();
    const hasCards = host.querySelector('.match-card, .court-card, [data-match-id], table tbody tr');
    if (!hasCards && /ยังไม่มีแมตช์ที่ได้รับมอบหมาย/.test(raw)) {
      host.innerHTML =
        '<div class="bw-umpire-empty">' +
          '<div class="bw-umpire-empty-icon">🏸</div>' +
          '<div class="bw-umpire-empty-title">ยังไม่มีแมตช์ที่ได้รับมอบหมายในขณะนี้</div>' +
          '<div class="bw-umpire-empty-desc">เมื่อแอดมินมอบหมายแมตช์หรือสนามให้ ระบบจะอัปเดตคิวขึ้นที่นี่อัตโนมัติ</div>' +
        '</div>';
    }
  }

  window.bwRefreshUmpireQueue_ = function() {
    if (typeof refreshAssignBoard === 'function') refreshAssignBoard();
    else if (typeof forceSyncNow === 'function') forceSyncNow();
    setTimeout(syncEmptyState_, 250);
  };

  window.bwLogoutUmpire_ = function() {
    document.body.classList.remove('bw-umpire-mode');
    if (typeof logout === 'function') return logout();
    if (typeof handleLogout === 'function') return handleLogout();
    location.reload();
  };

  function init_() {
    injectStyles_();
    buildShellIfNeeded_();
    const obs = new MutationObserver(function() {
      if (isUmpireRole_()) syncEmptyState_();
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }

  window.addEventListener('DOMContentLoaded', function() {
    setTimeout(init_, 200);
    setTimeout(init_, 800);
  });
})();