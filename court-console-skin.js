/* ============================================================================
   BAD WEB — court-console-skin.js (v2 — ฉบับเต็ม ทับทั้งไฟล์)
   ยกระดับหน้า "ควบคุมสนามสด" ให้จัดสัดส่วนคม ไม่ทับสกอร์ 0-0 และเท่ากันทุกการ์ด
   ============================================================================ */
(function() {
  const STYLE_ID = 'bw-court-v2-css';

  function injectStyles_() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      body.bw-court-mode .court-grid,
      body.bw-court-mode [id*="courtGrid"],
      body.bw-court-mode [class*="courts-grid"] {
        display: grid !important;
        grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
        gap: 16px !important;
        align-items: stretch !important;
      }
      @media (max-width: 1120px) {
        body.bw-court-mode .court-grid,
        body.bw-court-mode [id*="courtGrid"],
        body.bw-court-mode [class*="courts-grid"] {
          grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
        }
      }
      @media (max-width: 720px) {
        body.bw-court-mode .court-grid,
        body.bw-court-mode [id*="courtGrid"],
        body.bw-court-mode [class*="courts-grid"] {
          grid-template-columns: 1fr !important;
        }
      }

      body.bw-court-mode .court-card,
      body.bw-court-mode .bw-court-card-v2 {
        background: linear-gradient(180deg, #0f172a 0%, #091120 100%) !important;
        border: 1px solid rgba(148, 163, 184, 0.22) !important;
        border-radius: 18px !important;
        padding: 16px !important;
        display: flex !important;
        flex-direction: column !important;
        justify-content: space-between !important;
        gap: 12px !important;
        min-height: 248px !important;
        box-shadow: 0 14px 32px rgba(2, 6, 23, 0.35) !important;
        overflow: hidden !important;
      }

      .bw-c2-matchbox {
        display: grid !important;
        grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) !important;
        align-items: center !important;
        gap: 10px !important;
        background: rgba(2, 6, 23, 0.78) !important;
        border: 1px solid rgba(148, 163, 184, 0.16) !important;
        border-radius: 14px !important;
        padding: 12px 10px !important;
      }
      .bw-c2-side {
        min-width: 0 !important;
        display: flex !important;
        flex-direction: column !important;
        gap: 3px !important;
      }
      .bw-c2-side.right {
        text-align: right !important;
        align-items: flex-end !important;
      }
      .bw-c2-team,
      .bw-c2-players {
        white-space: nowrap !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
        max-width: 100% !important;
      }
      .bw-c2-team {
        font-size: 0.86rem !important;
        font-weight: 800 !important;
        color: #fbbf24 !important;
      }
      .bw-c2-players {
        font-size: 0.74rem !important;
        color: #cbd5e1 !important;
      }
      .bw-c2-scorewrap {
        display: flex !important;
        flex-direction: column !important;
        align-items: center !important;
        gap: 3px !important;
        flex-shrink: 0 !important;
      }
      .bw-c2-score {
        background: #1e293b !important;
        border: 1px solid rgba(148, 163, 184, 0.3) !important;
        color: #f8fafc !important;
        font-weight: 900 !important;
        font-size: 1rem !important;
        padding: 4px 12px !important;
        border-radius: 10px !important;
        line-height: 1.2 !important;
      }
      .bw-c2-sub {
        font-size: 0.66rem !important;
        color: #94a3b8 !important;
        white-space: nowrap !important;
      }
      .bw-c2-empty {
        flex: 1 1 auto !important;
        display: flex !important;
        flex-direction: column !important;
        align-items: center !important;
        justify-content: center !important;
        gap: 10px !important;
        border: 1px dashed rgba(148, 163, 184, 0.25) !important;
        border-radius: 14px !important;
        padding: 20px 14px !important;
        color: #94a3b8 !important;
        background: rgba(2, 6, 23, 0.45) !important;
      }
      .bw-c2-footer {
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 8px !important;
        padding-top: 4px !important;
      }
      .bw-c2-umpire {
        font-size: 0.76rem !important;
        color: #fde68a !important;
        white-space: nowrap !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
        min-width: 0 !important;
      }
      .bw-c2-actions {
        display: flex !important;
        align-items: center !important;
        gap: 6px !important;
        flex-shrink: 0 !important;
      }
    `;
    document.head.appendChild(style);
  }

  function isCourtControlActive_() {
    const page = document.getElementById('courtControlPage');
    if (page && page.offsetParent !== null) return true;
    const headingText = (document.body.innerText || '');
    return /ควบคุมสนามสด/.test(headingText) && !!document.querySelector('[class*="court"], [id*="court"]');
  }

  function polishCards_() {
    const active = isCourtControlActive_();
    document.body.classList.toggle('bw-court-mode', active);
    if (!active) return;

    const cards = document.querySelectorAll('.court-card, [data-court-card], .card');
    cards.forEach(function(card) {
      const hasCourtTitle = /Court\s*\d+/i.test(card.textContent || '');
      if (!hasCourtTitle) return;
      card.classList.add('bw-court-card-v2');

      // จัดกล่องคู่แข่ง + สกอร์ไม่ให้ทับกัน
      const matchBox = card.querySelector('.match-box, .vs-box, .court-match-box');
      if (matchBox) {
        matchBox.classList.add('bw-c2-matchbox');
        const children = Array.from(matchBox.children);
        if (children.length >= 3) {
          children[0].classList.add('bw-c2-side');
          children[1].classList.add('bw-c2-scorewrap');
          children[2].classList.add('bw-c2-side', 'right');

          const scoreEl = children[1].querySelector('.score, .badge, strong, span');
          if (scoreEl) scoreEl.classList.add('bw-c2-score');
        }
      }

      // จัดข้อความฝั่งซ้าย/ขวาให้ตัดด้วย ...
      card.querySelectorAll('strong, b, .team-name, .player-name, small').forEach(function(el) {
        if (el.closest('.bw-c2-scorewrap')) return;
        const txt = (el.textContent || '').trim();
        if (txt.length > 14 && !/Court\s*\d+|รอเรียก|ว่าง/i.test(txt)) {
          el.style.whiteSpace = 'nowrap';
          el.style.overflow = 'hidden';
          el.style.textOverflow = 'ellipsis';
          el.style.maxWidth = '100%';
          el.style.display = 'block';
        }
      });

      // ปรับกล่องสนามว่างให้สูงเท่าการ์ดอื่น
      const emptyBox = card.querySelector('.empty-court, .court-empty, .ready-box');
      if (emptyBox) emptyBox.classList.add('bw-c2-empty');
    });
  }

  function init_() {
    injectStyles_();
    polishCards_();
  }

  window.addEventListener('DOMContentLoaded', function() {
    setTimeout(init_, 200);
    setTimeout(init_, 800);

    if (typeof window.navigateTo === 'function' && !window.navigateTo._bwCourtPatched) {
      const origNav = window.navigateTo;
      window.navigateTo = function() {
        const res = origNav.apply(this, arguments);
        setTimeout(polishCards_, 90);
        return res;
      };
      window.navigateTo._bwCourtPatched = true;
    }

    const obs = new MutationObserver(function() {
      if (obs._busy) return;
      obs._busy = true;
      requestAnimationFrame(function() {
        polishCards_();
        obs._busy = false;
      });
    });
    obs.observe(document.body, { childList: true, subtree: true });
  });
})();