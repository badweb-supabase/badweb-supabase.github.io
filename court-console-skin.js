/* ============================================================================
   BAD WEB — court-console-skin.js (v3.3 — ฉบับสมบูรณ์ • เฉพาะหน้าคุมสนามสด)
   แก้ซ้อนทับสกอร์ 0-0 + จัดการ์ด 3 คอลัมน์ + ปรับสีโซน NEXT MATCH และคิวด้านล่าง
   เฉพาะใน #courtControlPage และล้างคลาสตกค้างเมื่ออยู่หน้าอื่น
   ============================================================================ */
(function() {
  const STYLE_ID = 'bw-court-v3-css';

  function injectStyles_() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      body.bw-court-mode #courtControlPage .court-grid,
      body.bw-court-mode #courtControlPage [id*="courtGrid"],
      body.bw-court-mode #courtControlPage [class*="courts-grid"] {
        display: grid !important;
        grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
        gap: 16px !important;
        align-items: stretch !important;
      }
      @media (max-width: 1120px) {
        body.bw-court-mode #courtControlPage .court-grid,
        body.bw-court-mode #courtControlPage [id*="courtGrid"],
        body.bw-court-mode #courtControlPage [class*="courts-grid"] {
          grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
        }
      }
      @media (max-width: 720px) {
        body.bw-court-mode #courtControlPage .court-grid,
        body.bw-court-mode #courtControlPage [id*="courtGrid"],
        body.bw-court-mode #courtControlPage [class*="courts-grid"] {
          grid-template-columns: 1fr !important;
        }
      }

      body.bw-court-mode #courtControlPage .court-card,
      body.bw-court-mode #courtControlPage .bw-court-card-v3 {
        background: linear-gradient(180deg, #0f172a 0%, #091120 100%) !important;
        border: 1px solid rgba(148, 163, 184, 0.22) !important;
        border-radius: 18px !important;
        padding: 16px !important;
        display: flex !important;
        flex-direction: column !important;
        justify-content: space-between !important;
        gap: 12px !important;
        min-height: 252px !important;
        box-shadow: 0 14px 32px rgba(2, 6, 23, 0.35) !important;
        overflow: hidden !important;
      }

      #courtControlPage .bw-c3-row {
        display: grid !important;
        grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) !important;
        align-items: center !important;
        column-gap: 10px !important;
        row-gap: 6px !important;
        background: rgba(2, 6, 23, 0.82) !important;
        border: 1px solid rgba(148, 163, 184, 0.16) !important;
        border-radius: 14px !important;
        padding: 12px !important;
        overflow: hidden !important;
      }
      #courtControlPage .bw-c3-col {
        min-width: 0 !important;
        overflow: hidden !important;
        display: flex !important;
        flex-direction: column !important;
        gap: 3px !important;
      }
      #courtControlPage .bw-c3-col.right {
        text-align: right !important;
        align-items: flex-end !important;
      }
      #courtControlPage .bw-c3-col > * {
        max-width: 100% !important;
        white-space: nowrap !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
      }
      #courtControlPage .bw-c3-center {
        flex-shrink: 0 !important;
        display: flex !important;
        flex-direction: column !important;
        align-items: center !important;
        justify-content: center !important;
        gap: 4px !important;
        padding: 0 4px !important;
      }
      #courtControlPage .bw-c3-score {
        background: #1e293b !important;
        border: 1px solid rgba(148, 163, 184, 0.34) !important;
        color: #f8fafc !important;
        font-weight: 900 !important;
        font-size: 0.98rem !important;
        padding: 4px 12px !important;
        border-radius: 10px !important;
        line-height: 1.2 !important;
        white-space: nowrap !important;
      }

      body.bw-court-mode #courtControlPage .bw-c3-queue-wrap {
        margin-top: 16px !important;
        background: linear-gradient(180deg, #0f172a 0%, #091120 100%) !important;
        border: 1px solid rgba(148, 163, 184, 0.22) !important;
        border-radius: 18px !important;
        padding: 16px !important;
        color: #e2e8f0 !important;
        display: flex !important;
        flex-direction: column !important;
        gap: 10px !important;
      }
      body.bw-court-mode #courtControlPage .bw-c3-next-banner {
        background: rgba(16, 185, 129, 0.1) !important;
        border: 1px solid rgba(52, 211, 153, 0.28) !important;
        border-radius: 14px !important;
        padding: 12px 16px !important;
        color: #ecfdf5 !important;
      }
      body.bw-court-mode #courtControlPage .bw-c3-queue-item {
        background: rgba(2, 6, 23, 0.78) !important;
        border: 1px solid rgba(148, 163, 184, 0.2) !important;
        border-left: 4px solid #f59e0b !important;
        border-radius: 14px !important;
        padding: 12px 16px !important;
        color: #f1f5f9 !important;
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 12px !important;
      }
      body.bw-court-mode #courtControlPage .bw-c3-queue-item *,
      body.bw-court-mode #courtControlPage .bw-c3-next-banner * {
        background-color: transparent !important;
        color: inherit !important;
      }
      body.bw-court-mode #courtControlPage .bw-c3-queue-item .bw-c3-pill-wait {
        background: rgba(245, 158, 11, 0.16) !important;
        border: 1px solid rgba(251, 191, 36, 0.35) !important;
        color: #fcd34d !important;
        border-radius: 999px !important;
        padding: 4px 10px !important;
        font-size: 0.76rem !important;
        font-weight: 700 !important;
        white-space: nowrap !important;
        flex-shrink: 0 !important;
      }
    `;
    document.head.appendChild(style);
  }

  function isCourtControlActive_() {
    const page = document.getElementById('courtControlPage');
    return !!(page && page.classList.contains('active'));
  }

  function clearCourtSkinClasses_() {
    document.body.classList.remove('bw-court-mode');
    document.querySelectorAll('.bw-court-card-v3, .bw-c3-queue-wrap, .bw-c3-next-banner, .bw-c3-queue-item, .bw-c3-pill-wait').forEach(function(el) {
      el.classList.remove('bw-court-card-v3', 'bw-c3-queue-wrap', 'bw-c3-next-banner', 'bw-c3-queue-item', 'bw-c3-pill-wait');
    });
  }

  function findScoreElement_(container) {
    const nodes = Array.from(container.querySelectorAll('span, div, strong, b, button'));
    return nodes.find(function(el) {
      if (el.children.length > 0) return false;
      const t = (el.textContent || '').trim();
      return /^\d+\s*[-–]\s*\d+$/.test(t);
    }) || null;
  }

  function polishQueueSection_(page) {
    const candidates = Array.from(page.querySelectorAll('div, section'));
    const wrap = candidates.find(function(el) {
      if (el.closest('.bw-court-card-v3')) return false;
      const t = el.textContent || '';
      return /NEXT MATCH/i.test(t) && /คิว\s*\d+/.test(t) && el.offsetHeight > 120 && el.offsetHeight < 1800;
    });
    if (!wrap) return;

    wrap.classList.add('bw-c3-queue-wrap');
    Array.from(wrap.children).forEach(function(child) {
      const t = (child.textContent || '').trim();
      if (/NEXT MATCH/i.test(t) && !/คิว\s*\d+/.test(t)) {
        child.classList.add('bw-c3-next-banner');
        return;
      }
      if (/^คิว\s*\d+/.test(t) || /\bvs\b/i.test(t)) {
        child.classList.add('bw-c3-queue-item');
        const badge = Array.from(child.querySelectorAll('span, div, button')).find(function(n) {
          return n.children.length === 0 && /รอนักกีฬา|รอคิว|พร้อม/.test((n.textContent || '').trim());
        });
        if (badge) badge.classList.add('bw-c3-pill-wait');
      }
    });
  }

  function polishCards_() {
    const page = document.getElementById('courtControlPage');
    if (!page || !isCourtControlActive_()) {
      clearCourtSkinClasses_();
      return;
    }

    document.body.classList.add('bw-court-mode');

    const allCards = Array.from(page.querySelectorAll('.court-card, [data-court-card], .card, [class*="court"]'));
    allCards.forEach(function(card) {
      const txt = card.textContent || '';
      if (!/Court\s*\d+/i.test(txt)) return;
      if (card.querySelector('[class*="court"]')) return;
      card.classList.add('bw-court-card-v3');

      const scoreEl = findScoreElement_(card);
      if (scoreEl) {
        const box = scoreEl.closest('div');
        if (box && box !== card && !box.dataset.bwC3Done) {
          const kids = Array.from(box.children);
          if (kids.length >= 3) {
            box.classList.add('bw-c3-row');
            kids[0].classList.add('bw-c3-col');
            kids[1].classList.add('bw-c3-center');
            kids[2].classList.add('bw-c3-col', 'right');
            scoreEl.classList.add('bw-c3-score');
            box.dataset.bwC3Done = '1';
          }
        }
      }
    });

    polishQueueSection_(page);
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
        setTimeout(polishCards_, 100);
        return res;
      };
      window.navigateTo._bwCourtPatched = true;
    }

    let obsTimer = null;
    const obs = new MutationObserver(function(mutations) {
      const onlySkinTouch = mutations.every(function(m) {
        const tgt = m.target;
        return tgt === document.body || (tgt && tgt.id === 'courtControlPage');
      });
      if (onlySkinTouch && document.body.classList.contains('bw-court-mode') && !isCourtControlActive_()) {
        clearCourtSkinClasses_();
        return;
      }
      if (obsTimer) clearTimeout(obsTimer);
      obsTimer = setTimeout(function() {
        requestAnimationFrame(polishCards_);
      }, 120);
    });
    if (document.body) {
      obs.observe(document.body, { childList: true, subtree: true });
    }
  });
})();