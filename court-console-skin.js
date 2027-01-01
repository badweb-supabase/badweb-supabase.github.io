/* ============================================================================
   BAD WEB — court-console-skin.js
   หน้าคุมสนามสดโฉมใหม่ (Dark Slate + Emerald Console Style)
   ครอบทับ ensureCourtControlStyles_(), renderCourtControlPage() และซิงก์จำนวนสนามจากหน้าตั้งค่า
   ============================================================================ */
(function() {
  function ccEsc_(s) {
    return (typeof esc === 'function')
      ? esc(s)
      : String(s || '').replace(/[&<>"']/g, function(m) {
          return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m];
        });
  }

  function ccJs_(s) {
    return (typeof smJsStr_ === 'function')
      ? smJsStr_(s)
      : ccEsc_(String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
  }

  /* ซิงก์จำนวนสนามจากหน้าตั้งค่ารายการ (DB.settings) เป็นหลักเสมอ */
  function ccResolveCourtsFromSettings_() {
    const s = (typeof DB !== 'undefined' && DB && DB.settings) ? DB.settings : {};

    // 1) เช็กฟิลด์ที่เป็นตัวเลขจำนวนสนามในหน้าตั้งค่ารายการ
    const numKeys = ['courts', 'courtCount', 'courtsCount', 'totalCourts', 'numCourts', 'activeCourtsCount'];
    for (let i = 0; i < numKeys.length; i++) {
      const val = s[numKeys[i]];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        const n = parseInt(val, 10);
        if (!isNaN(n) && n >= 1 && n <= 30 && String(n) === String(val).trim()) {
          return Array.from({ length: n }, function(_, idx) { return 'Court ' + (idx + 1); });
        }
      }
    }

    // 2) เช็กฟิลด์ที่เป็นรายชื่อสนามคั่นด้วยคอมมา (เช่น "Court 1, Court 2")
    const listKeys = ['courtNames', 'courtsList', 'courts'];
    for (let i = 0; i < listKeys.length; i++) {
      const raw = s[listKeys[i]];
      if (Array.isArray(raw) && raw.length > 0) {
        return raw.map(function(x) { return String(x || '').trim(); }).filter(Boolean);
      }
      if (typeof raw === 'string' && raw.indexOf(',') !== -1) {
        const parts = raw.split(',').map(function(x) { return x.trim(); }).filter(Boolean);
        if (parts.length > 0) return parts;
      }
    }

    // 3) สำรอง: ใช้ getConfiguredCourtsList_() หรือค่าเริ่มต้น 4 สนาม
    if (typeof getConfiguredCourtsList_ === 'function') {
      const list = getConfiguredCourtsList_();
      if (Array.isArray(list) && list.length > 0) return list;
    }
    return ['Court 1', 'Court 2', 'Court 3', 'Court 4'];
  }

  /* ครอบทับ smGetCourtNamesClient_ ให้ทุกหน้าใช้จำนวนสนามจากหน้าตั้งค่าตรงกัน */
  window.smGetCourtNamesClient_ = function() {
    const list = ccResolveCourtsFromSettings_();
    if (typeof SM_STATE !== 'undefined' && SM_STATE) {
      SM_STATE.courtNames = list.slice();
    }
    return list;
  };

  window.ensureCourtControlStyles_ = function() {
    if (document.getElementById('ccRacketProSkinV1')) return;
    const st = document.createElement('style');
    st.id = 'ccRacketProSkinV1';
    st.textContent =
      '#courtControlPage .card{background:transparent;border:none;box-shadow:none;padding:0;}' +
      '.rp-shell{background:#090d16;color:#f1f5f9;border:1px solid #1e293b;border-radius:20px;padding:18px;box-shadow:0 20px 45px rgba(2,6,23,0.28);}' +
      '.rp-top{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding-bottom:14px;border-bottom:1px solid #1e293b;margin-bottom:16px;}' +
      '.rp-title-wrap{display:flex;align-items:center;gap:12px;}' +
      '.rp-logo{width:42px;height:42px;border-radius:12px;background:linear-gradient(135deg,#10b981,#059669);display:flex;align-items:center;justify-content:center;font-size:1.3rem;box-shadow:0 6px 18px rgba(16,185,129,0.3);}' +
      '.rp-title{font-size:1.08rem;font-weight:900;color:#fff;letter-spacing:-0.01em;}' +
      '.rp-sub{font-size:0.76rem;color:#94a3b8;margin-top:2px;}' +
      '.rp-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}' +
      '.rp-btn{border:1px solid #334155;background:#111827;color:#e2e8f0;padding:7px 12px;border-radius:10px;font-size:0.78rem;font-weight:800;cursor:pointer;transition:.15s;white-space:nowrap;}' +
      '.rp-btn:hover{border-color:#10b981;color:#fff;}' +
      '.rp-btn.is-primary{background:linear-gradient(135deg,#10b981,#059669);border-color:#10b981;color:#052e16;}' +
      '.rp-btn.is-on{background:rgba(16,185,129,0.16);border-color:#34d399;color:#6ee7b7;}' +
      '.rp-btn.is-defer{background:rgba(239,68,68,0.16);border-color:rgba(248,113,113,0.55);color:#fca5a5;}' +
      '.rp-btn.is-defer:hover{background:#dc2626;border-color:#ef4444;color:#fff;}' +
      '.rp-btn.is-icon{padding:7px 9px;min-width:34px;display:inline-flex;align-items:center;justify-content:center;}' +
      /* 3-Column Court Grid */
      '#ccCourtsGrid.rp-courts-grid{display:grid !important;grid-template-columns:repeat(3,minmax(0,1fr)) !important;gap:14px !important;margin-bottom:16px;}' +
      '@media(max-width:1100px){#ccCourtsGrid.rp-courts-grid{grid-template-columns:repeat(2,minmax(0,1fr)) !important;}}' +
      '@media(max-width:680px){#ccCourtsGrid.rp-courts-grid{grid-template-columns:1fr !important;}}' +
      '.rp-court-card{background:#0f172a;border:1.5px solid #1e293b;border-radius:16px;padding:15px;display:flex;flex-direction:column;gap:12px;transition:transform .16s ease,border-color .16s ease;}' +
      '.rp-court-card:hover{transform:translateY(-2px);}' +
      '.rp-court-card.is-live{border-color:#10b981;box-shadow:0 0 0 1px rgba(16,185,129,0.25);}' +
      '.rp-court-card.is-called{border-color:#f59e0b;}' +
      '.rp-court-card.is-idle{border-color:#334155;background:linear-gradient(180deg,#0f172a 0%,#0b1322 100%);}' +
      '.rp-court-card.is-paused,.rp-court-card.is-closed{border-color:#475569;opacity:0.78;}' +
      '.rp-c-head{display:flex;justify-content:space-between;align-items:center;gap:8px;}' +
      '.rp-c-name{font-size:1rem;font-weight:900;color:#fff;}' +
      '.rp-c-meta{font-size:0.72rem;color:#94a3b8;font-weight:700;}' +
      '.rp-pill{display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;font-size:0.7rem;font-weight:800;}' +
      '.rp-pill.is-live{background:rgba(16,185,129,0.18);color:#34d399;border:1px solid rgba(52,211,153,0.45);}' +
      '.rp-pill.is-called{background:rgba(245,158,11,0.18);color:#fbbf24;border:1px solid rgba(251,191,36,0.45);}' +
      '.rp-pill.is-idle{background:rgba(148,163,184,0.14);color:#cbd5e1;border:1px solid rgba(148,163,184,0.3);}' +
      '.rp-pill.is-paused,.rp-pill.is-closed{background:rgba(239,68,68,0.16);color:#fca5a5;border:1px solid rgba(248,113,113,0.4);}' +
      '.rp-dot{width:7px;height:7px;border-radius:50%;background:#34d399;display:inline-block;animation:rpPulse 1.2s infinite;}' +
      '@keyframes rpPulse{0%,100%{opacity:1;}50%{opacity:.35;}}' +
      '.rp-vs-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px 12px;align-items:center;background:#020617;border:1px solid #1e293b;border-radius:12px;padding:12px;}' +
      '.rp-side{grid-row:1;grid-column:1;min-width:0;max-width:100%;overflow:hidden;display:flex;flex-direction:column;gap:4px;}' +
      '.rp-side.is-b{grid-row:1;grid-column:2;text-align:right;align-items:flex-end;}' +
      '.rp-side-top{display:flex;align-items:center;gap:6px;width:100%;min-width:0;}' +
      '.rp-side.is-b .rp-side-top{flex-direction:row-reverse;justify-content:flex-start;}' +
      '.rp-avs{display:inline-flex;align-items:center;flex-shrink:0;}' +
      '.rp-avs img{width:24px;height:24px;border-radius:50%;object-fit:cover;border:1.5px solid #334155;background:#1e293b;}' +
      '.rp-avs img+img{margin-left:-7px;}' +
      '.rp-club{font-size:0.8rem;font-weight:800;color:#fbbf24;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;max-width:100%;}' +
      '.rp-players{font-size:0.73rem;color:#cbd5e1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;width:100%;max-width:100%;}' +
      '.rp-score-box{grid-row:2;grid-column:1 / -1;display:flex;flex-direction:row;align-items:center;justify-content:center;gap:8px;padding-top:8px;border-top:1px dashed #1e293b;}' +
      '.rp-score-num{font-family:"Inter",sans-serif;font-variant-numeric:tabular-nums;font-size:1.15rem;font-weight:900;color:#fff;background:#111827;border:1px solid #334155;border-radius:9px;padding:3px 12px;white-space:nowrap;}' +
      '.rp-rule-txt{font-size:0.68rem;color:#94a3b8;font-weight:700;background:#0f172a;border:1px solid #1e293b;border-radius:999px;padding:3px 9px;white-space:nowrap;}' +
      '.rp-c-foot{display:flex;justify-content:space-between;align-items:center;gap:8px;padding-top:8px;border-top:1px dashed #1e293b;}' +
      '.rp-ump{font-size:0.72rem;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
      '.rp-c-btns{display:flex;gap:6px;flex-shrink:0;align-items:center;}' +
      '.rp-idle-box{min-height:112px;border:1px dashed #334155;border-radius:12px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:12px;text-align:center;color:#94a3b8;font-size:0.82rem;}' +
      /* Next Match Strip */
      '.rp-next-bar{background:#0f172a;border:1px solid #1e293b;border-left:4px solid #10b981;border-radius:14px;padding:12px 16px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;}' +
      '.rp-next-lbl{font-size:0.74rem;font-weight:800;color:#34d399;text-transform:uppercase;letter-spacing:.04em;}' +
      '.rp-next-teams{font-size:0.9rem;font-weight:800;color:#fff;margin-top:2px;}' +
      /* Waiting Queue */
      '.rp-q-summary{font-size:0.78rem;color:#475569;font-weight:700;margin-bottom:8px;}' +
      '.rp-q-row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 14px;border:1px solid #e2e8f0;border-radius:14px;background:#ffffff;box-shadow:0 2px 8px rgba(15,23,42,0.04);}' +
      '.rp-q-row.is-busy{background:#fffbeb;border-color:#fcd34d;}' +
      '.rp-q-row.is-def{background:#fef2f2;border-color:#fca5a5;}' +
      '.rp-q-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:130px;}' +
      '.rp-q-no{background:#0f172a;color:#fbbf24;font-size:0.74rem;font-weight:800;padding:3px 9px;border-radius:8px;white-space:nowrap;}' +
      '.rp-q-cat{background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;font-size:0.7rem;font-weight:800;padding:2px 8px;border-radius:999px;white-space:nowrap;}' +
      '.rp-q-teams{flex:1;display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:8px;align-items:center;min-width:280px;}' +
      '.rp-q-tbox{display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:11px;background:#f8fafc;border:1px solid #e2e8f0;min-width:0;}' +
      '.rp-q-tbox.is-free{background:#f0fdf4;border-color:#86efac;}' +
      '.rp-q-tbox.is-live{background:#fef2f2;border-color:#fca5a5;}' +
      '.rp-q-tbox.is-called{background:#eff6ff;border-color:#93c5fd;}' +
      '.rp-q-avs{display:inline-flex;align-items:center;flex-shrink:0;}' +
      '.rp-q-avs img{width:30px;height:30px;border-radius:50%;object-fit:cover;border:2px solid #ffffff;box-shadow:0 1px 4px rgba(15,23,42,0.16);background:#f1f5f9;}' +
      '.rp-q-avs img+img{margin-left:-8px;}' +
      '.rp-q-tinfo{min-width:0;flex:1;line-height:1.25;}' +
      '.rp-q-tclub{font-size:0.8rem;font-weight:800;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
      '.rp-q-tnick{font-size:0.72rem;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
      '.rp-q-tag{padding:2px 8px;border-radius:999px;font-size:0.68rem;font-weight:800;white-space:nowrap;flex-shrink:0;}' +
      '.rp-q-tag.is-free{background:#dcfce7;color:#15803d;border:1px solid #86efac;}' +
      '.rp-q-tag.is-live{background:#fee2e2;color:#b91c1c;border:1px solid #fca5a5;}' +
      '.rp-q-tag.is-called{background:#dbeafe;color:#1d4ed8;border:1px solid #93c5fd;}' +
      '.rp-q-vs{font-size:0.72rem;font-weight:900;color:#94a3b8;text-align:center;}' +
      '.rp-q-actions{display:flex;align-items:center;justify-content:flex-end;gap:5px;flex-wrap:wrap;}' +
      '.rp-q-actions .rp-btn.is-primary{background:#1e2a5a;border-color:#1e2a5a;color:#fff;}' +
      '.rp-q-wait{display:inline-flex;align-items:center;gap:5px;padding:6px 12px;border-radius:999px;font-size:0.74rem;font-weight:800;background:#fffbeb;color:#b45309;border:1px solid #fcd34d;white-space:nowrap;}' +
      '.rp-q-def{display:inline-flex;align-items:center;gap:5px;padding:6px 12px;border-radius:999px;font-size:0.74rem;font-weight:800;background:#fee2e2;color:#b91c1c;border:1px solid #fca5a5;white-space:nowrap;}' +
      '@media(max-width:860px){.rp-q-teams{grid-template-columns:1fr;gap:6px;}.rp-q-vs{display:none;}.rp-q-actions{width:100%;justify-content:flex-end;border-top:1px dashed #e2e8f0;padding-top:8px;}}';
    document.head.appendChild(st);
  };

  window.renderCourtControlPage = function(skipFetch) {
    window.ensureCourtControlStyles_();
    const grid = document.getElementById('ccCourtsGrid');
    const queueBox = document.getElementById('ccReadyQueueList');
    if (!grid || !queueBox) return;

    if (typeof smStartRealtimePoll_ === 'function') smStartRealtimePoll_();
    if (typeof SM_STATE !== 'undefined' && !SM_STATE.controlLoaded && !skipFetch && typeof smFetchControlData_ === 'function') {
      smFetchControlData_(true);
    }

    const canManage = (typeof isManagerRole_ === 'function') ? isManagerRole_() : false;
    const isAdmin = (typeof smIsAdminRole_ === 'function') ? smIsAdminRole_() : canManage;
    const allMatches = (typeof DB !== 'undefined' && Array.isArray(DB.matches)) ? DB.matches : [];
    const courtNames = window.smGetCourtNamesClient_();
    const cStatesObj = (typeof SM_STATE !== 'undefined' && SM_STATE.courtStates && SM_STATE.courtStates.courts && Object.keys(SM_STATE.courtStates.courts).length)
      ? SM_STATE.courtStates
      : (typeof smComputeFallbackCourtStates_ === 'function' ? smComputeFallbackCourtStates_(allMatches, courtNames) : { courts: {} });

    const matchById = {};
    allMatches.forEach(function(m) { matchById[String(m.matchId)] = m; });
    const qNoMap = (typeof buildSortedMatchNoMap_ === 'function') ? buildSortedMatchNoMap_(allMatches).map : {};

    grid.classList.add('rp-courts-grid');

    const getTeamInfo = function(m, side) {
      const raw = side === 'A' ? m.teamA : m.teamB;
      const clean = (typeof stripSeedBadge_ === 'function') ? stripSeedBadge_(raw || '-') : (raw || '-');
      const isD = (typeof isDoubleCategory === 'function') ? isDoubleCategory(m.category) : false;
      const det = (typeof getTeamDetailsFromPlayers === 'function')
        ? getTeamDetailsFromPlayers(clean, side === 'A' ? m.avatarA1 : m.avatarB1, side === 'A' ? m.avatarA2 : m.avatarB2, m.category)
        : null;
      const club = (det && det.club && det.club !== 'อิสระ') ? det.club : 'อิสระ';
      const players = (det && det.p1) ? (isD && det.p2 ? (det.p1 + ' / ' + det.p2) : det.p1) : clean;
      const av1 = det && det.av1 ? '<img src="' + ccEsc_(det.av1) + '" alt="">' : '';
      const av2 = (isD && det && det.p2 && det.av2) ? '<img src="' + ccEsc_(det.av2) + '" alt="">' : '';
      return { club: club, players: players, avHtml: av1 + av2 };
    };

    const autoOn = (typeof SM_STATE !== 'undefined' && SM_STATE.config) ? !!SM_STATE.config.autoDispatch : true;
    const topAct = document.getElementById('ccTopActions');
    if (topAct) {
      topAct.innerHTML = canManage
        ? '<button type="button" class="rp-btn ' + (autoOn ? 'is-on' : '') + '" onclick="smToggleAutoDispatch()">' + (autoOn ? '● Auto: ON' : '○ Auto: OFF') + '</button>' +
          '<button type="button" class="rp-btn is-primary" onclick="smTriggerAutoAllocate()">⚡ จ่ายคอร์ทอัตโนมัติ</button>' +
          '<button type="button" class="rp-btn" onclick="smTriggerRecalcTimes()">🕒 ปรับเวลา</button>'
        : '';
    }

    const idleCourts = [];
    let idleCnt = 0, calledCnt = 0, liveCnt = 0, pausedCnt = 0;

    grid.innerHTML = courtNames.map(function(cn) {
      const cs = (cStatesObj.courts && cStatesObj.courts[cn]) || { court: cn, state: 'IDLE', matchId: '', reason: '' };
      const st = String(cs.state || 'IDLE').toUpperCase();
      const m = cs.matchId ? matchById[String(cs.matchId)] : null;
      let cls = 'is-idle', label = 'ว่าง';
      if (st === 'LIVE') { cls = 'is-live'; label = 'Playing'; liveCnt++; }
      else if (st === 'CALLED') { cls = 'is-called'; label = 'รอเรียก'; calledCnt++; }
      else if (st === 'PAUSED') { cls = 'is-paused'; label = 'พักสนาม'; pausedCnt++; }
      else if (st === 'CLOSED') { cls = 'is-closed'; label = 'ปิดสนาม'; pausedCnt++; }
      else { idleCnt++; idleCourts.push(cn); }

      const gearBtn = canManage
        ? '<button type="button" class="rp-btn is-icon" title="ตั้งค่าสนาม" onclick="event.stopPropagation(); smOpenCourtControlModal(\'' + ccJs_(cn) + '\')">⚙️</button>'
        : '';

      if (m) {
        const qNo = parseInt(m.queueOrder, 10) || qNoMap[String(m.matchId)] || '-';
        const infoA = getTeamInfo(m, 'A');
        const infoB = getTeamInfo(m, 'B');
        const scoreTxt = (typeof smGetCourtLiveScoreText_ === 'function') ? smGetCourtLiveScoreText_(m) : (m.scoreSummary || '0-0');
        const ruleTxt = (typeof smFormatRulePill_ === 'function') ? smFormatRulePill_(m) : '';
        const umpName = String(m.assignedUmpireName || m.assignedUmpireId || '').trim();
        const deferBtn = (isAdmin && m.status !== 'Finished')
          ? '<button type="button" class="rp-btn is-defer is-icon" title="ตกค้าง / เลื่อนแมตช์" onclick="event.stopPropagation(); smToggleDeferredMatch(\'' + ccJs_(m.matchId) + '\', true)">⏸</button>'
          : '';
        const moveBtn = canManage
          ? '<button type="button" class="rp-btn is-icon" title="ย้าย/สลับสนาม" onclick="event.stopPropagation(); smOpenMatchControlModal(\'' + ccJs_(m.matchId) + '\')">⇄</button>'
          : '';

        return '<div class="rp-court-card ' + cls + '">' +
          '<div class="rp-c-head">' +
            '<div><div class="rp-c-name">' + ccEsc_(cn) + '</div><div class="rp-c-meta">คิว ' + qNo + ' • ' + ccEsc_(m.category || '') + ' • ' + ccEsc_(m.time || '-') + '</div></div>' +
            '<span class="rp-pill ' + cls + '">' + (st === 'LIVE' ? '<span class="rp-dot"></span>' : '') + label + '</span>' +
          '</div>' +
          '<div class="rp-vs-grid">' +
            '<div class="rp-side"><div class="rp-side-top"><span class="rp-avs">' + infoA.avHtml + '</span><span class="rp-club">' + ccEsc_(infoA.club) + '</span></div><div class="rp-players">' + ccEsc_(infoA.players) + '</div></div>' +
            '<div class="rp-score-box"><span class="rp-score-num">' + ccEsc_(scoreTxt) + '</span>' + (ruleTxt ? '<span class="rp-rule-txt">' + ccEsc_(ruleTxt) + '</span>' : '') + '</div>' +
            '<div class="rp-side is-b"><div class="rp-side-top"><span class="rp-avs">' + infoB.avHtml + '</span><span class="rp-club">' + ccEsc_(infoB.club) + '</span></div><div class="rp-players">' + ccEsc_(infoB.players) + '</div></div>' +
          '</div>' +
          '<div class="rp-c-foot">' +
            '<span class="rp-ump">' + (umpName ? ('👤 ' + ccEsc_(umpName)) : '⚠️ ยังไม่ระบุกรรมการ') + '</span>' +
            '<div class="rp-c-btns">' +
              '<button type="button" class="rp-btn is-primary" onclick="event.stopPropagation(); openMatchInUmpire(\'' + ccJs_(m.matchId) + '\')">🏸 ตัดสิน</button>' +
              deferBtn + moveBtn + gearBtn +
            '</div>' +
          '</div>' +
        '</div>';
      }

      return '<div class="rp-court-card ' + cls + '">' +
        '<div class="rp-c-head"><span class="rp-c-name">' + ccEsc_(cn) + '</span><span class="rp-pill ' + cls + '">' + label + '</span></div>' +
        '<div class="rp-idle-box">' +
          '<div>' + (cs.reason ? ccEsc_(cs.reason) : (st === 'IDLE' ? 'พร้อมรับคิวถัดไป' : 'งดจ่ายคิวชั่วคราว')) + '</div>' +
          (canManage && st === 'IDLE'
            ? '<button type="button" class="rp-btn is-primary" onclick="smOpenQuickCourtAssignModal(\'' + ccJs_(cn) + '\')">+ เลือกคิวลงสนาม</button>'
            : '') +
        '</div>' +
        '<div class="rp-c-foot"><span class="rp-ump">สถานะสนาม</span><div class="rp-c-btns">' + gearBtn + '</div></div>' +
      '</div>';
    }).join('');

    const sumEl = document.getElementById('ccCourtsSummary');
    if (sumEl) sumEl.textContent = 'ว่าง ' + idleCnt + ' • รอเรียก ' + calledCnt + ' • แข่งอยู่ ' + liveCnt + ' • พัก/ปิด ' + pausedCnt;

    // กรองคิวรอ
    const catSel = document.getElementById('ccCatFilter');
    if (catSel && catSel.options.length <= 1) {
      const cats = (typeof getCategoryList === 'function') ? getCategoryList() : (DB.categories || []);
      catSel.innerHTML = '<option value="ALL">ทุกประเภท</option>' + cats.map(function(c) {
        return '<option value="' + ccEsc_(c.code) + '">' + ccEsc_(c.code) + ' — ' + ccEsc_(c.name || c.code) + '</option>';
      }).join('');
    }
    const catF = (catSel && catSel.value) || 'ALL';
    const qStr = ((document.getElementById('ccSearchInput') || {}).value || '').trim().toLowerCase();

    const sorted = allMatches.slice().sort(function(a, b) {
      const da = (typeof smExtractDayNo_ === 'function') ? smExtractDayNo_(a) : 1;
      const db = (typeof smExtractDayNo_ === 'function') ? smExtractDayNo_(b) : 1;
      if (da !== db) return da - db;
      return (parseInt(a.queueOrder, 10) || 999999) - (parseInt(b.queueOrder, 10) || 999999);
    });

    const queueItems = [];
    sorted.forEach(function(m, idx) {
      if (m.status !== 'Scheduled') return;
      if ((typeof smHasCourt_ === 'function' && (smHasCourt_(m.assignedCourt) || smHasCourt_(m.court)))) return;
      if (!m.teamA || !m.teamB || m.teamA === 'BYE' || m.teamB === 'BYE' || String(m.teamA).indexOf('รอผู้ชนะ') !== -1) return;
      if (catF !== 'ALL' && String(m.category || '').toUpperCase() !== catF) return;
      const qNo = parseInt(m.queueOrder, 10) || qNoMap[String(m.matchId)] || (idx + 1);
      const hay = ['คิว ' + qNo, m.matchId, m.category, m.teamA, m.teamB].join(' ').toLowerCase();
      if (qStr && hay.indexOf(qStr) === -1) return;

      const isDef = (typeof smIsDeferredMatch_ === 'function' && smIsDeferredMatch_(m)) || !!(m.holdReason && String(m.holdReason).trim());
      const confs = (!isDef && typeof smFindActivePlayerConflicts_ === 'function') ? smFindActivePlayerConflicts_(m.matchId, idleCourts[0] || 'Court 1') : [];
      queueItems.push({ m: m, qNo: qNo, state: isDef ? 'DEF' : (confs.length ? 'BUSY' : 'READY') });
    });

    // แถบ Next Match คั่นกลางระหว่างสนามกับคิวรอ
    let nextBar = document.getElementById('rpNextMatchBar');
    if (!nextBar) {
      nextBar = document.createElement('div');
      nextBar.id = 'rpNextMatchBar';
      nextBar.className = 'rp-next-bar';
      queueBox.parentNode.insertBefore(nextBar, queueBox);
    }
    const nextReady = queueItems.find(function(x) { return x.state === 'READY'; });
    if (nextReady) {
      const nm = nextReady.m;
      nextBar.innerHTML =
        '<div><div class="rp-next-lbl">→ Next Match • คิว ' + nextReady.qNo + ' (' + ccEsc_(nm.category) + ')</div>' +
        '<div class="rp-next-teams">' + ccEsc_(stripSeedBadge_(nm.teamA)) + ' <span style="color:#64748b;">VS</span> ' + ccEsc_(stripSeedBadge_(nm.teamB)) + '</div></div>' +
        (canManage && idleCourts.length
          ? '<button type="button" class="rp-btn is-primary" onclick="ccAssignToCourt_(\'' + ccJs_(nm.matchId) + '\', \'' + ccJs_(idleCourts[0]) + '\', this)">⚡ ลง ' + ccEsc_(idleCourts[0]) + '</button>'
          : '<span class="rp-c-meta">' + (idleCourts.length ? 'พร้อมลงสนาม' : 'รอสนามว่าง') + '</span>');
    } else {
      nextBar.innerHTML = '<div><div class="rp-next-lbl">→ Next Match</div><div class="rp-c-meta">ไม่มีคิวพร้อมลงสนามในขณะนี้</div></div>';
    }

    const qSumEl = document.getElementById('ccQueueSummary');
    if (qSumEl) {
      const rCnt = queueItems.filter(function(x) { return x.state === 'READY'; }).length;
      const bCnt = queueItems.filter(function(x) { return x.state === 'BUSY'; }).length;
      qSumEl.textContent = 'Waiting Queue (' + queueItems.length + ') • พร้อม ' + rCnt + ' • รอนักกีฬา ' + bCnt;
    }

    const ccStripSeed_ = (typeof stripSeedBadge_ === 'function')
      ? stripSeedBadge_
      : function(v) { return String(v || '').replace(/^\s*\[[^\]]+\]\s*/, '').trim(); };

    const activeCourtsBusy_ = [];
    courtNames.forEach(function(cn) {
      const cs = cStatesObj.courts && cStatesObj.courts[cn];
      if (!cs || !cs.matchId) return;
      const stCode = String(cs.state || '').toUpperCase();
      if (stCode !== 'LIVE' && stCode !== 'CALLED') return;
      const am = matchById[String(cs.matchId)];
      if (!am) return;
      const players = (ccStripSeed_(am.teamA) + ' / ' + ccStripSeed_(am.teamB))
        .split('/')
        .map(function(x) { return String(x || '').trim().toLowerCase(); })
        .filter(Boolean);
      activeCourtsBusy_.push({
        court: cn,
        state: stCode,
        teamAId: String(am.teamAId || ''),
        teamBId: String(am.teamBId || ''),
        players: players
      });
    });

    const findSideBusy_ = function(m, side) {
      const tId = String(side === 'A' ? (m.teamAId || '') : (m.teamBId || ''));
      const tName = ccStripSeed_(side === 'A' ? m.teamA : m.teamB);
      const sidePlayers = tName.split('/').map(function(x) { return String(x || '').trim().toLowerCase(); }).filter(Boolean);
      for (let i = 0; i < activeCourtsBusy_.length; i++) {
        const ac = activeCourtsBusy_[i];
        if (tId && (ac.teamAId === tId || ac.teamBId === tId)) return ac;
        for (let j = 0; j < sidePlayers.length; j++) {
          if (ac.players.indexOf(sidePlayers[j]) !== -1) return ac;
        }
      }
      return null;
    };

    const renderQueueSide_ = function(m, side, info, busy) {
      let cls = 'is-free';
      let tagHtml = '<span class="rp-q-tag is-free">🟢 ว่าง</span>';
      if (busy) {
        if (busy.state === 'LIVE') {
          cls = 'is-live';
          tagHtml = '<span class="rp-q-tag is-live">🔴 ติด ' + ccEsc_(busy.court) + '</span>';
        } else {
          cls = 'is-called';
          tagHtml = '<span class="rp-q-tag is-called">🔵 ติด ' + ccEsc_(busy.court) + '</span>';
        }
      }
      const avHtml = info.avHtml || '<span class="rp-q-av-empty">👤</span>';
      const titleTxt = (info.club || 'อิสระ') + ' — ' + (info.players || '-');
      return '<div class="rp-q-tbox ' + cls + '" title="' + ccEsc_(titleTxt) + '">' +
        '<span class="rp-q-avs">' + avHtml + '</span>' +
        '<div class="rp-q-tinfo">' +
          '<div class="rp-q-tclub">' + ccEsc_(info.club || 'อิสระ') + '</div>' +
          '<div class="rp-q-tnick">' + ccEsc_(info.players || '-') + '</div>' +
        '</div>' +
        tagHtml +
      '</div>';
    };

    let readyCnt_ = 0;
    let waitCnt_ = 0;
    let defCnt_ = 0;

    const rowsHtml_ = queueItems.slice(0, 35).map(function(it) {
      const m = it.m;
      const infoA = getTeamInfo(m, 'A');
      const infoB = getTeamInfo(m, 'B');
      const isDef = it.state === 'DEF';
      const busyA = isDef ? null : findSideBusy_(m, 'A');
      const busyB = isDef ? null : findSideBusy_(m, 'B');
      const isSideBusy = !!(busyA || busyB);

      let rowCls = 'rp-q-row';
      let rightHtml = '';

      const qDeferBtn = isAdmin
        ? '<button type="button" class="rp-btn is-defer" onclick="smToggleDeferredMatch(\'' + ccJs_(m.matchId) + '\', true)">⏸ ตกค้าง/เลื่อน</button>'
        : '';

      if (isDef) {
        defCnt_++;
        rowCls += ' is-def';
        rightHtml = '<span class="rp-q-def">🔴 ตกค้าง</span>' +
          (isAdmin ? '<button type="button" class="rp-btn" onclick="smToggleDeferredMatch(\'' + ccJs_(m.matchId) + '\', false)">↩ ปลด</button>' : '');
      } else if (isSideBusy) {
        waitCnt_++;
        rowCls += ' is-busy';
        rightHtml = '<span class="rp-q-wait">⏳ รอนักกีฬา (ข้ามชั่วคราว)</span>' + qDeferBtn;
      } else {
        readyCnt_++;
        const assignBtns = (canManage && idleCourts.length)
          ? idleCourts.map(function(cn) {
              return '<button type="button" class="rp-btn is-primary" onclick="ccAssignToCourt_(\'' + ccJs_(m.matchId) + '\', \'' + ccJs_(cn) + '\', this)">ลง ' + ccEsc_(cn) + '</button>';
            }).join('')
          : '<span class="rp-q-tag is-free">' + (idleCourts.length ? 'พร้อมลงสนาม' : 'รอสนามว่าง') + '</span>';
        rightHtml = assignBtns + qDeferBtn;
      }

      const grpLabel = (typeof smExtractGroupLabel_ === 'function' && smExtractGroupLabel_(m))
        ? ('แบ่ง' + smExtractGroupLabel_(m))
        : (m.category || '-');

      return '<div class="' + rowCls + '">' +
        '<div class="rp-q-meta">' +
          '<span class="rp-q-no">คิว ' + it.qNo + '</span>' +
          '<span class="rp-q-cat">' + ccEsc_(m.category || '-') + '</span>' +
          '<span class="rp-q-cat">' + ccEsc_(grpLabel) + '</span>' +
        '</div>' +
        '<div class="rp-q-teams">' +
          renderQueueSide_(m, 'A', infoA, busyA) +
          '<span class="rp-q-vs">VS</span>' +
          renderQueueSide_(m, 'B', infoB, busyB) +
        '</div>' +
        '<div class="rp-q-actions">' + rightHtml + '</div>' +
      '</div>';
    }).join('');

    const sumLine_ = '<div class="rp-q-summary">' +
      'พร้อมลงสนาม ' + readyCnt_ + ' คู่ • รอนักกีฬา ' + waitCnt_ + ' คู่' +
      (defCnt_ > 0 ? (' • ตกค้าง ' + defCnt_ + ' คู่') : '') +
      ' • สนามว่าง: ' + (idleCourts.length ? idleCourts.join(', ') : 'ไม่มี') +
    '</div>';

    queueBox.className = 'rp-queue-chips';
    queueBox.innerHTML = rowsHtml_
      ? (sumLine_ + rowsHtml_)
      : '<div style="padding:18px;text-align:center;color:#64748b;background:#ffffff;border:1px dashed #cbd5e1;border-radius:14px;font-size:0.85rem;">ไม่มีคิวรอในขณะนี้</div>';
  };
})();