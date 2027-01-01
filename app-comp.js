
/* ============================================================================
   BAD WEB — ScriptComp.html (ไฟล์หน้าเว็บ 4/4 — ฉบับเต็มรวม 3 จุดที่แก้แล้ว)
   Draw (No Seeding), Group DnD, Bracket, Schedule & Conflict Check,
   Standings, Live TV, Protected Umpire Console, Offline Queue,
   Assignment, Certify/Unlock, Podium, Report CSV & Analytics
   ============================================================================ */

let GROUP_STATE_V2 = { cat: 'MS', buckets: [], locked: false, audit: [] };
let DRAGGED_GROUP_ITEM_V2 = null;
let scheduleUmpireDirLoadedAt_ = 0;
let isBulkSaving_ = false;
function formatFullTeamLabel_(teamName, catCode, fb1, fb2) {
  const clean = stripSeedBadge_(teamName || '-');
  if (!clean || clean === 'BYE' || clean.indexOf('รอผู้ชนะ') !== -1 || clean.indexOf('ผู้แพ้') !== -1) {
    return { club: clean, playersText: '', fullLine: clean, p1: '', p2: '', det: null };
  }
  const isD = isDoubleCategory(catCode);
  const det = getTeamDetailsFromPlayers(clean, fb1, fb2, catCode);
  const club = (det && det.club && det.club !== 'อิสระ') ? det.club : '';
  const p1 = (det && det.p1) ? det.p1 : clean;
  const p2 = (isD && det && det.p2) ? det.p2 : '';
  const playersText = p2 ? (p1 + ' / ' + p2) : p1;
  const fullLine = club ? (club + ' (' + playersText + ')') : playersText;
  return { club: club, playersText: playersText, fullLine: fullLine, p1: p1, p2: p2, det: det };
}

document.addEventListener('dragend', function() { DRAGGED_GROUP_ITEM_V2 = null; });

/* ================= 1. DRAW ENGINE (NO SEEDING) & GROUP DND ================= */

function shuffleArray(arr) {
  const c = arr.slice();
  for (let i = c.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = c[i]; c[i] = c[j]; c[j] = t;
  }
  return c;
}

function getEligiblePlayersForDraw_(cat) {
  const target = String(cat || '').trim().toUpperCase();
  return (DB.players || []).filter(function(p) {
    const okCat = String(p.category || '').trim().toUpperCase() === target;
    const okVerify = String(p.verifyStatus || 'รอตรวจสอบ').trim() === 'ผ่าน';
    const okPay = String(p.payStatus || 'ยังไม่ชำระ').trim() === 'ชำระเงินแล้ว';
    return okCat && okVerify && okPay;
  });
}

function hasRealResults_(cat) {
  const target = String(cat || '').trim().toUpperCase();
  return (DB.matches || []).some(function(m) {
    return String(m.category || '').trim().toUpperCase() === target && (
      m.status === 'Live' ||
      String(m.certified || '').toLowerCase() === 'yes' ||
      (m.status === 'Finished' && m.scoreSummary !== 'ชนะบาย (BYE)')
    );
  });
}

function formatEntryObj(p, cat) {
  if (!p) return { name: 'BYE', teamId: '' };
  const isD = isDoubleCategory(cat);
  const base = (isD && p.name2) ? (p.name1 + ' / ' + p.name2) : p.name1;
  return { name: String(base || '').trim(), teamId: p.teamId || '' };
}

function toggleDrawFormatOptions() {
  const fmt = (document.getElementById('drawFormatSelect') || {}).value || 'SMART_DYNAMIC_BRACKET';
  const gBox = document.getElementById('groupOptionsBox');
  const qBox = document.getElementById('qualifyingOptionsBox');
  if (gBox) gBox.style.display = fmt === 'GROUP_KNOCKOUT' ? 'block' : 'none';
  if (qBox) qBox.style.display = fmt === 'QUALIFYING_MAIN' ? 'block' : 'none';
  updateDrawPreviewInfo();
}

function updateDrawPreviewInfo() {
  const sel = document.getElementById('drawCategorySelect');
  const ban = document.getElementById('drawPlayerCountBanner');
  if (!sel || !ban) return;
  const cat = sel.value;
  const allInCat = (DB.players || []).filter(function(p) { return String(p.category).toUpperCase() === String(cat).toUpperCase(); });
  const pool = getEligiblePlayersForDraw_(cat);
  const blocked = allInCat.length - pool.length;
  const catName = getCategoryLabel_(cat);

  if (pool.length < 2) {
    ban.style.background = '#fee2e2';
    ban.style.color = '#991b1b';
    ban.innerHTML = '⚠️ รุ่น <b>' + esc(catName) + '</b>: มีทีมพร้อมจัดสาย <b>' + pool.length + '</b> ทีม (คัดออก ' + blocked + ' ทีมที่ยังไม่ผ่าน/ยังไม่ชำระ)';
  } else {
    ban.style.background = '#dcfce7';
    ban.style.color = '#166534';
    ban.innerHTML = '✅ รุ่น <b>' + esc(catName) + '</b>: พร้อมสุ่มจัดสาย <b>' + pool.length + '</b> ทีม (สุ่มเท่าเทียม ไม่มีมือวาง • คัดออก ' + blocked + ' ทีม)';
  }
}

function assignCourtsAndNonOverlappingTimes(rawMatches, courtsTotal, startTimeStr, durationMins, clearCat, restMins) {
  const occCourtTime = {};
  const playerBusyUntil = {};
  const courtNames = getConfiguredCourtsList_().slice(0, courtsTotal);
  while (courtNames.length < courtsTotal) courtNames.push('Court ' + (courtNames.length + 1));

  const toMin = function(tStr) {
    const p = String(tStr || '09:00').split(':');
    return (parseInt(p[0], 10) || 9) * 60 + (parseInt(p[1], 10) || 0);
  };
  const fmtMin = function(m) {
    return (Math.floor(m / 60) % 24).toString().padStart(2, '0') + ':' + (m % 60).toString().padStart(2, '0');
  };

  (DB.matches || []).forEach(function(e) {
    if (clearCat && String(e.category).toUpperCase() === String(clearCat).toUpperCase()) return;
    if (e.court && e.time && e.time !== '-') {
      occCourtTime[String(e.court).trim() + '|' + String(e.time).trim()] = true;
    }
  });

  const baseMin = toMin(startTimeStr);
  const nextCourtMin = {};
  courtNames.forEach(function(cn) { nextCourtMin[cn] = baseMin; });
  const gap = Math.max(0, Number(restMins || 0));
  let cursor = 0;

  return rawMatches.map(function(m) {
    if (m.teamA === 'BYE' || m.teamB === 'BYE') {
      m.court = 'ชนะบาย (BYE)';
      m.time = '-';
      m.scheduledDuration = durationMins;
      return m;
    }
    const pNames = getMatchPlayerNames_(m);
    const cn = courtNames[cursor % courtNames.length];
    let cm = nextCourtMin[cn];

    for (let tries = 0; tries < 200; tries++) {
      const tf = fmtMin(cm);
      const courtBusy = !!occCourtTime[cn + '|' + tf];
      const playerConflict = pNames.some(function(pn) {
        return playerBusyUntil[pn] !== undefined && cm < playerBusyUntil[pn];
      });
      if (!courtBusy && !playerConflict) {
        occCourtTime[cn + '|' + tf] = true;
        pNames.forEach(function(pn) { playerBusyUntil[pn] = cm + durationMins + gap; });
        m.court = cn;
        m.time = tf;
        m.scheduledDuration = durationMins;
        nextCourtMin[cn] = cm + durationMins;
        break;
      }
      cm += 5;
    }
    cursor++;
    return m;
  });
}

function buildDynamicSizeFullTournament(pool, cat, includeThirdPlace) {
  const shuffled = shuffleArray(pool);
  const n = shuffled.length;
  let drawSize = 2;
  while (drawSize < n && drawSize < 32) drawSize *= 2;

  const slots = new Array(drawSize).fill(null);
  const byeCount = Math.max(0, drawSize - n);

  const byePositions = {};
  for (let b = 0; b < byeCount; b++) {
    const pos = Math.min(drawSize - 1, (b * 2) + 1);
    byePositions[pos] = true;
  }
  let idxPool = 0;
  for (let i = 0; i < drawSize; i++) {
    if (!byePositions[i] && idxPool < shuffled.length) slots[i] = shuffled[idxPool++];
  }

  const rcfgs = [];
  if (drawSize >= 32) rcfgs.push({ code: 'R32', label: 'รอบ 32 ทีม (R32)', pairs: 16 });
  if (drawSize >= 16) rcfgs.push({ code: 'R16', label: 'รอบ 16 ทีม (R16)', pairs: 8 });
  if (drawSize >= 8)  rcfgs.push({ code: 'QF',  label: 'รอบก่อนรองฯ (QF)', pairs: 4 });
  if (drawSize >= 4)  rcfgs.push({ code: 'SF',  label: 'รอบรองชนะเลิศ (SF)', pairs: 2 });
  rcfgs.push({ code: 'FINAL', label: 'รอบชิงชนะเลิศ (Final)', pairs: 1 });

  const all = [];
  let prevWinners = [];

  rcfgs.forEach(function(rc, rIdx) {
    const curWinners = new Array(rc.pairs).fill(null);
    const nextRc = rcfgs[rIdx + 1] || null;

    for (let i = 0; i < rc.pairs; i++) {
      const isF = rc.code === 'FINAL';
      const mId = isF ? (cat + '-FINAL') : (cat + '-' + rc.code + '-' + (i + 1).toString().padStart(2, '0'));
      const side = isF
        ? 'รอบชิงชนะเลิศ (Final)'
        : (drawSize === 32 ? (i < rc.pairs / 2 ? 'สาย A' : 'สาย B') : 'สายหลัก');

      const nextMatchId = nextRc
        ? (nextRc.code === 'FINAL' ? (cat + '-FINAL') : (cat + '-' + nextRc.code + '-' + (Math.floor(i / 2) + 1).toString().padStart(2, '0')))
        : '';
      const nextSlot = nextRc ? (i % 2 === 0 ? 'A' : 'B') : '';
      const loserNextMatchId = (rc.code === 'SF' && includeThirdPlace) ? (cat + '-3RD') : '';

      let eA, eB;
      if (rIdx === 0) {
        eA = formatEntryObj(slots[i * 2], cat);
        eB = formatEntryObj(slots[i * 2 + 1], cat);
      } else {
        const prev = rcfgs[rIdx - 1];
        const prevIdA = cat + '-' + prev.code + '-' + (i * 2 + 1).toString().padStart(2, '0');
        const prevIdB = cat + '-' + prev.code + '-' + (i * 2 + 2).toString().padStart(2, '0');
        eA = prevWinners[i * 2] || { name: 'รอผู้ชนะ ' + prevIdA, teamId: '' };
        eB = prevWinners[i * 2 + 1] || { name: 'รอผู้ชนะ ' + prevIdB, teamId: '' };
      }

      if (eA.name !== 'BYE' && eA.name.indexOf('รอผู้ชนะ') === -1 && eB.name === 'BYE') curWinners[i] = eA;
      else if (eB.name !== 'BYE' && eB.name.indexOf('รอผู้ชนะ') === -1 && eA.name === 'BYE') curWinners[i] = eB;
      else if (eA.name === 'BYE' && eB.name === 'BYE') curWinners[i] = { name: 'BYE', teamId: '' };

      all.push({
        matchId: mId,
        round: isF ? side : (side + ' • ' + rc.label + ' (คู่ที่ ' + (i + 1) + ')'),
        stage: 'KNOCKOUT',
        roundOrder: rIdx + 1,
        bracketSlot: i + 1,
        nextMatchId: nextMatchId,
        nextSlot: nextSlot,
        loserNextMatchId: loserNextMatchId,
        court: 'Court 1',
        time: '09:00',
        category: cat,
        teamA: eA.name,
        teamAId: eA.teamId,
        teamB: eB.name,
        teamBId: eB.teamId
      });
    }
    prevWinners = curWinners;
  });

  if (includeThirdPlace && drawSize >= 4) {
    all.push({
      matchId: cat + '-3RD',
      round: 'รอบชิงอันดับ 3 (3rd Place)',
      stage: 'KNOCKOUT',
      roundOrder: rcfgs.length,
      bracketSlot: 2,
      nextMatchId: '',
      nextSlot: '',
      loserNextMatchId: '',
      court: 'Court 1',
      time: '09:00',
      category: cat,
      teamA: 'ผู้แพ้ ' + cat + '-SF-01',
      teamAId: '',
      teamB: 'ผู้แพ้ ' + cat + '-SF-02',
      teamBId: ''
    });
  }

  return all;
}

function buildGroupRoundRobinMatches(pool, cat, reqGroups) {
  const ordered = shuffleArray(pool);
  const gc = Math.min(reqGroups, Math.max(1, Math.floor(ordered.length / 2)));
  const groups = Array.from({ length: gc }, function() { return []; });

  ordered.forEach(function(p, idx) {
    const key = teamDupKey_(p);
    let target = -1;
    for (let offset = 0; offset < gc; offset++) {
      const cand = (idx + offset) % gc;
      if (!groups[cand].some(function(t) { return teamDupKey_(t) === key; })) {
        target = cand;
        break;
      }
    }
    if (target === -1) {
      let minIdx = 0;
      for (let k = 1; k < gc; k++) if (groups[k].length < groups[minIdx].length) minIdx = k;
      groups[minIdx].push(p);
    } else {
      groups[target].push(p);
    }
  });

  const out = [];
  const gn = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  let cnt = 1;
  groups.forEach(function(mem, gIdx) {
    for (let i = 0; i < mem.length; i++) {
      for (let j = i + 1; j < mem.length; j++) {
        const eA = formatEntryObj(mem[i], cat);
        const eB = formatEntryObj(mem[j], cat);
        out.push({
          matchId: cat + '-G' + gn[gIdx] + (cnt++).toString().padStart(2, '0'),
          round: 'รอบแบ่งกลุ่ม Group ' + gn[gIdx],
          stage: 'GROUP',
          court: 'Court 1',
          time: '09:00',
          category: cat,
          teamA: eA.name,
          teamAId: eA.teamId,
          teamB: eB.name,
          teamBId: eB.teamId
        });
      }
    }
  });
  return out;
}

function previewBwfDraw() {
  lastGeneratedDrawMatches = [];
  const prevBox = document.getElementById('drawPreviewContainer');
  if (prevBox) prevBox.innerHTML = '';

  const cat = document.getElementById('drawCategorySelect').value;
  const fmt = document.getElementById('drawFormatSelect').value;
  const courts = Number(document.getElementById('drawCourtCountSelect').value || 4);
  const startT = document.getElementById('drawStartTime').value || '09:00';
  const dur = Number(document.getElementById('drawMatchDuration').value || 30);
  const restM = Number((document.getElementById('drawRestMinutes') || {}).value || 0);
  const thirdPlace = !!(document.getElementById('drawThirdPlaceCheckbox') && document.getElementById('drawThirdPlaceCheckbox').checked);
  const clr = document.getElementById('drawClearOldCheckbox').checked ? cat : '';

  const pool = getEligiblePlayersForDraw_(cat);
  if (pool.length < 2) {
    showToast('รุ่น ' + cat + ' ต้องมีทีมที่ "ผ่าน" และ "ชำระเงินแล้ว" อย่างน้อย 2 ทีม', 'warning');
    return;
  }

  let raw = [];
  if (fmt === 'SMART_DYNAMIC_BRACKET') {
    if (pool.length > 32) { showToast('สาย Knockout รองรับสูงสุด 32 ทีม (ปัจจุบัน ' + pool.length + ' ทีม)', 'error'); return; }
    raw = buildDynamicSizeFullTournament(pool, cat, thirdPlace);
  } else if (fmt === 'GROUP_KNOCKOUT') {
    raw = buildGroupRoundRobinMatches(pool, cat, Number(document.getElementById('drawGroupCount').value || 2));
  } else {
    const dc = Math.min(pool.length, Number(document.getElementById('drawMainDirectCount').value || 6));
    const shuffled = shuffleArray(pool);
    const mainP = shuffled.slice(0, dc);
    const qualP = shuffled.slice(dc);
    let qt = 0;
    for (let i = 0; i < qualP.length; i += 2) {
      if (qualP[i] && qualP[i + 1]) {
        qt++;
        const eA = formatEntryObj(qualP[i], cat);
        const eB = formatEntryObj(qualP[i + 1], cat);
        raw.push({
          matchId: cat + '-Q' + qt,
          round: 'รอบคัดเลือก (Q' + qt + ')',
          stage: 'QUALIFYING',
          court: 'Court 1',
          time: '09:00',
          category: cat,
          teamA: eA.name,
          teamAId: eA.teamId,
          teamB: eB.name,
          teamBId: eB.teamId
        });
      } else if (qualP[i]) {
        mainP.push(qualP[i]);
      }
    }
    for (let q = 1; q <= qt; q++) {
      mainP.push({ id: 'Q' + q, category: cat, name1: 'รอผู้ชนะ ' + cat + '-Q' + q, name2: '' });
    }
    if (mainP.length > 32) { showToast('สายหลักเกิน 32 ทีม', 'error'); return; }
    raw = raw.concat(buildDynamicSizeFullTournament(mainP, cat, thirdPlace));
  }

  lastGeneratedDrawMatches = assignCourtsAndNonOverlappingTimes(raw, courts, startT, dur, clr, restM);

  let h = '<div class="card"><div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:12px;">' +
    '<h3>👁️ ผลจำลองการจับสลาก (' + lastGeneratedDrawMatches.length + ' คู่)</h3>' +
    '<button type="button" class="btn btn-success" onclick="savePreviewedDrawToSheet()">💾 ยืนยันบันทึกและเปิดแผนผัง</button></div>' +
    '<div class="table-responsive"><table><thead><tr><th>รหัส</th><th>รอบ</th><th>สนาม</th><th>เวลา</th><th>ฝ่าย A</th><th>VS</th><th>ฝ่าย B</th></tr></thead><tbody>';
  lastGeneratedDrawMatches.forEach(function(m) {
    h += '<tr><td><b>' + esc(m.matchId) + '</b></td><td>' + esc(m.round) + '</td><td><span class="badge badge-navy">' + esc(m.court) + '</span></td><td><b>' + esc(m.time) + '</b></td><td><b>' + esc(m.teamA) + '</b></td><td style="color:#64748b;">vs</td><td><b>' + esc(m.teamB) + '</b></td></tr>';
  });
  if (prevBox) prevBox.innerHTML = h + '</tbody></table></div></div>';
}

function executeAndSaveBwfDraw() {
  previewBwfDraw();
  if (lastGeneratedDrawMatches.length) savePreviewedDrawToSheet();
}

function savePreviewedDrawToSheet() {
  if (isBulkSaving_ || !lastGeneratedDrawMatches.length) return;
  const list = lastGeneratedDrawMatches;
  const cat = list[0].category;
  if (document.getElementById('drawCategorySelect').value !== cat) {
    showToast('ผลจำลองนี้เป็นของรุ่น ' + cat + ' กรุณากดสุ่มจำลองใหม่', 'warning');
    return;
  }
  const clr = document.getElementById('drawClearOldCheckbox').checked ? cat : '';
  if (clr && hasRealResults_(cat)) {
    showToast('รุ่น ' + cat + ' มีผลการแข่งขันแล้ว ไม่อนุญาตให้ล้างตารางเดิม', 'error');
    return;
  }
  const oldCnt = (DB.matches || []).filter(function(m) { return String(m.category).toUpperCase() === cat; }).length;
  if (clr && oldCnt > 0 && !confirm('ยืนยันแทนที่ตารางเดิมของรุ่น ' + cat + ' จำนวน ' + oldCnt + ' คู่?')) return;

  isBulkSaving_ = true;
  pendingWrites++;
  updateSyncBadge_('💾 กำลังบันทึกสายการแข่งขัน...', 'syncing');

  google.script.run
    .withSuccessHandler(function(res) {
      isBulkSaving_ = false;
      pendingWrites = Math.max(0, pendingWrites - 1);
      lastGeneratedDrawMatches = [];
      handleServerResponse(res);
      const bf = document.getElementById('bracketCatFilter'); if (bf) bf.value = cat;
      const sf = document.getElementById('scheduleCatFilter'); if (sf) sf.value = cat;
      activeBracketHalf = 'A';
      showToast('สร้างและบันทึกสายการแข่งขันรุ่น ' + cat + ' เรียบร้อยแล้ว', 'success');
      currentBracketViewCat = cat;
      navigateTo('bracketPage');
    })
    .withFailureHandler(function(e) {
      isBulkSaving_ = false;
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .createMatchesBulk(list, clr, getToken_());
}

/* ================= TRANSPARENT GROUP DRAW & MANAGEMENT (STEPS 1–6) ================= */

const GD_STATE = {
  cat: '',
  groupCount: 2,
  quotaMode: 'AUTO',
  manualQuotas: [],
  targetQuotas: [],
  dragFrom: null,
  manualMoves: [],
  rosterExpanded: true,
  historyOpen: false,
  fullscreen: false,
  phase: 'IDLE', // IDLE | DRAWING | DRAWN | CONFIRMED
  buckets: [],
  queue: [],
  revealedCount: 0,
  drawOrder: [],
  currentReveal: null,
  isPlaying: false,
  isAnimating: false,
  autoTimer: null,
  spinTimer: null,
  confirmedLock: null
};

function gdClearTimers_() {
  if (GD_STATE.autoTimer) { clearTimeout(GD_STATE.autoTimer); GD_STATE.autoTimer = null; }
  if (GD_STATE.spinTimer) { clearInterval(GD_STATE.spinTimer); GD_STATE.spinTimer = null; }
  GD_STATE.isAnimating = false;
  GD_STATE.isPlaying = false;
}

function gdIsAdmin_() {
  return !!(currentUser && String(currentUser.role || '').toUpperCase() === 'ADMIN');
}

function gdGetCat_() {
  const sel = document.getElementById('drawCategorySelect');
  if (sel && sel.value) return String(sel.value).trim().toUpperCase();
  if (DB && Array.isArray(DB.categories) && DB.categories.length && DB.categories[0].code) {
    return String(DB.categories[0].code).trim().toUpperCase();
  }
  return '';
}

function gdGetCatDisplayName_(catCode) {
  const target = String(catCode || '').trim().toUpperCase();
  const found = (DB.categories || []).find(function(c) {
    return String(c.code || '').trim().toUpperCase() === target;
  });
  const raw = (found && found.name) ? String(found.name) : target;
  return raw.replace(/\s*\([A-Za-z0-9_\-\s]+\)\s*$/, '').trim() || target;
}

function gdCleanTeamName_(p) {
  const c = String((p && p.club) || '').trim();
  return c || '-';
}

function gdPlayersText_(p) {
  if (!p) return '-';
  const n1 = String(p.name1 || '').trim();
  const n2 = String(p.name2 || '').trim();
  if (n1 && n2) return n1 + ' / ' + n2;
  return n1 || n2 || '-';
}

function gdShuffle_(arr) {
  const a = (arr || []).slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
  }
  return a;
}

// ใช้กันทีมที่ชื่อทีมเดียวกันอยู่กลุ่มเดียวกัน (ไม่แยก "อิสระ" และค่าว่าง)
function teamDupKey_(p) {
  const raw = String((p && p.club) || '').replace(/\s+/g, ' ').trim().toLowerCase();
  return (raw && raw !== 'อิสระ' && raw !== '-') ? ('CLUB:' + raw) : ('ID:' + String((p && p.id) || ''));
}

function gdParseLockJson_(catCode) {
  const target = String(catCode || '').trim().toUpperCase();
  const found = (DB.categories || []).find(function(c) {
    return String(c.code || '').trim().toUpperCase() === target;
  });
  if (!found || !found.groupLockJson) return null;
  try {
    const obj = typeof found.groupLockJson === 'string' ? JSON.parse(found.groupLockJson) : found.groupLockJson;
    return (obj && typeof obj === 'object') ? obj : null;
  } catch (e) {
    return null;
  }
}

function gdInspectCategory_(catCode) {
  const target = String(catCode || '').trim().toUpperCase();
  const allRows = (DB.players || []).filter(function(p) {
    return String(p.category || '').trim().toUpperCase() === target;
  });

  const existingEligibleSet = {};
  if (typeof getEligiblePlayersForDraw_ === 'function') {
    (getEligiblePlayersForDraw_(target) || []).forEach(function(ep) {
      if (ep && ep.id !== undefined) existingEligibleSet[String(ep.id)] = true;
    });
  } else {
    allRows.forEach(function(p) {
      if (String(p.verifyStatus || '').trim() === 'ผ่าน' &&
          String(p.payStatus || '').trim() === 'ชำระเงินแล้ว' &&
          String(p.status || 'Approved') !== 'Rejected' &&
          String(p.status || 'Approved') !== 'Withdrawn') {
        existingEligibleSet[String(p.id)] = true;
      }
    });
  }

  const seenIds = {};
  const seenTeamIds = {};
  const seenPlayerNames = {};
  const inspected = [];
  const readyTeams = [];
  let dupCount = 0;
  let notReadyCount = 0;

  allRows.forEach(function(p, idx) {
    const pid = String(p.id || '').trim();
    const tid = String(p.teamId || '').trim();
    const pNames = [
      String(p.name1 || '').replace(/\s+/g, ' ').trim().toLowerCase(),
      String(p.name2 || '').replace(/\s+/g, ' ').trim().toLowerCase()
    ].filter(Boolean);

    const reasons = [];
    let isDup = false;
    if (pid && seenIds[pid]) {
      isDup = true; reasons.push('รหัสรายการซ้ำ');
    } else if (tid && seenTeamIds[tid]) {
      isDup = true; reasons.push('รหัสทีมซ้ำ');
    } else if (pNames.some(function(n) { return seenPlayerNames[n]; })) {
      isDup = true; reasons.push('ชื่อนักกีฬาซ้ำในประเภทเดียวกัน');
    }

    const passesEligibility = !!existingEligibleSet[pid];
    if (!passesEligibility) {
      const vSt = String(p.verifyStatus || '').trim() || 'รอตรวจสอบ';
      const pSt = String(p.payStatus || '').trim() || 'ยังไม่ชำระ';
      if (vSt !== 'ผ่าน') reasons.push('การตรวจสอบ: ' + vSt);
      if (pSt !== 'ชำระเงินแล้ว') reasons.push('การชำระเงิน: ' + pSt);
      if (!reasons.length) reasons.push('สถานะการสมัครยังไม่พร้อม');
    }

    if (pid) seenIds[pid] = true;
    if (tid) seenTeamIds[tid] = true;
    pNames.forEach(function(n) { seenPlayerNames[n] = true; });

    const ready = !isDup && passesEligibility;
    if (isDup) dupCount++;
    if (!ready) notReadyCount++;
    else readyTeams.push(p);

    inspected.push({
      no: idx + 1,
      player: p,
      teamName: gdCleanTeamName_(p),
      playersText: gdPlayersText_(p),
      verifyStatus: String(p.verifyStatus || 'รอตรวจสอบ').trim(),
      payStatus: String(p.payStatus || 'ยังไม่ชำระ').trim(),
      ready: ready,
      isDup: isDup,
      reasons: reasons
    });
  });

  return {
    rows: inspected,
    totalCount: allRows.length,
    readyTeams: readyTeams,
    readyCount: readyTeams.length,
    notReadyCount: notReadyCount,
    dupCount: dupCount
  };
}

function gdComputeBalancedQuotas_(total, gCount) {
  const g = Math.max(1, Math.floor(Number(gCount) || 2));
  const t = Math.max(0, Math.floor(Number(total) || 0));
  const base = Math.floor(t / g);
  const rem = t % g;
  const arr = [];
  for (let i = 0; i < g; i++) arr.push(base + (i < rem ? 1 : 0));
  return arr;
}

function gdNormalizeQuotas_(readyCount) {
  const gCount = Math.max(2, Math.min(16, Math.floor(Number(GD_STATE.groupCount) || 2)));
  GD_STATE.groupCount = gCount;
  if (GD_STATE.quotaMode === 'MANUAL') {
    const out = [];
    for (let i = 0; i < gCount; i++) {
      const v = GD_STATE.manualQuotas[i];
      out.push((v === undefined || v === null || v === '') ? 0 : Math.max(0, Math.floor(Number(v) || 0)));
    }
    GD_STATE.manualQuotas = out;
    return out;
  }
  const balanced = gdComputeBalancedQuotas_(readyCount, gCount);
  GD_STATE.manualQuotas = balanced.slice();
  return balanced;
}

function gdValidateQuotas_(quotas, readyCount) {
  if (!readyCount) return { ok: false, uneven: false, message: 'ยังไม่มีทีมที่พร้อมจับฉลากในประเภทนี้' };
  if (readyCount < quotas.length) {
    return { ok: false, uneven: false, message: 'จำนวนทีมที่พร้อม (' + readyCount + ' ทีม) น้อยกว่าจำนวนกลุ่มที่ตั้งไว้ (' + quotas.length + ' กลุ่ม)' };
  }
  for (let i = 0; i < quotas.length; i++) {
    if (!Number.isFinite(quotas[i]) || quotas[i] < 1) {
      return { ok: false, uneven: false, message: 'กลุ่ม ' + String.fromCharCode(65 + i) + ' ต้องมีอย่างน้อย 1 ทีม' };
    }
  }
  const sum = quotas.reduce(function(a, b) { return a + b; }, 0);
  if (sum !== readyCount) {
    return { ok: false, uneven: false, message: 'ผลรวมจำนวนทีมในแต่ละกลุ่ม (' + sum + ' ทีม) ไม่ตรงกับทีมที่พร้อมจับฉลาก (' + readyCount + ' ทีม)' };
  }
  const maxQ = Math.max.apply(null, quotas);
  const minQ = Math.min.apply(null, quotas);
  return { ok: true, uneven: (maxQ - minQ) >= 1, minQ: minQ, maxQ: maxQ, sum: sum };
}

function gdBuildBucketsFromLock_(lockObj, catCode) {
  if (!lockObj || !lockObj.groups || typeof lockObj.groups !== 'object') return [];
  const pMap = {};
  (DB.players || []).forEach(function(p) {
    if (String(p.category || '').trim().toUpperCase() === String(catCode || '').trim().toUpperCase()) {
      pMap[String(p.id)] = p;
    }
  });
  const keys = Object.keys(lockObj.groups).sort();
  return keys.map(function(gCode) {
    const ch = String(gCode).replace(/^G/i, '') || gCode;
    const items = Array.isArray(lockObj.groups[gCode]) ? lockObj.groups[gCode] : [];
    const teams = items.map(function(it) {
      const live = pMap[String(it.id || '')];
      if (live) return live;
      return {
        id: it.id || '',
        teamId: it.teamId || '',
        club: it.teamLabel || '-',
        name1: it.playersText || '-',
        name2: '',
        category: catCode,
        groupCode: gCode
      };
    });
    return { code: 'G' + ch, label: 'กลุ่ม ' + ch, teams: teams };
  });
}

function gdSyncCategoryState_(catCode) {
  const lockObj = gdParseLockJson_(catCode);
  const isConfirmed = !!(lockObj && lockObj.locked === true);

  if (GD_STATE.cat !== catCode) {
    gdClearTimers_();
    GD_STATE.cat = catCode;
    GD_STATE.confirmedLock = lockObj;
    GD_STATE.historyOpen = false;
    GD_STATE.drawOrder = [];
    GD_STATE.queue = [];
    GD_STATE.revealedCount = 0;
    GD_STATE.currentReveal = null;

    if (isConfirmed) {
      GD_STATE.phase = 'CONFIRMED';
      GD_STATE.buckets = gdBuildBucketsFromLock_(lockObj, catCode);
      GD_STATE.groupCount = Math.max(2, Number(lockObj.groupCount) || GD_STATE.buckets.length || 2);
      GD_STATE.quotaMode = lockObj.quotaMode === 'MANUAL' ? 'MANUAL' : 'AUTO';
      GD_STATE.manualQuotas = Array.isArray(lockObj.quotas) ? lockObj.quotas.slice() : GD_STATE.buckets.map(function(b) { return b.teams.length; });
      GD_STATE.targetQuotas = GD_STATE.manualQuotas.slice();
      GD_STATE.drawOrder = Array.isArray(lockObj.drawOrder) ? lockObj.drawOrder.slice() : [];
      GD_STATE.manualMoves = Array.isArray(lockObj.manualMoves) ? lockObj.manualMoves.slice() : [];
    } else {
      const catRec = (DB.categories || []).find(function(c) { return String(c.code || '').toUpperCase() === catCode; });
      GD_STATE.phase = 'IDLE';
      GD_STATE.buckets = [];
      GD_STATE.groupCount = Math.max(2, Math.min(16, Number((catRec && catRec.groupCount) || 2)));
      GD_STATE.quotaMode = 'AUTO';
      GD_STATE.manualQuotas = [];
      GD_STATE.targetQuotas = [];
      GD_STATE.manualMoves = [];
    }
    return;
  }

  GD_STATE.confirmedLock = lockObj;
  if (isConfirmed && GD_STATE.phase !== 'CONFIRMED') {
    gdClearTimers_();
    GD_STATE.phase = 'CONFIRMED';
    GD_STATE.buckets = gdBuildBucketsFromLock_(lockObj, catCode);
    GD_STATE.drawOrder = Array.isArray(lockObj.drawOrder) ? lockObj.drawOrder.slice() : [];
    GD_STATE.manualMoves = Array.isArray(lockObj.manualMoves) ? lockObj.manualMoves.slice() : [];
    GD_STATE.groupCount = Math.max(2, Number(lockObj.groupCount) || GD_STATE.buckets.length || 2);
    GD_STATE.targetQuotas = Array.isArray(lockObj.quotas) ? lockObj.quotas.slice() : GD_STATE.buckets.map(function(b) { return b.teams.length; });
  } else if (!isConfirmed && GD_STATE.phase === 'CONFIRMED') {
    GD_STATE.phase = 'IDLE';
    GD_STATE.buckets = [];
    GD_STATE.targetQuotas = [];
    GD_STATE.manualMoves = [];
    GD_STATE.queue = [];
    GD_STATE.revealedCount = 0;
    GD_STATE.drawOrder = [];
    GD_STATE.currentReveal = null;
  }
}

function gdBuildDrawPlan_(readyTeams, quotas) {
  const gCount = quotas.length;
  const total = readyTeams.length;
  const shuffled = gdShuffle_(readyTeams);
  const freq = {};
  shuffled.forEach(function(t) {
    const k = teamDupKey_(t);
    freq[k] = (freq[k] || 0) + 1;
  });

  const planning = shuffled.slice().sort(function(a, b) {
    return (freq[teamDupKey_(b)] || 0) - (freq[teamDupKey_(a)] || 0);
  });

  const assignedBuckets = [];
  for (let i = 0; i < gCount; i++) assignedBuckets.push([]);

  planning.forEach(function(team) {
    const k = teamDupKey_(team);
    const open = [];
    for (let g = 0; g < gCount; g++) {
      if (assignedBuckets[g].length < quotas[g]) open.push(g);
    }
    const conflicts = {};
    open.forEach(function(g) {
      let c = 0;
      assignedBuckets[g].forEach(function(ex) { if (teamDupKey_(ex) === k) c++; });
      conflicts[g] = c;
    });
    const zero = open.filter(function(g) { return conflicts[g] === 0; });
    const cands = gdShuffle_(zero.length ? zero : open);
    cands.sort(function(a, b) {
      if (conflicts[a] !== conflicts[b]) return conflicts[a] - conflicts[b];
      const ra = assignedBuckets[a].length / quotas[a];
      const rb = assignedBuckets[b].length / quotas[b];
      return ra - rb;
    });
    assignedBuckets[cands[0]].push(team);
  });

  const hasDupInBucket = function(bArr, key, skipIdx) {
    if (key.indexOf('CLUB:') !== 0) return false;
    for (let i = 0; i < bArr.length; i++) {
      if (i === skipIdx) continue;
      if (teamDupKey_(bArr[i]) === key) return true;
    }
    return false;
  };
  for (let pass = 0; pass < 60; pass++) {
    let swapped = false;
    for (let gA = 0; gA < gCount && !swapped; gA++) {
      for (let i = 0; i < assignedBuckets[gA].length && !swapped; i++) {
        const teamX = assignedBuckets[gA][i];
        const keyX = teamDupKey_(teamX);
        if (!hasDupInBucket(assignedBuckets[gA], keyX, i)) continue;
        for (let gB = 0; gB < gCount && !swapped; gB++) {
          if (gB === gA || hasDupInBucket(assignedBuckets[gB], keyX, -1)) continue;
          for (let j = 0; j < assignedBuckets[gB].length; j++) {
            const teamY = assignedBuckets[gB][j];
            const keyY = teamDupKey_(teamY);
            if (!hasDupInBucket(assignedBuckets[gA], keyY, i) && !hasDupInBucket(assignedBuckets[gB], keyX, j)) {
              assignedBuckets[gA][i] = teamY;
              assignedBuckets[gB][j] = teamX;
              swapped = true;
              break;
            }
          }
        }
      }
    }
    if (!swapped) break;
  }

  const queue = [];
  const seenIds = {};
  for (let g = 0; g < gCount; g++) {
    assignedBuckets[g].forEach(function(team, idx) {
      const k = teamDupKey_(team);
      seenIds[String(team.id)] = true;
      queue.push({
        team: team,
        groupIdx: g,
        hasConflict: hasDupInBucket(assignedBuckets[g], k, idx)
      });
    });
  }

  if (queue.length !== total || Object.keys(seenIds).length !== total) {
    return { ok: false, message: 'ตรวจพบความคลาดเคลื่อนของจำนวนทีมระหว่างวางแผนจับฉลาก กรุณาลองใหม่' };
  }
  return { ok: true, queue: gdShuffle_(queue) };
}

/* ---------- ควบคุมการตั้งค่าและ UI ---------- */

function gdToggleRoster() {
  GD_STATE.rosterExpanded = !GD_STATE.rosterExpanded;
  renderGroupBuilder();
}

function gdToggleHistory() {
  GD_STATE.historyOpen = !GD_STATE.historyOpen;
  renderGroupBuilder();
}

function gdSetGroupCount(val) {
  if (GD_STATE.phase !== 'IDLE') return;
  const g = Math.max(2, Math.min(16, Math.floor(Number(val) || 2)));
  GD_STATE.groupCount = g;
  GD_STATE.quotaMode = 'AUTO';
  GD_STATE.buckets = [];
  GD_STATE.targetQuotas = [];
  GD_STATE.manualMoves = [];
  GD_STATE.queue = [];
  GD_STATE.revealedCount = 0;
  GD_STATE.drawOrder = [];
  GD_STATE.currentReveal = null;
  renderGroupBuilder();
}

function gdSetQuotaMode(mode) {
  if (GD_STATE.phase !== 'IDLE') return;
  GD_STATE.quotaMode = mode === 'MANUAL' ? 'MANUAL' : 'AUTO';
  const insp = gdInspectCategory_(GD_STATE.cat);
  if (GD_STATE.quotaMode === 'AUTO') {
    GD_STATE.manualQuotas = gdComputeBalancedQuotas_(insp.readyCount, GD_STATE.groupCount);
  }
  renderGroupBuilder();
}

function gdSetManualQuota(idx, val) {
  if (GD_STATE.phase !== 'IDLE') return;
  GD_STATE.quotaMode = 'MANUAL';
  GD_STATE.manualQuotas[idx] = Math.max(0, Math.floor(Number(val) || 0));
  renderGroupBuilder();
}

function gdToggleFullscreen() {
  const stage = document.getElementById('gdStageSection');
  GD_STATE.fullscreen = !GD_STATE.fullscreen;
  if (stage) {
    if (GD_STATE.fullscreen) {
      stage.classList.add('is-fullscreen');
      if (stage.requestFullscreen) { try { stage.requestFullscreen().catch(function() {}); } catch (e) {} }
    } else {
      stage.classList.remove('is-fullscreen');
      if (document.fullscreenElement && document.exitFullscreen) { try { document.exitFullscreen().catch(function() {}); } catch (e) {} }
    }
  }
}

/* ---------- ตรวจแมตช์ค้างก่อนจับฉลาก ---------- */

function gdGetCategoryMatchesInfo_(catCode) {
  const target = String(catCode || '').trim().toUpperCase();
  const allMatches = (DB.matches || []).filter(function(m) {
    return m && String(m.category || '').trim().toUpperCase() === target;
  });
  const playedMatches = allMatches.filter(function(m) {
    const st = String(m.status || '').trim();
    const cert = String(m.certified || '').trim().toLowerCase() === 'yes';
    const score = String(m.scoreSummary || '').trim();
    return st === 'Live' || cert || (st === 'Finished' && score !== 'ชนะบาย (BYE)');
  });
  const certifiedMatches = playedMatches.filter(function(m) {
    return String(m.certified || '').trim().toLowerCase() === 'yes';
  });
  const labels = playedMatches.slice(0, 5).map(function(m) {
    const parts = [String(m.matchId || '-')];
    if (m.court && m.court !== '-') parts.push(String(m.court));
    if (m.time && m.time !== '-') parts.push(String(m.time));
    return parts.join(' ');
  });
  if (playedMatches.length > 5) labels.push('และอีก ' + (playedMatches.length - 5) + ' คู่');
  return {
    all: allMatches,
    totalCount: allMatches.length,
    played: playedMatches,
    playedCount: playedMatches.length,
    certifiedCount: certifiedMatches.length,
    summaryText: labels.join(', ')
  };
}

function gdGoToDeleteMatches() {
  const target = gdGetCat_();
  const sf = document.getElementById('scheduleCatFilter');
  if (sf && target) {
    const hasOpt = Array.prototype.some.call(sf.options, function(o) {
      return String(o.value || '').trim().toUpperCase() === target;
    });
    if (hasOpt) sf.value = target;
  }
  if (typeof navigateTo === 'function') navigateTo('schedulePage');
  if (typeof renderScheduleAndOverview === 'function') renderScheduleAndOverview();
}

function gdRenderMatchBlockBannerHtml_(cat, matchInfo) {
  if (!matchInfo || matchInfo.playedCount <= 0) return '';
  const certNote = matchInfo.certifiedCount > 0
    ? '<div class="gd-block-sub">• พบแมตช์ที่รับรองผลแล้ว <b>' + matchInfo.certifiedCount + ' คู่</b> (ต้องไปปลดล็อกที่เมนู "รับรองผลการแข่งขัน" ก่อนจึงจะลบได้)</div>'
    : '';
  return '<div class="gd-block-banner">' +
    '<div class="gd-block-main">' +
      '<div class="gd-block-title">⚠️ ประเภท ' + esc(gdGetCatDisplayName_(cat)) + ' มีผลการแข่งขันค้างอยู่ ' + matchInfo.playedCount + ' คู่ — ยังไม่สามารถจับฉลากได้</div>' +
      '<div class="gd-block-sub">กรุณาไปลบแมตช์ที่มีผลการแข่งขันออกก่อน จึงจะสามารถจับฉลากหรือยืนยันผลใหม่ได้</div>' +
      '<div class="gd-block-sub">รายการที่พบ: <b>' + esc(matchInfo.summaryText || '-') + '</b></div>' +
      certNote +
    '</div>' +
    '<div class="gd-block-actions">' +
      '<button type="button" class="btn btn-danger btn-sm" onclick="gdGoToDeleteMatches()">ไปที่ตารางแข่งขันเพื่อลบแมตช์</button>' +
      (matchInfo.certifiedCount > 0
        ? '<button type="button" class="btn btn-outline btn-sm" onclick="navigateTo(\'certifyPage\')">ไปหน้ารับรองผลเพื่อปลดล็อก</button>'
        : '') +
    '</div>' +
  '</div>';
}

/* ---------- ขั้นที่ 3: การจับฉลากทีละทีม ---------- */

function gdStartDraw() {
  const cat = gdGetCat_();
  gdSyncCategoryState_(cat);

  const matchInfo = gdGetCategoryMatchesInfo_(cat);
  if (matchInfo.playedCount > 0) {
    showToast('มีผลการแข่งขันค้างอยู่ ' + matchInfo.playedCount + ' คู่ กรุณาไปลบก่อนจับฉลาก', 'error');
    alert('ประเภท ' + gdGetCatDisplayName_(cat) + ' มีผลการแข่งขันค้างอยู่ ' + matchInfo.playedCount + ' คู่ (' + matchInfo.summaryText + ')\n\nกรุณาไปลบแมตช์ดังกล่าวที่เมนู "ตารางแข่งขัน & สนาม" ก่อน จึงจะสามารถจับฉลากได้');
    return;
  }

  if (GD_STATE.phase === 'CONFIRMED') {
    showToast('ผลจับฉลากประเภทนี้ถูกล็อกแล้ว กรุณาปลดล็อกก่อนเริ่มจับใหม่', 'warning');
    return;
  }
  const insp = gdInspectCategory_(cat);
  const quotas = gdNormalizeQuotas_(insp.readyCount);
  const v = gdValidateQuotas_(quotas, insp.readyCount);
  if (!v.ok) { showToast(v.message, 'warning'); return; }
  if (v.uneven) {
    const qText = quotas.map(function(q, i) { return 'กลุ่ม ' + String.fromCharCode(65 + i) + ' = ' + q + ' ทีม'; }).join(', ');
    if (!confirm('จำนวนทีมแต่ละกลุ่มไม่เท่ากัน:\n' + qText + '\n\nยืนยันเริ่มจับฉลากตามการแบ่งนี้หรือไม่?')) return;
  }
  const plan = gdBuildDrawPlan_(insp.readyTeams, quotas);
  if (!plan.ok) { showToast(plan.message, 'error'); return; }

  gdClearTimers_();
  GD_STATE.phase = 'DRAWING';
  GD_STATE.targetQuotas = quotas.slice();
  GD_STATE.manualMoves = [];
  GD_STATE.queue = plan.queue;
  GD_STATE.revealedCount = 0;
  GD_STATE.drawOrder = [];
  GD_STATE.currentReveal = null;
  GD_STATE.buckets = quotas.map(function(_, i) {
    const ch = String.fromCharCode(65 + i);
    return { code: 'G' + ch, label: 'กลุ่ม ' + ch, teams: [] };
  });
  renderGroupBuilder();
  showToast('เตรียมเวทีจับฉลาก ' + insp.readyCount + ' ทีม ' + quotas.length + ' กลุ่มเรียบร้อย กด "สุ่มทีมถัดไป" หรือ "เล่นการจับฉลากต่อเนื่อง"', 'info');
}

function gdCommitReveal_(item) {
  const b = GD_STATE.buckets[item.groupIdx];
  if (!b) return;
  b.teams.push(item.team);
  GD_STATE.revealedCount++;
  GD_STATE.currentReveal = item;
  GD_STATE.drawOrder.push({
    step: GD_STATE.revealedCount,
    id: String(item.team.id || ''),
    teamLabel: gdCleanTeamName_(item.team),
    playersText: gdPlayersText_(item.team),
    groupCode: b.code,
    groupLabel: b.label,
    conflict: !!item.hasConflict
  });

  if (GD_STATE.revealedCount >= GD_STATE.queue.length) {
    gdClearTimers_();
    GD_STATE.phase = 'DRAWN';
    showToast('จับฉลากครบทั้ง ' + GD_STATE.queue.length + ' ทีมแล้ว กรุณาตรวจสอบผลก่อนยืนยัน', 'success');
  }
}

function gdRunRevealStep_() {
  if (GD_STATE.phase !== 'DRAWING' || GD_STATE.isAnimating) return;
  if (GD_STATE.revealedCount >= GD_STATE.queue.length) {
    gdClearTimers_();
    GD_STATE.phase = 'DRAWN';
    renderGroupBuilder();
    return;
  }

  GD_STATE.isAnimating = true;
  const remaining = GD_STATE.queue.slice(GD_STATE.revealedCount);
  const targetItem = GD_STATE.queue[GD_STATE.revealedCount];
  const stageTeamEl = document.getElementById('gdStageTeamName');
  const stageSubEl = document.getElementById('gdStageSubText');
  const stageGrpEl = document.getElementById('gdStageGroupBadge');
  const stageCard = document.getElementById('gdStageSpotlight');
  if (stageCard) stageCard.classList.add('is-spinning');
  if (stageGrpEl) { stageGrpEl.textContent = 'กำลังสุ่มกลุ่ม...'; stageGrpEl.className = 'gd-stage-group-badge is-pending'; }

  let ticks = 0;
  const totalTicks = 7;
  GD_STATE.spinTimer = setInterval(function() {
    ticks++;
    if (ticks < totalTicks) {
      const rnd = remaining[Math.floor(Math.random() * remaining.length)];
      if (stageTeamEl) stageTeamEl.textContent = gdCleanTeamName_(rnd.team);
      if (stageSubEl) stageSubEl.textContent = gdPlayersText_(rnd.team);
      return;
    }
    clearInterval(GD_STATE.spinTimer);
    GD_STATE.spinTimer = null;
    GD_STATE.isAnimating = false;
    const wasPlaying = GD_STATE.isPlaying;
    gdCommitReveal_(targetItem);
    if (GD_STATE.phase === 'DRAWING' && wasPlaying) GD_STATE.isPlaying = true;
    renderGroupBuilder();
    if (GD_STATE.isPlaying && GD_STATE.phase === 'DRAWING') {
      GD_STATE.autoTimer = setTimeout(function() { gdRunRevealStep_(); }, 950);
    }
  }, 75);
}

function gdDrawNext() {
  if (GD_STATE.phase !== 'DRAWING') return;
  gdRunRevealStep_();
}

function gdToggleAutoPlay() {
  if (GD_STATE.phase !== 'DRAWING') return;
  if (GD_STATE.isPlaying) { gdPauseDraw(); return; }
  GD_STATE.isPlaying = true;
  renderGroupBuilder();
  if (!GD_STATE.isAnimating) gdRunRevealStep_();
}

function gdPauseDraw() {
  if (GD_STATE.autoTimer) { clearTimeout(GD_STATE.autoTimer); GD_STATE.autoTimer = null; }
  GD_STATE.isPlaying = false;
  renderGroupBuilder();
}

function gdRevealAll() {
  if (GD_STATE.phase !== 'DRAWING') return;
  gdClearTimers_();
  while (GD_STATE.revealedCount < GD_STATE.queue.length) {
    gdCommitReveal_(GD_STATE.queue[GD_STATE.revealedCount]);
  }
  GD_STATE.phase = 'DRAWN';
  renderGroupBuilder();
}

function gdResetDraft() {
  if (GD_STATE.phase === 'CONFIRMED') return;
  if (GD_STATE.revealedCount > 0 && !confirm('ต้องการล้างผลการจับฉลากชั่วคราวและกลับไปตั้งค่าใหม่หรือไม่?')) return;
  gdClearTimers_();
  GD_STATE.phase = 'IDLE';
  GD_STATE.buckets = [];
  GD_STATE.targetQuotas = [];
  GD_STATE.manualMoves = [];
  GD_STATE.queue = [];
  GD_STATE.revealedCount = 0;
  GD_STATE.drawOrder = [];
  GD_STATE.currentReveal = null;
  renderGroupBuilder();
}

/* ---------- ลากย้ายทีมและตรวจสอบโควตาในขั้นตอนที่ 4 ---------- */

function gdIsDupClubInBucket_(bucket, team, skipIdx) {
  const key = teamDupKey_(team);
  if (key.indexOf('CLUB:') !== 0) return false;
  const arr = (bucket && bucket.teams) || [];
  for (let i = 0; i < arr.length; i++) {
    if (i === skipIdx) continue;
    if (teamDupKey_(arr[i]) === key) return true;
  }
  return false;
}

function gdCheckStep4Quotas_(expectedQuotas) {
  const buckets = GD_STATE.buckets || [];
  if (!buckets.length) return { ok: false, mismatches: [], quotas: [], message: 'ยังไม่มีข้อมูลกลุ่ม' };
  const qArr = (Array.isArray(expectedQuotas) && expectedQuotas.length === buckets.length)
    ? expectedQuotas
    : (Array.isArray(GD_STATE.targetQuotas) && GD_STATE.targetQuotas.length === buckets.length
        ? GD_STATE.targetQuotas
        : buckets.map(function(b) { return b.teams.length; }));
  const mismatches = [];
  buckets.forEach(function(b, i) {
    const want = Number(qArr[i] || 0);
    const got = b.teams.length;
    if (got !== want) mismatches.push({ label: b.label, got: got, want: want });
  });
  if (mismatches.length > 0) {
    const detail = mismatches.map(function(m) { return m.label + ' (' + m.got + '/' + m.want + ' ทีม)'; }).join(', ');
    return {
      ok: false,
      mismatches: mismatches,
      quotas: qArr,
      message: 'จำนวนทีมไม่ตรงกับที่ตั้งค่าไว้: ' + detail + ' — กรุณาลากทีมสลับให้ครบตรงจำนวนก่อนจึงจะยืนยันได้'
    };
  }
  return { ok: true, mismatches: [], quotas: qArr, message: '' };
}

function gdOnTeamDragStart(ev, fromIdx, teamIdx) {
  if (GD_STATE.phase !== 'DRAWN') { ev.preventDefault(); return; }
  GD_STATE.dragFrom = { fromIdx: Number(fromIdx), teamIdx: Number(teamIdx) };
  try {
    ev.dataTransfer.effectAllowed = 'move';
    ev.dataTransfer.setData('text/plain', fromIdx + ':' + teamIdx);
  } catch (e) {}
  if (ev.currentTarget) ev.currentTarget.classList.add('is-dragging');
}

function gdOnTeamDragEnd(ev) {
  if (ev.currentTarget) ev.currentTarget.classList.remove('is-dragging');
  document.querySelectorAll('.gd-grp-card.is-drop-over').forEach(function(el) {
    el.classList.remove('is-drop-over');
  });
  GD_STATE.dragFrom = null;
}

function gdOnBucketDragOver(ev) {
  if (GD_STATE.phase !== 'DRAWN') return;
  ev.preventDefault();
  try { ev.dataTransfer.dropEffect = 'move'; } catch (e) {}
  if (ev.currentTarget) ev.currentTarget.classList.add('is-drop-over');
}

function gdOnBucketDragLeave(ev) {
  if (ev.currentTarget && !ev.currentTarget.contains(ev.relatedTarget)) {
    ev.currentTarget.classList.remove('is-drop-over');
  }
}

function gdOnBucketDrop(ev, toIdx) {
  ev.preventDefault();
  if (ev.currentTarget) ev.currentTarget.classList.remove('is-drop-over');
  if (GD_STATE.phase !== 'DRAWN') return;

  let src = GD_STATE.dragFrom;
  if (!src) {
    try {
      const raw = String(ev.dataTransfer.getData('text/plain') || '').split(':');
      if (raw.length === 2) src = { fromIdx: Number(raw[0]), teamIdx: Number(raw[1]) };
    } catch (e) {}
  }
  GD_STATE.dragFrom = null;
  if (!src) return;
  gdMoveTeamToGroup(src.fromIdx, src.teamIdx, toIdx);
}

function gdMoveTeamToGroup(fromIdx, teamIdx, toIdx) {
  if (GD_STATE.phase !== 'DRAWN') return;
  const f = Number(fromIdx);
  const t = Number(teamIdx);
  const d = Number(toIdx);
  if (!Number.isInteger(f) || !Number.isInteger(t) || !Number.isInteger(d) || f === d) return;
  const src = GD_STATE.buckets[f];
  const dst = GD_STATE.buckets[d];
  if (!src || !dst || !src.teams[t]) return;

  const moved = src.teams.splice(t, 1)[0];
  dst.teams.push(moved);

  const label = gdCleanTeamName_(moved);
  GD_STATE.manualMoves = Array.isArray(GD_STATE.manualMoves) ? GD_STATE.manualMoves : [];
  GD_STATE.manualMoves.push({
    teamId: String(moved.id || ''),
    teamLabel: label,
    from: src.label,
    to: dst.label,
    at: new Date().toLocaleTimeString('th-TH', { hour12: false })
  });

  if (Array.isArray(GD_STATE.drawOrder)) {
    GD_STATE.buckets.forEach(function(bk) {
      bk.teams.forEach(function(tm, ti) {
        const hasC = gdIsDupClubInBucket_(bk, tm, ti);
        GD_STATE.drawOrder.forEach(function(o) {
          if (String(o.id) === String(tm.id)) {
            o.groupCode = bk.code;
            o.groupLabel = bk.label;
            o.conflict = hasC;
          }
        });
      });
    });
  }

  const qCheck = gdCheckStep4Quotas_();
  if (!qCheck.ok) {
    showToast('ย้าย "' + label + '" ไป ' + dst.label + ' แล้ว (ยังไม่ตรงจำนวนที่ตั้งค่า — ลากทีมอื่นสลับให้ตรงก่อนยืนยัน)', 'warning');
  } else {
    showToast('ย้าย "' + label + '" จาก ' + src.label + ' ไป ' + dst.label + ' เรียบร้อย', 'success');
  }
  renderGroupBuilder();
}

/* ---------- ขั้นที่ 5: ยืนยัน ล็อก และปลดล็อก ---------- */

function gdConfirmDraw() {
  if (!gdIsAdmin_()) { showToast('เฉพาะแอดมินเท่านั้นที่ยืนยันผลการจับฉลากได้', 'error'); return; }
  if (GD_STATE.phase !== 'DRAWN' || !GD_STATE.buckets.length) {
    showToast('กรุณาจับฉลากให้ครบทุกทีมก่อนยืนยันผล', 'warning');
    return;
  }

  const cat = gdGetCat_();
  const matchInfo = gdGetCategoryMatchesInfo_(cat);
  if (matchInfo.playedCount > 0) {
    showToast('มีผลการแข่งขันค้างอยู่ ' + matchInfo.playedCount + ' คู่ กรุณาไปลบก่อนยืนยันผลใหม่', 'error');
    alert('ประเภท ' + gdGetCatDisplayName_(cat) + ' มีผลการแข่งขันค้างอยู่ ' + matchInfo.playedCount + ' คู่ (' + matchInfo.summaryText + ')\n\nกรุณาไปลบแมตช์ดังกล่าวที่เมนู "ตารางแข่งขัน & สนาม" ก่อน จึงจะยืนยันผลการจับฉลากใหม่ได้');
    return;
  }

  const qCheck = gdCheckStep4Quotas_();
  if (!qCheck.ok) {
    showToast(qCheck.message, 'error');
    return;
  }

  const insp = gdInspectCategory_(cat);
  const assignments = [];
  const seen = {};
  GD_STATE.buckets.forEach(function(b) {
    b.teams.forEach(function(t) {
      const tid = String(t.id || '');
      if (seen[tid]) return;
      seen[tid] = true;
      assignments.push({
        id: tid,
        teamId: String(t.teamId || ''),
        groupCode: b.code,
        teamLabel: gdCleanTeamName_(t),
        playersText: gdPlayersText_(t)
      });
    });
  });

  if (assignments.length !== insp.readyCount) {
    showToast('จำนวนทีมที่จับได้ (' + assignments.length + ') ไม่ตรงกับทีมที่พร้อม (' + insp.readyCount + ') กรุณาตรวจสอบอีกครั้ง', 'error');
    return;
  }

  const summary = GD_STATE.buckets.map(function(b) { return b.label + ': ' + b.teams.length + ' ทีม'; }).join(' | ');
  if (!confirm('ยืนยันและล็อกผลการจับฉลากประเภท ' + gdGetCatDisplayName_(cat) + '?\n' + summary + '\n\n(ระบบจะยังไม่สร้างตารางแข่งขันอัตโนมัติ)')) return;

  const meta = {
    groupCount: GD_STATE.buckets.length,
    quotaMode: GD_STATE.quotaMode,
    quotas: GD_STATE.buckets.map(function(b) { return b.teams.length; }),
    targetQuotas: qCheck.quotas.slice(),
    drawOrder: GD_STATE.drawOrder,
    manualMoves: GD_STATE.manualMoves || []
  };

  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      if (!res || !res.ok) {
        showToast((res && res.message) || 'ไม่สามารถยืนยันผลการจับฉลากได้', 'error');
        return;
      }
      GD_STATE.confirmedLock = res.lock || null;
      GD_STATE.phase = 'CONFIRMED';
      if (res.data) handleServerResponse(res.data);
      renderGroupBuilder();
      showToast('ยืนยันและล็อกผลการจับฉลากเรียบร้อยแล้ว', 'success');
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .confirmGroupDraw(cat, assignments, meta, getToken_());
}

function gdUnlockDraw() {
  if (!gdIsAdmin_()) { showToast('เฉพาะแอดมินเท่านั้นที่ปลดล็อกเพื่อจับฉลากใหม่ได้', 'error'); return; }
  const cat = gdGetCat_();
  const mInfo = gdGetCategoryMatchesInfo_(cat);
  const hasPlayed = mInfo.playedCount > 0;
  let forceUnlock = false;

  if (hasPlayed) {
    if (!confirm('คำเตือน: ประเภท ' + gdGetCatDisplayName_(cat) + ' มีแมตช์ที่มีผลการแข่งขันค้างอยู่ ' + mInfo.playedCount + ' คู่\n\nการปลดล็อกจะไม่ลบแมตช์เดิมออกจากตารางแข่งขัน\nต้องการปลดล็อกเพื่อแก้ไขการแบ่งกลุ่มหรือจับฉลากใหม่หรือไม่?')) return;
    forceUnlock = true;
  } else {
    if (!confirm('คำเตือน: คุณกำลังปลดล็อกผลการจับฉลากประเภท ' + gdGetCatDisplayName_(cat) + ' เพื่อแก้ไขหรือจับฉลากใหม่\nผลรอบเดิมจะถูกเก็บไว้ในประวัติย้อนหลัง\n\nยืนยันดำเนินการต่อหรือไม่?')) return;
  }

  const reason = prompt('ระบุเหตุผลในการปลดล็อก:', hasPlayed ? 'แก้ไขกลุ่ม/จับฉลากใหม่ (มีแมตช์เดิมอยู่)' : 'แก้ไขการแบ่งกลุ่มก่อนเริ่มแข่งขัน');
  if (reason === null) return;

  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      if (!res || !res.ok) {
        showToast((res && res.message) || 'ไม่สามารถปลดล็อกได้', 'error');
        return;
      }
      const prevLock = GD_STATE.confirmedLock || res.lock;
      const keepBuckets = gdBuildBucketsFromLock_(prevLock, cat);
      const keepQuotas = (prevLock && Array.isArray(prevLock.quotas) && prevLock.quotas.length === keepBuckets.length)
        ? prevLock.quotas.slice()
        : keepBuckets.map(function(b) { return b.teams.length; });
      GD_STATE.confirmedLock = res.lock || null;
      if (keepBuckets.length > 0) {
        GD_STATE.phase = 'DRAWN';
        GD_STATE.buckets = keepBuckets;
        GD_STATE.targetQuotas = keepQuotas.slice();
        GD_STATE.manualQuotas = keepQuotas.slice();
        GD_STATE.revealedCount = keepBuckets.reduce(function(s, b) { return s + b.teams.length; }, 0);
        GD_STATE.queue = [];
        GD_STATE.manualMoves = [];
        GD_STATE.currentReveal = null;
      } else {
        GD_STATE.phase = 'IDLE';
        GD_STATE.buckets = [];
        GD_STATE.targetQuotas = [];
        GD_STATE.manualMoves = [];
        GD_STATE.queue = [];
        GD_STATE.revealedCount = 0;
        GD_STATE.drawOrder = [];
        GD_STATE.currentReveal = null;
      }
      if (res.data) handleServerResponse(res.data);
      renderGroupBuilder();
      showToast(keepBuckets.length > 0
        ? 'ปลดล็อกแล้ว — ลากทีมเพื่อแก้ไขและกดยืนยันใหม่ หรือกด "เริ่มจับฉลาก" เพื่อสุ่มใหม่ได้'
        : 'ปลดล็อกเรียบร้อยแล้ว สามารถเริ่มจับฉลากใหม่ได้', 'info');
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .unlockGroupDraw(cat, reason, getToken_(), forceUnlock);
}

/* ---------- ฟังก์ชันวาด UI แต่ละขั้น ---------- */

function gdRenderStepperHtml_() {
  const steps = [
    { n: 1, title: 'ตรวจสอบทีม', done: true },
    { n: 2, title: 'ตั้งค่ากลุ่ม', done: GD_STATE.phase !== 'IDLE' },
    { n: 3, title: 'เวทีจับฉลาก', done: GD_STATE.phase === 'DRAWN' || GD_STATE.phase === 'CONFIRMED', active: GD_STATE.phase === 'DRAWING' },
    { n: 4, title: 'ผลแบ่งกลุ่ม', done: GD_STATE.phase === 'DRAWN' || GD_STATE.phase === 'CONFIRMED' },
    { n: 5, title: 'ยืนยันและล็อก', done: GD_STATE.phase === 'CONFIRMED', active: GD_STATE.phase === 'DRAWN' },
    { n: 6, title: 'พร้อมสร้างตาราง', done: false, active: GD_STATE.phase === 'CONFIRMED' }
  ];
  return '<div class="gd-stepper">' + steps.map(function(s) {
    const cls = s.done ? ' is-done' : (s.active ? ' is-active' : '');
    return '<div class="gd-step' + cls + '">' +
      '<span class="gd-step-num">' + (s.done ? '✓' : s.n) + '</span>' +
      '<span class="gd-step-title">' + s.title + '</span>' +
    '</div>';
  }).join('') + '</div>';
}

function gdRenderStep1Html_(cat, insp) {
  const catName = gdGetCatDisplayName_(cat);
  const notReadyUnpaid = Math.max(0, insp.notReadyCount - insp.dupCount);
  const kpis =
    '<div class="gd-kpi-grid">' +
      '<div class="gd-kpi"><div class="gd-kpi-val">' + insp.totalCount + '</div><div class="gd-kpi-lbl">ทีมที่สมัครทั้งหมด</div></div>' +
      '<div class="gd-kpi is-ok"><div class="gd-kpi-val">' + insp.readyCount + '</div><div class="gd-kpi-lbl">พร้อมจับฉลาก</div></div>' +
      '<div class="gd-kpi is-warn"><div class="gd-kpi-val">' + notReadyUnpaid + '</div><div class="gd-kpi-lbl">ยังไม่ผ่าน/ยังไม่ชำระ</div></div>' +
      '<div class="gd-kpi is-err"><div class="gd-kpi-val">' + insp.dupCount + '</div><div class="gd-kpi-lbl">ตรวจพบข้อมูลซ้ำ</div></div>' +
    '</div>';

  const bodyRows = insp.rows.length
    ? insp.rows.map(function(r) {
        const regTxt = 'ตรวจ: ' + r.verifyStatus + ' • ชำระ: ' + r.payStatus;
        const readyBadge = r.ready
          ? '<span class="gd-badge is-ok">พร้อมจับฉลาก</span>'
          : '<span class="gd-badge is-err">ไม่พร้อม</span><div class="gd-reason">' + esc(r.reasons.join(' / ')) + '</div>';
        return '<tr class="' + (r.ready ? '' : 'is-muted') + '">' +
          '<td class="gd-tc">' + r.no + '</td>' +
          '<td><b>' + esc(r.teamName) + '</b></td>' +
          '<td>' + esc(r.playersText) + '</td>' +
          '<td>' + esc(catName) + '</td>' +
          '<td><span class="gd-reg-text">' + esc(regTxt) + '</span></td>' +
          '<td>' + readyBadge + '</td>' +
        '</tr>';
      }).join('')
    : '<tr><td colspan="6" class="gd-empty">ยังไม่มีทีมสมัครในประเภทนี้</td></tr>';

  return '<div class="gd-card">' +
    '<div class="gd-card-head">' +
      '<div>' +
        '<h3 class="gd-card-title">ขั้นตอนที่ 1: ตรวจสอบข้อมูลก่อนจับฉลาก</h3>' +
        '<div class="gd-card-sub">ประเภท: <b>' + esc(catName) + '</b> • นำเฉพาะทีมที่ผ่านและชำระเงินแล้วเข้าจับฉลาก (ป้องกันข้อมูลซ้ำและแยกชื่อทีมซ้ำคนละกลุ่ม)</div>' +
      '</div>' +
      '<button type="button" class="btn btn-outline btn-sm" onclick="gdToggleRoster()">' + (GD_STATE.rosterExpanded ? 'ซ่อนตาราง' : 'แสดงตาราง') + '</button>' +
    '</div>' +
    kpis +
    (GD_STATE.rosterExpanded
      ? '<div class="table-responsive gd-table-wrap"><table class="gd-table">' +
          '<thead><tr><th class="gd-tc">ลำดับทีม</th><th>ชื่อทีม</th><th>รายชื่อนักกีฬา</th><th>ประเภทการแข่งขัน</th><th>สถานะการสมัคร</th><th>สถานะความพร้อมในการจับฉลาก</th></tr></thead>' +
          '<tbody>' + bodyRows + '</tbody>' +
        '</table></div>'
      : '') +
  '</div>';
}

function gdRenderStep2Html_(cat, insp, quotas, qVal) {
  const lockedCfg = GD_STATE.phase !== 'IDLE';
  const maxG = Math.max(2, Math.min(16, insp.readyCount > 1 ? insp.readyCount : 8));
  let optHtml = '';
  for (let i = 2; i <= Math.max(8, maxG); i++) {
    optHtml += '<option value="' + i + '"' + (GD_STATE.groupCount === i ? ' selected' : '') + '>' + i + ' กลุ่ม (A–' + String.fromCharCode(64 + i) + ')</option>';
  }

  const quotaCards = quotas.map(function(q, i) {
    const ch = String.fromCharCode(65 + i);
    return '<div class="gd-q-box">' +
      '<div class="gd-q-name">กลุ่ม ' + ch + '</div>' +
      (GD_STATE.quotaMode === 'MANUAL' && !lockedCfg
        ? '<input type="number" class="form-control gd-q-input" min="1" max="' + Math.max(1, insp.readyCount) + '" value="' + q + '" onchange="gdSetManualQuota(' + i + ', this.value)">'
        : '<div class="gd-q-val">' + q + ' ทีม</div>') +
    '</div>';
  }).join('');

  const alertHtml = !qVal.ok
    ? '<div class="gd-alert is-err">⚠️ ' + esc(qVal.message) + '</div>'
    : (qVal.uneven
        ? '<div class="gd-alert is-warn">ℹ️ จำนวนทีมแบ่งไม่เท่ากัน (ต่ำสุด ' + qVal.minQ + ' ทีม / สูงสุด ' + qVal.maxQ + ' ทีม) — ระบบกระจายให้สมดุลที่สุดแล้ว กรุณาตรวจสอบก่อนเริ่มจับฉลาก</div>'
        : '<div class="gd-alert is-ok">✅ จำนวนทีมสมดุลทุกกลุ่มเท่ากัน (กลุ่มละ ' + qVal.minQ + ' ทีม)</div>');

  return '<div class="gd-card">' +
    '<div class="gd-card-head">' +
      '<div>' +
        '<h3 class="gd-card-title">ขั้นตอนที่ 2: ตั้งค่าการแบ่งกลุ่ม</h3>' +
        '<div class="gd-card-sub">ทีมพร้อมจับฉลาก <b>' + insp.readyCount + ' ทีม</b> • แบ่งเป็น <b>' + quotas.length + ' กลุ่ม</b></div>' +
      '</div>' +
    '</div>' +
    '<div class="gd-cfg-row">' +
      '<div class="gd-cfg-field">' +
        '<label class="gd-lbl">จำนวนกลุ่ม</label>' +
        '<select class="form-control" ' + (lockedCfg ? 'disabled' : '') + ' onchange="gdSetGroupCount(this.value)">' + optHtml + '</select>' +
      '</div>' +
      '<div class="gd-cfg-field">' +
        '<label class="gd-lbl">วิธีจัดสรรจำนวนทีมต่อกลุ่ม</label>' +
        '<div class="gd-seg">' +
          '<button type="button" class="gd-seg-btn' + (GD_STATE.quotaMode === 'AUTO' ? ' active' : '') + '" ' + (lockedCfg ? 'disabled' : '') + ' onclick="gdSetQuotaMode(\'AUTO\')">กระจายสมดุลอัตโนมัติ</button>' +
          '<button type="button" class="gd-seg-btn' + (GD_STATE.quotaMode === 'MANUAL' ? ' active' : '') + '" ' + (lockedCfg ? 'disabled' : '') + ' onclick="gdSetQuotaMode(\'MANUAL\')">กำหนดเองต่อกลุ่ม</button>' +
        '</div>' +
      '</div>' +
    '</div>' +
    alertHtml +
    '<div class="gd-q-grid">' + quotaCards + '</div>' +
  '</div>';
}

function gdRenderStep3Html_(cat, insp, quotas, qVal) {
  const mInfo = gdGetCategoryMatchesInfo_(cat);
  const hasPlayed = mInfo.playedCount > 0;
  const totalQ = GD_STATE.queue.length || insp.readyCount;
  const doneCount = GD_STATE.phase === 'CONFIRMED'
    ? GD_STATE.buckets.reduce(function(s, b) { return s + b.teams.length; }, 0)
    : GD_STATE.revealedCount;
  const pct = totalQ ? Math.round((doneCount / totalQ) * 100) : 0;
  const cur = GD_STATE.currentReveal;
  const canStart = (GD_STATE.phase === 'IDLE' || GD_STATE.phase === 'DRAWN') && qVal.ok && !hasPlayed;
  const isDrawing = GD_STATE.phase === 'DRAWING';

  let spotTitle = 'พร้อมเข้าสู่พิธีจับฉลาก';
  let spotSub = 'จำนวนทีมที่จะจับฉลากทั้งหมด ' + insp.readyCount + ' ทีม → แบ่ง ' + quotas.length + ' กลุ่ม';
  let spotBadge = 'กด "เริ่มจับฉลาก" เพื่อเริ่มต้น';
  let spotBadgeCls = 'gd-stage-group-badge is-pending';

  if (hasPlayed && GD_STATE.phase !== 'CONFIRMED') {
    spotTitle = 'ไม่สามารถจับฉลากได้ชั่วคราว';
    spotSub = 'พบผลการแข่งขันค้างอยู่ ' + mInfo.playedCount + ' คู่ — กรุณาไปลบที่เมนู "ตารางแข่งขัน & สนาม" ก่อน';
    spotBadge = 'รอการลบแมตช์เดิม';
    spotBadgeCls = 'gd-stage-group-badge is-blocked';
  } else if (isDrawing && !cur) {
    spotTitle = 'เตรียมสุ่มทีมที่ 1 / ' + totalQ;
    spotSub = 'กด "สุ่มทีมถัดไป" หรือ "เล่นการจับฉลากต่อเนื่อง"';
    spotBadge = 'รอเปิดชื่อทีมแรก';
  } else if (cur) {
    spotTitle = gdCleanTeamName_(cur.team);
    spotSub = gdPlayersText_(cur.team);
    const b = GD_STATE.buckets[cur.groupIdx];
    spotBadge = 'ได้รับ ' + (b ? b.label : '-');
    spotBadgeCls = 'gd-stage-group-badge is-revealed';
  } else if (GD_STATE.phase === 'CONFIRMED') {
    spotTitle = 'ยืนยันผลการจับฉลากเรียบร้อยแล้ว';
    spotSub = 'บันทึกผลครบทั้ง ' + doneCount + ' ทีม • ไม่สามารถแก้ไขโดยไม่ได้รับอนุญาต';
    spotBadge = 'ล็อกผลแล้ว';
    spotBadgeCls = 'gd-stage-group-badge is-confirmed';
  }

  const liveBars = (GD_STATE.buckets.length ? GD_STATE.buckets : quotas.map(function(q, i) {
    return { label: 'กลุ่ม ' + String.fromCharCode(65 + i), teams: [] };
  })).map(function(b, i) {
    const cap = quotas[i] || b.teams.length || 1;
    const cnt = b.teams.length;
    const bp = Math.min(100, Math.round((cnt / cap) * 100));
    const isLatest = cur && cur.groupIdx === i && isDrawing;
    return '<div class="gd-live-bar' + (isLatest ? ' is-hit' : '') + '">' +
      '<div class="gd-live-bar-top"><span>' + esc(b.label) + '</span><span>' + cnt + ' / ' + cap + ' ทีม</span></div>' +
      '<div class="gd-live-track"><div class="gd-live-fill" style="width:' + bp + '%;"></div></div>' +
    '</div>';
  }).join('');

  return '<div id="gdStageSection" class="gd-stage' + (GD_STATE.fullscreen ? ' is-fullscreen' : '') + '">' +
    '<div class="gd-stage-head">' +
      '<div>' +
        '<div class="gd-stage-kicker">เวทีจับฉลากแบบโปร่งใส • ' + esc(gdGetCatDisplayName_(cat)) + '</div>' +
        '<div class="gd-stage-prog">ความคืบหน้า: จับฉลากแล้ว <b>' + doneCount + ' / ' + totalQ + '</b> ทีม (' + pct + '%)</div>' +
      '</div>' +
      '<button type="button" class="gd-fs-btn" onclick="gdToggleFullscreen()">' + (GD_STATE.fullscreen ? 'ย่อหน้าจอ' : 'ขยายเต็มจอพิธีจับฉลาก') + '</button>' +
    '</div>' +
    '<div id="gdStageSpotlight" class="gd-stage-spotlight">' +
      '<div class="gd-stage-caption">ทีมที่สุ่มได้</div>' +
      '<div id="gdStageTeamName" class="gd-stage-team">' + esc(spotTitle) + '</div>' +
      '<div id="gdStageSubText" class="gd-stage-sub">' + esc(spotSub) + '</div>' +
      '<div id="gdStageGroupBadge" class="' + spotBadgeCls + '">' + esc(spotBadge) + '</div>' +
    '</div>' +
    '<div class="gd-stage-controls">' +
      '<button type="button" class="gd-ctl is-start" ' + (!canStart ? 'disabled' : '') + ' onclick="gdStartDraw()">เริ่มจับฉลาก</button>' +
      '<button type="button" class="gd-ctl" ' + (!isDrawing || GD_STATE.isAnimating ? 'disabled' : '') + ' onclick="gdDrawNext()">สุ่มทีมถัดไป</button>' +
      '<button type="button" class="gd-ctl is-play" ' + (!isDrawing ? 'disabled' : '') + ' onclick="gdToggleAutoPlay()">' + (GD_STATE.isPlaying ? 'กำลังเล่นต่อเนื่อง...' : 'เล่นการจับฉลากต่อเนื่อง') + '</button>' +
      '<button type="button" class="gd-ctl" ' + (!GD_STATE.isPlaying ? 'disabled' : '') + ' onclick="gdPauseDraw()">หยุดชั่วคราว</button>' +
      '<button type="button" class="gd-ctl is-all" ' + (!isDrawing ? 'disabled' : '') + ' onclick="gdRevealAll()">แสดงผลทั้งหมด</button>' +
      (GD_STATE.phase === 'DRAWING' || GD_STATE.phase === 'DRAWN'
        ? '<button type="button" class="gd-ctl is-ghost" onclick="gdResetDraft()">ล้างผลชั่วคราว</button>'
        : '') +
    '</div>' +
    '<div class="gd-live-grid">' + liveBars + '</div>' +
    '<div class="gd-stage-note">การจับฉลากในขั้นนี้จะไม่สร้างตารางแข่งขันอัตโนมัติ ผู้จัดต้องตรวจสอบและยืนยันผลก่อน</div>' +
  '</div>';
}

function gdRenderStep4Html_(quotas) {
  const showBuckets = GD_STATE.buckets.length
    ? GD_STATE.buckets
    : quotas.map(function(_, i) { return { code: 'G' + String.fromCharCode(65 + i), label: 'กลุ่ม ' + String.fromCharCode(65 + i), teams: [] }; });
  const canEdit = GD_STATE.phase === 'DRAWN' && showBuckets.length > 1;
  const qCheck = gdCheckStep4Quotas_(quotas);

  let topBanner = '';
  if (GD_STATE.phase === 'DRAWN') {
    if (!qCheck.ok) {
      topBanner = '<div class="gd-alert is-err">⚠️ ' + esc(qCheck.message) + '</div>';
    } else {
      topBanner = '<div class="gd-alert is-ok">✅ จำนวนทีมทุกกลุ่มตรงตามที่ตั้งค่าแล้ว — สามารถลากการ์ดทีมไปวางข้ามกลุ่ม (หรือเลือกจากเมนูข้างทีม) เพื่อแก้ไขกรณีชื่อทีมซ้ำก่อนกดยืนยันในขั้นตอนที่ 5</div>';
    }
  } else if (GD_STATE.phase === 'CONFIRMED') {
    topBanner = '<div class="gd-alert is-warn">🔒 ผลกลุ่มถูกล็อกแล้ว — หากต้องการลากสลับทีม กรุณากด "ปลดล็อกเพื่อจับฉลากใหม่" ในขั้นตอนที่ 5</div>';
  }

  const cards = showBuckets.map(function(b, bIdx) {
    const want = Number((qCheck.quotas && qCheck.quotas[bIdx]) || quotas[bIdx] || 0);
    const got = b.teams.length;
    const isMismatch = (GD_STATE.phase === 'DRAWN') && want > 0 && got !== want;
    const cntText = (GD_STATE.phase === 'DRAWN' && want > 0) ? (got + ' / ' + want + ' ทีม') : (got + ' ทีม');
    const cntCls = isMismatch ? 'gd-grp-cnt is-mismatch' : (GD_STATE.phase === 'DRAWN' && want > 0 ? 'gd-grp-cnt is-match' : 'gd-grp-cnt');

    const items = b.teams.length
      ? b.teams.map(function(t, idx) {
          const isDup = gdIsDupClubInBucket_(b, t, idx);
          const dragAttrs = canEdit
            ? ' draggable="true" ondragstart="gdOnTeamDragStart(event, ' + bIdx + ', ' + idx + ')" ondragend="gdOnTeamDragEnd(event)"'
            : '';
          const moveSelect = canEdit
            ? '<select class="gd-move-sel" title="ย้ายไปกลุ่ม" draggable="false" ondragstart="event.preventDefault(); event.stopPropagation();" onmousedown="event.stopPropagation();" ontouchstart="event.stopPropagation();" onchange="gdMoveTeamToGroup(' + bIdx + ', ' + idx + ', this.value)">' +
                showBuckets.map(function(ob, oIdx) {
                  return '<option value="' + oIdx + '"' + (oIdx === bIdx ? ' selected' : '') + '>' + esc(ob.label) + '</option>';
                }).join('') +
              '</select>'
            : '';
          return '<div class="gd-grp-team' + (canEdit ? ' is-draggable' : '') + (isDup ? ' is-club-dup' : '') + '"' + dragAttrs + '>' +
            (canEdit ? '<span class="gd-drag-handle" title="ลากเพื่อย้ายกลุ่ม">⋮⋮</span>' : '') +
            '<span class="gd-grp-no">' + (idx + 1) + '</span>' +
            '<div class="gd-grp-txt">' +
              '<div class="gd-grp-name">' + esc(gdCleanTeamName_(t)) + (isDup ? ' <span class="gd-dup-tag">ชื่อทีมซ้ำในกลุ่ม</span>' : '') + '</div>' +
              '<div class="gd-grp-players">' + esc(gdPlayersText_(t)) + '</div>' +
            '</div>' +
            moveSelect +
          '</div>';
        }).join('')
      : '<div class="gd-grp-empty">ยังไม่มีทีมในกลุ่มนี้</div>';

    const dropAttrs = canEdit
      ? ' ondragover="gdOnBucketDragOver(event)" ondragleave="gdOnBucketDragLeave(event)" ondrop="gdOnBucketDrop(event, ' + bIdx + ')"'
      : '';
    return '<div class="gd-grp-card"' + dropAttrs + '>' +
      '<div class="gd-grp-head"><span>' + esc(b.label) + '</span><span class="' + cntCls + '">' + cntText + '</span></div>' +
      '<div class="gd-grp-list">' + items + '</div>' +
    '</div>';
  }).join('');

  return '<div class="gd-card">' +
    '<div class="gd-card-head">' +
      '<div>' +
        '<h3 class="gd-card-title">ขั้นตอนที่ 4: แสดงผลการแบ่งกลุ่ม</h3>' +
        '<div class="gd-card-sub">แสดงครบทุกกลุ่มในหน้าเดียวกันพร้อมจำนวนทีม สามารถลากทีมสลับกลุ่มได้ก่อนยืนยัน (ต้องตรงตามจำนวนที่ตั้งค่าไว้จึงจะยืนยันได้)</div>' +
      '</div>' +
    '</div>' +
    topBanner +
    '<div class="gd-grp-grid">' + cards + '</div>' +
  '</div>';
}

function gdRenderStep5Html_(cat) {
  const isAdmin = gdIsAdmin_();
  const lock = GD_STATE.confirmedLock || {};
  const history = Array.isArray(lock.history) ? lock.history.slice().reverse() : [];
  const mInfo = gdGetCategoryMatchesInfo_(cat);
  const hasPlayed = mInfo.playedCount > 0;
  const qCheck = gdCheckStep4Quotas_();

  let statusHtml = '';
  let actionsHtml = '';

  if (GD_STATE.phase === 'CONFIRMED') {
    statusHtml = '<div class="gd-confirm-info">' +
      '<div class="gd-confirm-badge">🔒 ยืนยันและล็อกผลการจับฉลากแล้ว</div>' +
      '<div class="gd-confirm-meta">' +
        '<span><b>วันที่/เวลาที่ยืนยัน:</b> ' + esc(lock.confirmedAt || '-') + '</span>' +
        '<span><b>ผู้ดำเนินการ:</b> ' + esc(lock.confirmedByName || lock.confirmedBy || '-') + '</span>' +
        '<span><b>จำนวน:</b> ' + esc(lock.totalTeams || GD_STATE.buckets.reduce(function(s, b) { return s + b.teams.length; }, 0)) + ' ทีม / ' + GD_STATE.buckets.length + ' กลุ่ม</span>' +
      '</div>' +
      (hasPlayed ? '<div class="gd-alert is-warn" style="margin-top:8px; margin-bottom:0;">พบแมตช์ที่มีผลการแข่งขันค้างอยู่ ' + mInfo.playedCount + ' คู่ — แอดมินสามารถกดปลดล็อกได้ แต่ต้องไปลบแมตช์เดิมก่อนจึงจะจับฉลากหรือยืนยันผลใหม่ได้</div>' : '') +
    '</div>';
    actionsHtml = isAdmin
      ? '<button type="button" class="btn btn-outline" onclick="gdUnlockDraw()">ปลดล็อกเพื่อจับฉลากใหม่</button>'
      : '<span class="gd-lock-note">เฉพาะแอดมินเท่านั้นที่ปลดล็อกหรือแก้ไขผลจับฉลากได้</span>';
  } else {
    const canConfirm = GD_STATE.phase === 'DRAWN' && isAdmin && qCheck.ok && !hasPlayed;
    statusHtml = '<div class="gd-confirm-info is-draft">' +
      '<div class="gd-confirm-meta">สถานะ: ' +
        (GD_STATE.phase === 'DRAWN'
          ? (hasPlayed
              ? '<b style="color:#b91c1c;">พบผลการแข่งขันค้างอยู่ ' + mInfo.playedCount + ' คู่ — ลบก่อนจึงจะยืนยันได้</b>'
              : (qCheck.ok ? '<b>จับฉลากครบทุกทีมแล้ว — จำนวนตรงตามตั้งค่า พร้อมยืนยันผล</b>' : '<b style="color:#b91c1c;">จำนวนทีมแต่ละกลุ่มไม่ตรงกับที่ตั้งค่าไว้ — ยังยืนยันไม่ได้</b>'))
          : (GD_STATE.phase === 'DRAWING' ? 'กำลังอยู่ระหว่างการจับฉลากทีละทีม' : 'ยังไม่ได้เริ่มจับฉลาก')) +
      '</div>' +
      (GD_STATE.phase === 'DRAWN' && !qCheck.ok ? '<div class="gd-alert is-err" style="margin-top:8px; margin-bottom:0;">⚠️ ' + esc(qCheck.message) + '</div>' : '') +
    '</div>';
    actionsHtml = isAdmin
      ? '<button type="button" class="btn btn-success" ' + (!canConfirm ? 'disabled' : '') + ' onclick="gdConfirmDraw()">ยืนยันผลการจับฉลาก</button>'
      : '<span class="gd-lock-note">เฉพาะแอดมินเท่านั้นที่กดยืนยันผลการจับฉลากได้</span>';
  }

  const movesLog = (GD_STATE.manualMoves || []).length
    ? '<div class="gd-hist-block"><div class="gd-hist-title">ประวัติการลากย้ายทีมรอบนี้ (' + GD_STATE.manualMoves.length + ' ครั้ง)</div>' +
      GD_STATE.manualMoves.map(function(mv) {
        return '<div class="gd-prev-grp">• <b>' + esc(mv.teamLabel) + '</b>: ' + esc(mv.from) + ' → ' + esc(mv.to) + (mv.at ? ' (' + esc(mv.at) + ')' : '') + '</div>';
      }).join('') + '</div>'
    : '';

  const orderLog = GD_STATE.drawOrder.length
    ? '<div class="gd-hist-block"><div class="gd-hist-title">ลำดับการจับฉลากรอบล่าสุด (' + GD_STATE.drawOrder.length + ' ทีม)</div>' +
      '<div class="gd-order-list">' + GD_STATE.drawOrder.map(function(o) {
        return '<div class="gd-order-item' + (o.conflict ? ' is-warn' : '') + '"><span>#' + o.step + '</span><b>' + esc(o.teamLabel) + '</b><span class="gd-order-pl">' + esc(o.playersText) + '</span><span class="gd-order-grp">' + esc(o.groupLabel) + '</span></div>';
      }).join('') + '</div></div>'
    : '';

  const prevHist = history.length
    ? history.map(function(h, idx) {
        const gKeys = h.groups ? Object.keys(h.groups).sort() : [];
        const gChips = gKeys.map(function(gk) {
          const ch = String(gk).replace(/^G/i, '');
          const list = Array.isArray(h.groups[gk]) ? h.groups[gk] : [];
          return '<div class="gd-prev-grp"><b>กลุ่ม ' + ch + ' (' + list.length + ' ทีม):</b> ' +
            list.map(function(it) { return esc(it.teamLabel || it.playersText || '-'); }).join(', ') + '</div>';
        }).join('');
        return '<div class="gd-hist-block">' +
          '<div class="gd-hist-title">ครั้งก่อน #' + (history.length - idx) + ' • ยืนยันเมื่อ ' + esc(h.confirmedAt || '-') + ' โดย ' + esc(h.confirmedByName || h.confirmedBy || '-') +
            (h.reason ? ' (เหตุผลปลดล็อก: ' + esc(h.reason) + ')' : '') +
            (h.forcedWithMatches ? ' [ปลดล็อกขณะมีแมตช์เดิม ' + h.forcedWithMatches + ' คู่]' : '') +
          '</div>' + gChips + '</div>';
      }).join('')
    : '<div class="gd-empty">ยังไม่มีประวัติการเปลี่ยนผลจับฉลากก่อนหน้า</div>';

  return '<div class="gd-card">' +
    '<div class="gd-card-head">' +
      '<div>' +
        '<h3 class="gd-card-title">ขั้นตอนที่ 5: ยืนยันผลการจับฉลากและประวัติย้อนหลัง</h3>' +
        '<div class="gd-card-sub">บันทึกผล วันที่ เวลา และผู้ดำเนินการลงฐานข้อมูล พร้อมล็อกป้องกันการแก้ไขโดยไม่ได้รับอนุญาต</div>' +
      '</div>' +
      '<div class="gd-head-actions">' +
        '<button type="button" class="btn btn-outline btn-sm" onclick="gdToggleHistory()">' + (GD_STATE.historyOpen ? 'ซ่อนประวัติย้อนหลัง' : 'ดูผลย้อนหลัง (' + history.length + ')') + '</button>' +
      '</div>' +
    '</div>' +
    statusHtml +
    '<div class="gd-confirm-actions">' + actionsHtml + '</div>' +
    (GD_STATE.historyOpen ? ('<div class="gd-hist-wrap">' + movesLog + orderLog + prevHist + '</div>') : '') +
  '</div>';
}

function gdVerifyRoundRobinReady_(cat, buckets) {
  const seenPairs = {};
  const seenTeams = {};
  const perGroup = [];
  let totalPairs = 0;
  let expectedTotal = 0;
  let dupPairs = 0;
  let crossGroupDup = 0;

  (buckets || []).forEach(function(b) {
    const teams = Array.isArray(b.teams) ? b.teams : [];
    const n = teams.length;
    const expected = (n * (n - 1)) / 2;
    expectedTotal += expected;
    let built = 0;

    teams.forEach(function(t) {
      const tid = String(t.teamId || t.id || '');
      if (tid) {
        if (seenTeams[tid] && seenTeams[tid] !== b.code) crossGroupDup++;
        seenTeams[tid] = b.code;
      }
    });

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const idA = String(teams[i].teamId || teams[i].id || gdCleanTeamName_(teams[i]));
        const idB = String(teams[j].teamId || teams[j].id || gdCleanTeamName_(teams[j]));
        const key = [idA, idB].sort().join('||');
        if (seenPairs[key]) { dupPairs++; continue; }
        seenPairs[key] = true;
        built++;
        totalPairs++;
      }
    }

    perGroup.push({ label: b.label, teamCount: n, matchCount: built, expected: expected });
  });

  return {
    perGroup: perGroup,
    totalPairs: totalPairs,
    expectedTotal: expectedTotal,
    dupPairs: dupPairs,
    crossGroupDup: crossGroupDup,
    valid: (totalPairs === expectedTotal && dupPairs === 0 && crossGroupDup === 0)
  };
}

function gdRenderStep6Html_(cat) {
  const isConfirmed = GD_STATE.phase === 'CONFIRMED' && GD_STATE.buckets.length > 0;
  let bodyHtml = '';
  if (!isConfirmed) {
    bodyHtml = '<div class="gd-alert is-warn">เมื่อยืนยันผลการจับฉลากในขั้นตอนที่ 5 แล้ว ระบบจะตรวจสอบความสมบูรณ์ของข้อมูลกลุ่มสำหรับนำไปสร้างโปรแกรมแบบพบกันหมด (Round Robin) ให้อัตโนมัติโดยยังไม่สร้างตารางแข่งขันในหน้านี้</div>';
  } else {
    const check = gdVerifyRoundRobinReady_(cat, GD_STATE.buckets);
    const chips = check.perGroup.map(function(g) {
      return '<div class="gd-rr-chip"><b>' + esc(g.label) + '</b><span>' + g.teamCount + ' ทีม → พร้อมสร้าง ' + g.matchCount + ' แมตช์</span></div>';
    }).join('');
    const checkBadge = check.valid
      ? '<div class="gd-alert is-ok">✅ ข้อมูลพร้อมเชื่อมระบบตารางแข่งขัน: พบครบ ' + check.totalPairs + ' / ' + check.expectedTotal + ' คู่ • ไม่พบคู่ซ้ำ • ไม่พบทีมข้ามกลุ่ม</div>'
      : '<div class="gd-alert is-err">⚠️ ตรวจพบความคลาดเคลื่อน: คู่ซ้ำ ' + check.dupPairs + ' • ทีมข้ามกลุ่ม ' + check.crossGroupDup + ' • รวม ' + check.totalPairs + ' / ' + check.expectedTotal + ' คู่</div>';

    bodyHtml =
      checkBadge +
      '<div class="gd-rr-grid">' + chips + '</div>' +
      '<div class="gd-rr-note">ข้อมูลกลุ่มและรายชื่อทีมถูกบันทึกไว้ในฐานข้อมูลแล้ว (Players / Teams / Categories.groupLockJson) — หน้านี้จะยังไม่สร้างตารางแข่งขันหรือจบคู่การแข่งขันจนกว่าจะไปสั่งสร้างในระบบตารางแข่งขันภายหลัง</div>';
  }

  return '<div class="gd-card">' +
    '<div class="gd-card-head">' +
      '<div>' +
        '<h3 class="gd-card-title">ขั้นตอนที่ 6: ความพร้อมสำหรับโปรแกรมแข่งขันรอบแบ่งกลุ่ม (Round Robin)</h3>' +
        '<div class="gd-card-sub">สรุปจำนวนคู่ที่ทุกทีมในกลุ่มต้องพบกันหมดตามสูตร n(n−1)/2 (ตัวอย่าง: กลุ่ม 4 ทีม = 6 แมตช์) โดยไม่สร้างตารางแข่งขันในหน้านี้</div>' +
      '</div>' +
    '</div>' +
    bodyHtml +
  '</div>';
}

function gdForceShowBuilder_() {
  const root = document.getElementById('groupBuilderCard');
  if (root) root.style.display = 'flex';
}

function gdOnCategoryChange() {
  gdForceShowBuilder_();
  renderGroupBuilder();
}

function renderGroupBuilder() {
  const root = document.getElementById('groupBuilderCard');
  if (!root) return;
  gdForceShowBuilder_();
  const cat = gdGetCat_();
  if (!cat) {
    root.innerHTML = '<div class="gd-card"><div class="gd-empty">กรุณาเพิ่มประเภทการแข่งขันก่อนใช้งานระบบจับฉลากและแบ่งกลุ่ม</div></div>';
    return;
  }

  gdSyncCategoryState_(cat);
  const insp = gdInspectCategory_(cat);
  const quotas = (GD_STATE.phase === 'CONFIRMED' || GD_STATE.phase === 'DRAWN') &&
    Array.isArray(GD_STATE.targetQuotas) && GD_STATE.targetQuotas.length === GD_STATE.buckets.length
    ? GD_STATE.targetQuotas.slice()
    : (GD_STATE.phase === 'CONFIRMED'
        ? GD_STATE.buckets.map(function(b) { return b.teams.length; })
        : gdNormalizeQuotas_(insp.readyCount));
  const qVal = gdValidateQuotas_(quotas, insp.readyCount);
  const matchInfo = gdGetCategoryMatchesInfo_(cat);

  root.innerHTML =
    gdRenderStepperHtml_() +
    gdRenderMatchBlockBannerHtml_(cat, matchInfo) +
    gdRenderStep1Html_(cat, insp) +
    gdRenderStep2Html_(cat, insp, quotas, qVal) +
    gdRenderStep3Html_(cat, insp, quotas, qVal) +
    gdRenderStep4Html_(quotas) +
    gdRenderStep5Html_(cat) +
    gdRenderStep6Html_(cat);
}

if (typeof toggleDrawFormatOptions === 'function' && !toggleDrawFormatOptions._gdWrapped) {
  const _origToggleDraw_ = toggleDrawFormatOptions;
  toggleDrawFormatOptions = function() {
    const r = _origToggleDraw_.apply(this, arguments);
    gdForceShowBuilder_();
    return r;
  };
  toggleDrawFormatOptions._gdWrapped = true;
}

if (typeof updateDrawPreviewInfo === 'function' && !updateDrawPreviewInfo._gdWrapped) {
  const _origUpdatePreview_ = updateDrawPreviewInfo;
  updateDrawPreviewInfo = function() {
    const r = _origUpdatePreview_.apply(this, arguments);
    gdForceShowBuilder_();
    renderGroupBuilder();
    return r;
  };
  updateDrawPreviewInfo._gdWrapped = true;
}

if (typeof navigateTo === 'function' && !navigateTo._drawWrapped) {
  const _origNavDraw_ = navigateTo;
  navigateTo = function(pageId) {
    const r = _origNavDraw_.apply(this, arguments);
    if (pageId === 'drawPage') {
      gdForceShowBuilder_();
      renderGroupBuilder();
    }
    return r;
  };
  navigateTo._drawWrapped = true;
}

function handleRandomGroups() { gdStartDraw(); }
function confirmAndLockGroups() { gdConfirmDraw(); }
function unlockGroupsWithConfirm() { gdUnlockDraw(); }
/* ================= 2. BRACKET & KNOCKOUT FROM GROUPS ================= */

function switchBracketHalf(half) {
  activeBracketHalf = half;
  const btnA = document.getElementById('btnBracketSideA');
  const btnB = document.getElementById('btnBracketSideB');
  if (btnA) btnA.className = half === 'A' ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm';
  if (btnB) btnB.className = half === 'B' ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm';
  renderBracketAndLogs();
}

function createKnockoutFromGroups() {
  const bf = document.getElementById('bracketCatFilter');
  const cat = bf && bf.value ? String(bf.value).trim().toUpperCase() : '';
  if (typeof smOpenKoPreviewModal === 'function') {
    smOpenKoPreviewModal(cat);
  }
}

function ensureProBracketStyles_() {
  if (document.getElementById('proBracketStylesV2')) return;
  const st = document.createElement('style');
  st.id = 'proBracketStylesV2';
  st.textContent =
    '.pb-toolbar{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;padding:10px 14px;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;}' +
    '.pb-mode-pill{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:0.75rem;font-weight:700;}' +
    '.pb-mode-pill.is-preview{background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;}' +
    '.pb-mode-pill.is-live{background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;}' +
    '.pb-zoom-group{display:inline-flex;gap:4px;background:#f1f5f9;padding:3px;border-radius:10px;}' +
    '.pb-zoom-btn{border:none;background:transparent;padding:4px 10px;border-radius:8px;font-size:0.74rem;font-weight:700;color:#475569;cursor:pointer;}' +
    '.pb-zoom-btn.active{background:#ffffff;color:#0f172a;box-shadow:0 1px 3px rgba(15,23,42,0.12);}' +
    '.pb-scroll{overflow-x:auto;padding:14px 10px 24px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:18px;}' +
    '.pb-canvas{position:relative;display:inline-flex;align-items:stretch;gap:44px;min-width:100%;padding:8px 12px;transform-origin:top left;transition:transform 0.15s ease;}' +
    '.pb-svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;overflow:visible;}' +
    '.pb-col{position:relative;z-index:2;display:flex;flex-direction:column;width:248px;flex-shrink:0;}' +
    '.pb-col-head{background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;padding:11px 14px;margin-bottom:18px;box-shadow:0 2px 6px rgba(15,23,42,0.04);}' +
    '.pb-col-head.is-final{background:linear-gradient(135deg,#6d28d9,#7c3aed);border-color:#6d28d9;color:#ffffff;box-shadow:0 6px 16px rgba(109,40,217,0.28);}' +
    '.pb-col-title{font-size:0.84rem;font-weight:800;line-height:1.25;}' +
    '.pb-col-sub{font-size:0.71rem;opacity:0.78;margin-top:2px;font-weight:600;}' +
    '.pb-col-body{flex:1;display:flex;flex-direction:column;justify-content:space-around;gap:18px;}' +
    '.pb-match{position:relative;display:flex;flex-direction:column;gap:5px;cursor:pointer;}' +
    '.pb-match-meta{display:flex;justify-content:space-between;align-items:center;font-size:0.68rem;color:#64748b;font-weight:700;padding:0 4px;}' +
    '.pb-live-tag{color:#dc2626;background:#fee2e2;padding:1px 6px;border-radius:999px;font-size:0.64rem;font-weight:800;}' +
    '.pb-pill{display:flex;align-items:center;gap:8px;min-height:42px;padding:6px 10px;border-radius:11px;background:#ffffff;border:1.5px solid #e2e8f0;box-shadow:0 1px 3px rgba(15,23,42,0.04);transition:all 0.15s ease;}' +
    '.pb-pill.is-winner{background:linear-gradient(90deg,#f59e0b,#ea580c);border-color:#d97706;color:#ffffff;box-shadow:0 4px 12px rgba(234,88,12,0.25);}' +
    '.pb-pill.is-loser{background:#f1f5f9;border-color:#e2e8f0;color:#64748b;opacity:0.82;}' +
    '.pb-pill.is-waiting{background:#f8fafc;border:1.5px dashed #cbd5e1;color:#64748b;}' +
    '.pb-pill.is-bye{background:#f8fafc;border:1.5px dashed #e2e8f0;color:#94a3b8;font-style:italic;}' +
    '.pb-pill.is-live-card{border-color:#10b981;background:#f0fdf4;}' +
    '.pb-pill.is-trace{outline:2.5px solid #7c3aed;box-shadow:0 0 0 4px rgba(124,58,237,0.22);}' +
    '.pb-slot-tag{display:inline-flex;align-items:center;justify-content:center;min-width:28px;height:24px;padding:0 5px;border-radius:7px;font-size:0.68rem;font-weight:800;background:#e2e8f0;color:#334155;flex-shrink:0;}' +
    '.pb-pill.is-winner .pb-slot-tag{background:rgba(255,255,255,0.22);color:#ffffff;}' +
    '.pb-avs{display:inline-flex;align-items:center;flex-shrink:0;}' +
    '.pb-avs img{width:24px;height:24px;border-radius:50%;object-fit:cover;border:1.5px solid #ffffff;background:#e2e8f0;}' +
    '.pb-avs img+img{margin-left:-8px;}' +
    '.pb-txt{min-width:0;flex:1;line-height:1.2;}' +
    '.pb-name{font-size:0.78rem;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
    '.pb-sub{font-size:0.66rem;opacity:0.78;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px;}' +
    '.pb-score{font-size:0.78rem;font-weight:900;padding:2px 7px;border-radius:7px;background:rgba(15,23,42,0.06);color:#0f172a;flex-shrink:0;}' +
    '.pb-pill.is-winner .pb-score{background:rgba(255,255,255,0.24);color:#ffffff;}' +
    '.pb-podium-col{width:236px;flex-shrink:0;position:relative;z-index:2;display:flex;flex-direction:column;}' +
    '.pb-podium-card{background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:14px;display:flex;flex-direction:column;gap:10px;margin:auto 0;box-shadow:0 4px 14px rgba(15,23,42,0.05);}' +
    '.pb-pod-row{padding:9px 11px;border-radius:11px;border:1px solid #e2e8f0;background:#f8fafc;}' +
    '.pb-pod-row.is-gold{background:linear-gradient(135deg,#fffbeb,#fef3c7);border-color:#fcd34d;}' +
    '.pb-pod-row.is-silver{background:#f8fafc;border-color:#cbd5e1;}' +
    '.pb-pod-row.is-bronze{background:#fff7ed;border-color:#fed7aa;}' +
    '.pb-pod-lbl{font-size:0.7rem;font-weight:800;color:#475569;margin-bottom:2px;}' +
    '.pb-pod-val{font-size:0.82rem;font-weight:800;color:#0f172a;line-height:1.3;}';
  document.head.appendChild(st);
}

function brSetZoom(pct) {
  window.BR_ZOOM_PCT = pct;
  const cv = document.getElementById('pbBracketCanvas');
  if (cv) cv.style.transform = 'scale(' + (pct / 100) + ')';
  document.querySelectorAll('.pb-zoom-btn').forEach(function(b) {
    b.classList.toggle('active', Number(b.getAttribute('data-zoom')) === pct);
  });
}

function brTraceTeam_(teamKey, active) {
  if (!teamKey) return;
  document.querySelectorAll('.pb-pill[data-team-key]').forEach(function(el) {
    if (el.getAttribute('data-team-key') === teamKey) {
      el.classList.toggle('is-trace', !!active);
    }
  });
}

function brDrawConnectors_() {
  const canvas = document.getElementById('pbBracketCanvas');
  const svg = document.getElementById('pbConnectorSvg');
  if (!canvas || !svg) return;
  const scale = (window.BR_ZOOM_PCT || 100) / 100;
  const cRect = canvas.getBoundingClientRect();
  const w = canvas.scrollWidth;
  const h = canvas.scrollHeight;
  svg.setAttribute('width', w);
  svg.setAttribute('height', h);
  svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);

  const matchEls = canvas.querySelectorAll('.pb-match[data-next-id]');
  let paths = '';
  matchEls.forEach(function(srcEl) {
    const nextId = srcEl.getAttribute('data-next-id');
    if (!nextId) return;
    const dstEl = canvas.querySelector('.pb-match[data-mid="' + nextId.replace(/"/g, '\\"') + '"]');
    if (!dstEl) return;

    const sBox = srcEl.getBoundingClientRect();
    const dBox = dstEl.getBoundingClientRect();
    const x1 = (sBox.right - cRect.left) / scale;
    const y1 = (sBox.top + sBox.height / 2 - cRect.top) / scale;
    const x2 = (dBox.left - cRect.left) / scale;
    const y2 = (dBox.top + dBox.height / 2 - cRect.top) / scale;
    const midX = x1 + (x2 - x1) / 2;

    const hasWin = srcEl.getAttribute('data-has-winner') === '1';
    const stroke = hasWin ? '#f59e0b' : '#cbd5e1';
    const sw = hasWin ? '2.2' : '1.6';
    paths += '<path d="M ' + x1.toFixed(1) + ' ' + y1.toFixed(1) +
      ' H ' + midX.toFixed(1) +
      ' V ' + y2.toFixed(1) +
      ' H ' + x2.toFixed(1) +
      '" fill="none" stroke="' + stroke + '" stroke-width="' + sw + '" stroke-linejoin="round"/>';
  });
  svg.innerHTML = paths;
}

function brBuildDay1PreviewMatches_(cat, qCfg) {
  const lockObj = (typeof gdParseLockJson_ === 'function') ? gdParseLockJson_(cat) : null;
  let gLetters = [];
  if (lockObj && lockObj.locked === true && lockObj.groups && typeof lockObj.groups === 'object') {
    gLetters = Object.keys(lockObj.groups).sort().map(function(gk) {
      return String(gk).replace(/^G/i, '').toUpperCase() || gk;
    });
  }
  if (!gLetters.length) {
    const gCnt = Math.max(2, Math.min(8, Number(qCfg.groupCount) || 2));
    for (let i = 0; i < gCnt; i++) gLetters.push(String.fromCharCode(65 + i));
  }

  const qPer = Math.max(1, Number(qCfg.qualifyPerGroup) || 2);
  const extraCnt = Math.max(0, Number(qCfg.bestExtraCount) || 0);
  const catRec = (typeof getCategoryList === 'function' ? getCategoryList() : []).find(function(c) {
    return String(c.code || '').toUpperCase() === String(cat || '').toUpperCase();
  });
  let customPairs = null;
  try {
    const rObj = catRec && catRec.rulesJson ? (typeof catRec.rulesJson === 'string' ? JSON.parse(catRec.rulesJson) : catRec.rulesJson) : null;
    if (rObj && Array.isArray(rObj.bracketPairings) && rObj.bracketPairings.length) customPairs = rObj.bracketPairings;
  } catch (e) {}

  // สร้างลิสต์โควต้าตามลำดับความแข็ง
  const seeds = [];
  for (let r = 1; r <= qPer; r++) {
    gLetters.forEach(function(gl) {
      seeds.push({ code: gl + r, name: 'ที่ ' + r + ' กลุ่ม ' + gl + ' (' + gl + r + ')', group: gl, rank: r });
    });
  }
  for (let e = 1; e <= extraCnt; e++) {
    seeds.push({ code: 'B' + e, name: 'อันดับ ' + (qPer + 1) + ' ดีสุด #' + e, group: 'EXTRA', rank: qPer + 1 });
  }

  // หมุนลำดับการไขว้ตามรายการ (Deterministic per Tournament) เพื่อไม่ให้ซ้ำกันทุกรายการแต่ไม่เปลี่ยนตอน F5
  const tKey = String((DB && DB.settings && (DB.settings.activeTournamentId || DB.settings.tournamentName)) || 'DEFAULT') + '|' + String(cat || '');
  const shiftSalt = Number(window.BR_PAIR_SALT || 0);
  let hash = shiftSalt * 131;
  for (let i = 0; i < tKey.length; i++) hash = (hash * 31 + tKey.charCodeAt(i)) % 1000003;

  const sizing = brCalcDrawSizeAndPairs_(seeds);
  const drawSize = sizing.drawSize;
  const pairCount = sizing.pairCount;

  // จับคู่ไขว้ข้ามกลุ่มก่อน (ไม่ให้กลุ่มเดียวกันเจอกันในรอบแรก)
const slots = new Array(drawSize).fill(null);
  const byeObj_ = { code: 'BYE', name: 'BYE (ผ่านเข้ารอบอัตโนมัติ)', group: '', rank: 99 };
  const isByeSlot_ = function(s) {
    return !s || String(s.code || '').trim().toUpperCase().indexOf('BYE') === 0;
  };

  if (customPairs && customPairs.length === pairCount) {
    const byCode = {};
    seeds.forEach(function(s) { byCode[s.code] = s; });
    customPairs.forEach(function(pr, idx) {
      const cA = String((pr && pr[0]) || 'BYE').trim();
      const cB = String((pr && pr[1]) || 'BYE').trim();
      const isByeA = cA.toUpperCase().indexOf('BYE') === 0;
      const isByeB = cB.toUpperCase().indexOf('BYE') === 0;
      slots[idx * 2] = isByeA ? byeObj_ : (byCode[cA] || { code: cA, name: cA, group: '', rank: 2 });
      slots[idx * 2 + 1] = isByeB ? byeObj_ : (byCode[cB] || { code: cB, name: cB, group: '', rank: 2 });
    });
  } else {
    const pool = seeds.slice();
    const rot = gLetters.length > 0 ? (hash % gLetters.length) : 0;
    const rotatedGroups = gLetters.slice(rot).concat(gLetters.slice(0, rot));
    const orderedSeeds = [];
    for (let r = 1; r <= qPer; r++) {
      rotatedGroups.forEach(function(gl) {
        const hit = pool.find(function(s) { return s.group === gl && s.rank === r; });
        if (hit) orderedSeeds.push(hit);
      });
    }
    pool.filter(function(s) { return s.group === 'EXTRA'; }).forEach(function(s) { orderedSeeds.push(s); });

    const used = new Array(orderedSeeds.length).fill(false);
    const pairs = [];
    for (let p = 0; p < pairCount; p++) {
      let idxA = -1;
      for (let i = 0; i < orderedSeeds.length; i++) {
        if (!used[i]) { idxA = i; break; }
      }
      if (idxA === -1) { pairs.push([null, null]); continue; }
      used[idxA] = true;
      const a = orderedSeeds[idxA];

      let idxB = -1;
      for (let j = orderedSeeds.length - 1; j >= 0; j--) {
        if (!used[j] && orderedSeeds[j].group && a.group && orderedSeeds[j].group !== a.group && orderedSeeds[j].rank !== a.rank) {
          idxB = j; break;
        }
      }
      if (idxB === -1) {
        for (let j = orderedSeeds.length - 1; j >= 0; j--) {
          if (!used[j] && orderedSeeds[j].group !== a.group) { idxB = j; break; }
        }
      }
      if (idxB === -1) {
        for (let j = orderedSeeds.length - 1; j >= 0; j--) {
          if (!used[j]) { idxB = j; break; }
        }
      }
      if (idxB !== -1) { used[idxB] = true; pairs.push([a, orderedSeeds[idxB]]); }
      else { pairs.push([a, null]); }
    }

    const spread = [];
    const half = Math.ceil(pairs.length / 2);
    for (let i = 0; i < half; i++) {
      spread.push(pairs[i]);
      if (pairs[half + i]) spread.push(pairs[half + i]);
    }
    spread.forEach(function(pr, idx) {
      slots[idx * 2] = pr[0] || byeObj_;
      slots[idx * 2 + 1] = pr[1] || byeObj_;
    });

    if (seeds.length < drawSize) {
      let byeLeft = drawSize - seeds.length;
      for (let i = 0; i < slots.length && byeLeft > 0; i++) {
        if (isByeSlot_(slots[i])) { slots[i] = byeObj_; byeLeft--; }
      }
      for (let i = 0; i < slots.length && byeLeft > 0; i += 2) {
        const a = slots[i], b = slots[i + 1];
        if (a && a.rank === 1 && !isByeSlot_(b) && b.rank !== 1) { slots[i + 1] = byeObj_; byeLeft--; }
        else if (b && b.rank === 1 && !isByeSlot_(a) && a.rank !== 1) { slots[i] = byeObj_; byeLeft--; }
      }
    }
  }

  // บังคับให้ทีม rank > 1 ไม่ได้ BYE (สลับกับทีม rank === 1) และกันคู่ BYE vs BYE
  for (let mIdx = 0; mIdx < pairCount; mIdx++) {
    const aIdx = mIdx * 2, bIdx = mIdx * 2 + 1;
    const a = slots[aIdx], b = slots[bIdx];
    const aBye = isByeSlot_(a), bBye = isByeSlot_(b);
    if (aBye !== bBye) {
      const realSlot = aBye ? b : a;
      if (realSlot && Number(realSlot.rank || 2) > 1) {
        for (let k = 0; k < pairCount; k++) {
          if (k === mIdx) continue;
          const x = slots[k * 2], y = slots[k * 2 + 1];
          if (isByeSlot_(x) || isByeSlot_(y)) continue;
          if (x && x.rank === 1) {
            if (aBye) { slots[aIdx] = x; slots[k * 2] = realSlot; }
            else { slots[bIdx] = x; slots[k * 2] = realSlot; }
            break;
          }
          if (y && y.rank === 1) {
            if (aBye) { slots[aIdx] = y; slots[k * 2 + 1] = realSlot; }
            else { slots[bIdx] = y; slots[k * 2 + 1] = realSlot; }
            break;
          }
        }
      }
    }
  }

  for (let mIdx = 0; mIdx < pairCount; mIdx++) {
    const aIdx = mIdx * 2, bIdx = mIdx * 2 + 1;
    if (isByeSlot_(slots[aIdx]) && isByeSlot_(slots[bIdx])) {
      for (let k = 0; k < pairCount; k++) {
        if (k === mIdx) continue;
        const x = slots[k * 2], y = slots[k * 2 + 1];
        if (isByeSlot_(x) || isByeSlot_(y)) continue;
        if (x && x.rank === 1) { slots[k * 2 + 1] = byeObj_; slots[aIdx] = y; break; }
        if (y && y.rank === 1) { slots[k * 2] = byeObj_; slots[bIdx] = x; break; }
      }
    }
  }

  // กันไม่ให้ทีมที่ได้ BYE สองคู่ อยู่ติดกันในคู่รอบถัดไป (0-1 หรือ 2-3)
  const byePairIdx = [];
  for (let mIdx = 0; mIdx < pairCount; mIdx++) {
    if (isByeSlot_(slots[mIdx * 2]) || isByeSlot_(slots[mIdx * 2 + 1])) byePairIdx.push(mIdx);
  }
  for (let i = 0; i < byePairIdx.length; i++) {
    for (let j = i + 1; j < byePairIdx.length; j++) {
      const p1 = byePairIdx[i], p2 = byePairIdx[j];
      if (Math.floor(p1 / 2) === Math.floor(p2 / 2)) {
        for (let k = 0; k < pairCount; k++) {
          if (k === p1 || k === p2 || byePairIdx.indexOf(k) !== -1) continue;
          const tmpA = slots[p2 * 2], tmpB = slots[p2 * 2 + 1];
          slots[p2 * 2] = slots[k * 2]; slots[p2 * 2 + 1] = slots[k * 2 + 1];
          slots[k * 2] = tmpA; slots[k * 2 + 1] = tmpB;
          byePairIdx[j] = k;
          break;
        }
      }
    }
  }
  const rcfgs = [];
  if (drawSize >= 32) rcfgs.push({ code: 'R32', label: 'รอบ 32 ทีม (R32)', pairs: 16 });
  if (drawSize >= 16) rcfgs.push({ code: 'R16', label: 'รอบ 16 ทีม (R16)', pairs: 8 });
  if (drawSize >= 8)  rcfgs.push({ code: 'QF',  label: 'รอบ 8 ทีม (QF)', pairs: 4 });
  if (drawSize >= 4)  rcfgs.push({ code: 'SF',  label: 'รอบรองชนะเลิศ (SF)', pairs: 2 });
  rcfgs.push({ code: 'FINAL', label: 'รอบชิงชนะเลิศ (Final)', pairs: 1 });

  const out = [];
  let prevAuto = [];
  rcfgs.forEach(function(rc, rIdx) {
    const nextRc = rcfgs[rIdx + 1] || null;
    const curAuto = new Array(rc.pairs).fill(null);

    for (let i = 0; i < rc.pairs; i++) {
      const isF = rc.code === 'FINAL';
      const mId = isF ? (cat + '-FINAL') : (cat + '-' + rc.code + '-' + (i + 1).toString().padStart(2, '0'));
      const nextMatchId = nextRc
        ? (nextRc.code === 'FINAL' ? (cat + '-FINAL') : (cat + '-' + nextRc.code + '-' + (Math.floor(i / 2) + 1).toString().padStart(2, '0')))
        : '';

      let tA, tB, cA = '', cB = '';
            if (rIdx === 0) {
        const sA = slots[i * 2] || byeObj_;
        const sB = slots[i * 2 + 1] || byeObj_;
        tA = sA.name; cA = sA.code;
        tB = sB.name; cB = sB.code;
      } else {
        const prev = rcfgs[rIdx - 1];
        const pIdA = cat + '-' + prev.code + '-' + (i * 2 + 1).toString().padStart(2, '0');
        const pIdB = cat + '-' + prev.code + '-' + (i * 2 + 2).toString().padStart(2, '0');
        tA = prevAuto[i * 2] ? prevAuto[i * 2].name : ('รอผู้ชนะ ' + pIdA);
        cA = prevAuto[i * 2] ? prevAuto[i * 2].code : '';
        tB = prevAuto[i * 2 + 1] ? prevAuto[i * 2 + 1].name : ('รอผู้ชนะ ' + pIdB);
        cB = prevAuto[i * 2 + 1] ? prevAuto[i * 2 + 1].code : '';
      }

      const isByeA = String(tA || '').trim().toUpperCase().indexOf('BYE') === 0;
      const isByeB = String(tB || '').trim().toUpperCase().indexOf('BYE') === 0;
      if (!isByeA && tA.indexOf('รอผู้ชนะ') === -1 && isByeB) curAuto[i] = { code: cA, name: tA };
      else if (!isByeB && tB.indexOf('รอผู้ชนะ') === -1 && isByeA) curAuto[i] = { code: cB, name: tB };

      out.push({
        matchId: mId,
        round: rc.label,
        stage: 'KNOCKOUT',
        nextMatchId: nextMatchId,
        court: '',
        time: '',
        category: cat,
        teamA: tA,
        teamB: tB,
        slotCodeA: cA,
        slotCodeB: cB,
        status: 'Preview',
        winnerName: '',
        scoreSummary: '',
        isPreview: true
      });
    }
    prevAuto = curAuto;
  });

  return out;
}

function buildTreeBracketHTML(cm, cat, half, isPreviewMode) {
  ensureProBracketStyles_();
  const h32 = cm.some(function(m) { return String(m.matchId).indexOf('-R32-') !== -1; });
  const h16 = cm.some(function(m) { return String(m.matchId).indexOf('-R16-') !== -1; });
  const hQF = cm.some(function(m) { return String(m.matchId).indexOf('-QF-') !== -1; });
  const hSF = cm.some(function(m) { return String(m.matchId).indexOf('-SF-') !== -1; });
  const isB = h32 && half === 'B';
  function isDeadByePair_(m) {
  if (!m) return false;
  const a = stripSeedBadge_(m.teamA || '').trim().toUpperCase();
  const b = stripSeedBadge_(m.teamB || '').trim().toUpperCase();
  return (a === 'BYE' || a === '') && (b === 'BYE' || b === '');
}

  function findM(sfx, nextSfx) {
    const found = cm.find(function(x) { return String(x.matchId) === cat + '-' + sfx; });
    if (found) {
      if (!found.nextMatchId && nextSfx) found.nextMatchId = cat + '-' + nextSfx;
      return found;
    }
    return {
      matchId: cat + '-' + sfx,
      nextMatchId: nextSfx ? (cat + '-' + nextSfx) : '',
      teamA: 'รอผู้ชนะ',
      teamB: 'รอผู้ชนะ',
      status: isPreviewMode ? 'Preview' : 'Scheduled',
      winnerName: '',
      scoreSummary: '',
      isPreview: !!isPreviewMode
    };
  }

  function extractSideScore(m, side) {
    if (!m || m.isPreview || m.status === 'Scheduled') return '';
    if (m.scoreSummary === 'ชนะบาย (BYE)') return 'BYE';
    try {
      const st = m.liveJson ? JSON.parse(m.liveJson) : null;
      if (st && typeof st === 'object') {
        if (Number(st.setsA || 0) > 0 || Number(st.setsB || 0) > 0) {
          return String(side === 'A' ? st.setsA : st.setsB);
        }
        if (st.scoreA !== undefined || st.scoreB !== undefined) {
          return String(side === 'A' ? (st.scoreA || 0) : (st.scoreB || 0));
        }
      }
    } catch (e) {}
    return '';
  }

  function renderPill(m, side, slotCode) {
    const rawName = side === 'A' ? m.teamA : m.teamB;
    const clean = stripSeedBadge_(rawName || 'รอผู้ชนะ');
    const isBye = clean === 'BYE' || clean.toUpperCase().indexOf('BYE') === 0;
    const isWait = isBye || clean === '-' || clean.indexOf('รอผู้ชนะ') !== -1 || clean.indexOf('ผู้แพ้') !== -1 || clean.indexOf('ที่ ') === 0 || clean.indexOf('อันดับ ') === 0;
    const isFinished = m.status === 'Finished';
    const isLive = m.status === 'Live';
    const isWin = isFinished && m.winnerName && stripSeedBadge_(m.winnerName) === clean;
    const isLose = isFinished && m.winnerName && !isWin && !isBye;

    const isD = isDoubleCategory(m.category || cat);
    const det = !isWait ? getTeamDetailsFromPlayers(rawName, side === 'A' ? m.avatarA1 : m.avatarB1, side === 'A' ? m.avatarA2 : m.avatarB2, m.category || cat) : null;

    let cls = 'pb-pill';
    if (isWin) cls += ' is-winner';
    else if (isLose) cls += ' is-loser';
    else if (isBye) cls += ' is-bye';
    else if (isWait) cls += ' is-waiting';
    else if (isLive) cls += ' is-live-card';

    const leftHtml = (!isWait && det)
      ? '<span class="pb-avs"><img src="' + esc(det.av1) + '" alt="">' + (isD && det.p2 ? '<img src="' + esc(det.av2) + '" alt="">' : '') + '</span>'
      : '<span class="pb-slot-tag">' + esc(slotCode || (isBye ? 'BYE' : '•')) + '</span>';

    const mainTitle = (!isWait && det && det.club && det.club !== 'อิสระ') ? det.club : clean;
    const subTitle = (!isWait && det && det.club && det.club !== 'อิสระ') ? clean : '';
    const scVal = extractSideScore(m, side);
    const tKey = !isWait ? esc(clean.toLowerCase()) : '';
    const traceAttrs = tKey
      ? ' data-team-key="' + tKey + '" onmouseenter="brTraceTeam_(\'' + smJsStr_(clean.toLowerCase()) + '\', true)" onmouseleave="brTraceTeam_(\'' + smJsStr_(clean.toLowerCase()) + '\', false)"'
      : '';

    return '<div class="' + cls + '"' + traceAttrs + ' title="' + esc(clean) + '">' +
      leftHtml +
      '<div class="pb-txt">' +
        '<div class="pb-name">' + esc(mainTitle) + '</div>' +
        (subTitle ? '<div class="pb-sub">' + esc(subTitle) + '</div>' : '') +
      '</div>' +
      (scVal !== '' ? '<span class="pb-score tabular-nums">' + esc(scVal) + '</span>' : '') +
    '</div>';
  }

  function renderMatch(m) {
    const isLive = m.status === 'Live';
    const hasWin = (m.status === 'Finished' && !!m.winnerName) ? '1' : '0';
    const courtTxt = smHasCourt_(m.assignedCourt) ? m.assignedCourt : (smHasCourt_(m.court) ? m.court : '');
    const metaRight = isLive
      ? '<span class="pb-live-tag">● LIVE ' + esc(courtTxt) + '</span>'
      : (m.scoreSummary && m.scoreSummary !== '0-0' && m.scoreSummary !== 'ชนะบาย (BYE)'
          ? '<span class="tabular-nums">' + esc(m.scoreSummary) + '</span>'
          : (courtTxt ? '<span>' + esc(courtTxt) + (m.time ? ' • ' + esc(m.time) : '') + '</span>' : ''));
    const clickAttr = m.isPreview
      ? ''
      : ' onclick="openMatchInUmpire(\'' + smJsStr_(m.matchId) + '\')"';

    return '<div class="pb-match" data-mid="' + esc(m.matchId) + '" data-next-id="' + esc(m.nextMatchId || '') + '" data-has-winner="' + hasWin + '"' + clickAttr + '>' +
      '<div class="pb-match-meta"><span>' + esc(m.matchId) + '</span>' + metaRight + '</div>' +
      renderPill(m, 'A', m.slotCodeA || '') +
      renderPill(m, 'B', m.slotCodeB || '') +
    '</div>';
  }

  function renderCol(title, sub, matchesHtml, isFinal) {
    return '<div class="pb-col">' +
      '<div class="pb-col-head' + (isFinal ? ' is-final' : '') + '">' +
        '<div class="pb-col-title">' + esc(title) + '</div>' +
        '<div class="pb-col-sub">' + esc(sub) + '</div>' +
      '</div>' +
      '<div class="pb-col-body">' + matchesHtml + '</div>' +
    '</div>';
  }

  let colsHtml = '';
  if (h32) {
    const s = isB ? 9 : 1;
    let list = '';
    for (let i = 0; i < 8; i++) {
      const nIdx = Math.floor((s + i - 1) / 2) + 1;
      list += renderMatch(findM('R32-' + (s + i).toString().padStart(2, '0'), 'R16-' + nIdx.toString().padStart(2, '0')));
    }
    colsHtml += renderCol('รอบ 32 ทีม (R32)', isB ? 'สายล่าง (17–32)' : 'สายบน (1–16)', list, false);
  }
 if (h16) {
    const s = isB ? 5 : 1, c = h32 ? 4 : 8;
    let list = '';
    for (let i = 0; i < c; i++) {
      const nIdx = Math.floor((s + i - 1) / 2) + 1;
      const mObj = findM('R16-' + (s + i).toString().padStart(2, '0'), 'QF-' + nIdx.toString().padStart(2, '0'));
      if (isPreviewMode && !h32 && isDeadByePair_(mObj)) continue;
      list += renderMatch(mObj);
    }
    colsHtml += renderCol('รอบ 16 ทีม (R16)', c + ' คู่แข่งขัน', list, false);
  }
  if (hQF) {
  const s = isB ? 3 : 1, c = h32 ? 2 : 4;
  let list = '';
  for (let i = 0; i < c; i++) {
    const nIdx = Math.floor((s + i - 1) / 2) + 1;
    const mObj = findM('QF-' + (s + i).toString().padStart(2, '0'), 'SF-' + nIdx.toString().padStart(2, '0'));
    list += renderMatch(mObj);
  }
  colsHtml += renderCol('รอบ 8 ทีม (Quarterfinals)', c + ' คู่แข่งขัน', list, false);
}
  if (hSF) {
    const s = isB ? 2 : 1, c = h32 ? 1 : 2;
    let list = '';
    for (let i = 0; i < c; i++) {
      list += renderMatch(findM('SF-' + (s + i).toString().padStart(2, '0'), 'FINAL'));
    }
    colsHtml += renderCol('รอบรองชนะเลิศ (Semifinals)', 'ผู้แพ้รับรางวัลอันดับ 3 ร่วม', list, false);
  }

  const mF = findM('FINAL', '');
  colsHtml += renderCol('รอบชิงชนะเลิศ (Finals)', mF.time ? ('เวลา ' + mF.time) : 'ชิงแชมป์ประจำรุ่น', renderMatch(mF), true);

  // กล่องสรุปอันดับ (ชนะเลิศ / รองชนะเลิศ / อันดับ 3 ร่วม)
  const champName = (mF.status === 'Finished' && mF.winnerName) ? stripSeedBadge_(mF.winnerName) : 'รอผลการแข่งขัน';
  let runnerUp = 'รอผลการแข่งขัน';
  if (mF.status === 'Finished' && mF.winnerName) {
    const wClean = stripSeedBadge_(mF.winnerName);
    runnerUp = (stripSeedBadge_(mF.teamA) === wClean) ? stripSeedBadge_(mF.teamB) : stripSeedBadge_(mF.teamA);
  }
  const joint3rd = [];
  ['SF-01', 'SF-02'].forEach(function(sfx) {
    const sfM = cm.find(function(x) { return String(x.matchId) === cat + '-' + sfx; });
    if (sfM && sfM.status === 'Finished' && sfM.winnerName) {
      const wClean = stripSeedBadge_(sfM.winnerName);
      const loser = (stripSeedBadge_(sfM.teamA) === wClean) ? stripSeedBadge_(sfM.teamB) : stripSeedBadge_(sfM.teamA);
      if (loser && loser !== 'BYE') joint3rd.push(loser);
    }
  });
  const thirdText = joint3rd.length ? joint3rd.join('<br>') : 'ผู้แพ้รอบรองชนะเลิศ (2 ทีม)';

  const podiumCol =
    '<div class="pb-podium-col">' +
      '<div class="pb-col-head" style="background:#fffbeb; border-color:#fde68a;">' +
        '<div class="pb-col-title" style="color:#b45309;">🏆 สรุปอันดับประจำรุ่น</div>' +
        '<div class="pb-col-sub" style="color:#92400e;">ระบบอันดับ 3 ร่วม (ไม่มีชิงที่ 3)</div>' +
      '</div>' +
      '<div class="pb-podium-card">' +
        '<div class="pb-pod-row is-gold"><div class="pb-pod-lbl">🥇 ชนะเลิศ (Champion)</div><div class="pb-pod-val">' + esc(champName) + '</div></div>' +
        '<div class="pb-pod-row is-silver"><div class="pb-pod-lbl">🥈 รองชนะเลิศ (Runner-up)</div><div class="pb-pod-val">' + esc(runnerUp) + '</div></div>' +
        '<div class="pb-pod-row is-bronze"><div class="pb-pod-lbl">🥉 อันดับ 3 ร่วม (Joint 3rd)</div><div class="pb-pod-val">' + thirdText + '</div></div>' +
      '</div>' +
    '</div>';

  const zoomPct = window.BR_ZOOM_PCT || 100;
  const toolbar =
    '<div class="pb-toolbar">' +
      '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
        (isPreviewMode
          ? '<span class="pb-mode-pill is-preview">📋 ผังสายล่วงหน้า (Day 1 Preview — อัปเดตตามตั้งค่าทีมเข้ารอบ)</span>'
          : '<span class="pb-mode-pill is-live">⚡ สายการแข่งขันจริง (คลิกการ์ดเพื่อเปิดหน้ากรรมการ)</span>') +
      '</div>' +
      '<div class="pb-zoom-group">' +
        '<button type="button" class="pb-zoom-btn' + (zoomPct === 80 ? ' active' : '') + '" data-zoom="80" onclick="brSetZoom(80)">80%</button>' +
        '<button type="button" class="pb-zoom-btn' + (zoomPct === 100 ? ' active' : '') + '" data-zoom="100" onclick="brSetZoom(100)">100%</button>' +
      '</div>' +
    '</div>';

  setTimeout(function() {
    requestAnimationFrame(brDrawConnectors_);
  }, 40);

  return toolbar +
    '<div class="pb-scroll">' +
      '<div id="pbBracketCanvas" class="pb-canvas" style="transform:scale(' + (zoomPct / 100) + ');">' +
        '<svg id="pbConnectorSvg" class="pb-svg"></svg>' +
        colsHtml +
        podiumCol +
      '</div>' +
    '</div>';
}
function brGetSeedSlots_(cat, qCfg) {
  const lockObj = (typeof gdParseLockJson_ === 'function') ? gdParseLockJson_(cat) : null;
  let gLetters = [];
  if (lockObj && lockObj.locked === true && lockObj.groups && typeof lockObj.groups === 'object') {
    gLetters = Object.keys(lockObj.groups).sort().map(function(gk) {
      return String(gk).replace(/^G/i, '').toUpperCase() || gk;
    });
  }
  if (!gLetters.length) {
    const gCnt = Math.max(2, Math.min(8, Number(qCfg.groupCount) || 2));
    for (let i = 0; i < gCnt; i++) gLetters.push(String.fromCharCode(65 + i));
  }
  const qPer = Math.max(1, Number(qCfg.qualifyPerGroup) || 2);
  const extraCnt = Math.max(0, Number(qCfg.bestExtraCount) || 0);
  const seeds = [];
  for (let r = 1; r <= qPer; r++) {
    gLetters.forEach(function(gl) {
      seeds.push({ code: gl + r, name: 'ที่ ' + r + ' กลุ่ม ' + gl + ' (' + gl + r + ')', group: gl, rank: r });
    });
  }
  for (let e = 1; e <= extraCnt; e++) {
    seeds.push({ code: 'B' + e, name: 'อันดับ ' + (qPer + 1) + ' ดีสุด #' + e, group: 'EXTRA', rank: qPer + 1 });
  }
  return { gLetters: gLetters, qPer: qPer, extraCnt: extraCnt, seeds: seeds };
}

function brReadCustomPairings_(cat) {
  const catRec = (typeof getCategoryList === 'function' ? getCategoryList() : []).find(function(c) {
    return String(c.code || '').toUpperCase() === String(cat || '').toUpperCase();
  });
  try {
    const rObj = catRec && catRec.rulesJson
      ? (typeof catRec.rulesJson === 'string' ? JSON.parse(catRec.rulesJson) : catRec.rulesJson)
      : null;
    if (rObj && Array.isArray(rObj.bracketPairings) && rObj.bracketPairings.length) {
      return rObj.bracketPairings;
    }
  } catch (e) {}
  return null;
}

function brComputeAutoPairings_(cat, qCfg, saltOverride) {
  const info = brGetSeedSlots_(cat, qCfg);
  const gLetters = info.gLetters;
  const qPer = info.qPer;
  const seeds = info.seeds;
  const n = Math.max(2, seeds.length);
  let drawSize = 2;
  while (drawSize < n && drawSize < 32) drawSize *= 2;
  const pairCount = drawSize / 2;

  const winners = seeds.filter(function(s) { return s.group !== 'EXTRA' && s.rank === 1; });
  const runners = seeds.filter(function(s) { return s.group !== 'EXTRA' && s.rank > 1; });
  const extras  = seeds.filter(function(s) { return s.group === 'EXTRA'; });

  // เรียงรองแชมป์แบบไขว้มาตรฐาน (เช่น A,B,C,D -> D,C,B,A)
  const runnersRev = runners.slice().reverse();
  const pairs = [];
  const usedCode = {};

  const markUsed = function(code) { if (code) usedCode[code] = true; };
  const takeFirstUnused = function(list, pred) {
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (!it || usedCode[it.code]) continue;
      if (!pred || pred(it)) {
        markUsed(it.code);
        return it.code;
      }
    }
    return null;
  };
  let byeLeft = drawSize - seeds.length;
  for (let i = 0; i < winners.length && byeLeft > 0; i++, byeLeft--) {
    markUsed(winners[i].code);
    pairs.push([winners[i].code, 'BYE']);
  }
  // 1) จับแชมป์กลุ่ม (Rank 1) เจอ EXTRA (B1, B2...) ก่อน เพื่อไม่ให้ EXTRA เจอกันเอง
  for (let i = 0; i < winners.length && pairs.length < pairCount; i++) {
    const w = winners[i];
    if (usedCode[w.code]) continue;
    const oppExtra = takeFirstUnused(extras, function(ex) { return ex.group !== w.group; });
    if (oppExtra) {
      markUsed(w.code);
      pairs.push([w.code, oppExtra]);
    }
  }

  // 2) แชมป์กลุ่มที่เหลือ เจอรองแชมป์กลุ่มอื่น (คนละกลุ่ม)
  for (let i = 0; i < winners.length && pairs.length < pairCount; i++) {
    const w = winners[i];
    if (usedCode[w.code]) continue;
    const oppRunner =
      takeFirstUnused(runnersRev, function(r) { return r.group !== w.group && r.rank === 2; }) ||
      takeFirstUnused(runnersRev, function(r) { return r.group !== w.group; });
    markUsed(w.code);
    pairs.push([w.code, oppRunner || 'BYE']);
  }

  // 3) รองแชมป์กลุ่มที่เหลือ จับไขว้ข้ามกลุ่ม (หลีกเลี่ยงกลุ่มเดียวกัน)
  const remPool = runners.concat(extras).filter(function(s) { return !usedCode[s.code]; });
  while (pairs.length < pairCount && remPool.length > 0) {
    const a = remPool.shift();
    if (!a || usedCode[a.code]) continue;
    markUsed(a.code);

    let bIdx = remPool.findIndex(function(b) {
      return !usedCode[b.code] && b.group && a.group && b.group !== a.group && !(a.group === 'EXTRA' && b.group === 'EXTRA');
    });
    if (bIdx === -1) {
      bIdx = remPool.findIndex(function(b) { return !usedCode[b.code] && b.group !== a.group; });
    }
    if (bIdx === -1) {
      bIdx = remPool.findIndex(function(b) { return !usedCode[b.code]; });
    }

    if (bIdx !== -1) {
      const b = remPool.splice(bIdx, 1)[0];
      markUsed(b.code);
      pairs.push([a.code, b.code]);
    } else {
      pairs.push([a.code, 'BYE']);
    }
  }

    while (pairs.length < pairCount) pairs.push(['BYE', 'BYE']);

  // กระจายคู่สายแบบมาตรฐาน (สลับบน-ล่าง)
  const spread = [];
  const half = Math.ceil(pairs.length / 2);
  for (let i = 0; i < half; i++) {
    spread.push(pairs[i]);
    if (pairs[half + i]) spread.push(pairs[half + i]);
  }
  return spread.slice(0, pairCount);
}

function brPersistPairings_(cat, pairingsOrNull, toastMsg) {
  const code = String(cat || '').trim().toUpperCase();
  if (!code || typeof getToken_ !== 'function') return;
  const catRec = (typeof getCategoryList === 'function' ? getCategoryList() : []).find(function(c) {
    return String(c.code || '').toUpperCase() === code;
  }) || { code: code, name: code, mode: 'DOUBLE' };

  let rulesObj = {};
  try {
    rulesObj = catRec.rulesJson
      ? (typeof catRec.rulesJson === 'string' ? JSON.parse(catRec.rulesJson) : Object.assign({}, catRec.rulesJson))
      : {};
  } catch (e) { rulesObj = {}; }

  if (pairingsOrNull && pairingsOrNull.length) {
    rulesObj.bracketPairings = pairingsOrNull;
  } else {
    delete rulesObj.bracketPairings;
  }
  rulesObj.thirdPlaceMatch = false;

  const payload = Object.assign({}, catRec, {
    code: code,
    thirdPlaceMatch: false,
    rulesJson: JSON.stringify(rulesObj)
  });

  if (typeof pendingWrites !== 'undefined') pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      if (typeof pendingWrites !== 'undefined') pendingWrites = Math.max(0, pendingWrites - 1);
      if (!res || !res.ok) {
        showToast((res && res.message) || 'บันทึกคู่ไขว้ไม่สำเร็จ', 'error');
        return;
      }
      if (Array.isArray(res.categories)) DB.categories = res.categories;
      if (typeof renderSettingsCategories === 'function') renderSettingsCategories();
      renderBracketAndLogs();
      showToast(toastMsg || 'บันทึกคู่ไขว้สายเรียบร้อยแล้ว', 'success');
    })
    .withFailureHandler(function(err) {
      if (typeof pendingWrites !== 'undefined') pendingWrites = Math.max(0, pendingWrites - 1);
      if (typeof handleServerError === 'function') handleServerError(err);
    })
    .saveCategory(payload, getToken_());
}

function brRandomizeAndSavePairings(cat) {
  const code = String(cat || currentBracketViewCat || '').trim().toUpperCase();
  if (!code) return;
  const qCfg = (typeof getCatQualifyConfig_ === 'function')
    ? getCatQualifyConfig_(code)
    : { qualifyPerGroup: 2, bestExtraCount: 0, groupCount: 2 };

  const info = brGetSeedSlots_(code, qCfg);
  const seeds = info.seeds || [];
  const n = Math.max(2, seeds.length);
  let drawSize = 2;
  while (drawSize < n && drawSize < 32) drawSize *= 2;
  const pairCount = drawSize / 2;

  // แยกทีม rank === 1 (แชมป์กลุ่ม) กับทีมที่เหลือ และคำนวณจำนวน BYE ที่ขาดจริง
  const rank1 = seeds.filter(function(s) { return s.group !== 'EXTRA' && s.rank === 1; });
  const others = seeds.filter(function(s) { return !(s.group !== 'EXTRA' && s.rank === 1); });
  const byeNeeded = Math.max(0, drawSize - seeds.length);

  // สุ่มสลับเฉพาะภายในกลุ่ม rank 1 และกลุ่มที่เหลือ
  const randList = function(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  };

  const r1Shuf = randList(rank1);
  const otherShuf = randList(others);
  const pairs = [];
  let byeLeft = byeNeeded;

  // 1) จับคู่ BYE ให้ทีม rank 1 ก่อน (สูงสุดไม่เกินครึ่งสาย เพื่อไม่ให้ BYE ชนกันเองในรอบถัดไป)
  const byePairs = [];
  const nonByeR1 = [];
  r1Shuf.forEach(function(s) {
    if (byeLeft > 0 && byePairs.length < Math.floor(pairCount / 2)) {
      byePairs.push([s.code, 'BYE']);
      byeLeft--;
    } else {
      nonByeR1.push(s);
    }
  });

  // 2) จับคู่ทีมที่เหลือ (ไม่ให้กลุ่มเดียวกันเจอกันถ้าเลี่ยงได้)
  const pool = randList(nonByeR1.concat(otherShuf));
  const used = {};
  const normalPairs = [];
  for (let i = 0; i < pool.length; i++) {
    const a = pool[i];
    if (!a || used[a.code]) continue;
    used[a.code] = true;
    let bIdx = -1;
    for (let j = i + 1; j < pool.length; j++) {
      const b = pool[j];
      if (!b || used[b.code]) continue;
      if (b.group && a.group && b.group !== a.group) { bIdx = j; break; }
    }
    if (bIdx === -1) {
      for (let j = i + 1; j < pool.length; j++) {
        if (pool[j] && !used[pool[j].code]) { bIdx = j; break; }
      }
    }
    if (bIdx !== -1) {
      used[pool[bIdx].code] = true;
      normalPairs.push([a.code, pool[bIdx].code]);
    } else {
      normalPairs.push([a.code, byeLeft > 0 ? (byeLeft--, 'BYE') : 'BYE']);
    }
  }

  // 3) กระจายคู่ BYE ให้อยู่คนละครึ่งสาย (บน/ล่าง) เพื่อไม่ให้ทีมที่ได้ BYE ชนกันเองในรอบถัดไป
  const halfPairs = Math.max(1, Math.floor(pairCount / 2));
  const topPairs = [];
  const botPairs = [];
  byePairs.forEach(function(pr, idx) {
    if (idx % 2 === 0 && topPairs.length < halfPairs) topPairs.push(pr);
    else if (botPairs.length < halfPairs) botPairs.push(pr);
    else topPairs.push(pr);
  });

  const remNorm = randList(normalPairs);
  while (topPairs.length < halfPairs && remNorm.length) topPairs.push(remNorm.shift());
  while (botPairs.length < halfPairs && remNorm.length) botPairs.push(remNorm.shift());

  // สลับลำดับภายในแต่ละครึ่งสาย (คง BYE ไว้คู่ rank 1 เสมอ)
  const topShuf = randList(topPairs);
  const botShuf = randList(botPairs);
  for (let i = 0; i < halfPairs; i++) {
    if (topShuf[i]) pairs.push(topShuf[i]);
    if (botShuf[i]) pairs.push(botShuf[i]);
  }
  while (pairs.length < pairCount) {
    pairs.push(remNorm.length ? remNorm.shift() : ['BYE', 'BYE']);
  }

  brPersistPairings_(code, pairs.slice(0, pairCount), 'สุ่มและบันทึกคู่ไขว้สาย ' + code + ' เรียบร้อยแล้ว');
}

function brCloseSwapModal_() {
  const el = document.getElementById('brSwapPairingsModal');
  if (el) el.remove();
}
function brCalcDrawSizeAndPairs_(seeds) {
  const n = Math.max(2, (seeds || []).length);
  let drawSize = 2;
  while (drawSize < n && drawSize < 32) drawSize *= 2;
  const pairCount = drawSize / 2;
  const roundMap = {
    16: { tag: 'R32', label: 'รอบ 32 ทีม (R32)' },
    8:  { tag: 'R16', label: 'รอบ 16 ทีม (R16)' },
    4:  { tag: 'QF',  label: 'รอบ 8 ทีม (QF)' },
    2:  { tag: 'SF',  label: 'รอบรองฯ (SF)' },
    1:  { tag: 'FINAL', label: 'รอบชิงฯ (Final)' }
  };
  const info = roundMap[pairCount] || { tag: 'KO', label: 'รอบแรก' };
  return { drawSize: drawSize, pairCount: pairCount, roundTag: info.tag, roundLabel: info.label };
}
function brOnSwapSelectChange_(selEl) {
  const modal = document.getElementById('brSwapPairingsModal');
  if (!modal || !selEl) return;

  const newVal = String(selEl.value || 'BYE');
  const oldVal = String(selEl.getAttribute('data-prev') || 'BYE');
  if (newVal === oldVal) return;

  const allSelects = modal.querySelectorAll('.br-pair-a, .br-pair-b');
  for (let i = 0; i < allSelects.length; i++) {
    const other = allSelects[i];
    if (other === selEl) continue;
    if (String(other.value || 'BYE') === newVal) {
      other.value = oldVal;
      other.setAttribute('data-prev', oldVal);
      other.style.transition = 'background-color 0.25s ease';
      other.style.backgroundColor = '#fef08a';
      setTimeout(function() { other.style.backgroundColor = ''; }, 700);
      break;
    }
  }

  selEl.setAttribute('data-prev', newVal);
}

function brOpenSwapPairingsModal(cat) {
  const code = String(cat || currentBracketViewCat || '').trim().toUpperCase();
  if (!code) return;
  brCloseSwapModal_();

  const qCfg = (typeof getCatQualifyConfig_ === 'function')
    ? getCatQualifyConfig_(code)
    : { qualifyPerGroup: 2, bestExtraCount: 0, groupCount: 2 };
  const info = brGetSeedSlots_(code, qCfg);
  const sizing = brCalcDrawSizeAndPairs_(info.seeds);
  const savedPairs = brReadCustomPairings_(code);
  const validSaved = (savedPairs && savedPairs.length === sizing.pairCount) ? savedPairs : null;
  const currentPairs = validSaved || brComputeAutoPairings_(code, qCfg);

  const buildSelectHtml_ = function(clsName, idx, selectedVal) {
    const sel = String(selectedVal || 'BYE');
    const opts = info.seeds.map(function(s) {
      return '<option value="' + esc(s.code) + '"' + (s.code === sel ? ' selected' : '') + '>' + esc(s.name) + '</option>';
    });
    opts.push('<option value="BYE"' + (sel === 'BYE' ? ' selected' : '') + '>BYE</option>');
    return '<select class="form-control ' + clsName + '" data-idx="' + idx + '" data-prev="' + esc(sel) + '" onchange="brOnSwapSelectChange_(this)">' + opts.join('') + '</select>';
  };

  const rowsHtml = currentPairs.map(function(pr, idx) {
    const aVal = pr[0] || 'BYE';
    const bVal = pr[1] || 'BYE';
    return '<div style="display:grid;grid-template-columns:66px 1fr 28px 1fr;gap:8px;align-items:center;padding:8px 10px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;">' +
      '<b style="font-size:0.78rem;color:#334155;">คู่ที่ ' + (idx + 1) + '</b>' +
      buildSelectHtml_('br-pair-a', idx, aVal) +
      '<span style="text-align:center;font-weight:800;color:#64748b;">VS</span>' +
      buildSelectHtml_('br-pair-b', idx, bVal) +
    '</div>';
  }).join('');

  const overlay = document.createElement('div');
  overlay.id = 'brSwapPairingsModal';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,0.55);display:flex;align-items:center;justify-content:center;padding:16px;';
  overlay.onclick = function(ev) { if (ev.target === overlay) brCloseSwapModal_(); };

  overlay.innerHTML =
    '<div style="width:100%;max-width:620px;max-height:85vh;display:flex;flex-direction:column;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 20px 50px rgba(15,23,42,0.3);">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-bottom:1px solid #e2e8f0;background:#f8fafc;">' +
        '<div>' +
          '<div style="font-weight:800;font-size:1rem;color:#0f172a;">✏️ กำหนดคู่ไขว้สายเอง — ประเภท ' + esc(code) + '</div>' +
          '<div style="font-size:0.75rem;color:#64748b;">' + esc(sizing.roundLabel) + ' • ทั้งหมด ' + sizing.pairCount + ' คู่ • เลือกเปลี่ยนแล้วระบบจะสลับตำแหน่งให้อัตโนมัติ</div>' +
        '</div>' +
        '<button type="button" class="btn btn-outline btn-sm" onclick="brCloseSwapModal_()">✕</button>' +
      '</div>' +
      '<div style="padding:14px 18px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;">' + rowsHtml + '</div>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:12px 18px;border-top:1px solid #e2e8f0;background:#f8fafc;flex-wrap:wrap;">' +
        '<button type="button" class="btn btn-outline btn-sm" onclick="brCloseSwapModal_(); brPersistPairings_(\'' + smJsStr_(code) + '\', null, \'ล้างคู่ไขว้เอง กลับเป็นอัตโนมัติแล้ว\')">↺ ใช้ค่าอัตโนมัติ</button>' +
        '<div style="display:flex;gap:8px;">' +
          '<button type="button" class="btn btn-outline btn-sm" onclick="brCloseSwapModal_()">ยกเลิก</button>' +
          '<button type="button" class="btn btn-primary btn-sm" onclick="brSaveSwapPairings_(\'' + smJsStr_(code) + '\')">💾 บันทึกคู่ไขว้</button>' +
        '</div>' +
      '</div>' +
    '</div>';

  document.body.appendChild(overlay);
}

function brSaveSwapPairings_(cat) {
  const modal = document.getElementById('brSwapPairingsModal');
  if (!modal) return;
  const aEls = modal.querySelectorAll('.br-pair-a');
  const bEls = modal.querySelectorAll('.br-pair-b');
  const nextPairs = [];
  for (let i = 0; i < aEls.length; i++) {
    nextPairs.push([aEls[i].value, bEls[i] ? bEls[i].value : 'BYE']);
  }
  brCloseSwapModal_();
  brPersistPairings_(cat, nextPairs, 'บันทึกคู่ไขว้สาย ' + cat + ' เรียบร้อยแล้ว');
}
function renderBracketAndLogs() {
  const brOv = document.getElementById('bracketOverviewWrap');
  const brDetail = document.getElementById('bracketDetailBar');
  const brActions = document.getElementById('bracketActionBar');
  const brBox = document.getElementById('bracketContainer');
  const brSel = document.getElementById('bracketCatFilter');
  const halfBox = document.getElementById('bracketHalfToggleBox');
  if (!brBox) return;

  if (!currentBracketViewCat || currentBracketViewCat === 'ALL') {
    if (brOv) {
      brOv.style.display = 'block';
      renderCategoryPickerCards_('bracketOverviewWrap', 'BRACKET', 'brSelectCategory');
    }
    if (brDetail) brDetail.style.display = 'none';
    if (brActions) brActions.style.display = 'none';
    if (halfBox) halfBox.style.display = 'none';
    brBox.style.display = 'none';
    brBox.innerHTML = '';
    return;
  }

  const cat = String(currentBracketViewCat).trim().toUpperCase();
  if (brSel) brSel.value = cat;
  if (brOv) brOv.style.display = 'none';
  if (brActions) brActions.style.display = 'flex';
  brBox.style.display = 'block';

  const qCfg = (typeof getCatQualifyConfig_ === 'function')
    ? getCatQualifyConfig_(cat)
    : { qualifyPerGroup: 2, bestExtraCount: 0, extraRank: 3, groupCount: 2 };
  const canManage = (typeof isManagerRole_ === 'function') ? isManagerRole_() : false;
  const extraBracketBtns = canManage
    ? '<button type="button" class="btn btn-outline btn-sm" onclick="brRandomizeAndSavePairings(\'' + smJsStr_(cat) + '\')">🎲 สุ่มไขว้สายใหม่</button>' +
      '<button type="button" class="btn btn-outline btn-sm" onclick="brOpenSwapPairingsModal(\'' + smJsStr_(cat) + '\')">✏️ สลับคู่ไขว้เอง</button>'
    : '';

  if (brDetail) {
    const catLbl = (typeof getCategoryLabel_ === 'function') ? getCategoryLabel_(cat) : cat;
    const isD = (typeof isDoubleCategory === 'function') ? isDoubleCategory(cat) : true;
    const qDesc = 'เข้ารอบกลุ่มละ ' + qCfg.qualifyPerGroup + ' ทีม' +
      (qCfg.bestExtraCount > 0 ? (' + อันดับ ' + qCfg.extraRank + ' ดีสุด ' + qCfg.bestExtraCount + ' ทีม') : '') +
      ' • อันดับ 3 ร่วม';
    brDetail.style.display = 'flex';
    brDetail.innerHTML =
      '<button type="button" class="btn btn-outline btn-sm" onclick="brBackToCategories()">← กลับหน้าประเภท</button>' +
      '<div style="flex:1; min-width:180px;">' +
        '<div class="cat-detail-title">ประเภท ' + esc(catLbl) + '</div>' +
        '<div class="cat-detail-sub">' + (isD ? 'คู่ (2 คน)' : 'เดี่ยว (1 คน)') + ' • ' + esc(qDesc) + '</div>' +
      '</div>' +
      (canManage
        ? '<button type="button" class="btn btn-outline btn-sm" onclick="editCategoryByCode(\'' + esc(cat) + '\')">⚙️ ปรับจำนวนเข้ารอบ</button>'
        : '');
  }

  const cm = (DB.matches || []).filter(function(m) {
    if (!m || String(m.category || '').trim().toUpperCase() !== cat) return false;
    const id = String(m.matchId || '');
    return id.indexOf('-R32-') !== -1 || id.indexOf('-R16-') !== -1 || id.indexOf('-QF-') !== -1 ||
           id.indexOf('-SF-') !== -1 || id === cat + '-FINAL';
  });

  const isPreviewMode = cm.length === 0;
  const displayMatches = isPreviewMode ? brBuildDay1PreviewMatches_(cat, qCfg) : cm;

  const hasR32 = displayMatches.some(function(m) { return String(m.matchId || '').indexOf('-R32-') !== -1; });
  const half = (typeof activeBracketHalf !== 'undefined' && activeBracketHalf) ? activeBracketHalf : 'A';

  if (brActions) {
    brActions.innerHTML =
      '<select id="bracketCatFilter" class="form-control" style="display:none;" onchange="renderBracketAndLogs()"></select>' +
      '<button type="button" class="btn btn-gold btn-sm" data-role="manager-only" onclick="createKnockoutFromGroups()">⚡ สร้างสาย KO จากผลรอบกลุ่ม</button>' +
      extraBracketBtns +
      '<div id="bracketHalfToggleBox" style="display:' + (hasR32 ? 'inline-flex' : 'none') + '; background:#e2e8f0; padding:4px; border-radius:10px; gap:4px;">' +
        '<button type="button" id="btnBracketSideA" class="btn ' + (half === 'A' ? 'btn-primary' : 'btn-outline') + ' btn-sm" onclick="switchBracketHalf(\'A\')">สาย A (1-16)</button>' +
        '<button type="button" id="btnBracketSideB" class="btn ' + (half === 'B' ? 'btn-primary' : 'btn-outline') + ' btn-sm" onclick="switchBracketHalf(\'B\')">สาย B (17-32)</button>' +
      '</div>' +
      '<button type="button" class="btn btn-outline btn-sm" onclick="window.print()">🖨️ พิมพ์สาย</button>';
  }

  brBox.innerHTML = buildTreeBracketHTML(displayMatches, cat, half, isPreviewMode);
}
/* ================= 3. SCHEDULE, MULTI-VIEW & CONFLICT DETECTION ================= */

function setScheduleViewMode(mode, btnEl) {
  currentScheduleViewMode = mode;
  document.querySelectorAll('#schedViewModePills .pill-btn').forEach(function(b) { b.classList.remove('active'); });
  if (btnEl) btnEl.classList.add('active');
  renderScheduleAndOverview();
}

function getMatchPlayerNames_(m) {
  return String(stripSeedBadge_(m.teamA || '') + ' / ' + stripSeedBadge_(m.teamB || ''))
    .split('/')
    .map(function(s) { return s.trim().toLowerCase(); })
    .filter(function(s) { return s && s !== 'bye' && s.indexOf('รอผู้ชนะ') === -1 && s.indexOf('ผู้แพ้') === -1; });
}

function detectScheduleConflicts_(matches) {
  const conflicts = [];
  const conflictMatchIds = {};
  const active = (matches || []).filter(function(m) {
    return m.status !== 'Finished' && m.court && m.court !== 'ชนะบาย (BYE)' && m.time && m.time !== '-';
  });

  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i], b = active[j];
      if (String(a.time).trim() === String(b.time).trim()) {
        if (String(a.court).trim() === String(b.court).trim()) {
          conflicts.push('สนามซ้ำ ' + a.court + ' เวลา ' + a.time + ': ' + a.matchId + ' ชนกับ ' + b.matchId);
          conflictMatchIds[a.matchId] = true;
          conflictMatchIds[b.matchId] = true;
        }
        const pA = getMatchPlayerNames_(a);
        const pB = getMatchPlayerNames_(b);
        const overlap = pA.find(function(n) { return pB.indexOf(n) !== -1; });
        if (overlap) {
          conflicts.push('นักกีฬาลงแข่งซ้อนเวลา ' + a.time + ' (' + overlap + '): ' + a.matchId + ' กับ ' + b.matchId);
          conflictMatchIds[a.matchId] = true;
          conflictMatchIds[b.matchId] = true;
        }
      }
    }
  }
  return { list: conflicts, map: conflictMatchIds };
}

/* ================= MATCH SCHEDULE & AUTOMATIC COURT MANAGEMENT (V2) ================= */

const SM_STATE = {
  controlLoaded: false,
  loading: false,
  config: null,
  draftConfig: null,
  courtNames: [],
  courtStates: { courts: {}, revision: 0 },
  conflicts: [],
  panelCollapsed: false,
  lastRevision: -1,
  pollTimer: null,
  koPreview: null,
  koCat: '',
  koQualify: 2,
  koDayNo: 2,
  koThirdPlace: false
};

function smJsStr_(s) {
  return esc(String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
}

function smIsKoMatchClient_(m) {
  const st = String((m && m.stage) || '').trim().toUpperCase();
  if (st === 'KNOCKOUT' || st === 'KO' || st === 'FINAL') return true;
  if (st === 'GROUP') return false;
  const rd = String((m && m.round) || '').toLowerCase();
  return rd.indexOf('ชิง') !== -1 || rd.indexOf('รอง') !== -1 ||
    rd.indexOf('8 ทีม') !== -1 || rd.indexOf('16 ทีม') !== -1 ||
    rd.indexOf('32 ทีม') !== -1 || rd.indexOf('quarter') !== -1 ||
    rd.indexOf('semi') !== -1 || rd.indexOf('final') !== -1 ||
    rd.indexOf('แพ้คัดออก') !== -1 || rd.indexOf('knockout') !== -1 ||
    rd.indexOf('ko') !== -1;
}

function smExtractGroupLabel_(m) {
  if (m && m.groupCode) {
    return 'กลุ่ม ' + String(m.groupCode).replace(/^G/i, '');
  }
  const rd = String((m && m.round) || '');
  const mt = rd.match(/group\s*([a-z0-9]+)/i) || rd.match(/กลุ่ม\s*([a-z0-9ก-ฮ]+)/i);
  return mt ? ('กลุ่ม ' + mt[1].toUpperCase()) : '';
}

function smExtractDayNo_(m) {
  const d = parseInt((m && m.dayNo) || 0, 10);
  if (d > 0) return d;
  return smIsKoMatchClient_(m) ? 2 : 1;
}

function smHasCourt_(courtVal) {
  const c = String(courtVal || '').trim();
  if (!c) return false;
  const up = c.toUpperCase();
  return up !== '-' && up !== 'QUEUE' && c !== 'คิวรอ' && c !== 'รอจัดสนาม' &&
    up.indexOf('BYE') === -1 && c.indexOf('ชนะบาย') === -1;
}

function smFormatRulePill_(m) {
  let rule = null;
  if (m && m.matchRuleJson) {
    try {
      rule = typeof m.matchRuleJson === 'string' ? JSON.parse(m.matchRuleJson) : m.matchRuleJson;
    } catch (e) { rule = null; }
  }
  if (!rule && SM_STATE.config) {
    rule = smIsKoMatchClient_(m) ? SM_STATE.config.knockoutRule : SM_STATE.config.groupRule;
  }
  if (!rule || !rule.winPoints) return '';
  return rule.gamesCount + '×' + rule.winPoints + (rule.deuce ? ' ดิวซ์(สูงสุด' + rule.maxPoints + ')' : ' ไม่มีดิวซ์');
}

function smGetCourtNamesClient_() {
  if (typeof getConfiguredCourtsList_ === 'function') {
    const list = getConfiguredCourtsList_();
    if (Array.isArray(list) && list.length > 0) {
      SM_STATE.courtNames = list.slice();
      return list;
    }
  }
  if (SM_STATE.config && Number(SM_STATE.config.activeCourtsCount) > 0) {
    const cnt = Math.max(1, Math.min(30, Number(SM_STATE.config.activeCourtsCount)));
    return Array.from({ length: cnt }, function(_, i) { return 'Court ' + (i + 1); });
  }
  if (Array.isArray(SM_STATE.courtNames) && SM_STATE.courtNames.length > 0) return SM_STATE.courtNames;
  return ['Court 1', 'Court 2', 'Court 3', 'Court 4'];
}

function smComputeFallbackCourtStates_(allMatches, courtNames) {
  const courts = {};
  courtNames.forEach(function(cn) {
    const liveM = allMatches.find(function(m) { return String(m.court || '').trim() === cn && m.status === 'Live'; });
    const calledM = !liveM ? allMatches.find(function(m) { return String(m.court || '').trim() === cn && m.status === 'Scheduled'; }) : null;
    if (liveM) courts[cn] = { court: cn, state: 'LIVE', matchId: liveM.matchId, reason: '' };
    else if (calledM) courts[cn] = { court: cn, state: 'CALLED', matchId: calledM.matchId, reason: '' };
    else courts[cn] = { court: cn, state: 'IDLE', matchId: '', reason: '' };
  });
  return { courts: courts, revision: 0 };
}

function smAnyModalOpen_() {
  const ids = ['smConfigModal', 'smGroupGenModal', 'smKoPreviewModal', 'smMatchControlModal', 'smCourtControlModal', 'matchModal', 'matchPosterModal'];
  return ids.some(function(id) {
    const el = document.getElementById(id);
    return el && (el.classList.contains('show') || el.style.display === 'flex' || el.style.display === 'block');
  });
}

function smOpenModal_(id) {
  const el = document.getElementById(id);
  if (el) { el.classList.add('show'); el.style.display = 'flex'; }
}

function smCloseModal_(id) {
  const el = document.getElementById(id);
  if (el) { el.classList.remove('show'); el.style.display = 'none'; }
}

function smSyncStickyOffset_() {
  const topbar = document.querySelector('.topbar');
  const h = topbar ? Math.max(0, Math.round(topbar.getBoundingClientRect().height)) : 0;
  document.documentElement.style.setProperty('--sm-sticky-top', h + 'px');
}

function smFetchControlData_(silent) {
  if (SM_STATE.loading || typeof getToken_ !== 'function') return;
  const tk = getToken_();
  if (!tk) return;
  SM_STATE.loading = true;
  google.script.run
    .withSuccessHandler(function(res) {
      SM_STATE.loading = false;
      if (!res || !res.ok) return;
      const revChanged = (SM_STATE.lastRevision !== -1 && res.courtStates && Number(res.courtStates.revision) !== SM_STATE.lastRevision);
      SM_STATE.config = res.config || SM_STATE.config;
      SM_STATE.courtNames = Array.isArray(res.courtNames) ? res.courtNames : [];
      SM_STATE.courtStates = res.courtStates || { courts: {}, revision: 0 };
      SM_STATE.conflicts = Array.isArray(res.conflicts) ? res.conflicts : [];
      SM_STATE.lastRevision = Number((SM_STATE.courtStates && SM_STATE.courtStates.revision) || 0);
      SM_STATE.controlLoaded = true;

      if (revChanged && !silent && typeof forceSyncNow === 'function') {
        forceSyncNow();
        return;
      }
      const ae = document.activeElement;
      if (ae && ae.closest && ae.closest('.mc-assign-box')) return;
      if (smAnyModalOpen_()) return;
      renderScheduleAndOverview(true);
      if (typeof renderCourtControlPage === 'function') {
      const pgC = document.getElementById('courtControlPage');
      if (pgC && pgC.classList.contains('active')) renderCourtControlPage(true);
    }
    })
    .withFailureHandler(function() {
      SM_STATE.loading = false;
    })
    .getScheduleControlData(tk);
}

function smStartRealtimePoll_() {
  if (SM_STATE.pollTimer) return;
  SM_STATE.pollTimer = setInterval(function() {
    const pgSched = document.getElementById('schedulePage');
    const pgCourt = document.getElementById('courtControlPage');
    const isSchedOn = !!(pgSched && pgSched.classList.contains('active'));
    const isCourtOn = !!(pgCourt && pgCourt.classList.contains('active'));
    if (!isSchedOn && !isCourtOn) return;
    if (document.hidden || (typeof pendingWrites !== 'undefined' && pendingWrites > 0)) return;
    if (smAnyModalOpen_()) return;
    const ae = document.activeElement;
    if (ae && ae.closest && (ae.closest('.mc-assign-box') || ae.tagName === 'INPUT' || ae.tagName === 'SELECT')) return;
    smFetchControlData_(false);
  }, 15000);
}

function smApplyServerResult_(res, msg) {
  if (!res || !res.ok) {
    showToast((res && res.message) || 'ดำเนินการไม่สำเร็จ', 'error');
    return false;
  }
  if (res.courtStates) {
    SM_STATE.courtStates = res.courtStates;
    SM_STATE.lastRevision = Number(res.courtStates.revision || 0);
  }
  if (res.config) SM_STATE.config = res.config;
  if (res.conflicts) SM_STATE.conflicts = res.conflicts;
  if (res.data && typeof handleServerResponse === 'function') handleServerResponse(res.data);
  if (msg) showToast(msg, 'success');
  smFetchControlData_(true);
  renderScheduleAndOverview(true);
  if (typeof renderCourtControlPage === 'function') {
      const pgC = document.getElementById('courtControlPage');
      if (pgC && pgC.classList.contains('active')) renderCourtControlPage(true);
    }
  return true;
}

/* ---------- Sticky Court Panel ---------- */

function smTogglePanelCollapse() {
  SM_STATE.panelCollapsed = !SM_STATE.panelCollapsed;
  renderScheduleAndOverview(true);
}

function smToggleAutoDispatch() {
  if (!SM_STATE.config) { smFetchControlData_(true); return; }
  const nextVal = !SM_STATE.config.autoDispatch;
  const cfgCopy = Object.assign({}, SM_STATE.config, { autoDispatch: nextVal });
  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      smApplyServerResult_(res, nextVal ? 'เปิดจ่ายคอร์ทอัตโนมัติแล้ว' : 'ปิดจ่ายคอร์ทอัตโนมัติแล้ว (ควบคุมเอง)');
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .saveScheduleConfig(cfgCopy, false, getToken_());
}

function smTriggerAutoAllocate() {
  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      if (!res || !res.ok) { showToast((res && res.message) || 'จัดสรรคอร์ทไม่สำเร็จ', 'error'); return; }
      const cnt = (res.allocated || []).length;
      const skip = (res.skippedConflicts || []).length;
      let msg = cnt > 0 ? ('จัดแมตช์ลงคอร์ทว่างอัตโนมัติแล้ว ' + cnt + ' คู่') : 'ไม่มีคอร์ทว่างหรือไม่มีแมตช์ที่พร้อมลงสนาม';
      if (skip > 0) msg += ' (ข้าม ' + skip + ' คู่ที่ติดนักกีฬาแข่งซ้อน)';
      smApplyServerResult_(res, msg);
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .autoAllocateCourts({}, getToken_());
}

function smTriggerRecalcTimes() {
  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      smApplyServerResult_(res, 'อัปเดตเวลาประมาณการแล้ว ' + ((res && res.updatedCount) || 0) + ' คู่');
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .recalculateScheduleTimes(0, getToken_());
}

function smGetCourtLiveScoreText_(m) {
  if (!m) return '0-0';
  try {
    const st = m.liveJson ? JSON.parse(m.liveJson) : null;
    if (st && typeof st === 'object') {
      const parts = [];
      if (Array.isArray(st.games)) {
        st.games.forEach(function(g) {
          if (g && (g.a !== undefined || g.b !== undefined)) {
            parts.push(Number(g.a || 0) + '-' + Number(g.b || 0));
          }
        });
      }
      if (!st.isOver && (st.scoreA !== undefined || st.scoreB !== undefined)) {
        parts.push(Number(st.scoreA || 0) + '-' + Number(st.scoreB || 0));
      }
      const joined = parts.join(', ');
      if (joined && !(joined === '0-0' && m.scoreSummary && m.scoreSummary !== '0-0')) {
        return joined;
      }
    }
  } catch (e) {}
  return String(m.scoreSummary || '0-0');
}

function smScrollToMatchCard(matchId) {
  const targetId = String(matchId || '').trim();
  if (!targetId) return;
  const tlWrap = document.getElementById('scheduleTimelineContainer');
  if (!tlWrap) return;

  let cardEl = null;
  const badges = tlWrap.querySelectorAll('.sm-mid-badge');
  for (let i = 0; i < badges.length; i++) {
    if (String(badges[i].textContent || '').trim() === targetId) {
      cardEl = badges[i].closest('.match-card-tl');
      break;
    }
  }

  if (!cardEl) {
    showToast('ไม่พบการ์ดแมตช์ ' + targetId + ' ในหน้านี้ (อาจถูกซ่อนด้วยตัวกรองด้านบน)', 'warning');
    return;
  }

  cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  cardEl.style.transition = 'box-shadow 0.25s ease, outline 0.25s ease';
  cardEl.style.outline = '2.5px solid #2563eb';
  cardEl.style.boxShadow = '0 0 0 6px rgba(37, 99, 235, 0.28)';
  clearTimeout(cardEl._smHiTimer);
  cardEl._smHiTimer = setTimeout(function() {
    cardEl.style.outline = '';
    cardEl.style.boxShadow = '';
    cardEl.style.transition = '';
  }, 2400);
}

function smCloseQuickCourtAssignModal() {
  const el = document.getElementById('smQuickCourtAssignModal');
  if (el) el.remove();
}

function smQuickAssignMatchToCourt(matchId, courtName, btnEl) {
  const m = (DB.matches || []).find(function(x) { return String(x.matchId) === String(matchId); });
  if (!m) { showToast('ไม่พบข้อมูลแมตช์ ' + matchId, 'error'); return; }
const validCourts = smGetCourtNamesClient_();
  if (validCourts.indexOf(String(courtName || '').trim()) === -1) {
    showToast('สนาม ' + courtName + ' ไม่อยู่ในจำนวนสนามที่เปิดใช้งาน (' + validCourts.length + ' สนาม)', 'error');
    return;
  }
  if (smIsDeferredMatch_(m) || (m.holdReason && String(m.holdReason).trim())) {
    showToast('แมตช์นี้อยู่ในสถานะตกค้าง/พักแมตช์ กรุณาปลดสถานะก่อน', 'warning');
    return;
  }
  if (typeof smFindActivePlayerConflicts_ === 'function') {
    const pConflicts = smFindActivePlayerConflicts_(matchId, courtName);
    if (pConflicts.length) {
      showToast('ห้ามลงซ้ำ 2 สนาม: ' + pConflicts[0].player + ' (' + pConflicts[0].matchId + ')', 'error');
      return;
    }
  }

  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'กำลังจ่าย...';
  }
  const rev = parseInt(m.revision, 10) || 1;
  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      if (smApplyServerResult_(res, 'จ่ายแมตช์ ' + matchId + ' ลง ' + courtName + ' เรียบร้อย')) {
        smCloseQuickCourtAssignModal();
      } else if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = '⚡ ลงสนามนี้';
      }
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = '⚡ ลงสนามนี้';
      }
      handleServerError(e);
    })
    .moveMatchCourt(matchId, courtName, { expectedRevision: rev, reason: 'จ่ายคิวจากแถบสนาม', confirmLiveMove: false }, getToken_());
}

function smOpenQuickCourtAssignModal(courtName) {
  const cn = String(courtName || '').trim();
  if (!cn) return;
  smCloseQuickCourtAssignModal();

  const isPlaceholder = function(nm) {
    const s = String(nm || '').trim();
    return !s || s === '-' || s === 'BYE' || s.indexOf('รอผู้ชนะ') !== -1 || s.indexOf('ผู้แพ้') !== -1;
  };

  const all = (DB.matches || []).slice().sort(function(a, b) {
    const da = smExtractDayNo_(a), db = smExtractDayNo_(b);
    if (da !== db) return da - db;
    const qa = parseInt(a.queueOrder, 10) || 999999;
    const qb = parseInt(b.queueOrder, 10) || 999999;
    if (qa !== qb) return qa - qb;
    return String(a.matchId || '').localeCompare(String(b.matchId || ''), undefined, { numeric: true });
  });

  const readyList = [];
  const busyList = [];

  all.forEach(function(m, idx) {
    if (m.status !== 'Scheduled') return;
    if (smHasCourt_(m.assignedCourt) || smHasCourt_(m.court)) return;
    if (smIsDeferredMatch_(m) || (m.holdReason && String(m.holdReason).trim())) return;
    if (isPlaceholder(m.teamA) || isPlaceholder(m.teamB)) return;

    const qNo = parseInt(m.queueOrder, 10) || (idx + 1);
    const dNo = smExtractDayNo_(m);
    const confs = (typeof smFindActivePlayerConflicts_ === 'function')
      ? smFindActivePlayerConflicts_(m.matchId, cn)
      : [];

    if (confs.length) {
      busyList.push({ m: m, qNo: qNo, dNo: dNo, confs: confs });
    } else {
      readyList.push({ m: m, qNo: qNo, dNo: dNo });
    }
  });

  const readyHtml = readyList.length
    ? readyList.map(function(it) {
        const m = it.m;
        const tA = stripSeedBadge_(m.teamA || '-');
        const tB = stripSeedBadge_(m.teamB || '-');
        return '<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px 12px; border:1px solid #e2e8f0; border-radius:10px; background:#ffffff;">' +
          '<div style="min-width:0; flex:1;">' +
            '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; margin-bottom:4px;">' +
              '<span class="mc-num-badge">คิว ' + it.qNo + '</span>' +
              '<span class="sm-mid-badge">' + esc(m.matchId) + '</span>' +
              '<span class="mc-cat-badge">' + esc(m.category) + '</span>' +
              (it.dNo > 1 ? '<span style="font-size:0.68rem; font-weight:700; color:#475569; background:#f1f5f9; padding:1px 6px; border-radius:999px;">วันที่ ' + it.dNo + '</span>' : '') +
              '<span style="font-size:0.72rem; color:#64748b;">' + esc(m.time || '-') + ' • ' + esc(m.round || '') + '</span>' +
            '</div>' +
            '<div style="font-size:0.82rem; font-weight:600; color:#0f172a; line-height:1.35;">' +
              esc(tA) + ' <span style="color:#94a3b8; font-weight:700;">vs</span> ' + esc(tB) +
            '</div>' +
          '</div>' +
          '<button type="button" class="btn btn-primary btn-sm" style="white-space:nowrap;" onclick="smQuickAssignMatchToCourt(\'' + smJsStr_(m.matchId) + '\', \'' + smJsStr_(cn) + '\', this)">⚡ ลงสนามนี้</button>' +
        '</div>';
      }).join('')
    : '<div style="text-align:center; padding:18px; color:#64748b; background:#f8fafc; border-radius:10px; border:1px dashed #cbd5e1; font-size:0.84rem;">ไม่มีคิวที่พร้อมลงสนามในขณะนี้' + (busyList.length ? ' (คิวที่เหลือกำลังรอนักกีฬาจากสนามอื่น)' : '') + '</div>';

  const busyHtml = busyList.length
    ? '<div style="margin-top:14px;">' +
        '<div style="font-size:0.76rem; font-weight:700; color:#c2410c; margin-bottom:6px;">⏳ คิวที่รอนักกีฬา (' + busyList.length + ' คู่ — ยังลงสนามไม่ได้)</div>' +
        '<div style="display:flex; flex-direction:column; gap:6px;">' +
          busyList.slice(0, 8).map(function(it) {
            const m = it.m;
            const c0 = it.confs[0];
            return '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 10px; border:1px solid #fed7aa; border-radius:8px; background:#fff7ed; opacity:0.85;">' +
              '<div style="min-width:0; flex:1; font-size:0.78rem;">' +
                '<b>คิว ' + it.qNo + ' • ' + esc(m.matchId) + '</b> (' + esc(m.category) + ') — ' +
                esc(stripSeedBadge_(m.teamA)) + ' vs ' + esc(stripSeedBadge_(m.teamB)) +
              '</div>' +
              '<span style="font-size:0.7rem; font-weight:700; color:#c2410c; white-space:nowrap;">ติด ' + esc(c0.court) + ' (' + esc(c0.matchId) + ')</span>' +
            '</div>';
          }).join('') +
        '</div>' +
      '</div>'
    : '';

  const overlay = document.createElement('div');
  overlay.id = 'smQuickCourtAssignModal';
  overlay.style.cssText = 'position:fixed; inset:0; z-index:9999; background:rgba(15,23,42,0.55); display:flex; align-items:center; justify-content:center; padding:16px;';
  overlay.onclick = function(ev) { if (ev.target === overlay) smCloseQuickCourtAssignModal(); };

  overlay.innerHTML =
    '<div style="width:100%; max-width:640px; max-height:85vh; display:flex; flex-direction:column; background:#ffffff; border-radius:14px; box-shadow:0 20px 50px rgba(15,23,42,0.3); overflow:hidden;">' +
      '<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:14px 16px; border-bottom:1px solid #e2e8f0; background:#f8fafc;">' +
        '<div>' +
          '<div style="font-size:1rem; font-weight:800; color:#0f172a;">🏟️ เลือกคิวลงสนาม ' + esc(cn) + '</div>' +
          '<div style="font-size:0.76rem; color:#64748b;">พร้อมลงสนาม ' + readyList.length + ' คู่ • รอนักกีฬา ' + busyList.length + ' คู่</div>' +
        '</div>' +
        '<div style="display:flex; gap:6px; align-items:center;">' +
          '<button type="button" class="btn btn-outline btn-sm" onclick="smCloseQuickCourtAssignModal(); smOpenCourtControlModal(\'' + smJsStr_(cn) + '\')">⚙️ พัก/ปิดสนาม</button>' +
          '<button type="button" class="btn btn-outline btn-sm" onclick="smCloseQuickCourtAssignModal()">✕</button>' +
        '</div>' +
      '</div>' +
      '<div style="padding:14px 16px; overflow-y:auto; display:flex; flex-direction:column; gap:8px;">' +
        readyHtml +
        busyHtml +
      '</div>' +
    '</div>';

  document.body.appendChild(overlay);
}

function smRenderStickyCourtPanel_(allMatches, canManage) {
  const host = document.getElementById('smStickyCourtPanel');
  if (!host) return;
  smSyncStickyOffset_();

  const courtNames = smGetCourtNamesClient_();
  const cStatesObj = (SM_STATE.courtStates && SM_STATE.courtStates.courts && Object.keys(SM_STATE.courtStates.courts).length)
    ? SM_STATE.courtStates
    : smComputeFallbackCourtStates_(allMatches, courtNames);

  const matchById = {};
  allMatches.forEach(function(m) { matchById[String(m.matchId)] = m; });
  const qNoMap = (typeof buildSortedMatchNoMap_ === 'function')
    ? buildSortedMatchNoMap_(allMatches).map
    : {};

  const autoOn = SM_STATE.config ? !!SM_STATE.config.autoDispatch : true;
  let idleCnt = 0, calledCnt = 0, liveCnt = 0, pausedCnt = 0;

  const cardsHtml = courtNames.map(function(cn) {
    const cs = (cStatesObj.courts && cStatesObj.courts[cn]) || { court: cn, state: 'IDLE', matchId: '', reason: '' };
    const st = String(cs.state || 'IDLE').toUpperCase();
    const m = cs.matchId ? matchById[String(cs.matchId)] : null;
    let cls = 'is-idle';
    let label = 'ว่าง';
    if (st === 'CALLED') { cls = 'is-called'; label = 'รอเรียกแข่งขัน'; calledCnt++; }
    else if (st === 'LIVE') { cls = 'is-live'; label = 'กำลังแข่งขัน'; liveCnt++; }
    else if (st === 'PAUSED') { cls = 'is-paused'; label = 'พักสนาม'; pausedCnt++; }
    else if (st === 'CLOSED') { cls = 'is-closed'; label = 'ปิดใช้งาน'; pausedCnt++; }
    else { idleCnt++; }

    const gearBtn = canManage
      ? '<button type="button" title="จัดการ/พัก/ปิดสนาม ' + esc(cn) + '" style="border:1px solid #cbd5e1; background:#ffffff; color:#475569; border-radius:6px; padding:1px 6px; font-size:0.68rem; cursor:pointer; line-height:1.3;" onclick="event.stopPropagation(); smOpenCourtControlModal(\'' + smJsStr_(cn) + '\')">⚙️</button>'
      : '';

    let cardClickAttr = '';
    let cardTitleAttr = '';
    let detailHtml = '';

    if (m) {
      cardClickAttr = ' onclick="smScrollToMatchCard(\'' + smJsStr_(m.matchId) + '\')"';
      cardTitleAttr = ' title="คลิกเพื่อเลื่อนไปดูการ์ด ' + esc(m.matchId) + '"';

      const liveScorePill = (st === 'LIVE')
        ? '<span class="tabular-nums" style="margin-left:auto; padding:1px 7px; border-radius:999px; font-size:0.72rem; font-weight:800; background:#fee2e2; color:#b91c1c; border:1px solid #fca5a5;">🔴 ' + esc(smGetCourtLiveScoreText_(m)) + '</span>'
        : '';

      const umpName = String(m.assignedUmpireName || m.assignedUmpireId || '').trim();
      const umpHtml = umpName
        ? '<span style="font-size:0.7rem; color:#334155; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">👤 ' + esc(umpName) + '</span>'
        : '<span style="font-size:0.7rem; color:#b45309; font-weight:700; white-space:nowrap;">⚠️ ยังไม่ระบุกรรมการ</span>';

      const qNo = parseInt(m.queueOrder, 10) || qNoMap[String(m.matchId)] || '-';
      const qLabel = 'คิว ' + qNo;

      const mIdUp = String(m.matchId || '').toUpperCase();
      const rdLow = String(m.round || '').toLowerCase();
      let rdTag = '';
      let rdStyle = 'background:#f1f5f9; color:#334155; border:1px solid #cbd5e1;';

      if (mIdUp.endsWith('-FINAL') || rdLow.indexOf('ชิงชนะเลิศ') !== -1 || (rdLow.indexOf('final') !== -1 && rdLow.indexOf('semi') === -1 && rdLow.indexOf('quarter') === -1)) {
        rdTag = 'รอบชิง';
        rdStyle = 'background:#fef3c7; color:#b45309; border:1px solid #fcd34d;';
      } else if (mIdUp.endsWith('-3RD') || rdLow.indexOf('อันดับ 3') !== -1) {
        rdTag = 'ชิงที่ 3';
        rdStyle = 'background:#ffedd5; color:#c2410c; border:1px solid #fdba74;';
      } else if (mIdUp.indexOf('-SF-') !== -1 || rdLow.indexOf('รองชนะเลิศ') !== -1 || rdLow.indexOf('semi') !== -1) {
        rdTag = 'รอบ 4';
        rdStyle = 'background:#f3e8ff; color:#7e22ce; border:1px solid #d8b4fe;';
      } else if (mIdUp.indexOf('-QF-') !== -1 || rdLow.indexOf('ก่อนรอง') !== -1 || rdLow.indexOf('8 ทีม') !== -1 || rdLow.indexOf('quarter') !== -1) {
        rdTag = 'รอบ 8';
        rdStyle = 'background:#e0e7ff; color:#4338ca; border:1px solid #a5b4fc;';
      } else if (mIdUp.indexOf('-R16-') !== -1 || rdLow.indexOf('16 ทีม') !== -1) {
        rdTag = 'รอบ 16';
        rdStyle = 'background:#dbeafe; color:#1d4ed8; border:1px solid #93c5fd;';
      } else if (mIdUp.indexOf('-R32-') !== -1 || rdLow.indexOf('32 ทีม') !== -1) {
        rdTag = 'รอบ 32';
        rdStyle = 'background:#e0f2fe; color:#0369a1; border:1px solid #7dd3fc;';
      } else {
        const gl = (typeof smExtractGroupLabel_ === 'function') ? smExtractGroupLabel_(m) : '';
        rdTag = gl ? ('แบ่ง' + gl) : 'แบ่งกลุ่ม';
        rdStyle = 'background:#ecfdf5; color:#047857; border:1px solid #6ee7b7;';
      }
      const rdBadgeHtml = '<span style="padding:1px 6px; border-radius:999px; font-size:0.66rem; font-weight:700; white-space:nowrap; ' + rdStyle + '">' + esc(rdTag) + '</span>';
const toShortNick_ = function(fullName, nickFromDb) {
        const nk = String(nickFromDb || '').trim();
        if (nk) return nk;
        const raw = String(fullName || '').trim();
        if (!raw || raw === '-' || raw === 'BYE') return raw || '-';
        const paren = raw.match(/\(([^)]+)\)/);
        if (paren && paren[1]) return paren[1].trim();
        return raw.replace(/^(นาย|นางสาว|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.)\s*/i, '').split(/\s+/)[0];
      };

      const renderCourtTeamMini_ = function(teamName, fbAv1, fbAv2, teamId) {
        const clean = stripSeedBadge_(teamName || '-');
        const isWait = !clean || clean === 'BYE' || clean.indexOf('รอผู้ชนะ') !== -1 || clean.indexOf('ผู้แพ้') !== -1;
        if (isWait) return '<div style="font-size:0.74rem; color:#64748b;">' + esc(clean) + '</div>';

        const isD = isDoubleCategory(m.category);
        const det = getTeamDetailsFromPlayers(clean, fbAv1, fbAv2, m.category);
        const pRec = (DB.players || []).find(function(p) {
          if (teamId && String(p.teamId || '') === String(teamId)) return true;
          return String(p.category || '').toUpperCase() === String(m.category || '').toUpperCase() &&
                 det && det.p1 && String(p.name1 || '').trim() === String(det.p1).trim();
        }) || {};

        const n1 = toShortNick_(det && det.p1 ? det.p1 : clean, pRec.nick1 || pRec.nickname1);
        const n2 = (isD && det && det.p2) ? toShortNick_(det.p2, pRec.nick2 || pRec.nickname2) : '';
        const labelTxt = n2 ? (n1 + ' / ' + n2) : n1;
        const av1 = (det && det.av1) ? '<img src="' + esc(det.av1) + '" style="width:20px;height:20px;border-radius:50%;object-fit:cover;border:1.5px solid #fff;box-shadow:0 1px 2px rgba(0,0,0,0.15);">' : '';
        const av2 = (isD && det && det.p2 && det.av2) ? '<img src="' + esc(det.av2) + '" style="width:20px;height:20px;border-radius:50%;object-fit:cover;border:1.5px solid #fff;margin-left:-6px;box-shadow:0 1px 2px rgba(0,0,0,0.15);">' : '';

        return '<div style="display:flex; align-items:center; gap:6px; min-width:0;">' +
          '<span style="display:inline-flex; align-items:center; flex-shrink:0;">' + av1 + av2 + '</span>' +
          '<span style="font-size:0.76rem; font-weight:700; color:#0f172a; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="' + esc(clean) + '">' + esc(labelTxt) + '</span>' +
        '</div>';
      };
      detailHtml =
        '<div class="sm-court-mid" style="display:flex; align-items:center; gap:4px; flex-wrap:wrap;">' +
          '<span><b style="color:#0f172a;">' + esc(qLabel) + '</b> • ' + esc(m.category) + ' • ' + esc(m.time || '-') + '</span>' +
          rdBadgeHtml +
          liveScorePill +
        '</div>' +
        '<div class="sm-court-teams" style="display:flex; flex-direction:column; gap:4px; margin:5px 0 2px;">' +
          renderCourtTeamMini_(m.teamA, m.avatarA1, m.avatarA2, m.teamAId) +
          renderCourtTeamMini_(m.teamB, m.avatarB1, m.avatarB2, m.teamBId) +
        '</div>' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-top:4px; padding-top:4px; border-top:1px dashed #e2e8f0;">' +
          umpHtml +
          gearBtn +
        '</div>';
    } else if (st === 'IDLE') {
      if (canManage) {
        cardClickAttr = ' onclick="smOpenQuickCourtAssignModal(\'' + smJsStr_(cn) + '\')"';
        cardTitleAttr = ' title="คลิกเพื่อเลือกคิวลงสนาม ' + esc(cn) + '"';
      }
      detailHtml =
        '<div class="sm-court-empty">' + (cs.reason ? esc(cs.reason) : 'พร้อมรับแมตช์ถัดไป') + '</div>' +
        (canManage
          ? '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-top:6px;">' +
              '<span style="font-size:0.7rem; color:#0284c7; font-weight:700;">+ คลิกเลือกคิวลงสนาม</span>' +
              gearBtn +
            '</div>'
          : '');
    } else {
      if (canManage) {
        cardClickAttr = ' onclick="smOpenCourtControlModal(\'' + smJsStr_(cn) + '\')"';
        cardTitleAttr = ' title="คลิกเพื่อเปิด/จัดการสนาม ' + esc(cn) + '"';
      }
      detailHtml =
        '<div class="sm-court-empty">' + (cs.reason ? esc(cs.reason) : (st === 'PAUSED' ? 'พักสนามชั่วคราว' : 'ปิดใช้งานสนาม')) + '</div>' +
        (canManage
          ? '<div style="display:flex; justify-content:flex-end; margin-top:6px;">' + gearBtn + '</div>'
          : '');
    }

    return '<div class="sm-court-card ' + cls + '"' + cardClickAttr + cardTitleAttr + '>' +
      '<div class="sm-court-top">' +
        '<span class="sm-court-name">' + esc(cn) + '</span>' +
        '<span class="sm-court-pill ' + cls + '">' + label + '</span>' +
      '</div>' +
      detailHtml +
    '</div>';
  }).join('');

  const summary = 'ว่าง ' + idleCnt + ' • รอเรียก ' + calledCnt + ' • แข่งอยู่ ' + liveCnt + ' • พัก/ปิด ' + pausedCnt;

  host.innerHTML =
    '<div class="sm-panel-head">' +
      '<div class="sm-panel-title">' +
        '<b>🏟️ แถบสนามแข่งขัน (Sticky Court Panel)</b>' +
        '<span class="sm-panel-sum">' + summary + '</span>' +
      '</div>' +
      '<div class="sm-panel-actions">' +
        (canManage
          ? '<button type="button" class="sm-chip-btn ' + (autoOn ? 'is-on' : '') + '" onclick="smToggleAutoDispatch()">' + (autoOn ? '● จ่ายคอร์ทอัตโนมัติ: เปิด' : '○ จ่ายคอร์ทอัตโนมัติ: ปิด') + '</button>' +
            '<button type="button" class="btn btn-primary btn-sm" onclick="smTriggerAutoAllocate()">⚡ จ่ายคอร์ทอัตโนมัติ</button>' +
            '<button type="button" class="btn btn-outline btn-sm" onclick="smTriggerRecalcTimes()">🕒 ปรับเวลาคิว</button>'
          : '') +
        '<button type="button" class="btn btn-outline btn-sm" onclick="smTogglePanelCollapse()">' + (SM_STATE.panelCollapsed ? 'ขยายแถบสนาม ▼' : 'ย่อแถบสนาม ▲') + '</button>' +
      '</div>' +
    '</div>' +
    (SM_STATE.panelCollapsed ? '' : ('<div class="sm-courts-grid">' + cardsHtml + '</div>'));
}
function ccAssignToCourt_(matchId, courtName, btnEl) {
  if (!courtName) { showToast('กรุณาเลือกสนามว่างก่อน', 'warning'); return; }
  smQuickAssignMatchToCourt(matchId, courtName, btnEl);
}

function ensureCourtControlStyles_() {
  let st = document.getElementById('ccModernStylesV3');
  if (st) return;
  ['ccModernStylesV1', 'ccModernStylesV2'].forEach(function(id) {
    const old = document.getElementById(id);
    if (old) old.remove();
  });
  st = document.createElement('style');
  st.id = 'ccModernStylesV3';
  st.textContent =
    '#ccCourtsGrid{display:grid !important;grid-template-columns:repeat(4,minmax(0,1fr)) !important;gap:14px !important;}' +
    '@media(max-width:1280px){#ccCourtsGrid{grid-template-columns:repeat(3,minmax(0,1fr)) !important;}}' +
    '@media(max-width:920px){#ccCourtsGrid{grid-template-columns:repeat(2,minmax(0,1fr)) !important;}}' +
    '@media(max-width:580px){#ccCourtsGrid{grid-template-columns:1fr !important;}}' +
    '.cc-card{position:relative;display:flex;flex-direction:column;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:13px;box-shadow:0 2px 10px rgba(15,23,42,0.05);transition:transform .16s ease,box-shadow .16s ease;overflow:hidden;}' +
    '.cc-card:hover{transform:translateY(-2px);box-shadow:0 10px 24px rgba(15,23,42,0.09);}' +
    '.cc-card::before{content:"";position:absolute;top:0;left:0;right:0;height:4px;background:#cbd5e1;}' +
    '.cc-card.is-live{border-color:#fca5a5;}' +
    '.cc-card.is-live::before{background:linear-gradient(90deg,#ef4444,#f97316);}' +
    '.cc-card.is-called{border-color:#93c5fd;}' +
    '.cc-card.is-called::before{background:linear-gradient(90deg,#2563eb,#38bdf8);}' +
    '.cc-card.is-idle{border-color:#6ee7b7;}' +
    '.cc-card.is-idle::before{background:#10b981;}' +
    '.cc-card.is-paused{border-color:#fcd34d;}' +
    '.cc-card.is-paused::before{background:#f59e0b;}' +
    '.cc-card.is-closed{border-color:#cbd5e1;opacity:0.88;}' +
    '.cc-card.is-closed::before{background:#64748b;}' +
    '.cc-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;}' +
    '.cc-cname{font-size:0.98rem;font-weight:800;color:#0f172a;letter-spacing:-0.01em;}' +
    '.cc-pill{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;font-size:0.69rem;font-weight:800;white-space:nowrap;}' +
    '.cc-pill.is-live{background:#fee2e2;color:#b91c1c;border:1px solid #fca5a5;}' +
    '.cc-pill.is-called{background:#dbeafe;color:#1d4ed8;border:1px solid #93c5fd;}' +
    '.cc-pill.is-idle{background:#d1fae5;color:#047857;border:1px solid #6ee7b7;}' +
    '.cc-pill.is-paused{background:#fef3c7;color:#b45309;border:1px solid #fcd34d;}' +
    '.cc-pill.is-closed{background:#e2e8f0;color:#475569;border:1px solid #cbd5e1;}' +
    '.cc-dot{width:7px;height:7px;border-radius:50%;background:#dc2626;display:inline-block;animation:ccPulse 1.2s infinite;}' +
    '@keyframes ccPulse{0%,100%{opacity:1;transform:scale(1);}50%{opacity:.35;transform:scale(.8);}}' +
    '.cc-meta{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-bottom:9px;font-size:0.72rem;color:#475569;}' +
    '.cc-qbadge{background:#0f172a;color:#ffffff;padding:2px 7px;border-radius:6px;font-weight:800;font-size:0.7rem;}' +
    '.cc-cat{background:#f1f5f9;color:#1e293b;padding:2px 6px;border-radius:6px;font-weight:800;font-size:0.7rem;}' +
    '.cc-time{margin-left:auto;font-weight:700;color:#64748b;font-size:0.71rem;}' +
    /* พื้นสนามแบดมินตัน BWF */
    '.cc-court-wrap{position:relative;flex:1;display:flex;flex-direction:column;justify-content:center;min-height:122px;border-radius:12px;padding:10px 8px;background:linear-gradient(135deg,#065f46 0%,#047857 50%,#065f46 100%);box-shadow:inset 0 0 0 1px rgba(255,255,255,0.18);overflow:hidden;}' +
    '.cc-court-lines{position:absolute;inset:7px;border:1.5px solid rgba(255,255,255,0.42);border-radius:4px;pointer-events:none;}' +
    '.cc-court-lines::before{content:"";position:absolute;top:0;bottom:0;left:50%;width:0;border-left:2px dashed rgba(255,255,255,0.75);transform:translateX(-50%);}' +
    '.cc-court-lines::after{content:"";position:absolute;top:12%;bottom:12%;left:0;right:0;border-top:1px solid rgba(255,255,255,0.22);border-bottom:1px solid rgba(255,255,255,0.22);}' +
    '.cc-court-grid{position:relative;z-index:1;display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:center;}' +
    '.cc-side{display:flex;flex-direction:column;align-items:center;text-align:center;min-width:0;padding:2px 4px;}' +
    '.cc-avs{display:inline-flex;align-items:center;justify-content:center;margin-bottom:4px;flex-shrink:0;}' +
    '.cc-avs img{width:28px;height:28px;border-radius:50%;object-fit:cover;border:2px solid #ffffff;box-shadow:0 2px 5px rgba(0,0,0,0.28);background:#e2e8f0;}' +
    '.cc-avs img+img{margin-left:-8px;}' +
    '.cc-tclub-top{width:100%;font-size:0.75rem;font-weight:800;color:#fde047;text-shadow:0 1px 2px rgba(0,0,0,0.4);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
    '.cc-tnick-sub{width:100%;font-size:0.73rem;font-weight:700;color:#ffffff;text-shadow:0 1px 2px rgba(0,0,0,0.3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px;}' +
    '.cc-tscore{margin-top:5px;min-width:30px;padding:1px 8px;border-radius:8px;background:rgba(15,23,42,0.72);border:1px solid rgba(255,255,255,0.35);color:#fde047;font-size:0.95rem;font-weight:900;line-height:1.25;}' +
    '.cc-live-bar{position:relative;z-index:1;display:flex;justify-content:space-between;align-items:center;font-size:0.68rem;font-weight:800;color:#fef2f2;background:rgba(15,23,42,0.52);padding:3px 9px;border-radius:8px;margin-top:8px;}' +
    /* สนามว่าง และ สนามพัก/ปิด */
    '.cc-court-wrap.is-idle-court{background:linear-gradient(135deg,#d1fae5 0%,#a7f3d0 100%);box-shadow:inset 0 0 0 1px #6ee7b7;}' +
    '.cc-court-wrap.is-idle-court .cc-court-lines{border-color:rgba(6,95,70,0.28);}' +
    '.cc-court-wrap.is-idle-court .cc-court-lines::before{border-left-color:rgba(6,95,70,0.4);}' +
    '.cc-court-wrap.is-idle-court .cc-court-lines::after{border-color:rgba(6,95,70,0.16);}' +
    '.cc-court-wrap.is-off-court{background:linear-gradient(135deg,#e2e8f0 0%,#cbd5e1 100%);box-shadow:inset 0 0 0 1px #cbd5e1;}' +
    '.cc-court-wrap.is-off-court .cc-court-lines{border-color:rgba(71,85,105,0.22);}' +
    '.cc-court-wrap.is-off-court .cc-court-lines::before{border-left-color:rgba(71,85,105,0.32);}' +
    '.cc-idle-body{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:8px;padding:6px 10px;}' +
    '.cc-idle-btn{padding:7px 14px;border-radius:10px;border:none;background:#047857;color:#ffffff;font-size:0.78rem;font-weight:800;cursor:pointer;box-shadow:0 3px 8px rgba(4,120,87,0.28);}' +
    '.cc-idle-btn:hover{background:#065f46;}' +
    '.cc-foot{display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:10px;padding-top:8px;border-top:1px dashed #e2e8f0;}' +
    '.cc-ump{font-size:0.71rem;font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}' +
    '.cc-acts{display:flex;align-items:center;gap:5px;flex-shrink:0;}' +
    '.cc-icon-btn{border:1px solid #cbd5e1;background:#ffffff;color:#334155;border-radius:8px;padding:4px 7px;font-size:0.74rem;font-weight:700;cursor:pointer;line-height:1.2;}' +
    '.cc-icon-btn:hover{background:#f1f5f9;}' +
    /* การ์ดคิวพร้อมลง & คิวรอนักกีฬา */
    '.cc-q-row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 12px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;}' +
    '.cc-q-row.is-busy{background:#fffaf5;border-color:#fed7aa;}' +
    '.cc-q-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:135px;}' +
    '.cc-q-teams{flex:1;display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:8px;align-items:center;min-width:260px;}' +
    '@media(max-width:760px){.cc-q-teams{grid-template-columns:1fr;gap:6px;}.cc-q-vs{display:none;}}' +
    '.cc-q-tbox{display:flex;align-items:center;gap:8px;padding:6px 9px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;min-width:0;}' +
    '.cc-q-tbox.is-stuck{background:#fff1f2;border-color:#fecdd3;}' +
    '.cc-q-tbox.is-free{background:#f0fdf4;border-color:#bbf7d0;}' +
    '.cc-q-avs{display:inline-flex;align-items:center;flex-shrink:0;}' +
    '.cc-q-avs img{width:26px;height:26px;border-radius:50%;object-fit:cover;border:1.5px solid #ffffff;box-shadow:0 1px 3px rgba(0,0,0,0.16);background:#e2e8f0;}' +
    '.cc-q-avs img+img{margin-left:-7px;}' +
    '.cc-q-tinfo{min-width:0;flex:1;line-height:1.25;}' +
    '.cc-q-tclub{font-size:0.78rem;font-weight:800;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
    '.cc-q-tnick{font-size:0.7rem;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
    '.cc-q-stpill{padding:2px 7px;border-radius:999px;font-size:0.66rem;font-weight:800;white-space:nowrap;flex-shrink:0;}' +
    '.cc-q-stpill.is-live{background:#fee2e2;color:#b91c1c;border:1px solid #fca5a5;}' +
    '.cc-q-stpill.is-called{background:#dbeafe;color:#1d4ed8;border:1px solid #93c5fd;}' +
    '.cc-q-stpill.is-free{background:#dcfce7;color:#15803d;border:1px solid #86efac;}' +
    '.cc-q-vs{font-size:0.7rem;font-weight:900;color:#94a3b8;text-align:center;}';
  document.head.appendChild(st);
}

function renderCourtControlPage(skipFetch) {
  ensureCourtControlStyles_();
  const grid = document.getElementById('ccCourtsGrid');
  const queueBox = document.getElementById('ccReadyQueueList');
  if (!grid || !queueBox) return;

  smStartRealtimePoll_();
  if (!SM_STATE.controlLoaded && !skipFetch) smFetchControlData_(true);

  const canManage = isManagerRole_();
  const isAdmin = (typeof smIsAdminRole_ === 'function') ? smIsAdminRole_() : canManage;
  const allMatches = DB.matches || [];
  const courtNames = smGetCourtNamesClient_();
  const cStatesObj = (SM_STATE.courtStates && SM_STATE.courtStates.courts && Object.keys(SM_STATE.courtStates.courts).length)
    ? SM_STATE.courtStates
    : smComputeFallbackCourtStates_(allMatches, courtNames);

  const matchById = {};
  allMatches.forEach(function(m) { matchById[String(m.matchId)] = m; });
  const qNoMap = (typeof buildSortedMatchNoMap_ === 'function') ? buildSortedMatchNoMap_(allMatches).map : {};

  // เก็บรายชื่อสนามที่กำลังใช้งาน (LIVE / CALLED) เพื่อเช็กแยกฝั่งว่าทีมไหนติดสนามไหน
  const activeCourtList = [];
  courtNames.forEach(function(cn) {
    const cs = cStatesObj.courts && cStatesObj.courts[cn];
    if (!cs || !cs.matchId) return;
    const st = String(cs.state || '').toUpperCase();
    if (st !== 'LIVE' && st !== 'CALLED') return;
    const am = matchById[String(cs.matchId)];
    if (!am) return;
    const players = (stripSeedBadge_(am.teamA) + ' / ' + stripSeedBadge_(am.teamB))
      .split('/')
      .map(function(x) { return String(x || '').trim().toLowerCase(); })
      .filter(Boolean);
    activeCourtList.push({
      court: cn,
      state: st,
      teamAId: String(am.teamAId || ''),
      teamBId: String(am.teamBId || ''),
      players: players
    });
  });

  const findSideBusyInfo_ = function(m, side) {
    const tId = String(side === 'A' ? (m.teamAId || '') : (m.teamBId || ''));
    const tName = stripSeedBadge_(side === 'A' ? m.teamA : m.teamB);
    const sidePlayers = tName.split('/').map(function(x) { return String(x || '').trim().toLowerCase(); }).filter(Boolean);
    for (let i = 0; i < activeCourtList.length; i++) {
      const ac = activeCourtList[i];
      if (tId && (ac.teamAId === tId || ac.teamBId === tId)) return ac;
      for (let j = 0; j < sidePlayers.length; j++) {
        if (ac.players.indexOf(sidePlayers[j]) !== -1) return ac;
      }
    }
    return null;
  };

  const toShortNick_ = function(fullName, nickFromDb) {
    const nk = String(nickFromDb || '').trim();
    if (nk) return nk;
    const raw = String(fullName || '').trim();
    if (!raw || raw === '-' || raw === 'BYE') return raw || '-';
    const paren = raw.match(/\(([^)]+)\)/);
    if (paren && paren[1]) return paren[1].trim();
    return raw.replace(/^(นาย|นางสาว|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.)\s*/i, '').split(/\s+/)[0];
  };

  const getTeamMiniInfo_ = function(m, side) {
    const teamName = side === 'A' ? m.teamA : m.teamB;
    const fbAv1 = side === 'A' ? m.avatarA1 : m.avatarB1;
    const fbAv2 = side === 'A' ? m.avatarA2 : m.avatarB2;
    const teamId = side === 'A' ? m.teamAId : m.teamBId;
    const clean = stripSeedBadge_(teamName || '-');
    const isD = isDoubleCategory(m.category);
    const det = getTeamDetailsFromPlayers(clean, fbAv1, fbAv2, m.category);
    const pRec = (DB.players || []).find(function(p) {
      if (teamId && String(p.teamId || '') === String(teamId)) return true;
      return String(p.category || '').toUpperCase() === String(m.category || '').toUpperCase() &&
             det && det.p1 && String(p.name1 || '').trim() === String(det.p1).trim();
    }) || {};

    const n1 = toShortNick_(det && det.p1 ? det.p1 : clean, pRec.nick1 || pRec.nickname1);
    const n2 = (isD && det && det.p2) ? toShortNick_(det.p2, pRec.nick2 || pRec.nickname2) : '';
    const nickLabel = n2 ? (n1 + ' / ' + n2) : n1;
    const clubLabel = (det && det.club && String(det.club).trim()) ? String(det.club).trim() : 'อิสระ';
    const av1 = (det && det.av1) ? '<img src="' + esc(det.av1) + '" alt="">' : '';
    const av2 = (isD && det && det.p2 && det.av2) ? '<img src="' + esc(det.av2) + '" alt="">' : '';
    return { clean: clean, nickLabel: nickLabel, clubLabel: clubLabel, avHtml: av1 + av2 };
  };

  const getRoundBadge_ = function(m) {
    const mIdUp = String(m.matchId || '').toUpperCase();
    const rdLow = String(m.round || '').toLowerCase();
    let tag = '', style = 'background:#f1f5f9;color:#334155;border:1px solid #cbd5e1;';
    if (mIdUp.endsWith('-FINAL') || rdLow.indexOf('ชิงชนะเลิศ') !== -1 || (rdLow.indexOf('final') !== -1 && rdLow.indexOf('semi') === -1 && rdLow.indexOf('quarter') === -1)) {
      tag = 'รอบชิง'; style = 'background:#fef3c7;color:#b45309;border:1px solid #fcd34d;';
    } else if (mIdUp.endsWith('-3RD') || rdLow.indexOf('อันดับ 3') !== -1) {
      tag = 'ชิงที่ 3'; style = 'background:#ffedd5;color:#c2410c;border:1px solid #fdba74;';
    } else if (mIdUp.indexOf('-SF-') !== -1 || rdLow.indexOf('รองชนะเลิศ') !== -1 || rdLow.indexOf('semi') !== -1) {
      tag = 'รอบ 4'; style = 'background:#f3e8ff;color:#7e22ce;border:1px solid #d8b4fe;';
    } else if (mIdUp.indexOf('-QF-') !== -1 || rdLow.indexOf('ก่อนรอง') !== -1 || rdLow.indexOf('8 ทีม') !== -1 || rdLow.indexOf('quarter') !== -1) {
      tag = 'รอบ 8'; style = 'background:#e0e7ff;color:#4338ca;border:1px solid #a5b4fc;';
    } else if (mIdUp.indexOf('-R16-') !== -1 || rdLow.indexOf('16 ทีม') !== -1) {
      tag = 'รอบ 16'; style = 'background:#dbeafe;color:#1d4ed8;border:1px solid #93c5fd;';
    } else if (mIdUp.indexOf('-R32-') !== -1 || rdLow.indexOf('32 ทีม') !== -1) {
      tag = 'รอบ 32'; style = 'background:#e0f2fe;color:#0369a1;border:1px solid #7dd3fc;';
    } else {
      const gl = (typeof smExtractGroupLabel_ === 'function') ? smExtractGroupLabel_(m) : '';
      tag = gl ? ('แบ่ง' + gl) : 'แบ่งกลุ่ม';
      style = 'background:#ecfdf5;color:#047857;border:1px solid #6ee7b7;';
    }
    return '<span style="padding:1px 7px;border-radius:999px;font-size:0.66rem;font-weight:800;white-space:nowrap;' + style + '">' + esc(tag) + '</span>';
  };

  // การ์ดฝั่งซ้าย/ขวาในสนามแบด: ชื่อทีมอยู่บน + ชื่อเล่นอยู่ล่าง
  const renderCourtSide_ = function(m, side, liveObj, isLive) {
    const info = getTeamMiniInfo_(m, side);
    const isServing = isLive && liveObj && liveObj.serverSide === side;
    const sideScore = (isLive && liveObj && liveObj[side === 'A' ? 'scoreA' : 'scoreB'] !== undefined)
      ? '<span class="cc-tscore tabular-nums">' + Number(liveObj[side === 'A' ? 'scoreA' : 'scoreB'] || 0) + '</span>'
      : '';

    return '<div class="cc-side" title="' + esc(info.clubLabel + ' — ' + info.clean) + '">' +
      '<span class="cc-avs">' + info.avHtml + '</span>' +
      '<div class="cc-tclub-top">' + (isServing ? '🏸 ' : '') + esc(info.clubLabel) + '</div>' +
      '<div class="cc-tnick-sub">' + esc(info.nickLabel) + '</div>' +
      sideScore +
    '</div>';
  };

  // กล่องทีมในรายการคิว: รูป + ชื่อทีมบน + ชื่อเล่นล่าง + ป้ายสถานะติดสนาม
  const renderQueueTeamBox_ = function(m, side, showBusyStatus) {
    const info = getTeamMiniInfo_(m, side);
    let boxCls = '';
    let pillHtml = '';
    if (showBusyStatus) {
      const busy = findSideBusyInfo_(m, side);
      if (busy) {
        boxCls = ' is-stuck';
        const isLiveSt = busy.state === 'LIVE';
        pillHtml = '<span class="cc-q-stpill ' + (isLiveSt ? 'is-live' : 'is-called') + '">' +
          (isLiveSt ? '🔴 ' : '🔵 ') + 'ติด ' + esc(busy.court) +
        '</span>';
      } else {
        boxCls = ' is-free';
        pillHtml = '<span class="cc-q-stpill is-free">🟢 ว่าง</span>';
      }
    }
    return '<div class="cc-q-tbox' + boxCls + '" title="' + esc(info.clubLabel + ' — ' + info.clean) + '">' +
      '<span class="cc-q-avs">' + info.avHtml + '</span>' +
      '<div class="cc-q-tinfo">' +
        '<div class="cc-q-tclub">' + esc(info.clubLabel) + '</div>' +
        '<div class="cc-q-tnick">' + esc(info.nickLabel) + '</div>' +
      '</div>' +
      pillHtml +
    '</div>';
  };

  // 1) ปุ่มควบคุมด้านบน
  const topAct = document.getElementById('ccTopActions');
  const autoOn = SM_STATE.config ? !!SM_STATE.config.autoDispatch : true;
  if (topAct) {
    topAct.innerHTML = canManage
      ? '<button type="button" class="sm-chip-btn ' + (autoOn ? 'is-on' : '') + '" onclick="smToggleAutoDispatch()">' + (autoOn ? '● จ่ายคอร์ทอัตโนมัติ: เปิด' : '○ จ่ายคอร์ทอัตโนมัติ: ปิด') + '</button>' +
        '<button type="button" class="btn btn-primary btn-sm" onclick="smTriggerAutoAllocate()">⚡ จ่ายคอร์ทอัตโนมัติ</button>' +
        '<button type="button" class="btn btn-outline btn-sm" onclick="smTriggerRecalcTimes()">🕒 ปรับเวลาคิว</button>'
      : '';
  }

  // 2) วาดการ์ดสนามแบดมินตันทั้งหมด (แถวละ 4 ช่อง)
  const idleCourts = [];
  let idleCnt = 0, calledCnt = 0, liveCnt = 0, pausedCnt = 0;

  grid.innerHTML = courtNames.map(function(cn) {
    const cs = (cStatesObj.courts && cStatesObj.courts[cn]) || { court: cn, state: 'IDLE', matchId: '', reason: '' };
    const st = String(cs.state || 'IDLE').toUpperCase();
    const m = cs.matchId ? matchById[String(cs.matchId)] : null;
    let cls = 'is-idle', label = 'ว่าง';
    if (st === 'CALLED') { cls = 'is-called'; label = 'รอเรียกแข่งขัน'; calledCnt++; }
    else if (st === 'LIVE') { cls = 'is-live'; label = 'กำลังแข่งขัน'; liveCnt++; }
    else if (st === 'PAUSED') { cls = 'is-paused'; label = 'พักสนาม'; pausedCnt++; }
    else if (st === 'CLOSED') { cls = 'is-closed'; label = 'ปิดใช้งาน'; pausedCnt++; }
    else { idleCnt++; idleCourts.push(cn); }

    const gearBtn = canManage
      ? '<button type="button" class="cc-icon-btn" title="พัก/ปิด/ตั้งค่าสนาม ' + esc(cn) + '" onclick="event.stopPropagation(); smOpenCourtControlModal(\'' + smJsStr_(cn) + '\')">⚙️</button>'
      : '';

    let bodyHtml = '';
    if (m) {
      const qNo = parseInt(m.queueOrder, 10) || qNoMap[String(m.matchId)] || '-';
      const isLive = (st === 'LIVE');
      let liveObj = null;
      try { liveObj = m.liveJson ? JSON.parse(m.liveJson) : null; } catch (e) {}

      const umpName = String(m.assignedUmpireName || m.assignedUmpireId || '').trim();
      const umpHtml = umpName
        ? '<span class="cc-ump" style="color:#334155;" title="' + esc(umpName) + '">👤 ' + esc(umpName) + '</span>'
        : '<span class="cc-ump" style="color:#b45309;">⚠️ ยังไม่ระบุกรรมการ</span>';

    const deferBtn = (isAdmin && m.status !== 'Finished')
        ? '<button type="button" class="cc-icon-btn" style="background:#fef2f2; color:#b91c1c; border-color:#fca5a5;" title="ตกค้าง / เลื่อนแมตช์" onclick="event.stopPropagation(); smToggleDeferredMatch(\'' + smJsStr_(m.matchId) + '\', true)">⏸</button>'
        : '';
      const moveBtn = canManage
        ? '<button type="button" class="cc-icon-btn" title="ย้าย/สลับสนาม/คืนคิว" onclick="event.stopPropagation(); smOpenMatchControlModal(\'' + smJsStr_(m.matchId) + '\')">⇄</button>'
        : '';
      const umpBtn = '<button type="button" class="btn btn-primary btn-sm" style="padding:4px 10px;font-size:0.74rem;border-radius:8px;" onclick="event.stopPropagation(); openMatchInUmpire(\'' + smJsStr_(m.matchId) + '\')">🏸 ตัดสิน</button>';

      const liveBarHtml = isLive
        ? '<div class="cc-live-bar"><span>เซต ' + Number((liveObj && liveObj.setsA) || 0) + ' - ' + Number((liveObj && liveObj.setsB) || 0) + '</span><span class="tabular-nums">LIVE ' + esc(smGetCourtLiveScoreText_(m)) + '</span></div>'
        : '';

      bodyHtml =
        '<div class="cc-meta">' +
          '<span class="cc-qbadge">คิว ' + qNo + '</span>' +
          '<span class="cc-cat">' + esc(m.category) + '</span>' +
          getRoundBadge_(m) +
          '<span class="cc-time">🕘 ' + esc(m.time || '-') + '</span>' +
        '</div>' +
        '<div class="cc-court-wrap">' +
          '<div class="cc-court-lines"></div>' +
          '<div class="cc-court-grid">' +
            renderCourtSide_(m, 'A', liveObj, isLive) +
            renderCourtSide_(m, 'B', liveObj, isLive) +
          '</div>' +
          liveBarHtml +
        '</div>' +
        '<div class="cc-foot">' +
          umpHtml +
         '<div class="cc-acts">' + umpBtn + deferBtn + moveBtn + gearBtn + '</div>' +
        '</div>';
    } else if (st === 'IDLE') {
      bodyHtml =
        '<div class="cc-court-wrap is-idle-court">' +
          '<div class="cc-court-lines"></div>' +
          '<div class="cc-idle-body">' +
            '<div style="font-size:0.8rem;font-weight:800;color:#065f46;">สนามว่าง • พร้อมรับแมตช์ถัดไป</div>' +
            (canManage
              ? '<button type="button" class="cc-idle-btn" onclick="smOpenQuickCourtAssignModal(\'' + smJsStr_(cn) + '\')">+ เลือกคิวลงสนาม</button>'
              : '') +
          '</div>' +
        '</div>' +
        (canManage ? '<div class="cc-foot"><span style="font-size:0.7rem;color:#64748b;">สถานะพร้อมใช้งาน</span><div class="cc-acts">' + gearBtn + '</div></div>' : '');
    } else {
      bodyHtml =
        '<div class="cc-court-wrap is-off-court">' +
          '<div class="cc-court-lines"></div>' +
          '<div class="cc-idle-body">' +
            '<div style="font-size:0.8rem;font-weight:800;color:#475569;">' + esc(cs.reason || (st === 'PAUSED' ? 'พักสนามชั่วคราว' : 'ปิดใช้งานสนาม')) + '</div>' +
          '</div>' +
        '</div>' +
        (canManage ? '<div class="cc-foot"><span style="font-size:0.7rem;color:#94a3b8;">งดจ่ายคิวอัตโนมัติ</span><div class="cc-acts">' + gearBtn + '</div></div>' : '');
    }

    const statusPill = '<span class="cc-pill ' + cls + '">' + (st === 'LIVE' ? '<span class="cc-dot"></span>' : '') + label + '</span>';

    return '<div class="cc-card ' + cls + '">' +
      '<div class="cc-head"><span class="cc-cname">' + esc(cn) + '</span>' + statusPill + '</div>' +
      bodyHtml +
    '</div>';
  }).join('');

  const sumEl = document.getElementById('ccCourtsSummary');
  if (sumEl) sumEl.textContent = 'ว่าง ' + idleCnt + ' • รอเรียก ' + calledCnt + ' • แข่งอยู่ ' + liveCnt + ' • พัก/ปิด ' + pausedCnt;

  // 3) แสดงรายการคิวทั้งหมดเรียงตามเลขคิวเป๊ะ ๆ ห้ามย้ายตำแหน่ง (ติดสถานะกำกับคู่ที่ยังไม่พร้อม)
  const catSel = document.getElementById('ccCatFilter');
  if (catSel && catSel.options.length <= 1) {
    const cats = (typeof getCategoryList === 'function') ? getCategoryList() : (DB.categories || []);
    catSel.innerHTML = '<option value="ALL">ทุกประเภท</option>' + cats.map(function(c) {
      return '<option value="' + esc(c.code) + '">' + esc(c.code) + ' — ' + esc(c.name || c.code) + '</option>';
    }).join('');
  }
  const catF = (catSel && catSel.value) || 'ALL';
  const qStr = ((document.getElementById('ccSearchInput') || {}).value || '').trim().toLowerCase();

  const isPlaceholder = function(nm) {
    const s = String(nm || '').trim();
    return !s || s === '-' || s === 'BYE' || s.indexOf('รอผู้ชนะ') !== -1 || s.indexOf('ผู้แพ้') !== -1;
  };

  const sorted = allMatches.slice().sort(function(a, b) {
    const da = smExtractDayNo_(a), db = smExtractDayNo_(b);
    if (da !== db) return da - db;
    const qa = parseInt(a.queueOrder, 10) || 999999;
    const qb = parseInt(b.queueOrder, 10) || 999999;
    if (qa !== qb) return qa - qb;
    return String(a.matchId || '').localeCompare(String(b.matchId || ''), undefined, { numeric: true });
  });

  const unifiedList = [];
  let readyCnt = 0, busyCnt = 0, deferredCnt = 0;

  sorted.forEach(function(m, idx) {
    if (m.status !== 'Scheduled') return;
    if (smHasCourt_(m.assignedCourt) || smHasCourt_(m.court)) return;
    if (isPlaceholder(m.teamA) || isPlaceholder(m.teamB)) return;
    if (catF !== 'ALL' && String(m.category || '').toUpperCase() !== catF) return;

    const qNo = parseInt(m.queueOrder, 10) || qNoMap[String(m.matchId)] || (idx + 1);
    const hay = ['คิว ' + qNo, m.matchId, m.category, m.round, m.teamA, m.teamB, m.holdReason || ''].join(' ').toLowerCase();
    if (qStr && hay.indexOf(qStr) === -1) return;

    const isDeferred = smIsDeferredMatch_(m) || !!(m.holdReason && String(m.holdReason).trim());
    if (isDeferred) {
      deferredCnt++;
      unifiedList.push({ m: m, qNo: qNo, state: 'DEFERRED' });
      return;
    }

    const confs = (typeof smFindActivePlayerConflicts_ === 'function')
      ? smFindActivePlayerConflicts_(m.matchId, idleCourts[0] || 'Court 1')
      : [];
    if (confs.length) {
      busyCnt++;
      unifiedList.push({ m: m, qNo: qNo, state: 'BUSY', confs: confs });
    } else {
      readyCnt++;
      unifiedList.push({ m: m, qNo: qNo, state: 'READY' });
    }
  });

  const qSumEl = document.getElementById('ccQueueSummary');
  if (qSumEl) {
    qSumEl.textContent =
      'พร้อมลงสนาม ' + readyCnt + ' คู่ • รอนักกีฬา ' + busyCnt + ' คู่' +
      (deferredCnt > 0 ? (' • ตกค้าง/เลื่อน ' + deferredCnt + ' คู่') : '') +
      (idleCourts.length ? (' • สนามว่าง: ' + idleCourts.join(', ')) : ' • ขณะนี้ไม่มีสนามว่าง');
  }

  queueBox.innerHTML = unifiedList.length
    ? unifiedList.slice(0, 35).map(function(it) {
        const m = it.m;
        let rowCls = 'cc-q-row';
        let rowStyle = '';
        let showBusyStatus = false;
        let rightHtml = '';

       const qDeferBtn = isAdmin
          ? '<button type="button" class="btn btn-sm mc-defer-btn" style="padding:4px 9px; font-size:0.72rem; border-radius:8px;" onclick="smToggleDeferredMatch(\'' + smJsStr_(m.matchId) + '\', true)">⏸ ตกค้าง/เลื่อน</button>'
          : '';

        if (it.state === 'READY') {
          const assignBtns = (canManage && idleCourts.length)
            ? idleCourts.map(function(cn) {
                return '<button type="button" class="btn btn-primary btn-sm" style="padding:5px 10px; font-size:0.74rem; border-radius:8px;" onclick="ccAssignToCourt_(\'' + smJsStr_(m.matchId) + '\', \'' + smJsStr_(cn) + '\', this)">ลง ' + esc(cn) + '</button>';
              }).join('')
            : '<span style="font-size:0.74rem; color:#94a3b8; font-weight:700;">' + (idleCourts.length ? 'พร้อมลงสนาม' : 'รอสนามว่าง') + '</span>';
          rightHtml = assignBtns + qDeferBtn;
        } else if (it.state === 'BUSY') {
          rowCls += ' is-busy';
          rowStyle = 'background:#fffbeb; border-color:#fcd34d;';
          showBusyStatus = true;
          rightHtml = '<span style="display:inline-flex; align-items:center; gap:5px; padding:5px 11px; border-radius:999px; font-size:0.74rem; font-weight:800; background:#ffedd5; color:#c2410c; border:1px solid #fdba74; white-space:nowrap;">⏳ รอนักกีฬา (ข้ามชั่วคราว)</span>' + qDeferBtn;
        } else {
          rowCls += ' is-busy';
          rowStyle = 'background:#fef2f2; border-color:#fca5a5;';
          const reasonTxt = String(m.holdReason || 'ตกค้าง / เลื่อนแข่ง').trim();
          rightHtml =
            '<span style="display:inline-flex; align-items:center; gap:5px; padding:5px 11px; border-radius:999px; font-size:0.74rem; font-weight:800; background:#fee2e2; color:#b91c1c; border:1px solid #fca5a5; white-space:nowrap;" title="' + esc(reasonTxt) + '">🔴 ตกค้าง / เลื่อน</span>' +
            (isAdmin ? '<button type="button" class="btn btn-outline btn-sm" style="padding:4px 9px; font-size:0.72rem; border-radius:8px;" onclick="smToggleDeferredMatch(\'' + smJsStr_(m.matchId) + '\', false)">↩ ปลดตกค้าง</button>' : '');
        }

        return '<div class="' + rowCls + '"' + (rowStyle ? (' style="' + rowStyle + '"') : '') + '>' +
          '<div class="cc-q-meta">' +
            '<span class="cc-qbadge">คิว ' + it.qNo + '</span>' +
            '<span class="cc-cat">' + esc(m.category) + '</span>' +
            getRoundBadge_(m) +
          '</div>' +
          '<div class="cc-q-teams">' +
            renderQueueTeamBox_(m, 'A', showBusyStatus) +
            '<span class="cc-q-vs">VS</span>' +
            renderQueueTeamBox_(m, 'B', showBusyStatus) +
          '</div>' +
          '<div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center; justify-content:flex-end;">' + rightHtml + '</div>' +
        '</div>';
      }).join('')
    : '<div style="text-align:center; padding:20px; color:#64748b; background:#f8fafc; border-radius:10px; border:1px dashed #cbd5e1;">ไม่มีคิวรอแข่งขันตามเงื่อนไขที่เลือก</div>';
}
/* ---------- Populate Dynamic Filters ---------- */

function smSyncScheduleFilterOptions_(allMatches) {
  const fillSelect = function(id, defaultLabel, items) {
    const el = document.getElementById(id);
    if (!el) return;
    const prev = el.value || 'ALL';
    const html = ['<option value="ALL">' + defaultLabel + '</option>'].concat(items.map(function(it) {
      return '<option value="' + esc(it.value) + '">' + esc(it.label) + '</option>';
    })).join('');
    if (el.innerHTML !== html) el.innerHTML = html;
    const exists = Array.prototype.some.call(el.options, function(o) { return o.value === prev; });
    el.value = exists ? prev : 'ALL';
  };

  const daySet = {};
  const grpSet = {};
  const rdSet = {};
  allMatches.forEach(function(m) {
    daySet[smExtractDayNo_(m)] = true;
    const gl = smExtractGroupLabel_(m);
    if (gl) grpSet[gl] = true;
    if (m.round) rdSet[String(m.round).trim()] = true;
  });
  if (SM_STATE.config && Array.isArray(SM_STATE.config.days)) {
    SM_STATE.config.days.forEach(function(d) { daySet[Number(d.dayNo)] = true; });
  }
  const dayItems = Object.keys(daySet).map(Number).sort(function(a, b) { return a - b; }).map(function(dNo) {
    const cfgD = (SM_STATE.config && SM_STATE.config.days || []).find(function(x) { return Number(x.dayNo) === dNo; });
    return { value: String(dNo), label: cfgD && cfgD.label ? cfgD.label : ('วันที่ ' + dNo) };
  });
  const grpItems = Object.keys(grpSet).sort().map(function(g) { return { value: g, label: g }; });
  const rdItems = Object.keys(rdSet).sort().map(function(r) { return { value: r, label: r }; });
  const courtItems = smGetCourtNamesClient_().map(function(c) { return { value: c, label: c }; });
  courtItems.unshift({ value: '__QUEUE__', label: 'คิวรอ (ยังไม่ลงสนาม)' });

  fillSelect('scheduleDayFilter', 'ทุกวัน', dayItems);
  fillSelect('scheduleGroupFilter', 'ทุกกลุ่ม', grpItems);
  fillSelect('scheduleRoundFilter', 'ทุกรอบ', rdItems);
  fillSelect('scheduleCourtFilter', 'ทุกสนาม', courtItems);
}

/* ---------- Main Render Function ---------- */
/* === SCHEDULE GUARDS, DEFERRED & ROUND-ROBIN QUEUE === */
function smIsAdminRole_() {
  return !!(typeof currentUser !== 'undefined' && currentUser && String(currentUser.role || '').toUpperCase() === 'ADMIN');
}

function smIsDeferredMatch_(m) {
  if (!m || m.status === 'Finished') return false;
  if (String(m.status || '').toUpperCase() === 'DEFERRED') return true;
  const hr = String(m.holdReason || '').trim();
  return hr.indexOf('ตกค้าง') !== -1 || hr.indexOf('เลื่อน') !== -1;
}

function smNormPlayerName_(s) {
  return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function smIsPlaceholderName_(s) {
  const t = smNormPlayerName_(s);
  return !t || t === '-' || t === 'bye' || t.indexOf('รอผู้ชนะ') !== -1 || t.indexOf('ผู้แพ้') !== -1 || t.indexOf('รอผล') !== -1;
}

function smExtractIndividualPlayers_(teamName, av1, av2, category) {
  const out = [];
  const seen = {};
  const add = function(raw) {
    if (smIsPlaceholderName_(raw)) return;
    const key = smNormPlayerName_(raw);
    if (!seen[key]) {
      seen[key] = true;
      out.push({ key: key, name: String(raw).trim() });
    }
  };
  const clean = (typeof stripSeedBadge_ === 'function') ? stripSeedBadge_(teamName || '') : String(teamName || '');
  if (smIsPlaceholderName_(clean)) return out;

  const det = (typeof getTeamDetailsFromPlayers === 'function')
    ? getTeamDetailsFromPlayers(teamName, av1 || '', av2 || '', category || '')
    : null;
  if (det && det.p1) add(det.p1);
  if (det && det.p2) add(det.p2);
  if (!out.length) {
    clean.split('/').forEach(function(part) { add(part); });
  }
  return out;
}

function smGetMatchPlayers_(m) {
  if (!m) return [];
  const pA = smExtractIndividualPlayers_(m.teamA, m.avatarA1, m.avatarA2, m.category);
  const pB = smExtractIndividualPlayers_(m.teamB, m.avatarB1, m.avatarB2, m.category);
  return pA.concat(pB);
}

// เช็กว่ามีนักกีฬาในแมตช์นี้ติดสถานะ "รอเรียกแข่งขัน" หรือ "กำลังแข่งขัน" อยู่สนามอื่นหรือไม่
function smFindActivePlayerConflicts_(matchId, targetCourt) {
  const all = DB.matches || [];
  const cur = all.find(function(x) { return String(x.matchId) === String(matchId); });
  if (!cur || !targetCourt) return [];

  const myPlayers = smGetMatchPlayers_(cur);
  if (!myPlayers.length) return [];
  const myMap = {};
  myPlayers.forEach(function(p) { myMap[p.key] = p.name; });

  const conflicts = [];
  all.forEach(function(other) {
    if (!other || String(other.matchId) === String(cur.matchId)) return;
    if (other.status === 'Finished') return;
    if (smIsDeferredMatch_(other)) return;
    const otherPaused = !!(other.holdReason && String(other.holdReason).trim());
    const otherCourt = smHasCourt_(other.assignedCourt) ? other.assignedCourt : (smHasCourt_(other.court) ? other.court : '');
    const isOtherActive = (other.status === 'Live') || (other.status === 'Scheduled' && !!otherCourt && !otherPaused);
    if (!isOtherActive) return;

    smGetMatchPlayers_(other).forEach(function(p) {
      if (myMap[p.key]) {
        conflicts.push({
          player: p.name,
          matchId: other.matchId,
          court: otherCourt || 'สนามอื่น',
          statusText: other.status === 'Live' ? 'กำลังแข่งขัน' : 'รอเรียกแข่งขัน'
        });
      }
    });
  });
  return conflicts;
}

function smGuardedSaveScheduleCardAssign(matchId) {
  saveScheduleCardAssign(matchId);
}

function smApplyScheduleServerRes_(res, okMsg) {
  try {
    const parsed = (typeof res === 'string') ? JSON.parse(res) : res;
    if (!parsed || parsed.ok === false) {
      showToast((parsed && parsed.message) || 'บันทึกไม่สำเร็จ', 'error');
      return;
    }
    if (parsed.data && typeof handleServerResponse === 'function') {
      handleServerResponse(parsed.data);
    } else if (typeof handleServerResponse === 'function' && (Array.isArray(parsed.matches) || Array.isArray(parsed.players))) {
      handleServerResponse(res);
    } else if (Array.isArray(parsed.matches)) {
      DB.matches = parsed.matches;
    }
    if (parsed.courtStates) {
      SM_STATE.courtStates = parsed.courtStates;
      SM_STATE.lastRevision = Number(parsed.courtStates.revision || 0);
    }
    showToast(okMsg, 'success');
    if (typeof smFetchControlData_ === 'function') smFetchControlData_(true);
    if (typeof renderScheduleAndOverview === 'function') renderScheduleAndOverview(true);
if (typeof renderCourtControlPage === 'function') {
      const pgC = document.getElementById('courtControlPage');
      if (pgC && pgC.classList.contains('active')) renderCourtControlPage(true);
    }
  } catch (err) {
    showToast(okMsg, 'success');
    if (typeof forceSyncNow === 'function') forceSyncNow();
  }
}

function smToggleDeferredMatch(matchId, toDeferred) {
  if (!smIsAdminRole_()) {
    showToast('เฉพาะแอดมินเท่านั้นที่ปรับสถานะตกค้างได้', 'error');
    return;
  }
  const m = (DB.matches || []).find(function(x) { return String(x.matchId) === String(matchId); });
  if (!m || m.status === 'Finished') return;

  let reason = '';
  if (toDeferred) {
    const input = prompt('ระบุเหตุผลการตกค้าง/เลื่อนแมตช์ ' + matchId + ' (สนามจะถูกคืนเป็นว่างทันที):', 'นักกีฬาเพิ่งแข่งขันเสร็จ / พักฟื้น');
    if (input === null) return;
    reason = String(input || 'นักกีฬาเพิ่งแข่งขันเสร็จ').trim();
  } else {
    if (!confirm('ยกเลิกสถานะตกค้างของแมตช์ ' + matchId + ' และนำกลับเข้าสถานะรอคิวปกติ?')) return;
  }

  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      smApplyScheduleServerRes_(res, toDeferred
        ? ('เลื่อนแมตช์ ' + matchId + ' เป็นตกค้างและคืนสนามว่างแล้ว')
        : ('ปลดตกค้างแมตช์ ' + matchId + ' เรียบร้อย'));
    })
    .withFailureHandler(function(err) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      showToast('อัปเดตไม่สำเร็จ: ' + (err && err.message ? err.message : err), 'error');
    })
    .smSetMatchDeferred(matchId, !!toDeferred, reason, getToken_());
}

// จัดรอบแบบ Circle Method: ในรอบเดียวกันทุกทีมเล่นไม่เกิน 1 ครั้ง
function smCircleMethodRounds_(teams) {
  const arr = teams.slice();
  if (arr.length < 2) return [];
  if (arr.length % 2 === 1) arr.push('__BYE__');
  const n = arr.length;
  const rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i], b = arr[n - 1 - i];
      if (a !== '__BYE__' && b !== '__BYE__') pairs.push([a, b]);
    }
    rounds.push(pairs);
    arr.splice(1, 0, arr.pop());
  }
  return rounds;
}

function smDetectGroupKey_(m) {
  if (!m) return '';
  if (m.groupCode) {
    const gc = String(m.groupCode).trim().toUpperCase().replace(/^(?:GROUP|กลุ่ม)\s*/i, '').replace(/^G(?=[A-Z0-9])/i, '');
    if (gc) return 'G' + gc;
  }
  const rd = String(m.round || '');
  const rm = rd.match(/(?:group|กลุ่ม)\s*([A-Z0-9ก-ฮ]+)/i);
  if (rm) return 'G' + rm[1].toUpperCase();
  const id = String(m.matchId || '');
  const im = id.match(/-G([A-Z]+)\d+$/i);
  if (im) return 'G' + im[1].toUpperCase();
  return '';
}

function smBuildRoundOrderedMatches_(dayMatches) {
  const sortOld = function(a, b) {
    const qa = parseInt(a.queueOrder, 10) || 999999;
    const qb = parseInt(b.queueOrder, 10) || 999999;
    if (qa !== qb) return qa - qb;
    return String(a.matchId || '').localeCompare(String(b.matchId || ''), undefined, { numeric: true });
  };

  const original = dayMatches.slice().sort(sortOld);
  const fixedAt = {};
  const movable = [];

  // ตรึงแมตช์ Finished, Live และ ตกค้าง/เลื่อน ไว้ที่ตำแหน่งเดิมเป๊ะ
  original.forEach(function(m, idx) {
    if (m.status === 'Finished' || m.status === 'Live' || smIsDeferredMatch_(m)) {
      fixedAt[idx] = m;
    } else {
      movable.push(m);
    }
  });

  // สร้างรายชื่อทีมต่อกลุ่มจากทุกแมตช์ของวันนั้น (รวมที่จบแล้ว/ตกค้าง) เพื่อให้รอบ Circle Method แม่นยำ
  const catOrder = [];
  const catGroupAll = {};
  const catGroupMovable = {};
  const koMovable = [];

  original.forEach(function(m) {
    const cat = String(m.category || '').trim().toUpperCase() || 'OTHER';
    const gk = smDetectGroupKey_(m);
    if (!gk) return;
    if (catOrder.indexOf(cat) === -1) catOrder.push(cat);
    if (!catGroupAll[cat]) catGroupAll[cat] = {};
    if (!catGroupAll[cat][gk]) catGroupAll[cat][gk] = [];
    catGroupAll[cat][gk].push(m);
  });

  movable.forEach(function(m) {
    const cat = String(m.category || '').trim().toUpperCase() || 'OTHER';
    const gk = smDetectGroupKey_(m);
    if (!gk) { koMovable.push(m); return; }
    if (!catGroupMovable[cat]) catGroupMovable[cat] = {};
    if (!catGroupMovable[cat][gk]) catGroupMovable[cat][gk] = [];
    catGroupMovable[cat][gk].push(m);
  });

  const teamKey_ = function(nm) {
    return smNormPlayerName_((typeof stripSeedBadge_ === 'function') ? stripSeedBadge_(nm || '') : (nm || ''));
  };
  const pairKey_ = function(a, b) { return a < b ? (a + '|||' + b) : (b + '|||' + a); };
  const sharesPlayer = function(m, pMap) {
    return smGetMatchPlayers_(m).some(function(p) { return !!pMap[p.key]; });
  };

  // สร้างถังตามลำดับรอบ: รอบที่ 1 ของทุกกลุ่มในประเภทนั้นให้ครบก่อน แล้วค่อยเริ่มรอบที่ 2
  const roundBuckets = [];
  catOrder.forEach(function(cat) {
    const gMap = catGroupMovable[cat];
    if (!gMap) return;
    const gNames = Object.keys(gMap).sort();
    const gRounds = {};
    let maxRounds = 0;

    gNames.forEach(function(gk) {
      const teamSet = {};
      (catGroupAll[cat][gk] || []).forEach(function(m) {
        const a = teamKey_(m.teamA), b = teamKey_(m.teamB);
        if (a) teamSet[a] = true;
        if (b) teamSet[b] = true;
      });
      const teams = Object.keys(teamSet).sort();
      const cmRounds = smCircleMethodRounds_(teams);

      const poolByPair = {};
      (gMap[gk] || []).forEach(function(m) {
        const pk = pairKey_(teamKey_(m.teamA), teamKey_(m.teamB));
        if (!poolByPair[pk]) poolByPair[pk] = [];
        poolByPair[pk].push(m);
      });

      const roundsArr = [];
      const usedIds = {};
      cmRounds.forEach(function(pairs) {
        const rList = [];
        pairs.forEach(function(pair) {
          const pk = pairKey_(pair[0], pair[1]);
          if (poolByPair[pk] && poolByPair[pk].length) {
            const pick = poolByPair[pk].shift();
            usedIds[pick.matchId] = true;
            rList.push(pick);
          }
        });
        if (rList.length) roundsArr.push(rList);
      });

      (gMap[gk] || []).forEach(function(m) {
        if (usedIds[m.matchId]) return;
        const a = teamKey_(m.teamA), b = teamKey_(m.teamB);
        let placed = false;
        for (let ri = 0; ri < roundsArr.length; ri++) {
          const conflict = roundsArr[ri].some(function(x) {
            const xa = teamKey_(x.teamA), xb = teamKey_(x.teamB);
            return xa === a || xb === a || xa === b || xb === b;
          });
          if (!conflict) { roundsArr[ri].push(m); placed = true; break; }
        }
        if (!placed) roundsArr.push([m]);
      });

      gRounds[gk] = roundsArr;
      if (roundsArr.length > maxRounds) maxRounds = roundsArr.length;
    });

    for (let r = 0; r < maxRounds; r++) {
      let maxSlot = 0;
      gNames.forEach(function(gk) {
        const len = (gRounds[gk][r] || []).length;
        if (len > maxSlot) maxSlot = len;
      });
      const rBucket = [];
      for (let s = 0; s < maxSlot; s++) {
        gNames.forEach(function(gk) {
          const m = (gRounds[gk][r] || [])[s];
          if (m) rBucket.push(m);
        });
      }
      if (rBucket.length) roundBuckets.push(rBucket);
    }
  });
  if (koMovable.length) roundBuckets.push(koMovable);

  // เว้นระยะนักกีฬาตามจำนวนสนามที่เปิดใช้งาน (เช็กย้อนหลังแบบลดหลั่นจาก maxCooldown -> 1)
  const courtCount = (SM_STATE.config && Number(SM_STATE.config.activeCourtsCount)) || (smGetCourtNamesClient_().length || 4);
  const maxCooldown = Math.max(1, Math.min(6, courtCount - 1));

  const pickBestFromBucket = function(bucket, recentArr) {
    const activeRecent = recentArr.filter(function(x) { return x && !smIsDeferredMatch_(x); });
    for (let w = maxCooldown; w >= 1; w--) {
      const slice = activeRecent.slice(-w);
      if (!slice.length) break;
      const busyMap = {};
      slice.forEach(function(rm) {
        smGetMatchPlayers_(rm).forEach(function(p) { busyMap[p.key] = true; });
      });
      for (let i = 0; i < bucket.length; i++) {
        if (!sharesPlayer(bucket[i], busyMap)) return bucket.splice(i, 1)[0];
      }
    }
    return bucket.shift();
  };

  // เติมแมตช์กลับลงช่องว่าง โดยคงตำแหน่งที่ถูกตรึงไว้เป๊ะ
  const finalList = [];
  let bIdx = 0;
  for (let slot = 0; slot < original.length; slot++) {
    if (fixedAt.hasOwnProperty(slot)) {
      finalList.push(fixedAt[slot]);
    } else {
      while (bIdx < roundBuckets.length && !roundBuckets[bIdx].length) bIdx++;
      if (bIdx < roundBuckets.length) {
        finalList.push(pickBestFromBucket(roundBuckets[bIdx], finalList));
      }
    }
  }
  return finalList;
}

function smReorderDayQueuesByRound(dayNo) {
  if (!smIsAdminRole_()) {
    showToast('เฉพาะแอดมินเท่านั้นที่จัดลำดับคิวใหม่ได้', 'error');
    return;
  }
  const dayMatches = (DB.matches || []).filter(function(m) { return smExtractDayNo_(m) === Number(dayNo); });
  if (!dayMatches.length) return;
  if (!confirm('จัดคิววันที่ ' + dayNo + ' ใหม่แบบเว้นรอบ?\n• ตรึงแมตช์ที่แข่งจบ/กำลังแข่ง/ตกค้าง ไว้ที่ตำแหน่งเดิม\n• จัดรอบ 1 ของทุกคู่ในประเภทเดียวกันให้ครบก่อนค่อยเริ่มรอบ 2\n• รันเลขคิว 1, 2, 3... ใหม่ตามลำดับจริง')) return;

  const ordered = smBuildRoundOrderedMatches_(dayMatches);
  const updates = ordered.map(function(m, idx) {
    return { matchId: m.matchId, queueOrder: idx + 1 };
  });

  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      smApplyScheduleServerRes_(res, 'จัดคิววันที่ ' + dayNo + ' ใหม่แบบเว้นรอบเรียบร้อย (' + updates.length + ' คู่)');
    })
    .withFailureHandler(function(err) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      showToast('จัดคิวไม่สำเร็จ: ' + (err && err.message ? err.message : err), 'error');
    })
    .smApplyQueueOrder(updates, getToken_());
}

function smToggleHideFinished() {
  window.SM_HIDE_FINISHED = !window.SM_HIDE_FINISHED;
  renderScheduleAndOverview(true);
}

window.SM_SCHED_STAGE = window.SM_SCHED_STAGE || 'GROUP';
window.SM_SCHED_CAT = window.SM_SCHED_CAT || 'ALL';

function smSetScheduleStage_(stage) {
  window.SM_SCHED_STAGE = stage === 'KO' ? 'KO' : 'GROUP';
  renderScheduleAndOverview(true);
}

function smSetScheduleCat_(catCode) {
  window.SM_SCHED_CAT = String(catCode || 'ALL').trim().toUpperCase();
  const catSel = document.getElementById('scheduleCatFilter');
  if (catSel) catSel.value = window.SM_SCHED_CAT;
  renderScheduleAndOverview(true);
}

function smIsKnockoutMatch_(m) {
  const mIdUp = String((m && m.matchId) || '').toUpperCase();
  const rdLow = String((m && m.round) || '').toLowerCase();
  if (
    mIdUp.endsWith('-FINAL') || mIdUp.endsWith('-3RD') ||
    mIdUp.indexOf('-SF-') !== -1 || mIdUp.indexOf('-QF-') !== -1 ||
    mIdUp.indexOf('-R16-') !== -1 || mIdUp.indexOf('-R32-') !== -1 ||
    mIdUp.indexOf('-KO-') !== -1
  ) return true;
  if (
    rdLow.indexOf('ชิง') !== -1 || rdLow.indexOf('รองชนะเลิศ') !== -1 ||
    rdLow.indexOf('ก่อนรอง') !== -1 || rdLow.indexOf('น็อคเอาท์') !== -1 ||
    rdLow.indexOf('knockout') !== -1 || rdLow.indexOf('final') !== -1 ||
    rdLow.indexOf('semi') !== -1 || rdLow.indexOf('quarter') !== -1 ||
    rdLow.indexOf('32 ทีม') !== -1 || rdLow.indexOf('16 ทีม') !== -1 || rdLow.indexOf('8 ทีม') !== -1
  ) return true;
  return false;
}

function ensureScheduleStatusStyles_() {
  if (document.getElementById('schedStatus5ColorCssV6')) return;
  ['schedStatus5ColorCss', 'schedStatus5ColorCssV2', 'schedStatus5ColorCssV3', 'schedStatus5ColorCssV4', 'schedStatus5ColorCssV5'].forEach(function(id) {
    const old = document.getElementById(id);
    if (old) old.remove();
  });
  const st = document.createElement('style');
  st.id = 'schedStatus5ColorCssV6';
  st.textContent =
    /* แถบควบคุมตารางแข่งขันแบบใหม่ */
    '#schedModernToolbar{display:flex;flex-direction:column;gap:12px;}' +
    '.smt-top-row{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;}' +
    '.smt-stage-tabs{display:inline-flex;background:#f1f5f9;padding:4px;border-radius:14px;gap:4px;border:1px solid #e2e8f0;}' +
    '.smt-stage-btn{display:inline-flex;align-items:center;gap:6px;padding:8px 16px;border-radius:10px;border:none;background:transparent;color:#475569;font-size:0.84rem;font-weight:800;cursor:pointer;transition:all .16s ease;}' +
    '.smt-stage-btn:hover{color:#0f172a;background:rgba(255,255,255,0.6);}' +
    '.smt-stage-btn.active{background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%);color:#ffffff;box-shadow:0 4px 12px rgba(30,58,138,0.24);}' +
    '.smt-stage-btn.is-ko.active{background:linear-gradient(135deg,#b45309 0%,#f59e0b 100%);box-shadow:0 4px 12px rgba(245,158,11,0.28);}' +
    '.smt-search-slot{flex:1;min-width:220px;max-width:340px;}' +
    '.smt-search-slot input{width:100% !important;padding:9px 14px !important;border-radius:999px !important;border:1.5px solid #cbd5e1 !important;font-size:0.84rem !important;background:#f8fafc !important;}' +
    '.smt-search-slot input:focus{background:#ffffff !important;border-color:#2563eb !important;outline:none !important;box-shadow:0 0 0 3px rgba(37,99,235,0.12) !important;}' +
    '.smt-cat-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-top:10px;border-top:1px dashed #e2e8f0;}' +
    '.smt-cat-pill{display:inline-flex;align-items:center;gap:5px;padding:6px 15px;border-radius:999px;border:1.5px solid #e2e8f0;background:#ffffff;color:#334155;font-size:0.82rem;font-weight:800;cursor:pointer;transition:all .15s ease;}' +
    '.smt-cat-pill:hover{border-color:#93c5fd;color:#1d4ed8;background:#eff6ff;transform:translateY(-1px);}' +
    '.smt-cat-pill.active{border-color:transparent;background:#0f172a;color:#ffffff;box-shadow:0 4px 10px rgba(15,23,42,0.2);}' +
    /* แถบวันที่ด้านบนตาราง (บรรทัดเดียวชิดซ้าย + สีไล่เฉด) */
    '#scheduleTimelineContainer .tl-time-group{display:flex !important;flex-direction:column !important;gap:12px !important;margin-bottom:22px !important;}' +
    '#scheduleTimelineContainer .tl-time-col{display:flex !important;flex-direction:row !important;align-items:center !important;justify-content:flex-start !important;gap:10px !important;width:100% !important;max-width:none !important;flex-wrap:wrap !important;padding:9px 16px !important;background:linear-gradient(90deg,#eff6ff 0%,#f8fafc 65%,#ffffff 100%);border:1px solid #bfdbfe;border-left:5px solid #1d4ed8;border-radius:12px;box-sizing:border-box;}' +
    '#scheduleTimelineContainer .tl-time-big{font-size:0.96rem !important;font-weight:900 !important;color:#0f172a !important;margin:0 !important;}' +
    '#scheduleTimelineContainer .tl-time-sub{font-size:0.78rem !important;font-weight:800 !important;color:#1d4ed8 !important;background:#dbeafe;padding:3px 11px;border-radius:999px;margin:0 !important;}' +
    '#scheduleTimelineContainer .tl-cards-grid{width:100% !important;}' +
    /* การ์ดแมตช์สไตล์ Modern Full-Bleed Header + สีในตัวการ์ด */
    '#scheduleTimelineContainer .match-card-tl{padding:0 !important;overflow:hidden !important;border-radius:16px !important;transition:transform .16s ease,box-shadow .16s ease;}' +
    '#scheduleTimelineContainer .match-card-tl:hover{transform:translateY(-2px);}' +
    '.mc-card-inner{padding:11px 14px 12px 14px;display:flex;flex-direction:column;gap:7px;}' +
    '.mc-status-banner{width:100%;padding:8px 12px;display:flex;align-items:center;justify-content:center;gap:7px;font-size:0.82rem;font-weight:800;letter-spacing:0.015em;box-sizing:border-box;text-align:center;}' +
    '.mc-live-dot{width:8px;height:8px;border-radius:50%;background:#ffffff;box-shadow:0 0 0 3px rgba(255,255,255,0.35);display:inline-block;animation:mcLivePulse 1.2s infinite;}' +
    '@keyframes mcLivePulse{0%,100%{opacity:1;transform:scale(1);}50%{opacity:.45;transform:scale(.8);}}' +
    /* 1. กำลังแข่งขัน = เขียวมรกต */
    '.match-card-tl.is-live-card{border:1.5px solid #10b981 !important;background:linear-gradient(180deg,#ecfdf5 0%,#f0fdf4 42%,#ffffff 100%) !important;box-shadow:0 8px 22px rgba(16,185,129,0.16) !important;}' +
    '.mc-status-banner.st-live-green{background:linear-gradient(135deg,#047857 0%,#10b981 100%);color:#ffffff;}' +
    /* 2. เรียกลงสนามแล้ว = ส้มอำพัน */
    '.match-card-tl.is-called-card{border:1.5px solid #f59e0b !important;background:linear-gradient(180deg,#fffbeb 0%,#fef3c7 38%,#ffffff 100%) !important;box-shadow:0 6px 18px rgba(245,158,11,0.15) !important;}' +
    '.mc-status-banner.st-called-yellow{background:linear-gradient(135deg,#b45309 0%,#f59e0b 100%);color:#ffffff;}' +
    /* 3. รอคิวปกติ / รอนักกีฬา */
    '.match-card-tl.is-queue-card{border:1.5px solid #93c5fd !important;background:linear-gradient(180deg,#eff6ff 0%,#f8fafc 45%,#ffffff 100%) !important;box-shadow:0 4px 14px rgba(59,130,246,0.09) !important;}' +
    '.mc-status-banner.st-queue-blue{background:linear-gradient(135deg,#1d4ed8 0%,#3b82f6 100%);color:#ffffff;}' +
    '.mc-status-banner.st-waiting-amber{background:linear-gradient(135deg,#c2410c 0%,#fb923c 100%);color:#ffffff;}' +
    /* 4. ตกค้าง / พักแมตช์ = แดง */
    '.match-card-tl.is-deferred-card{border:1.5px solid #ef4444 !important;background:linear-gradient(180deg,#fef2f2 0%,#fee2e2 36%,#ffffff 100%) !important;box-shadow:0 6px 18px rgba(239,68,68,0.15) !important;}' +
    '.mc-status-banner.st-deferred-red{background:linear-gradient(135deg,#b91c1c 0%,#ef4444 100%);color:#ffffff;}' +
    /* 5. แข่งจบแล้ว = เทาอมฟ้า */
    '.match-card-tl.is-finished-card{border:1.5px solid #cbd5e1 !important;background:linear-gradient(180deg,#f1f5f9 0%,#f8fafc 60%,#ffffff 100%) !important;opacity:0.92;}' +
    '.match-card-tl.is-finished-card:hover{opacity:1;}' +
    '.mc-status-banner.st-finished-gray{background:linear-gradient(135deg,#475569 0%,#64748b 100%);color:#ffffff;}' +
    /* แถบทีม + สีแยกฝั่ง + สกอร์สดชิดขวา */
    '.mc-team-score-row{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;padding:7px 9px;border-radius:12px;background:rgba(255,255,255,0.86);border:1px solid rgba(203,213,225,0.65);box-sizing:border-box;}' +
    '.mc-team-score-row:first-of-type{border-left:3.5px solid #2563eb;}' +
    '.mc-team-score-row:last-of-type{border-left:3.5px solid #d97706;}' +
    '.mc-team-score-row .tm-row{flex:1;min-width:0;margin:0 !important;}' +
    '.mc-side-scores{display:flex;align-items:center;gap:5px;flex-shrink:0;}' +
    '.mc-score-box{min-width:36px;height:38px;padding:0 9px;border-radius:11px;display:inline-flex;align-items:center;justify-content:center;font-size:1.15rem;font-weight:900;line-height:1;letter-spacing:-0.02em;font-variant-numeric:tabular-nums;background:linear-gradient(180deg,#ffffff 0%,#e2e8f0 100%);color:#334155;border:1.5px solid #cbd5e1;box-shadow:0 2px 5px rgba(15,23,42,0.07);}' +
    '.mc-score-box.is-lead{background:linear-gradient(135deg,#1e3a8a 0%,#0f172a 100%);color:#ffffff;border-color:#0f172a;box-shadow:0 4px 10px rgba(30,58,138,0.28);}' +
    '.match-card-tl.is-live-card .mc-score-box.is-lead{background:linear-gradient(135deg,#047857 0%,#10b981 100%);color:#ffffff;border-color:#047857;box-shadow:0 4px 12px rgba(16,185,129,0.36);}' +
    '.mc-foot-actions-only{display:flex;justify-content:flex-end;align-items:center;gap:5px;flex-wrap:wrap;padding-top:8px;margin-top:2px;border-top:1px solid #e2e8f0;}' +
    '.sm-cat-block-divider{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 14px;margin-top:4px;border-radius:10px;background:linear-gradient(90deg,#0f172a 0%,#1e3a8a 100%);color:#ffffff;font-size:0.84rem;font-weight:800;box-shadow:0 2px 8px rgba(15,23,42,0.12);}' +
    '.sm-cat-block-divider span.sm-cbd-sub{font-size:0.74rem;font-weight:700;background:rgba(255,255,255,0.16);padding:2px 10px;border-radius:999px;color:#fde047;}';
  document.head.appendChild(st);
}

function renderScheduleModernToolbar_() {
  const searchEl = document.getElementById('scheduleSearchInput');
  if (!searchEl) return;
  const hostCard = searchEl.closest('.card') || (searchEl.parentElement && searchEl.parentElement.parentElement);
  if (!hostCard) return;

  let bar = document.getElementById('schedModernToolbar');
  if (!bar) {
    Array.prototype.forEach.call(hostCard.children, function(ch) {
      ch.style.display = 'none';
    });
    bar = document.createElement('div');
    bar.id = 'schedModernToolbar';
    bar.innerHTML =
      '<div class="smt-top-row">' +
        '<div id="smtStageTabs" class="smt-stage-tabs"></div>' +
        '<div id="smtSearchSlot" class="smt-search-slot"></div>' +
      '</div>' +
      '<div id="smtCatRow" class="smt-cat-row"></div>';
    hostCard.insertBefore(bar, hostCard.firstChild);

    searchEl.placeholder = '🔍 ค้นหาชื่อทีม หรือนักกีฬา...';
    const slot = document.getElementById('smtSearchSlot');
    if (slot) slot.appendChild(searchEl);
  }

  const stageWrap = document.getElementById('smtStageTabs');
  if (stageWrap) {
    const curStage = window.SM_SCHED_STAGE || 'GROUP';
    stageWrap.innerHTML =
      '<button type="button" class="smt-stage-btn' + (curStage === 'GROUP' ? ' active' : '') + '" onclick="smSetScheduleStage_(\'GROUP\')">📋 ตารางรอบแบ่งกลุ่ม</button>' +
      '<button type="button" class="smt-stage-btn is-ko' + (curStage === 'KO' ? ' active' : '') + '" onclick="smSetScheduleStage_(\'KO\')">🏆 ตารางรอบน็อคเอาท์</button>';
  }

  const catWrap = document.getElementById('smtCatRow');
  if (catWrap) {
    const cats = (typeof getCategoryList === 'function') ? getCategoryList() : (DB.categories || []);
    const curCat = String(window.SM_SCHED_CAT || 'ALL').trim().toUpperCase();
    const allBtn = '<button type="button" class="smt-cat-pill' + (curCat === 'ALL' ? ' active' : '') + '" onclick="smSetScheduleCat_(\'ALL\')">ทุกประเภท</button>';
    const catBtns = cats.map(function(c) {
      const code = String(c.code || '').trim().toUpperCase();
      return '<button type="button" class="smt-cat-pill' + (curCat === code ? ' active' : '') + '" onclick="smSetScheduleCat_(\'' + smJsStr_(code) + '\')">🏷️ ' + esc(code) + '</button>';
    }).join('');
    catWrap.innerHTML = allBtn + catBtns;
  }
}

function renderScheduleAndOverview(skipFetch) {
  ensureScheduleStatusStyles_();
  renderScheduleModernToolbar_();

  const ae = document.activeElement;
  if (ae && ae.closest && ae.closest('.mc-assign-box')) return;

  const tlWrap = document.getElementById('scheduleTimelineContainer');
  if (!tlWrap) return;

  smStartRealtimePoll_();
  if (!SM_STATE.controlLoaded && !skipFetch) smFetchControlData_(true);

  const canManage = isManagerRole_();
  const all = DB.matches || [];
  if (canManage && typeof ensureScheduleUmpireDirectoryLoaded_ === 'function') {
    ensureScheduleUmpireDirectoryLoaded_();
  }

  smSyncScheduleFilterOptions_(all);
  smRenderStickyCourtPanel_(all, canManage);

  const stageF = window.SM_SCHED_STAGE || 'GROUP';
  const catF = String(window.SM_SCHED_CAT || 'ALL').trim().toUpperCase();
  const searchQ = ((document.getElementById('scheduleSearchInput') || {}).value || '').trim().toLowerCase();

  const totalCnt = all.length;
  const finCnt = all.filter(function(m) { return m.status === 'Finished'; }).length;
  const liveCnt = all.filter(function(m) { return m.status === 'Live'; }).length;
  const pct = totalCnt > 0 ? Math.round((finCnt / totalCnt) * 100) : 0;

  if (document.getElementById('tlTotalMatches')) document.getElementById('tlTotalMatches').innerText = totalCnt;
  if (document.getElementById('tlFinishedMatches')) document.getElementById('tlFinishedMatches').innerText = finCnt;
  if (document.getElementById('tlLiveMatches')) document.getElementById('tlLiveMatches').innerText = liveCnt;
  if (document.getElementById('tlProgressPct')) document.getElementById('tlProgressPct').innerText = pct + '%';
  if (document.getElementById('tlProgressBar')) document.getElementById('tlProgressBar').style.width = pct + '%';

  const normPlayerKey = function(raw) {
    return String(raw || '')
      .replace(/\[[^\]]*\]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  };
  const isPlaceholderName = function(raw) {
    const s = String(raw || '').trim();
    return !s || s === '-' || s === 'BYE' || s === 'รอคู่' || s.indexOf('รอผู้ชนะ') !== -1 || s.indexOf('ผู้แพ้') !== -1;
  };
  const extractPlayerNames = function(teamName, det, cat) {
    const clean = stripSeedBadge_(teamName || '');
    if (isPlaceholderName(clean)) return [];
    const isD = isDoubleCategory(cat);
    const out = [];
    if (det && det.p1 && !isPlaceholderName(det.p1)) out.push(det.p1);
    if (isD && det && det.p2 && !isPlaceholderName(det.p2)) out.push(det.p2);
    if (!out.length) {
      clean.split('/').forEach(function(part) {
        const p = part.trim();
        if (!isPlaceholderName(p)) out.push(p);
      });
    }
    return out;
  };

  const busyPlayerMap = {};
  all.forEach(function(m) {
    if (m.status === 'Finished') return;
    const isDef = smIsDeferredMatch_(m) || !!(m.holdReason && String(m.holdReason).trim());
    if (isDef) return;
    const cVal = smHasCourt_(m.assignedCourt) ? m.assignedCourt : (smHasCourt_(m.court) ? m.court : '');
    const isActiveOnCourt = (m.status === 'Live') || (m.status === 'Scheduled' && !!cVal);
    if (!isActiveOnCourt) return;

    const detA = getTeamDetailsFromPlayers(m.teamA, m.avatarA1, m.avatarA2, m.category);
    const detB = getTeamDetailsFromPlayers(m.teamB, m.avatarB1, m.avatarB2, m.category);
    const names = extractPlayerNames(m.teamA, detA, m.category).concat(extractPlayerNames(m.teamB, detB, m.category));
    const entry = {
      matchId: String(m.matchId || ''),
      court: cVal || 'สนามอื่น',
      isLive: m.status === 'Live'
    };
    names.forEach(function(nm) {
      const k = normPlayerKey(nm);
      if (!k) return;
      if (!busyPlayerMap[k]) busyPlayerMap[k] = [];
      busyPlayerMap[k].push(entry);
    });
  });

  const getPlayerBusyInfo = function(playerName, currentMatchId) {
    const k = normPlayerKey(playerName);
    if (!k || !busyPlayerMap[k]) return null;
    const others = busyPlayerMap[k].filter(function(e) { return e.matchId !== String(currentMatchId || ''); });
    if (!others.length) return null;
    return others.find(function(e) { return e.isLive; }) || others[0];
  };

  const legacyConf = (typeof detectScheduleConflicts_ === 'function') ? detectScheduleConflicts_(all) : { list: [], map: {} };
  const v2Conf = Array.isArray(SM_STATE.conflicts) ? SM_STATE.conflicts : [];
  const confMap = Object.assign({}, legacyConf.map || {});
  const confMsgs = (legacyConf.list || []).slice();
  v2Conf.forEach(function(c) {
    confMap[c.matchIdA] = true;
    confMap[c.matchIdB] = true;
    const tag = c.crossCategory ? 'ข้ามประเภท' : 'ในประเภทเดียวกัน';
    confMsgs.push('[' + tag + '] ' + c.matchIdA + ' (' + c.timeA + ', ' + c.courtA + ') ชนกับ ' + c.matchIdB + ' (' + c.timeB + ', ' + c.courtB + ') — ผู้เล่น: ' + c.players.join(', ') + ' → ' + c.suggestedNote);
  });
  const confBox = document.getElementById('scheduleConflictAlert');
  if (confBox) {
    if (confMsgs.length) {
      confBox.style.display = 'block';
      confBox.innerHTML = '⚠️ <b>ตรวจพบความขัดแย้ง / ลงแข่งขันซ้อน (' + confMsgs.length + ' จุด):</b><br>' +
        confMsgs.slice(0, 6).map(function(txt) { return '• ' + esc(txt); }).join('<br>') +
        (confMsgs.length > 6 ? ('<br>• และอีก ' + (confMsgs.length - 6) + ' จุด') : '');
    } else {
      confBox.style.display = 'none';
    }
  }

  const wlBar = document.getElementById('scheduleUmpireWorkloadBar');
  if (wlBar) {
    if (canManage && typeof UMPIRES_CACHE !== 'undefined' && UMPIRES_CACHE.length) {
      const counts = {};
      all.filter(function(m) { return m.status !== 'Finished'; }).forEach(function(m) {
        const uid = String(m.assignedUmpireId || '').trim();
        if (uid) counts[uid] = (counts[uid] || 0) + 1;
      });
      wlBar.style.display = 'flex';
      wlBar.innerHTML = UMPIRES_CACHE.map(function(u) {
      const uid = String(u.userId || u.id || '').trim();
      const dbUser = (typeof DB !== 'undefined' && Array.isArray(DB.users))
        ? DB.users.find(function(x) { return String(x.userId || x.id || '').trim() === uid; })
        : null;
      const isUuid = function(v) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || '').trim()); };
      const pickName = function(obj) {
        if (!obj) return '';
        const cands = [obj.fullName, obj.full_name, obj.name, obj.displayName, obj.display_name, obj.username, obj.email];
        for (let i = 0; i < cands.length; i++) {
          const s = String(cands[i] || '').trim();
          if (s && !isUuid(s)) return s;
        }
        return '';
      };
      const label = pickName(u) || pickName(dbUser) || 'กรรมการ';
      const cnt = counts[uid] || (u.id ? counts[String(u.id).trim()] : 0) || 0;
      return '<span class="badge badge-umpire">👤 ' + esc(label) + ': ' + cnt + ' คู่</span>';
    }).join('');
    } else {
      wlBar.style.display = 'none';
    }
  }

  const isAdmin = smIsAdminRole_();
  const hideFinishedActive = !!window.SM_HIDE_FINISHED;

  const sortedAll = all.slice().sort(function(a, b) {
    const da = smExtractDayNo_(a), db = smExtractDayNo_(b);
    if (da !== db) return da - db;
    const qa = parseInt(a.queueOrder, 10) || 999999;
    const qb = parseInt(b.queueOrder, 10) || 999999;
    if (qa !== qb) return qa - qb;
    return String(a.matchId || '').localeCompare(String(b.matchId || ''), undefined, { numeric: true });
  });

  const groups = {};
  let hiddenFinishedCount = 0;
  let waitingPlayerCount = 0;

  sortedAll.forEach(function(m, idx) {
    const isKo = smIsKnockoutMatch_(m);
    if (stageF === 'GROUP' && isKo) return;
    if (stageF === 'KO' && !isKo) return;
    if (catF !== 'ALL' && String(m.category || '').trim().toUpperCase() !== catF) return;

    const tA = getTeamDetailsFromPlayers(m.teamA, m.avatarA1, m.avatarA2, m.category);
    const tB = getTeamDetailsFromPlayers(m.teamB, m.avatarB1, m.avatarB2, m.category);
    const gl = smExtractGroupLabel_(m);
    const dNo = smExtractDayNo_(m);
    const hasCourt = smHasCourt_(m.court) || smHasCourt_(m.assignedCourt);
    const isDeferredMatch = smIsDeferredMatch_(m);
    const isPausedMatch = !!(m.holdReason && String(m.holdReason).trim());
    const mCourtVal = smHasCourt_(m.assignedCourt) ? m.assignedCourt : (smHasCourt_(m.court) ? m.court : '');

    const qNo = parseInt(m.queueOrder, 10) || (idx + 1);
    const hay = [m.matchId, ('คิว ' + qNo), m.round, gl, mCourtVal || 'คิวรอ', m.teamA, m.teamB, tA.club, tB.club, m.holdReason || ''].join(' ').toLowerCase();
    if (searchQ && hay.indexOf(searchQ) === -1) return;

    if (hideFinishedActive && m.status === 'Finished') {
      hiddenFinishedCount++;
      return;
    }

    let hasBusyPlayer = false;
    if (m.status !== 'Finished') {
      const pNames = extractPlayerNames(m.teamA, tA, m.category).concat(extractPlayerNames(m.teamB, tB, m.category));
      hasBusyPlayer = pNames.some(function(nm) { return !!getPlayerBusyInfo(nm, m.matchId); });
      if (hasBusyPlayer && m.status === 'Scheduled' && !hasCourt && !isDeferredMatch && !isPausedMatch) {
        waitingPlayerCount++;
      }
    }

    const stageTitle = stageF === 'KO' ? 'รอบน็อคเอาท์' : 'รอบแบ่งกลุ่ม';
    const rawTime = String(m.time || '').trim();
    const hMatch = rawTime.match(/^(\d{1,2}):/);
    const hourLabel = hMatch
      ? (hMatch[1].padStart(2, '0') + ':00 น.')
      : 'รอระบุเวลา';
    const gKey = 'วันที่ ' + dNo + ' • ช่วงเวลา ' + hourLabel + ' (' + stageTitle + ')';

    if (!groups[gKey]) groups[gKey] = [];
    groups[gKey].push({
      m: m,
      no: qNo,
      tA: tA,
      tB: tB,
      gl: gl,
      dNo: dNo,
      hasCourt: hasCourt,
      isDeferredMatch: isDeferredMatch,
      isPausedMatch: isPausedMatch,
      hasBusyPlayer: hasBusyPlayer
    });
  });

  let quickBarHtml = '';
  if (finCnt > 0 || waitingPlayerCount > 0) {
    const toggleBtn = finCnt > 0
      ? '<button type="button" class="btn btn-sm ' + (hideFinishedActive ? 'btn-primary' : 'btn-outline') + '" style="font-size:0.75rem;" onclick="smToggleHideFinished()">' +
          (hideFinishedActive ? ('👁️ แสดงคู่ที่เสร็จสิ้น (ซ่อนอยู่ ' + hiddenFinishedCount + ' คู่)') : ('🙈 ซ่อนคู่ที่เสร็จสิ้น (' + finCnt + ' คู่)')) +
        '</button>'
      : '';
    const waitPill = waitingPlayerCount > 0
      ? '<span style="font-size:0.74rem; font-weight:700; color:#c2410c; background:#fff7ed; border:1px solid #fdba74; padding:4px 10px; border-radius:999px;">⏳ คิวรอนักกีฬา ' + waitingPlayerCount + ' คู่</span>'
      : '';
    if (toggleBtn || waitPill) {
      quickBarHtml = '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">' +
        '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' + waitPill + '</div>' +
        '<div>' + toggleBtn + '</div>' +
      '</div>';
    }
  }

  const keys = Object.keys(groups);
  if (!keys.length) {
    const emptyMsg = hideFinishedActive && hiddenFinishedCount > 0
      ? 'ซ่อนคู่ที่เสร็จสิ้นอยู่ ' + hiddenFinishedCount + ' คู่ — กดปุ่มด้านบนเพื่อแสดงรายการทั้งหมด'
      : (stageF === 'KO'
          ? 'ยังไม่มีแมตช์ใน <b>ตารางรอบน็อคเอาท์</b> สำหรับประเภทที่เลือก'
          : 'ไม่พบแมตช์ใน <b>ตารางรอบแบ่งกลุ่ม</b> ตามเงื่อนไขที่เลือก');
    tlWrap.innerHTML = quickBarHtml + '<div class="card" style="text-align:center; padding:32px; color:#64748b;">' + emptyMsg + '</div>';
    return;
  }

  const parseSideScores = function(scoreSummary) {
    const raw = String(scoreSummary || '').trim();
    if (!raw || raw.indexOf('BYE') !== -1) return { a: [], b: [], raw: raw };
    const setsA = [], setsB = [];
    const re = /(\d+)\s*[-–:]\s*(\d+)/g;
    let match;
    while ((match = re.exec(raw)) !== null) {
      setsA.push(Number(match[1]));
      setsB.push(Number(match[2]));
    }
    return { a: setsA, b: setsB, raw: raw };
  };

  const courtList = smGetCourtNamesClient_();
  tlWrap.innerHTML = quickBarHtml + keys.map(function(k) {
    let lastBlockKey = '';
    const cards = groups[k].map(function(item) {
      const mItem = item.m;
      const rdNum = Number(mItem.roundOrder || 0);
      const rdLabel = rdNum > 0
        ? (stageF === 'KO' ? (mItem.round || ('รอบที่ ' + rdNum)) : ('นัดที่ ' + rdNum))
        : (mItem.round || 'รอบแข่งขัน');
      const curBlockKey = String(mItem.category || '') + '|' + rdLabel;
      let blockHeaderHtml = '';
      if (curBlockKey !== lastBlockKey) {
        lastBlockKey = curBlockKey;
        blockHeaderHtml =
          '<div class="sm-cat-block-divider">' +
            '<span>🏷️ ประเภท ' + esc(mItem.category || '-') + ' • ' + esc(rdLabel) + '</span>' +
            '<span class="sm-cbd-sub">เริ่มคิวที่ ' + item.no + '</span>' +
          '</div>';
      }
      const m = item.m;
      const isFinished = m.status === 'Finished';
      const isLive = m.status === 'Live';
      const isDeferred = item.isDeferredMatch || item.isPausedMatch;
      const isCalled = m.status === 'Scheduled' && item.hasCourt && !isDeferred;
      const isWaitingPlayer = m.status === 'Scheduled' && !item.hasCourt && !isDeferred && item.hasBusyPlayer;
      const isCertified = String(m.certified || '').toLowerCase() === 'yes' || String(m.locked || '').toUpperCase() === 'TRUE';
      const hasConf = !!confMap[m.matchId];
      const courtVal = smHasCourt_(m.assignedCourt) ? m.assignedCourt : (smHasCourt_(m.court) ? m.court : '');

      // แถบสถานะเต็มกรอบด้านบน (Full-Width Banner)
      let statusBannerHtml = '';
      let cardStateCls = 'is-queue-card';

      if (isFinished) {
        cardStateCls = 'is-finished-card';
        statusBannerHtml = '<div class="mc-status-banner st-finished-gray">✅ ' + (isCertified ? 'รับรองผลแล้ว' : 'จบการแข่งขันแล้ว') + '</div>';
      } else if (isDeferred) {
        cardStateCls = 'is-deferred-card';
        statusBannerHtml = '<div class="mc-status-banner st-deferred-red">🔴 ' + (item.isDeferredMatch ? 'ตกค้าง / เลื่อนแข่ง' : 'พักแมตช์ / ตกค้าง') + '</div>';
      } else if (isLive) {
        cardStateCls = 'is-live-card is-live';
        statusBannerHtml = '<div class="mc-status-banner st-live-green"><span class="mc-live-dot"></span>กำลังแข่งขัน' + (courtVal ? (' • ' + esc(courtVal)) : '') + '</div>';
      } else if (isCalled) {
        cardStateCls = 'is-called-card';
        statusBannerHtml = '<div class="mc-status-banner st-called-yellow">📢 เรียกลงสนาม • ' + esc(courtVal || 'สนาม') + '</div>';
      } else if (isWaitingPlayer) {
        cardStateCls = 'is-queue-card';
        statusBannerHtml = '<div class="mc-status-banner st-waiting-amber">⏳ รอนักกีฬา (ติดแข่งสนามอื่น)</div>';
      } else {
        cardStateCls = 'is-queue-card';
        statusBannerHtml = '<div class="mc-status-banner st-queue-blue">🔵 รอคิวแข่งขัน</div>';
      }

      const assignedId = String(m.assignedUmpireId || '').trim();
      const needsUmpireAlert = (isLive || isCalled) && !assignedId;
      const ruleText = smFormatRulePill_(m);
      const parsedSc = parseSideScores(m.scoreSummary);

      const buildScoreBoxes = function(side) {
        if (!parsedSc.a.length) {
          if (parsedSc.raw && parsedSc.raw.indexOf('BYE') !== -1) {
            return '<div class="mc-side-scores"><span class="mc-score-box" style="font-size:0.72rem;">BYE</span></div>';
          }
          return '<div class="mc-side-scores"><span class="mc-score-box">0</span></div>';
        }
        const myArr = side === 'A' ? parsedSc.a : parsedSc.b;
        const oppArr = side === 'A' ? parsedSc.b : parsedSc.a;
        return '<div class="mc-side-scores">' + myArr.map(function(val, sIdx) {
          const isLead = val > (oppArr[sIdx] || 0);
          return '<span class="mc-score-box' + (isLead ? ' is-lead' : '') + '">' + val + '</span>';
        }).join('') + '</div>';
      };

      let assignHtml = '';
      if (canManage && !isFinished) {
        const cStatesMap = (SM_STATE.courtStates && SM_STATE.courtStates.courts && Object.keys(SM_STATE.courtStates.courts).length)
          ? SM_STATE.courtStates.courts
          : smComputeFallbackCourtStates_(all, courtList).courts;

        const uOpts = ['<option value="">-- เลือกกรรมการ --</option>'].concat(
          (typeof UMPIRES_CACHE !== 'undefined' ? UMPIRES_CACHE : []).map(function(u) {
            const uid = String(u.umpireId || '').trim();
            let uStatus = '🟢 ว่าง';
            const busyM = all.find(function(other) {
              if (!other || String(other.matchId) === String(m.matchId)) return false;
              if (other.status === 'Finished' || smIsDeferredMatch_(other)) return false;
              if (other.holdReason && String(other.holdReason).trim()) return false;
              return String(other.assignedUmpireId || '').trim() === uid;
            });
            if (busyM) {
              const bc = smHasCourt_(busyM.assignedCourt) ? busyM.assignedCourt : (smHasCourt_(busyM.court) ? busyM.court : '');
              if (busyM.status === 'Live') uStatus = '🔴 แข่งอยู่' + (bc ? ' ' + bc : '');
              else if (bc) uStatus = '🟡 รอเรียก ' + bc;
              else uStatus = '🔵 ติดคิวรอ';
            }
            return '<option value="' + esc(uid) + '"' + (uid === assignedId ? ' selected' : '') + '>' + esc(u.fullName) + ' (' + uStatus + ')</option>';
          })
        ).join('');

        const cOpts = ['<option value="">คิวรอ (ว่าง)</option>'].concat(
          courtList.map(function(cn) {
            const cs = cStatesMap[cn] || { state: 'IDLE' };
            const st = String(cs.state || 'IDLE').toUpperCase();
            let cStatus = '🟢 ว่าง';
            if (cn === courtVal) cStatus = 'ปัจจุบัน';
            else if (st === 'LIVE') cStatus = '🔴 แข่งอยู่';
            else if (st === 'CALLED') cStatus = '🟡 รอเรียก';
            else if (st === 'PAUSED') cStatus = '⏸ พักสนาม';
            else if (st === 'CLOSED') cStatus = '⛔ ปิดสนาม';
            return '<option value="' + esc(cn) + '"' + (cn === courtVal ? ' selected' : '') + '>' + esc(cn) + ' (' + cStatus + ')</option>';
          })
        ).join('');
        const alertBoxStyle = needsUmpireAlert
          ? ' style="background:#fffbeb; border:1.5px solid #f59e0b;"'
          : '';
        const umpireLabelHtml = needsUmpireAlert
          ? '<b style="color:#b45309;">⚠️ ยังไม่มอบหมาย</b>'
          : '<b>' + esc(m.assignedUmpireName || assignedId || 'ยังไม่มอบหมาย') + '</b>';

        assignHtml =
          '<div class="mc-assign-box"' + alertBoxStyle + ' onclick="event.stopPropagation()">' +
            '<div style="display:flex; justify-content:space-between; font-size:0.72rem; color:#475569;">' +
              '<span>กรรมการ: ' + umpireLabelHtml + '</span>' +
              '<span><b>' + esc(courtVal || 'คิวรอ') + '</b></span>' +
            '</div>' +
            '<div class="mc-assign-row">' +
              '<select id="sched_ump_' + esc(m.matchId) + '" class="mc-assign-select">' + uOpts + '</select>' +
              '<select id="sched_court_' + esc(m.matchId) + '" class="mc-assign-court">' + cOpts + '</select>' +
              '<button type="button" class="mc-assign-btn" onclick="smGuardedSaveScheduleCardAssign(\'' + smJsStr_(m.matchId) + '\')">บันทึก</button>' +
            '</div>' +
          '</div>';
      }

      const formatPlayerLine = function(prefix, playerName) {
        let html = prefix + esc(playerName);
        if (!isFinished && !isPlaceholderName(playerName)) {
          const busy = getPlayerBusyInfo(playerName, m.matchId);
          if (busy) {
            if (busy.isLive) {
              html += ' <span style="display:inline-block; margin-left:4px; padding:1px 6px; border-radius:999px; font-size:0.66rem; font-weight:700; background:#fff7ed; color:#c2410c; border:1px solid #fdba74; white-space:nowrap;">⏳ ติดแข่ง ' + esc(busy.court) + '</span>';
            } else {
              html += ' <span style="display:inline-block; margin-left:4px; padding:1px 6px; border-radius:999px; font-size:0.66rem; font-weight:700; background:#fefce8; color:#a16207; border:1px solid #fde047; white-space:nowrap;">⏳ รอเรียก ' + esc(busy.court) + '</span>';
            }
          }
        }
        return html;
      };

      const renderTeamRow = function(name, det, badgeStyle, side) {
        const clean = stripSeedBadge_(name || '-');
        const isD = isDoubleCategory(m.category);
        const isPlaceholder = !clean || clean === 'BYE' || clean.indexOf('รอผู้ชนะ') !== -1 || clean.indexOf('ผู้แพ้') !== -1;
        const players = [];
        if (det && det.p1) players.push(det.p1);
        if (isD && det && det.p2) players.push(det.p2);
        if (!players.length && !isPlaceholder) {
          clean.split('/').forEach(function(part) { const p = part.trim(); if (p) players.push(p); });
        }
        if (isD && players.length === 1 && !isPlaceholder) players.push('รอคู่');
        const teamTitle = (det && det.club && det.club !== 'อิสระ') ? det.club : (isPlaceholder ? clean : 'อิสระ');
        const av = isPlaceholder ? '' : ('<span class="tm-av"><img src="' + esc(det.av1) + '" alt="">' + (isD && det.av2 ? '<img src="' + esc(det.av2) + '" alt="">' : '') + '</span>');
        const rosterText = isPlaceholder
          ? esc(clean)
          : (players.length > 1
              ? (formatPlayerLine('1. ', players[0]) + '<br>' + formatPlayerLine('2. ', players[1]))
              : formatPlayerLine('', players[0] || clean));
        return '<div class="mc-team-score-row">' +
          '<div class="tm-row">' + av + '<div class="tm-text"><span class="tm-club">' + esc(teamTitle) + '</span><span class="tm-names" style="' + (badgeStyle || '') + '">' + rosterText + '</span></div></div>' +
          buildScoreBoxes(side) +
        '</div>';
      };

      const queueArrows = (canManage && m.status === 'Scheduled' && !item.isDeferredMatch)
        ? '<button type="button" class="sm-mini-btn" title="เลื่อนคิวขึ้น" onclick="smMoveQueueDelta(\'' + smJsStr_(m.matchId) + '\', -1)">↑</button>' +
          '<button type="button" class="sm-mini-btn" title="เลื่อนคิวลง" onclick="smMoveQueueDelta(\'' + smJsStr_(m.matchId) + '\', 1)">↓</button>'
        : '';

      const deferBtn = (isAdmin && !isFinished)
        ? (isDeferred
            ? '<button type="button" class="btn btn-sm mc-undefer-btn" onclick="smToggleDeferredMatch(\'' + smJsStr_(m.matchId) + '\', false)">↩ ปลดตกค้าง</button>'
            : '<button type="button" class="btn btn-sm mc-defer-btn" onclick="smToggleDeferredMatch(\'' + smJsStr_(m.matchId) + '\', true)">⏸ ตกค้าง/เลื่อน</button>')
        : '';

      const footActions = isFinished
        ? (
            '<button type="button" class="btn btn-outline btn-sm" onclick="openMatchInUmpire(\'' + smJsStr_(m.matchId) + '\')">ดูสกอร์</button>' +
            (canManage && (!isCertified || isAdmin) ? '<button type="button" class="btn btn-outline btn-sm" onclick="openMatchModal(\'' + smJsStr_(m.matchId) + '\')">แก้ไข</button>' : '') +
            (canManage && !isCertified ? '<button type="button" class="btn btn-danger btn-sm" onclick="deleteMatch(\'' + smJsStr_(m.matchId) + '\')">ลบ</button>' : '')
          )
        : (
            queueArrows +
            deferBtn +
            '<button type="button" class="btn btn-primary btn-sm" onclick="openMatchInUmpire(\'' + smJsStr_(m.matchId) + '\')">เปิดสนาม</button>' +
            (canManage ? '<button type="button" class="btn btn-outline btn-sm" onclick="smOpenMatchControlModal(\'' + smJsStr_(m.matchId) + '\')">จัดการ/ย้าย</button>' : '') +
            (canManage ? '<button type="button" class="btn btn-outline btn-sm" onclick="openMatchModal(\'' + smJsStr_(m.matchId) + '\')">แก้ไข</button>' : '') +
            (canManage ? '<button type="button" class="btn btn-danger btn-sm" onclick="deleteMatch(\'' + smJsStr_(m.matchId) + '\')">ลบ</button>' : '')
          );

      return blockHeaderHtml + '<div class="match-card-tl ' + cardStateCls + (hasConf ? ' has-conflict' : '') + '" style="cursor:pointer;" onclick="if(!event.target.closest(\'button,select,input\')) openMatchPosterModal(\'' + smJsStr_(m.matchId) + '\')">' +
        statusBannerHtml +
        '<div class="mc-card-inner">' +
          '<div class="mc-head">' +
            '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
              '<span class="mc-num-badge">คิว ' + item.no + '</span>' +
              '<span class="mc-cat-badge">' + esc(m.category) + '</span>' +
              (item.gl ? '<span class="sm-grp-badge">' + esc(item.gl) + '</span>' : '') +
              '<span style="font-size:0.72rem; color:#475569; font-weight:700;">' + esc(courtVal || 'คิวรอ') + (m.time ? (' • ' + esc(m.time)) : '') + '</span>' +
            '</div>' +
            (ruleText ? '<span class="sm-rule-pill">' + esc(ruleText) + '</span>' : '') +
          '</div>' +
          (isDeferred && m.holdReason ? '<div style="font-size:0.73rem; color:#b91c1c; font-weight:700;">⚠️ ' + esc(m.holdReason) + '</div>' : '') +
          assignHtml +
          renderTeamRow(m.teamA, item.tA, 'color:#1e3a8a;', 'A') +
          '<div class="mc-divider"></div>' +
          renderTeamRow(m.teamB, item.tB, 'color:#92400e;', 'B') +
          '<div class="mc-foot-actions-only">' + footActions + '</div>' +
        '</div>' +
      '</div>';
    }).join('');

    return '<div class="tl-time-group"><div class="tl-time-col"><div class="tl-time-big">📅 ' + esc(k) + '</div><div class="tl-time-sub">' + groups[k].length + ' คู่</div></div><div class="tl-cards-grid">' + cards + '</div></div>';
  }).join('');
}
function smFormatEffectiveRuleBadge_(m) {
  let rule = null;
  try {
    if (m && m.matchRuleJson) {
      rule = typeof m.matchRuleJson === 'string' ? JSON.parse(m.matchRuleJson) : m.matchRuleJson;
    }
  } catch (e) { rule = null; }

  const cfg = (typeof SM_STATE !== 'undefined' && SM_STATE.config) ? SM_STATE.config : null;
  const isKo = (typeof smIsKnockoutMatch_ === 'function') ? smIsKnockoutMatch_(m) : false;
  const cfgRule = cfg ? (isKo ? cfg.knockoutRule : cfg.groupRule) : null;
  const eff = Object.assign(
    { gamesCount: isKo ? 3 : 1, winPoints: isKo ? 21 : 30, deuce: isKo },
    cfgRule || {},
    rule || {}
  );

  const g = Number(eff.gamesCount) || 1;
  const pts = Number(eff.winPoints) || 21;
  const deuceTxt = (eff.deuce === true || eff.deuce === 'true') ? 'มีดิวซ์' : 'ไม่มีดิวซ์';
  return g + 'x' + pts + ' ' + deuceTxt;
}

function smOpenDeferredMatchWithConfirm(matchId, holdReason) {
  const reasonTxt = String(holdReason || 'ตกค้าง / เลื่อนแข่ง').trim();
  const ok = confirm(
    'แมตช์นี้ติดสถานะ "' + reasonTxt + '"\nต้องการปลดตกค้างและเปิดสนามทันทีเลยไหมครับ?'
  );
  if (!ok) return;

  const token = (typeof getSessionToken === 'function') ? getSessionToken() : '';
  if (typeof smUndeferAndOpenMatch === 'function' && typeof google !== 'undefined' && google.script && google.script.run) {
    google.script.run
      .withSuccessHandler(function(res) {
        if (!res || !res.ok) {
          alert((res && res.message) || 'ไม่สามารถปลดตกค้างและเปิดสนามได้');
          return;
        }
        if (res.data && typeof applySystemData === 'function') applySystemData(res.data);
        if (typeof openMatchInUmpire === 'function') openMatchInUmpire(matchId);
      })
      .withFailureHandler(function(err) {
        alert('เกิดข้อผิดพลาด: ' + (err && err.message ? err.message : err));
      })
      .smUndeferAndOpenMatch(matchId, 'ปลดตกค้างผ่านปุ่มเปิดสนาม', token);
    return;
  }

  if (typeof smToggleDeferredMatch === 'function') {
    smToggleDeferredMatch(matchId, false);
  }
}
/* ---------- Queue Reorder ---------- */

function smMoveQueueDelta(matchId, delta) {
  const targetId = String(matchId || '');
  const allMatches = DB.matches || [];
  const target = allMatches.find(function(m) { return String(m.matchId) === targetId; });
  if (!target) return;

  if (target.status !== 'Scheduled') {
    showToast('เลื่อนคิวได้เฉพาะแมตช์ที่ยังไม่เริ่มแข่งขันเท่านั้น', 'warning');
    return;
  }
  if (smIsDeferredMatch_(target)) {
    showToast('แมตช์ตกค้างถูกตรึงไว้ที่ตำแหน่งเดิม กรุณากด "ปลดตกค้าง" หากต้องการย้ายคิว', 'warning');
    return;
  }

  const targetDay = smExtractDayNo_(target);
  const sameDayAll = allMatches
    .filter(function(m) { return smExtractDayNo_(m) === targetDay; })
    .sort(function(a, b) {
      const qa = parseInt(a.queueOrder, 10) || 999999;
      const qb = parseInt(b.queueOrder, 10) || 999999;
      if (qa !== qb) return qa - qb;
      return String(a.matchId || '').localeCompare(String(b.matchId || ''), undefined, { numeric: true });
    });

  const curIdx = sameDayAll.findIndex(function(m) { return String(m.matchId) === targetId; });
  if (curIdx === -1) return;

  // หาแมตช์ Scheduled ที่ไม่ตกค้างตัวถัดไปในทิศทาง delta เพื่อสลับที่ (ข้ามแมตช์จบแล้ว/กำลังแข่ง/ตกค้าง)
  let swapIdx = curIdx + delta;
  while (swapIdx >= 0 && swapIdx < sameDayAll.length) {
    const cand = sameDayAll[swapIdx];
    if (cand && cand.status === 'Scheduled' && !smIsDeferredMatch_(cand)) break;
    swapIdx += delta;
  }
  if (swapIdx < 0 || swapIdx >= sameDayAll.length) {
    showToast('ไม่สามารถเลื่อนคิวไปทิศทางนี้ได้อีก', 'info');
    return;
  }

  const tmp = sameDayAll[curIdx];
  sameDayAll[curIdx] = sameDayAll[swapIdx];
  sameDayAll[swapIdx] = tmp;

  const updates = sameDayAll.map(function(m, idx) {
    return { matchId: m.matchId, queueOrder: idx + 1 };
  });

  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      smApplyScheduleServerRes_(res, 'อัปเดตลำดับคิวเรียบร้อย (คิว ' + (swapIdx + 1) + ')');
    })
    .withFailureHandler(function(err) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      showToast('อัปเดตลำดับคิวไม่สำเร็จ: ' + (err && err.message ? err.message : err), 'error');
    })
    .smApplyQueueOrder(updates, getToken_());
}

/* ---------- Modal: Config (Multi-day, Breaks, Rules, Category/Group Order) ---------- */

function smOpenConfigModal() {
  const start = function() {
    SM_STATE.draftConfig = JSON.parse(JSON.stringify(SM_STATE.config));
    smBuildGroupOrderDraft_(SM_STATE.draftConfig);
    smRenderConfigModalBody_();
    smOpenModal_('smConfigModal');
  };
  if (SM_STATE.config) { start(); return; }
  google.script.run
    .withSuccessHandler(function(res) {
      if (res && res.ok) {
        SM_STATE.config = res.config;
        SM_STATE.courtNames = res.courtNames || [];
        SM_STATE.courtStates = res.courtStates || { courts: {} };
        start();
      }
    })
    .getScheduleControlData(getToken_());
}

function smBuildGroupOrderDraft_(cfg) {
  const cats = (DB.categories || []).map(function(c) { return String(c.code || '').toUpperCase(); }).filter(Boolean);
  if (!Array.isArray(cfg.categoryOrder)) cfg.categoryOrder = [];
  cats.forEach(function(c) { if (cfg.categoryOrder.indexOf(c) === -1) cfg.categoryOrder.push(c); });
  cfg.categoryOrder = cfg.categoryOrder.filter(function(c) { return cats.indexOf(c) !== -1; });

  const allGrpKeys = [];
  cfg.categoryOrder.forEach(function(catCode) {
    const lk = (typeof gdParseLockJson_ === 'function') ? gdParseLockJson_(catCode) : null;
    if (lk && lk.locked === true && lk.groups) {
      Object.keys(lk.groups).sort().forEach(function(gk) { allGrpKeys.push(catCode + '|' + gk); });
    }
  });
  if (!Array.isArray(cfg.groupOrder)) cfg.groupOrder = [];
  const nextGo = cfg.groupOrder.filter(function(k) { return allGrpKeys.indexOf(k) !== -1; });
  allGrpKeys.forEach(function(k) { if (nextGo.indexOf(k) === -1) nextGo.push(k); });
  cfg.groupOrder = nextGo;
}

function smCfgMoveItem_(field, idx, delta) {
  const arr = SM_STATE.draftConfig && SM_STATE.draftConfig[field];
  if (!Array.isArray(arr)) return;
  const j = idx + delta;
  if (j < 0 || j >= arr.length) return;
  const t = arr[idx]; arr[idx] = arr[j]; arr[j] = t;
  if (field === 'categoryOrder') {
    const newGo = [];
    arr.forEach(function(catCode) {
      SM_STATE.draftConfig.groupOrder.forEach(function(gk) {
        if (gk.indexOf(catCode + '|') === 0) newGo.push(gk);
      });
    });
    SM_STATE.draftConfig.groupOrder = newGo;
  }
  smRenderConfigModalBody_();
}

function smCfgAddDay_() {
  const days = SM_STATE.draftConfig.days;
  const nextNo = days.length ? (Math.max.apply(null, days.map(function(d) { return Number(d.dayNo) || 0; })) + 1) : 1;
  days.push({ dayNo: nextNo, date: '', label: 'วันที่ ' + nextNo, startTime: '09:00', stage: 'KNOCKOUT' });
  smRenderConfigModalBody_();
}

function smCfgRemoveDay_(idx) {
  if (SM_STATE.draftConfig.days.length <= 1) return;
  SM_STATE.draftConfig.days.splice(idx, 1);
  smRenderConfigModalBody_();
}

function smCfgAddPause_() {
  SM_STATE.draftConfig.pauseWindows.push({ start: '15:00', end: '15:15', label: 'พักเบรกช่วงบ่าย' });
  smRenderConfigModalBody_();
}

function smCfgRemovePause_(idx) {
  SM_STATE.draftConfig.pauseWindows.splice(idx, 1);
  smRenderConfigModalBody_();
}

function ensureSmConfigModernStyles_() {
  if (document.getElementById('smCfgModernCssV3')) return;
  ['smCfgModernCss', 'smCfgModernCssV2'].forEach(function(id) {
    const old = document.getElementById(id);
    if (old) old.remove();
  });
  const st = document.createElement('style');
  st.id = 'smCfgModernCssV3';
  st.textContent =
    '#smConfigModalBody{display:flex;flex-direction:column;gap:14px;}' +
    '#smConfigModalBody .sm-cfg-sec{background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:14px 16px;margin:0 !important;}' +
    '#smConfigModalBody .sm-cfg-sec h4{margin:0 0 10px 0;font-size:0.92rem;font-weight:800;color:#0f172a;display:flex;align-items:center;gap:6px;}' +
    '#smConfigModalBody .sm-cfg-grid-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;}' +
    '#smConfigModalBody .sm-cfg-rule-grid{display:grid;grid-template-columns:1.35fr 0.85fr 1.35fr 0.85fr 0.85fr;gap:10px;align-items:end;}' +
    '#smConfigModalBody .sm-cfg-line{display:grid;grid-template-columns:64px 140px 110px 1fr 115px auto;gap:8px;align-items:center;margin-bottom:8px;}' +
    '#smConfigModalBody .sm-cfg-line-sm{display:grid;grid-template-columns:120px 120px 1fr auto;gap:8px;align-items:center;margin-bottom:8px;}' +
    '#smConfigModalBody .sm-seq-list{display:flex;flex-direction:column;gap:6px;max-height:240px;overflow-y:auto;padding-right:2px;}' +
    '#smConfigModalBody .sm-seq-row{display:grid;grid-template-columns:32px 120px 1fr auto;gap:8px;align-items:center;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:6px 10px;}' +
    '#smConfigModalBody .sm-seq-num{font-size:0.8rem;font-weight:800;color:#64748b;text-align:center;}' +
    '#smConfigModalBody .field-label{display:block;font-size:0.75rem;font-weight:700;color:#475569;margin-bottom:4px;white-space:nowrap;}' +
    '#smConfigModalBody .form-control{width:100%;min-width:0;box-sizing:border-box;border-radius:10px;border:1px solid #cbd5e1;background:#ffffff;font-size:0.82rem;padding:6px 10px;}' +
    '#smConfigModalBody .sm-cfg-foot{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;padding-top:10px;border-top:1px solid #e2e8f0;}' +
    '@media (max-width:760px){' +
      '#smConfigModalBody .sm-cfg-grid-3,#smConfigModalBody .sm-cfg-rule-grid{grid-template-columns:repeat(2,minmax(0,1fr));}' +
      '#smConfigModalBody .sm-cfg-line,#smConfigModalBody .sm-cfg-line-sm{grid-template-columns:1fr 1fr;}' +
      '#smConfigModalBody .sm-seq-row{grid-template-columns:26px 88px 1fr auto;}' +
    '}';
  document.head.appendChild(st);
}

function smCfgGetCatCodes_(cfg) {
  const fromOrder = Array.isArray(cfg && cfg.categoryOrder) ? cfg.categoryOrder : [];
  const fromDb = (typeof getCategoryList === 'function' ? getCategoryList() : (DB.categories || [])).map(function(c) { return c.code; });
  const out = [];
  fromOrder.concat(fromDb).forEach(function(code) {
    const c = String(code || '').trim();
    if (c && out.indexOf(c) === -1) out.push(c);
  });
  return out;
}

function smCfgInitSeq_(cfg) {
  const cats = smCfgGetCatCodes_(cfg);
  if (!Array.isArray(cfg.groupSequence)) {
    cfg.groupSequence = cats.map(function(c) { return { cat: c, round: 'ALL' }; });
  }
  if (!Array.isArray(cfg.koSequence)) {
    cfg.koSequence = [];
    ['R32', 'R16', 'QF', 'SF', 'FINAL'].forEach(function(rd) {
      cats.forEach(function(c) { cfg.koSequence.push({ cat: c, round: rd }); });
    });
  }
}

function smCfgAddSeq_(key) {
  const cfg = SM_STATE.draftConfig;
  if (!cfg) return;
  smCfgInitSeq_(cfg);
  const cats = smCfgGetCatCodes_(cfg);
  const defaultCat = cats[0] || '';
  cfg[key].push({ cat: defaultCat, round: key === 'koSequence' ? 'R32' : 'R1' });
  smRenderConfigModalBody_();
}

function smCfgRemoveSeq_(key, idx) {
  const cfg = SM_STATE.draftConfig;
  if (!cfg || !Array.isArray(cfg[key])) return;
  cfg[key].splice(idx, 1);
  smRenderConfigModalBody_();
}

function smCfgMoveSeq_(key, idx, delta) {
  const cfg = SM_STATE.draftConfig;
  if (!cfg || !Array.isArray(cfg[key])) return;
  const arr = cfg[key];
  const target = idx + delta;
  if (target < 0 || target >= arr.length) return;
  const tmp = arr[idx];
  arr[idx] = arr[target];
  arr[target] = tmp;
  smRenderConfigModalBody_();
}

function smCfgAutoSeq_(key) {
  const cfg = SM_STATE.draftConfig;
  if (!cfg) return;
  const cats = smCfgGetCatCodes_(cfg);
  if (key === 'groupSequence') {
    cfg.groupSequence = cats.map(function(c) { return { cat: c, round: 'ALL' }; });
  } else {
    cfg.koSequence = [];
    ['R32', 'R16', 'QF', 'SF', 'FINAL'].forEach(function(rd) {
      cats.forEach(function(c) { cfg.koSequence.push({ cat: c, round: rd }); });
    });
  }
  smRenderConfigModalBody_();
}

function smRenderConfigModalBody_() {
  ensureSmConfigModernStyles_();
  const cfg = SM_STATE.draftConfig;
  const body = document.getElementById('smConfigModalBody');
  if (!cfg || !body) return;

  // ปิดพักกลางวันอัตโนมัติ (แบดมินตันส่วนใหญ่แข่งต่อเนื่อง)
  if (!cfg.lunchBreak) cfg.lunchBreak = { enabled: false, start: '12:00', end: '13:00' };
  cfg.lunchBreak.enabled = false;
  smCfgInitSeq_(cfg);

  const cats = smCfgGetCatCodes_(cfg);

  const dayRows = cfg.days.map(function(d, i) {
    return '<div class="sm-cfg-line">' +
      '<input type="number" class="form-control" min="1" value="' + esc(d.dayNo) + '" onchange="SM_STATE.draftConfig.days[' + i + '].dayNo=Number(this.value)||1">' +
      '<input type="date" class="form-control" value="' + esc(d.date || '') + '" onchange="SM_STATE.draftConfig.days[' + i + '].date=this.value">' +
      '<input type="time" class="form-control" value="' + esc(d.startTime || '09:00') + '" onchange="SM_STATE.draftConfig.days[' + i + '].startTime=this.value">' +
      '<input type="text" class="form-control" value="' + esc(d.label || '') + '" placeholder="ชื่อวัน" onchange="SM_STATE.draftConfig.days[' + i + '].label=this.value">' +
      '<select class="form-control" onchange="SM_STATE.draftConfig.days[' + i + '].stage=this.value">' +
        '<option value="GROUP"' + (d.stage === 'GROUP' ? ' selected' : '') + '>รอบกลุ่ม</option>' +
        '<option value="KNOCKOUT"' + (d.stage === 'KNOCKOUT' ? ' selected' : '') + '>น็อกเอาต์</option>' +
        '<option value="MIXED"' + (d.stage === 'MIXED' ? ' selected' : '') + '>ผสม</option>' +
      '</select>' +
      (cfg.days.length > 1 ? '<button type="button" class="btn btn-danger btn-sm" onclick="smCfgRemoveDay_(' + i + ')">ลบ</button>' : '<span></span>') +
    '</div>';
  }).join('');

  const pauseRows = cfg.pauseWindows.map(function(w, i) {
    return '<div class="sm-cfg-line-sm">' +
      '<input type="time" class="form-control" value="' + esc(w.start || '') + '" onchange="SM_STATE.draftConfig.pauseWindows[' + i + '].start=this.value">' +
      '<input type="time" class="form-control" value="' + esc(w.end || '') + '" onchange="SM_STATE.draftConfig.pauseWindows[' + i + '].end=this.value">' +
      '<input type="text" class="form-control" value="' + esc(w.label || '') + '" placeholder="เหตุผลช่วงหยุด (เช่น พิธีเปิด)" onchange="SM_STATE.draftConfig.pauseWindows[' + i + '].label=this.value">' +
      '<button type="button" class="btn btn-danger btn-sm" onclick="smCfgRemovePause_(' + i + ')">ลบ</button>' +
    '</div>';
  }).join('');

  const renderRuleBox = function(title, key) {
    const r = cfg[key];
    const gCnt = Number(r.gamesCount) || 1;
    return '<div class="sm-cfg-sec">' +
      '<h4>' + title + '</h4>' +
      '<div class="sm-cfg-rule-grid">' +
        '<div><label class="field-label">รูปแบบการแข่ง</label>' +
          '<select class="form-control" onchange="SM_STATE.draftConfig.' + key + '.gamesCount=Number(this.value)||1">' +
            '<option value="1"' + (gCnt === 1 ? ' selected' : '') + '>1 เกม (เกมเดียวจบ)</option>' +
            '<option value="3"' + (gCnt === 3 ? ' selected' : '') + '>3 เกม (ชนะ 2 ใน 3)</option>' +
            (gCnt !== 1 && gCnt !== 3 ? '<option value="' + gCnt + '" selected>' + gCnt + ' เกม</option>' : '') +
          '</select>' +
        '</div>' +
        '<div><label class="field-label">แต้มชนะ</label><input type="number" min="1" max="60" class="form-control" value="' + r.winPoints + '" onchange="SM_STATE.draftConfig.' + key + '.winPoints=Number(this.value)||21"></div>' +
        '<div><label class="field-label">กติกาการดิวซ์</label>' +
          '<select class="form-control" onchange="SM_STATE.draftConfig.' + key + '.deuce=(this.value===\'true\')">' +
            '<option value="true"' + (r.deuce ? ' selected' : '') + '>มีดิวซ์ (ห่าง 2 แต้ม)</option>' +
            '<option value="false"' + (!r.deuce ? ' selected' : '') + '>ไม่มีดิวซ์ (แต้มเดียวจบ)</option>' +
          '</select>' +
        '</div>' +
        '<div><label class="field-label">แต้มสูงสุด</label><input type="number" min="1" max="99" class="form-control" value="' + r.maxPoints + '" onchange="SM_STATE.draftConfig.' + key + '.maxPoints=Number(this.value)||30"></div>' +
        '<div><label class="field-label">เปลี่ยนแดน</label><input type="number" min="0" max="60" class="form-control" value="' + r.switchPoint + '" onchange="SM_STATE.draftConfig.' + key + '.switchPoint=Number(this.value)||0"></div>' +
      '</div>' +
    '</div>';
  };

  const buildSeqRows = function(key, roundOpts) {
    const arr = cfg[key] || [];
    if (!arr.length) {
      return '<div style="font-size:0.78rem; color:#64748b; padding:10px; text-align:center;">ยังไม่มีรายการ — กดปุ่ม "+ เพิ่มคิว" หรือ "สร้างมาตรฐาน" ด้านบน</div>';
    }
    return arr.map(function(item, i) {
      const cOpts = cats.map(function(c) {
        return '<option value="' + esc(c) + '"' + (c === item.cat ? ' selected' : '') + '>' + esc(c) + '</option>';
      }).join('');
      const rOpts = roundOpts.map(function(ro) {
        return '<option value="' + esc(ro.v) + '"' + (ro.v === item.round ? ' selected' : '') + '>' + esc(ro.l) + '</option>';
      }).join('');
      return '<div class="sm-seq-row">' +
        '<span class="sm-seq-num">' + (i + 1) + '.</span>' +
        '<select class="form-control" onchange="SM_STATE.draftConfig.' + key + '[' + i + '].cat=this.value">' + cOpts + '</select>' +
        '<select class="form-control" onchange="SM_STATE.draftConfig.' + key + '[' + i + '].round=this.value">' + rOpts + '</select>' +
        '<div style="display:flex; gap:3px;">' +
          '<button type="button" class="sm-mini-btn" title="เลื่อนขึ้น" onclick="smCfgMoveSeq_(\'' + key + '\', ' + i + ', -1)">↑</button>' +
          '<button type="button" class="sm-mini-btn" title="เลื่อนลง" onclick="smCfgMoveSeq_(\'' + key + '\', ' + i + ', 1)">↓</button>' +
          '<button type="button" class="sm-mini-btn" style="color:#dc2626;" title="ลบ" onclick="smCfgRemoveSeq_(\'' + key + '\', ' + i + ')">✕</button>' +
        '</div>' +
      '</div>';
    }).join('');
  };

  const groupRoundOpts = [
    { v: 'ALL', l: 'แข่งต่อเนื่องจนจบรอบกลุ่ม' },
    { v: 'R1', l: 'รอบที่ 1 (นัดแรก)' },
    { v: 'R2', l: 'รอบที่ 2 (นัดสอง)' },
    { v: 'R3', l: 'รอบที่ 3 (นัดสาม)' },
    { v: 'R4', l: 'รอบที่ 4' },
    { v: 'R5', l: 'รอบที่ 5' }
  ];
  const koRoundOpts = [
    { v: 'R32', l: 'รอบ 32 ทีม' },
    { v: 'R16', l: 'รอบ 16 ทีม' },
    { v: 'QF', l: 'รอบ 8 ทีม (ก่อนรองฯ)' },
    { v: 'SF', l: 'รอบ 4 ทีม (รองชนะเลิศ)' },
    { v: '3RD', l: 'ชิงอันดับ 3' },
    { v: 'FINAL', l: 'รอบชิงชนะเลิศ' }
  ];

  body.innerHTML =
    '<div class="sm-cfg-sec">' +
      '<h4>🏟️ สนามและเวลาเฉลี่ย</h4>' +
      '<div class="sm-cfg-grid-3">' +
       '<div><label class="field-label">จำนวนคอร์ทใช้งาน (จากหน้าตั้งค่า)</label>' +
          '<div style="display:flex; gap:6px; align-items:center;">' +
            '<input type="text" class="form-control" value="' + smGetCourtNamesClient_().length + ' สนาม" disabled style="background:#e2e8f0; color:#334155; font-weight:800; cursor:not-allowed;">' +
            '<button type="button" class="btn btn-outline btn-sm" style="white-space:nowrap;" onclick="closeModal(\'smConfigModal\'); navigateTo(\'settingsPage\');">แก้ที่ตั้งค่า</button>' +
          '</div>' +
        '</div>' +
        '<div><label class="field-label">เฉลี่ย/แมตช์ (นาที)</label><input type="number" min="10" max="120" class="form-control" value="' + cfg.avgMatchMinutes + '" onchange="SM_STATE.draftConfig.avgMatchMinutes=Number(this.value)||30"></div>' +
        '<div><label class="field-label">พักระหว่างแมตช์ (นาที)</label><input type="number" min="0" max="180" class="form-control" value="' + cfg.restMinutes + '" onchange="SM_STATE.draftConfig.restMinutes=Number(this.value)||0"></div>' +
      '</div>' +
      '<div style="margin-top:10px;padding-top:10px;border-top:1px dashed #e2e8f0;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">' +
          '<span class="field-label" style="margin:0;">ช่วงเวลาหยุดแข่งขันเพิ่มเติม (ถ้ามี)</span>' +
          '<button type="button" class="btn btn-outline btn-sm" onclick="smCfgAddPause_()">+ เพิ่มช่วงหยุด</button>' +
        '</div>' +
        pauseRows +
      '</div>' +
    '</div>' +
    '<div class="sm-cfg-sec">' +
      '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">' +
        '<h4 style="margin:0;">📆 วันแข่งขันแยกตามรอบ (เพิ่มวันได้)</h4>' +
        '<button type="button" class="btn btn-outline btn-sm" onclick="smCfgAddDay_()">+ เพิ่มวันแข่งขัน</button>' +
      '</div>' +
      '<div style="font-size:0.74rem; color:#64748b; margin-bottom:6px;">ลำดับวัน • วันที่ • เวลาเริ่ม • ชื่อวัน • ประเภทรอบ</div>' +
      dayRows +
    '</div>' +
    renderRuleBox('🏸 กติการอบแบ่งกลุ่ม (Group Stage)', 'groupRule') +
    renderRuleBox('🏆 กติการอบน็อกเอาต์ (Knockout Stage)', 'knockoutRule') +
    '<div class="sm-cfg-sec">' +
      '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:8px; flex-wrap:wrap;">' +
        '<h4 style="margin:0;">📋 วันที่ 1: ลำดับคิวรอบแบ่งกลุ่ม</h4>' +
        '<div style="display:flex; gap:6px;">' +
          '<button type="button" class="btn btn-outline btn-sm" style="font-size:0.74rem;" onclick="smCfgAutoSeq_(\'groupSequence\')">รีเซ็ต</button>' +
          '<button type="button" class="btn btn-primary btn-sm" style="font-size:0.74rem;" onclick="smCfgAddSeq_(\'groupSequence\')">+ เพิ่มคิว</button>' +
        '</div>' +
      '</div>' +
      '<div style="font-size:0.74rem; color:#64748b; margin-bottom:8px;">กำหนดเองได้ เช่น รุ่นทีมน้อยแยกเป็น รอบ 1 แล้วเอารุ่นอื่นคั่นก่อนแข่ง รอบ 2</div>' +
      '<div class="sm-seq-list">' + buildSeqRows('groupSequence', groupRoundOpts) + '</div>' +
    '</div>' +
    '<div class="sm-cfg-sec">' +
      '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:8px; flex-wrap:wrap;">' +
        '<h4 style="margin:0;">🏆 วันที่ 2: ลำดับคิวรอบน็อคเอาท์</h4>' +
        '<div style="display:flex; gap:6px;">' +
          '<button type="button" class="btn btn-outline btn-sm" style="font-size:0.74rem;" onclick="smCfgAutoSeq_(\'koSequence\')">⚡ มาตรฐาน (เริ่มรอบ 32)</button>' +
          '<button type="button" class="btn btn-primary btn-sm" style="font-size:0.74rem;" onclick="smCfgAddSeq_(\'koSequence\')">+ เพิ่มคิว</button>' +
        '</div>' +
      '</div>' +
      '<div style="font-size:0.74rem; color:#64748b; margin-bottom:8px;">เริ่มตั้งแต่รอบ 32 ทีม — รุ่นไหนเริ่มรอบ 16 หรือ 8 ทีมให้กด ✕ ลบรอบที่ไม่ได้แข่งออกได้เลย</div>' +
      '<div class="sm-seq-list">' + buildSeqRows('koSequence', koRoundOpts) + '</div>' +
    '</div>' +
    '<div class="sm-cfg-foot">' +
      '<label style="display:flex; align-items:center; gap:8px; font-size:0.84rem; font-weight:600;"><input type="checkbox" id="smCfgRecalcCheck" checked> คำนวณเวลาประมาณการคิวถัดไปใหม่ทันทีหลังบันทึก</label>' +
      '<div style="display:flex; gap:8px;">' +
        '<button type="button" class="btn btn-outline" onclick="closeModal(\'smConfigModal\')">ยกเลิก</button>' +
        '<button type="button" class="btn btn-success" onclick="smSaveConfigModal()">💾 บันทึกการตั้งค่า</button>' +
      '</div>' +
    '</div>';
}

function smSaveConfigModal() {
  const recalc = !!(document.getElementById('smCfgRecalcCheck') && document.getElementById('smCfgRecalcCheck').checked);
if (SM_STATE.draftConfig) SM_STATE.draftConfig.activeCourtsCount = smGetCourtNamesClient_().length;
  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      if (smApplyServerResult_(res, 'บันทึกตั้งค่าตารางแข่งขันและกติกาเรียบร้อยแล้ว')) {
        smCloseModal_('smConfigModal');
      }
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .saveScheduleConfig(SM_STATE.draftConfig, recalc, getToken_());
}

/* ---------- Modal: Generate Round Robin Group Stage ---------- */

function smOpenGroupGenModal() {
  const body = document.getElementById('smGroupGenModalBody');
  if (!body) return;
  const cats = DB.categories || [];
  let totalExpectedAll = 0;

  const catChecks = cats.map(function(c) {
    const code = String(c.code || '').toUpperCase();
    const lk = (typeof gdParseLockJson_ === 'function') ? gdParseLockJson_(code) : null;
    const isLocked = !!(lk && lk.locked === true && lk.groups);
    let info = 'ยังไม่ยืนยันผลจับฉลาก';
    let cnt = 0;
    if (isLocked) {
      const gKeys = Object.keys(lk.groups).sort();
      const parts = gKeys.map(function(gk) {
        const n = (lk.groups[gk] || []).length;
        const m = (n * (n - 1)) / 2;
        cnt += m;
        return 'กลุ่ม ' + gk.replace(/^G/i, '') + ' (' + n + ' ทีม=' + m + ' แมตช์)';
      });
      info = parts.join(', ') + ' → รวม ' + cnt + ' แมตช์';
      totalExpectedAll += cnt;
    }
    return '<label class="sm-gen-cat' + (isLocked ? '' : ' is-disabled') + '">' +
      '<input type="checkbox" class="sm-gen-cat-cb" value="' + esc(code) + '" ' + (isLocked ? 'checked' : 'disabled') + '>' +
      '<div><b>' + esc(code) + ' — ' + esc(c.name || code) + '</b><div style="font-size:0.76rem; color:' + (isLocked ? '#047857' : '#b45309') + ';">' + esc(info) + '</div></div>' +
    '</label>';
  }).join('');

  const days = (SM_STATE.config && SM_STATE.config.days) || [{ dayNo: 1, date: '', label: 'วันที่ 1 (รอบแบ่งกลุ่ม)' }];
  const dayOpts = days.map(function(d) {
    return '<option value="' + esc(d.dayNo) + '">' + esc(d.label || ('วันที่ ' + d.dayNo)) + (d.date ? (' (' + esc(d.date) + ')') : '') + '</option>';
  }).join('');
  const gRule = (SM_STATE.config && SM_STATE.config.groupRule) || { gamesCount: 1, winPoints: 30, deuce: false, maxPoints: 30 };

  body.innerHTML =
    '<div class="gd-alert is-ok" style="margin-bottom:10px;">สูตรคำนวณ Round Robin: <b>n(n−1)/2</b> • กติกาที่จะแนบไปกับแมตช์: <b>' + gRule.gamesCount + ' เกม × ' + gRule.winPoints + ' แต้ม ' + (gRule.deuce ? 'มีดิวซ์' : 'ไม่มีดิวซ์') + '</b> (ปรับได้ที่ปุ่มตั้งค่า)</div>' +
    '<div style="display:flex; flex-direction:column; gap:8px; margin-bottom:12px;">' + (catChecks || '<div>ยังไม่มีประเภทการแข่งขัน</div>') + '</div>' +
    '<div class="form-group"><label class="field-label">กำหนดวันแข่งขัน</label><select id="smGenDaySel" class="form-control">' + dayOpts + '</select></div>' +
    '<label style="display:flex; gap:8px; align-items:center; font-size:0.84rem; font-weight:600; margin-bottom:14px;">' +
      '<input type="checkbox" id="smGenReplaceCb" checked> แทนที่โปรแกรมรอบกลุ่มเดิมของประเภทที่เลือก (ระบบจะบล็อกอัตโนมัติหากมีผลแข่งแล้ว)' +
    '</label>' +
    '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">' +
      '<span style="font-size:0.82rem; color:#475569;">รวมโปรแกรมที่พร้อมสร้างสูงสุด: <b>' + totalExpectedAll + ' แมตช์</b> (ลงคิวรอ ยังไม่จองคอร์ทล่วงหน้า)</span>' +
      '<div style="display:flex; gap:8px;">' +
        '<button type="button" class="btn btn-outline" onclick="closeModal(\'smGroupGenModal\')">ยกเลิก</button>' +
        '<button type="button" class="btn btn-primary" onclick="smSubmitGenerateGroupMatches()">สร้างโปรแกรมรอบแบ่งกลุ่ม</button>' +
      '</div>' +
    '</div>';

  smOpenModal_('smGroupGenModal');
}

function smSubmitGenerateGroupMatches() {
  const cbs = document.querySelectorAll('.sm-gen-cat-cb:checked');
  const cats = Array.prototype.map.call(cbs, function(el) { return el.value; });
  if (!cats.length) { showToast('กรุณาเลือกอย่างน้อย 1 ประเภทที่ยืนยันผลจับฉลากแล้ว', 'warning'); return; }
  const dayNo = Number((document.getElementById('smGenDaySel') || {}).value || 1);
  const replace = !!(document.getElementById('smGenReplaceCb') && document.getElementById('smGenReplaceCb').checked);
  if (!confirm('ยืนยันสร้างโปรแกรมรอบแบ่งกลุ่มสำหรับประเภท ' + cats.join(', ') + '?\n(แมตช์ทั้งหมดจะถูกวางไว้ในคิวรอ เพื่อจ่ายคอร์ทอัตโนมัติเมื่อเริ่มแข่ง)')) return;

  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      if (smApplyServerResult_(res, 'สร้างโปรแกรมรอบแบ่งกลุ่มแล้ว ' + ((res && res.totalMatches) || 0) + ' แมตช์')) {
        smCloseModal_('smGroupGenModal');
      }
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .generateGroupMatchesFromDraw({ categories: cats, dayNo: dayNo, replaceExisting: replace, autoEstimateTimes: true }, getToken_());
}

/* ---------- Modal: Day 2 Knockout Preview & Create ---------- */

function smOpenKoPreviewModal(catCode) {
  const cats = DB.categories || [];
  if (!cats.length) { showToast('ยังไม่มีประเภทการแข่งขัน', 'warning'); return; }
  SM_STATE.koCat = (catCode && String(catCode).toUpperCase()) || String(cats[0].code || '').toUpperCase();
  SM_STATE.koPreview = null;
  smOpenModal_('smKoPreviewModal');
  smLoadKoPreview();
}

function smLoadKoPreview() {
  const body = document.getElementById('smKoPreviewModalBody');
  if (!body) return;
  body.innerHTML = '<div style="padding:20px; text-align:center; color:#64748b;">กำลังคำนวณอันดับรอบแบ่งกลุ่มและจำลองสายน็อกเอาต์...</div>';
  google.script.run
    .withSuccessHandler(function(res) {
      SM_STATE.koPreview = res;
      smRenderKoPreviewBody_();
    })
    .withFailureHandler(function(e) {
      body.innerHTML = '<div class="gd-alert is-err">' + esc((e && e.message) || e) + '</div>';
    })
    .previewKnockoutFromStandings(SM_STATE.koCat, {
      qualifyPerGroup: SM_STATE.koQualify,
      dayNo: SM_STATE.koDayNo,
      thirdPlaceMatch: SM_STATE.koThirdPlace
    }, getToken_());
}

function smRenderKoPreviewBody_() {
  const body = document.getElementById('smKoPreviewModalBody');
  const pv = SM_STATE.koPreview;
  if (!body) return;
  const catOpts = (DB.categories || []).map(function(c) {
    const code = String(c.code || '').toUpperCase();
    return '<option value="' + esc(code) + '"' + (code === SM_STATE.koCat ? ' selected' : '') + '>' + esc(code) + ' — ' + esc(c.name || code) + '</option>';
  }).join('');
  const days = (SM_STATE.config && SM_STATE.config.days) || [{ dayNo: 2, label: 'วันที่ 2 (รอบน็อกเอาต์)' }];
  const dayOpts = days.map(function(d) {
    return '<option value="' + esc(d.dayNo) + '"' + (Number(d.dayNo) === SM_STATE.koDayNo ? ' selected' : '') + '>' + esc(d.label || ('วันที่ ' + d.dayNo)) + '</option>';
  }).join('');

  const topCtrl =
    '<div class="sm-rule-grid" style="margin-bottom:12px;">' +
      '<div><label class="field-label">ประเภทการแข่งขัน</label><select class="form-control" onchange="SM_STATE.koCat=this.value; smLoadKoPreview();">' + catOpts + '</select></div>' +
      '<div><label class="field-label">จำนวนเข้ารอบ/กลุ่ม</label><select class="form-control" onchange="SM_STATE.koQualify=Number(this.value)||2; smLoadKoPreview();"><option value="1"' + (SM_STATE.koQualify === 1 ? ' selected' : '') + '>1 ทีม</option><option value="2"' + (SM_STATE.koQualify === 2 ? ' selected' : '') + '>2 ทีม</option><option value="3"' + (SM_STATE.koQualify === 3 ? ' selected' : '') + '>3 ทีม</option><option value="4"' + (SM_STATE.koQualify === 4 ? ' selected' : '') + '>4 ทีม</option></select></div>' +
      '<div><label class="field-label">วันแข่งขันรอบ KO</label><select class="form-control" onchange="SM_STATE.koDayNo=Number(this.value)||2; smLoadKoPreview();">' + dayOpts + '</select></div>' +
      '<div style="display:flex; align-items:end;"><label style="display:flex; gap:6px; align-items:center; font-size:0.82rem; font-weight:600; margin-bottom:6px;"><input type="checkbox" ' + (SM_STATE.koThirdPlace ? 'checked' : '') + ' onchange="SM_STATE.koThirdPlace=this.checked; smLoadKoPreview();"> มีชิงอันดับ 3</label></div>' +
    '</div>';

  if (!pv || !pv.ok) {
    body.innerHTML = topCtrl + '<div class="gd-alert is-err">' + esc((pv && pv.message) || 'ไม่สามารถคำนวณสายได้') + '</div>';
    return;
  }

  const grpHtml = pv.groups.map(function(g) {
    const rows = g.teams.map(function(t) {
      const qBadge = t.rank <= SM_STATE.koQualify ? ' <span class="gd-badge is-ok">เข้ารอบ</span>' : '';
      return '<tr><td>' + t.rank + '</td><td><b>' + esc(t.teamLabel) + '</b>' + qBadge + '</td><td>' + t.win + '</td><td>' + t.loss + '</td><td>' + (t.diff > 0 ? '+' + t.diff : t.diff) + '</td><td>' + t.pf + '</td></tr>';
    }).join('');
    return '<div class="sm-ko-grp"><div class="sm-ko-grp-h"><b>' + esc(g.groupLabel) + '</b><span>' + (g.isComplete ? ('✅ ครบ ' + g.certifiedMatches + '/' + g.expectedMatches) : ('⚠️ รับรองแล้ว ' + g.certifiedMatches + '/' + g.expectedMatches)) + '</span></div>' +
      '<table class="gd-table"><thead><tr><th>#</th><th>ทีม</th><th>ช</th><th>พ</th><th>+/-</th><th>PF</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }).join('');

  const matchList = pv.previewMatches.map(function(m) {
    return '<div class="sm-ko-match"><span><b>' + esc(m.matchId) + '</b> • ' + esc(m.round) + '</span><span>' + esc(m.teamA) + ' <b>vs</b> ' + esc(m.teamB) + (m.nextMatchId ? (' → ' + esc(m.nextMatchId)) : '') + '</span></div>';
  }).join('');
  const koRule = pv.knockoutRule || {};

  body.innerHTML = topCtrl +
    (pv.allGroupsComplete
      ? '<div class="gd-alert is-ok">✅ รอบแบ่งกลุ่มรับรองผลครบทุกคู่แล้ว — เกณฑ์ตัดสิน: ชนะ → Head-to-Head (เสมอ 2 ทีม) → ผลต่างแต้ม → แต้มได้รวม • กติกา KO: ' + koRule.gamesCount + '×' + koRule.winPoints + (koRule.deuce ? ' ดิวซ์' : ' ไม่มีดิวซ์') + '</div>'
      : '<div class="gd-alert is-warn">⚠️ ยังมีแมตช์รอบแบ่งกลุ่มที่ยังไม่รับรองผลครบทุกคู่ — แสดงผลพรีวิวเท่านั้น ปุ่มยืนยันสร้างสายจะเปิดเมื่อรับรองครบแล้ว</div>') +
    '<div class="sm-ko-grps-grid">' + grpHtml + '</div>' +
    '<h4 style="margin:12px 0 6px; font-size:0.9rem;">พรีวิวสาย Bracket (' + pv.bracketSize + ' สาย • ' + pv.previewMatches.length + ' แมตช์)</h4>' +
    '<div class="sm-ko-list">' + matchList + '</div>' +
    '<div style="display:flex; justify-content:flex-end; gap:8px; margin-top:14px;">' +
      '<button type="button" class="btn btn-outline" onclick="closeModal(\'smKoPreviewModal\')">ปิด</button>' +
      '<button type="button" class="btn btn-gold" ' + (!pv.allGroupsComplete ? 'disabled' : '') + ' onclick="smConfirmCreateKo()">✅ ยืนยันสร้างสายรอบน็อกเอาต์</button>' +
    '</div>';
}

function smConfirmCreateKo() {
  if (!SM_STATE.koPreview || !SM_STATE.koPreview.allGroupsComplete) return;
  if (!confirm('ยืนยันสร้างสายรอบน็อกเอาต์ประเภท ' + SM_STATE.koCat + ' สำหรับวันที่ ' + SM_STATE.koDayNo + '?')) return;
  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      if (smApplyServerResult_(res, 'สร้างสายรอบน็อกเอาต์แล้ว ' + ((res && res.count) || 0) + ' แมตช์')) {
        smCloseModal_('smKoPreviewModal');
      }
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .createKnockoutFromPreview(SM_STATE.koCat, {
      qualifyPerGroup: SM_STATE.koQualify,
      dayNo: SM_STATE.koDayNo,
      thirdPlaceMatch: SM_STATE.koThirdPlace,
      replaceKoOnly: true
    }, getToken_());
}

/* ---------- Modal: Match Control (Move / Swap / Return Queue / Pause / Call) ---------- */

function smOpenMatchControlModal(matchId) {
  const m = (DB.matches || []).find(function(x) { return String(x.matchId) === String(matchId); });
  if (!m) return;
  const titleEl = document.getElementById('smMatchCtrlTitle');
  const body = document.getElementById('smMatchControlBody');
  if (titleEl) titleEl.innerText = '🎛️ จัดการแมตช์ ' + m.matchId;

  const courtNames = smGetCourtNamesClient_();
  const cStates = (SM_STATE.courtStates && SM_STATE.courtStates.courts) || smComputeFallbackCourtStates_(DB.matches || [], courtNames).courts;
  const isLive = m.status === 'Live';
  const isDeferred = smIsDeferredMatch_(m);
  const isPaused = !!(m.holdReason && String(m.holdReason).trim());
  const curCourt = smHasCourt_(m.assignedCourt) ? m.assignedCourt : (smHasCourt_(m.court) ? m.court : '');
  const rev = Number(m.revision || 1);

  const courtOpts = courtNames.map(function(cn) {
    const cs = cStates[cn] || { state: 'IDLE' };
    const busyTxt = cs.state === 'IDLE' ? 'ว่าง' : (cs.state === 'PAUSED' ? 'พักสนาม' : (cs.state === 'CLOSED' ? 'ปิดใช้งาน' : ('ไม่ว่าง: ' + cs.matchId)));
    const dis = cs.state !== 'IDLE' ? ' disabled' : '';
    return '<option value="' + esc(cn) + '"' + dis + '>' + esc(cn) + ' (' + esc(busyTxt) + ')</option>';
  }).join('');

  const swappable = (DB.matches || []).filter(function(x) {
    if (!x || x.matchId === m.matchId || x.status !== 'Scheduled') return false;
    if (smIsDeferredMatch_(x)) return false;
    if (x.holdReason && String(x.holdReason).trim()) return false;
    return smHasCourt_(x.assignedCourt) || smHasCourt_(x.court);
  });
  const swapOpts = swappable.map(function(x) {
    const xc = smHasCourt_(x.assignedCourt) ? x.assignedCourt : (smHasCourt_(x.court) ? x.court : '');
    return '<option value="' + esc(x.matchId) + '">' + esc(x.matchId) + ' (' + esc(xc) + ' — ' + esc(stripSeedBadge_(x.teamA)) + ' vs ' + esc(stripSeedBadge_(x.teamB)) + ')</option>';
  }).join('');

  const statusText = isDeferred
    ? 'ตกค้าง / เลื่อน'
    : (isPaused ? 'พักแมตช์' : (m.status === 'Scheduled' ? (curCourt ? 'รอเรียกแข่ง' : 'คิวรอ') : m.status));

  body.innerHTML =
    '<div class="gd-alert ' + (isLive || isDeferred ? 'is-err' : 'is-ok') + '" style="margin-bottom:10px;">' +
      '<b>' + esc(m.matchId) + '</b> • ' + esc(m.category) + ' • ' + esc(m.round || '') + '<br>' +
      esc(stripSeedBadge_(m.teamA)) + ' vs ' + esc(stripSeedBadge_(m.teamB)) + '<br>' +
      'สถานะ: <b>' + esc(statusText) + '</b> • สนามปัจจุบัน: <b>' + esc(curCourt || 'คิวรอ') + '</b>' +
    '</div>' +
    (m.status !== 'Finished' && !isDeferred
      ? '<div class="sm-cfg-sec"><h4>ย้ายแมตช์ไปยังคอร์ทว่าง</h4>' +
          '<select id="smMoveTargetCourt" class="form-control" style="margin-bottom:8px;">' + courtOpts + '</select>' +
          '<input type="text" id="smMoveReason" class="form-control" placeholder="' + (isLive ? 'ระบุเหตุผลการย้ายแมตช์ที่กำลังแข่ง (บังคับ)' : 'เหตุผล (ถ้ามี)') + '" style="margin-bottom:8px;">' +
          (isLive ? '<label style="display:flex; gap:8px; align-items:center; font-size:0.8rem; color:#991b1b; font-weight:700; margin-bottom:8px;"><input type="checkbox" id="smMoveLiveConfirm"> ยืนยันย้ายแมตช์ที่กำลังแข่งขัน (สกอร์สดจะยังอยู่ครบ)</label>' : '') +
          '<button type="button" class="btn btn-primary btn-sm" onclick="smSubmitMoveCourt(\'' + smJsStr_(m.matchId) + '\', ' + rev + ', ' + (isLive ? 'true' : 'false') + ')">ย้ายไปคอร์ทที่เลือก</button>' +
        '</div>'
      : '') +
    (m.status === 'Scheduled' && !isDeferred && !isPaused && curCourt && swappable.length
      ? '<div class="sm-cfg-sec"><h4>สลับสนามกับแมตช์อื่น (เฉพาะยังไม่เริ่มแข่ง)</h4>' +
          '<select id="smSwapTargetMatch" class="form-control" style="margin-bottom:8px;">' + swapOpts + '</select>' +
          '<button type="button" class="btn btn-outline btn-sm" onclick="smSubmitSwapCourt(\'' + smJsStr_(m.matchId) + '\', ' + rev + ')">สลับสนาม</button>' +
        '</div>'
      : '') +
    '<div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:10px;">' +
      (m.status === 'Scheduled' && curCourt
        ? '<button type="button" class="btn btn-outline btn-sm" onclick="smSubmitReturnQueue(\'' + smJsStr_(m.matchId) + '\', ' + rev + ')">นำกลับเข้าคิวรอ</button>'
        : '') +
      (m.status === 'Scheduled' && !isDeferred
        ? '<button type="button" class="btn btn-warning btn-sm" onclick="smSubmitPauseResumeMatch(\'' + smJsStr_(m.matchId) + '\', \'' + (isPaused ? 'RESUME' : 'PAUSE') + '\', ' + rev + ')">' + (isPaused ? 'เปิดคิวแข่งอีกครั้ง' : 'พักแมตช์ชั่วคราว') + '</button>'
        : '') +
      '<button type="button" class="btn btn-primary btn-sm" onclick="smCloseModal_(\'smMatchControlModal\'); openMatchInUmpire(\'' + smJsStr_(m.matchId) + '\')">เรียกเข้าหน้ากรรมการ</button>' +
    '</div>';

  smOpenModal_('smMatchControlModal');
}

function smSubmitMoveCourt(matchId, rev, isLive) {
  const dst = (document.getElementById('smMoveTargetCourt') || {}).value || '';
  const reason = ((document.getElementById('smMoveReason') || {}).value || '').trim();
  const confirmLive = !!(document.getElementById('smMoveLiveConfirm') && document.getElementById('smMoveLiveConfirm').checked);
  if (!dst) { showToast('ไม่มีคอร์ทว่างให้ย้าย', 'warning'); return; }

  const m = (DB.matches || []).find(function(x) { return String(x.matchId) === String(matchId); });
  if (m && smIsDeferredMatch_(m)) {
    showToast('แมตช์นี้อยู่ในสถานะตกค้าง/เลื่อน กรุณากด "ปลดตกค้าง" ก่อนย้ายลงสนาม', 'warning');
    return;
  }
  const pConflicts = smFindActivePlayerConflicts_(matchId, dst);
  if (pConflicts.length) {
    const lines = pConflicts.map(function(c) {
      return '• ' + c.player + ' (' + c.matchId + ' | ' + c.court + ' | ' + c.statusText + ')';
    }).join('\n');
    alert('ไม่สามารถย้ายแมตช์ลงสนามได้!\n\nนักกีฬาติดสถานะกำลังแข่ง/รอเรียกแข่งอยู่อีกสนาม:\n' + lines);
    showToast('ห้ามลงซ้ำ 2 สนาม: ' + pConflicts[0].player, 'error');
    return;
  }

  if (isLive && (!confirmLive || !reason)) {
    showToast('แมตช์กำลังแข่งขันอยู่ กรุณาระบุเหตุผลและติ๊กยืนยันก่อนย้าย', 'warning');
    return;
  }
  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      if (smApplyServerResult_(res, 'ย้ายแมตช์ ' + matchId + ' ไป ' + dst + ' เรียบร้อย')) {
        smCloseModal_('smMatchControlModal');
      }
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .moveMatchCourt(matchId, dst, { expectedRevision: rev, reason: reason, confirmLiveMove: confirmLive }, getToken_());
}

function smSubmitSwapCourt(matchIdA, revA) {
  const matchIdB = (document.getElementById('smSwapTargetMatch') || {}).value || '';
  const mA = (DB.matches || []).find(function(x) { return String(x.matchId) === String(matchIdA); });
  const mB = (DB.matches || []).find(function(x) { return String(x.matchId) === String(matchIdB); });
  if (!matchIdB || !mA || !mB) return;

  if (mA.status !== 'Scheduled' || mB.status !== 'Scheduled') {
    showToast('สลับสนามได้เฉพาะแมตช์ที่ยังไม่เริ่มแข่งขันเท่านั้น', 'warning');
    return;
  }
  if (smIsDeferredMatch_(mA) || smIsDeferredMatch_(mB)) {
    showToast('ไม่สามารถสลับสนามกับแมตช์ตกค้าง/เลื่อนได้', 'warning');
    return;
  }
  if ((mA.holdReason && String(mA.holdReason).trim()) || (mB.holdReason && String(mB.holdReason).trim())) {
    showToast('ไม่สามารถสลับสนามกับแมตช์ที่กำลังพักชั่วคราวได้', 'warning');
    return;
  }
  const cA = smHasCourt_(mA.assignedCourt) ? mA.assignedCourt : (smHasCourt_(mA.court) ? mA.court : '');
  const cB = smHasCourt_(mB.assignedCourt) ? mB.assignedCourt : (smHasCourt_(mB.court) ? mB.court : '');
  if (!cA || !cB) {
    showToast('สลับสนามได้เฉพาะแมตช์ที่มีสนามกำหนดไว้แล้วทั้งคู่', 'warning');
    return;
  }

  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      if (smApplyServerResult_(res, 'สลับสนามระหว่าง ' + matchIdA + ' กับ ' + matchIdB + ' เรียบร้อย')) {
        smCloseModal_('smMatchControlModal');
      }
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .swapMatchCourts(matchIdA, matchIdB, revA, Number(mB.revision || 1), getToken_());
}

function smSubmitReturnQueue(matchId, rev) {
  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      if (smApplyServerResult_(res, 'นำแมตช์ ' + matchId + ' กลับเข้าคิวรอแล้ว')) {
        smCloseModal_('smMatchControlModal');
      }
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .returnMatchToQueue(matchId, rev, 'ผู้จัดนำกลับเข้าคิวรอ', getToken_());
}

function smSubmitPauseResumeMatch(matchId, action, rev) {
  let reason = '';
  if (action === 'PAUSE') {
    reason = prompt('ระบุเหตุผลการพักแมตช์ (เช่น นักกีฬาขอพัก/บาดเจ็บ):', 'พักแมตช์ชั่วคราว');
    if (reason === null) return;
  }
  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      if (smApplyServerResult_(res, action === 'PAUSE' ? 'พักแมตช์ชั่วคราวแล้ว' : 'นำแมตช์กลับเข้าคิวพร้อมแข่งแล้ว')) {
        smCloseModal_('smMatchControlModal');
      }
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .pauseOrResumeMatch(matchId, action, reason, rev, getToken_());
}

/* ---------- Modal: Court Control (Inspect / Pause / Close / Reopen) ---------- */

function smOpenCourtControlModal(courtName) {
  const titleEl = document.getElementById('smCourtCtrlTitle');
  const body = document.getElementById('smCourtControlBody');
  if (titleEl) titleEl.innerText = '🏟️ ควบคุมสนาม: ' + courtName;

  const canManage = isManagerRole_();
  const cStates = (SM_STATE.courtStates && SM_STATE.courtStates.courts) || smComputeFallbackCourtStates_(DB.matches || [], smGetCourtNamesClient_()).courts;
  const cs = cStates[courtName] || { court: courtName, state: 'IDLE', matchId: '', reason: '' };
  const m = cs.matchId ? (DB.matches || []).find(function(x) { return x.matchId === cs.matchId; }) : null;

  let mHtml = '<div class="gd-alert is-ok">สถานะ: <b>' + esc(cs.state) + '</b>' + (cs.reason ? (' • เหตุผล: ' + esc(cs.reason)) : '') + '</div>';
  if (m) {
    mHtml += '<div class="sm-cfg-sec">' +
      '<b>' + esc(m.matchId) + '</b> • ' + esc(m.category) + ' • ' + esc(m.round || '') + '<br>' +
      esc(stripSeedBadge_(m.teamA)) + ' vs ' + esc(stripSeedBadge_(m.teamB)) + '<br>' +
      'เวลาประมาณ: ' + esc(m.time || '-') + ' • คะแนน: <b>' + esc(m.scoreSummary || '0-0') + '</b>' +
      '<div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:10px;">' +
        '<button type="button" class="btn btn-primary btn-sm" onclick="smCloseModal_(\'smCourtControlModal\'); openMatchInUmpire(\'' + smJsStr_(m.matchId) + '\')">เปิดหน้ากรรมการ</button>' +
        (canManage ? '<button type="button" class="btn btn-outline btn-sm" onclick="smCloseModal_(\'smCourtControlModal\'); smOpenMatchControlModal(\'' + smJsStr_(m.matchId) + '\')">จัดการ/ย้ายแมตช์</button>' : '') +
      '</div></div>';
  }

  let ctrlHtml = '';
  if (canManage && cs.state !== 'LIVE') {
    ctrlHtml =
      '<div class="sm-cfg-sec"><h4>เปลี่ยนสถานะสนาม</h4>' +
        '<input type="text" id="smCourtReasonInput" class="form-control" placeholder="เหตุผล (เช่น ถูพื้น/ซ่อมไฟ/พักเบรก)" value="' + esc(cs.reason || '') + '" style="margin-bottom:8px;">' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-success btn-sm" onclick="smSubmitCourtState(\'' + smJsStr_(courtName) + '\', \'IDLE\')">เปิดใช้งาน (ว่าง)</button>' +
          '<button type="button" class="btn btn-warning btn-sm" onclick="smSubmitCourtState(\'' + smJsStr_(courtName) + '\', \'PAUSED\')">พักสนามชั่วคราว</button>' +
          '<button type="button" class="btn btn-danger btn-sm" onclick="smSubmitCourtState(\'' + smJsStr_(courtName) + '\', \'CLOSED\')">ปิดสนามชั่วคราว</button>' +
        '</div>' +
      '</div>';
  } else if (cs.state === 'LIVE') {
    ctrlHtml = '<div style="font-size:0.8rem; color:#991b1b;">สนามกำลังแข่งขันอยู่ — ไม่สามารถพักหรือปิดสนามได้จนกว่าแมตช์จะจบหรือย้ายสนามอย่างปลอดภัย</div>';
  }

  body.innerHTML = mHtml + ctrlHtml;
  smOpenModal_('smCourtControlModal');
}

function smSubmitCourtState(courtName, newState, forceReturn) {
  const reason = ((document.getElementById('smCourtReasonInput') || {}).value || '').trim();
  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      if (res && !res.ok && res.hasCalledMatch && !forceReturn) {
        if (confirm(res.message + '\n\nกด OK เพื่อนำแมตช์กลับเข้าคิวรอแล้วดำเนินการต่อ')) {
          smSubmitCourtState(courtName, newState, true);
        }
        return;
      }
      if (smApplyServerResult_(res, 'อัปเดตสถานะสนาม ' + courtName + ' เรียบร้อย')) {
        smCloseModal_('smCourtControlModal');
      }
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .setCourtState(courtName, newState, reason, { returnMatchIfCalled: !!forceReturn, autoFill: true }, getToken_());
}
function smPopulateMatchModalTeams_(catCode, keepA, keepB) {
  const selA = document.getElementById('mTeamA');
  const selB = document.getElementById('mTeamB');
  if (!selA || !selB) return;

  const targetCat = String(catCode || '').trim().toUpperCase();
  const players = DB.players || [];
  const opts = [];
  players.forEach(function(p, idx) {
    if (targetCat && String(p.category || '').trim().toUpperCase() !== targetCat) return;
    const entry = formatEntryObj(p, targetCat);
    const label = (p.club && p.club !== 'อิสระ') ? (p.club + ' — ' + entry.name) : entry.name;
    opts.push('<option value="' + idx + '">' + esc(label) + '</option>');
  });
  const baseOpts = opts.length ? opts.join('') : '<option value="">-- ไม่มีรายชื่อในประเภทนี้ --</option>';

  selA.innerHTML = (keepA ? ('<option value="keep" selected>คงเดิม: ' + esc(stripSeedBadge_(keepA)) + '</option>') : '<option value="">-- เลือกฝ่าย A --</option>') + baseOpts;
  selB.innerHTML = (keepB ? ('<option value="keep" selected>คงเดิม: ' + esc(stripSeedBadge_(keepB)) + '</option>') : '<option value="">-- เลือกฝ่าย B --</option>') + baseOpts;
}

function openMatchModal(matchId) {
  if (typeof syncCategoryUI === 'function') syncCategoryUI();
  const mCatEl = document.getElementById('mCat');
  const mCourtEl = document.getElementById('mCourt');
  const old = matchId ? (DB.matches || []).find(function(x) { return String(x.matchId) === String(matchId); }) : null;

  if (mCourtEl) {
    const curC = old ? (smHasCourt_(old.assignedCourt) ? old.assignedCourt : (smHasCourt_(old.court) ? old.court : '')) : '';
    const courts = getConfiguredCourtsList_(curC || undefined);
    mCourtEl.innerHTML = '<option value="">คิวรอ (ยังไม่ลงสนาม)</option>' +
      courts.map(function(cn) { return '<option value="' + esc(cn) + '">' + esc(cn) + '</option>'; }).join('');
    mCourtEl.value = curC || '';
  }

  if (old) {
    document.getElementById('matchModalTitle').innerText = '✏️ แก้ไขคู่แข่งขัน (' + old.matchId + ')';
    document.getElementById('editOriginalMatchId').value = old.matchId;
    document.getElementById('mId').value = old.matchId;
    if (mCatEl) mCatEl.value = old.category || '';
    document.getElementById('mRound').value = old.round || 'รอบแข่งขัน';
    document.getElementById('mTime').value = (old.time && old.time !== '-') ? old.time : '09:00';
    document.getElementById('mDuration').value = old.scheduledDuration || 30;
    smPopulateMatchModalTeams_(old.category, old.teamA, old.teamB);
  } else {
    const cats = getCategoryList();
    const defCat = (mCatEl && mCatEl.value) || (cats[0] && cats[0].code) || '';
    const nextNo = ((DB.matches || []).length + 1).toString().padStart(3, '0');
    document.getElementById('matchModalTitle').innerText = '📅 สร้างคู่แข่งขันใหม่';
    document.getElementById('editOriginalMatchId').value = '';
    document.getElementById('mId').value = (defCat ? (defCat + '-M') : 'M-') + nextNo;
    if (mCatEl && defCat) mCatEl.value = defCat;
    document.getElementById('mRound').value = 'รอบแข่งขัน';
    document.getElementById('mTime').value = '09:00';
    document.getElementById('mDuration').value = 30;
    smPopulateMatchModalTeams_(defCat, '', '');
  }

  if (mCatEl) {
    mCatEl.onchange = function() {
      smPopulateMatchModalTeams_(this.value, '', '');
    };
  }
  openModal('matchModal');
}
function submitMatchForm() {
  const val = function(id) { return (document.getElementById(id).value || '').trim(); };
  const origId = val('editOriginalMatchId');
  const old = (DB.matches || []).find(function(x) { return x.matchId === origId; });
  const cat = val('mCat');
  const pickTeam = function(selId, key) {
    const v = val(selId);
    if (!v) return { name: '', teamId: '' };
    if (v === 'keep' && old) return { name: old[key], teamId: old[key + 'Id'] || '' };
    const idx = parseInt(v, 10);
    if (isNaN(idx)) return { name: '', teamId: '' };
    const p = (DB.players || [])[idx];
    if (!p) return { name: '', teamId: '' };
    return formatEntryObj(p, cat);
  };
  const tA = pickTeam('mTeamA', 'teamA');
  const tB = pickTeam('mTeamB', 'teamB');
  if (!val('mId') || !tA.name || !tB.name) { showToast('กรุณากรอกรหัสแมตช์และเลือกคู่แข่งขันทั้ง 2 ฝ่าย', 'warning'); return; }

  closeModal('matchModal');
  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(r) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerResponse(r);
      showToast('บันทึกคู่แข่งขันเรียบร้อยแล้ว', 'success');
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .saveMatch({
      originalMatchId: origId,
      matchId: val('mId'),
      round: val('mRound') || 'รอบแข่งขัน',
      court: val('mCourt'),
      time: val('mTime') || '09:00',
      scheduledDuration: Number(val('mDuration') || 30),
      category: cat,
      teamA: tA.name,
      teamAId: tA.teamId,
      teamB: tB.name,
      teamBId: tB.teamId
    }, getToken_());
}

function deleteMatch(id) {
  if (!confirm('ยืนยันลบแมตช์ ' + id + '?')) return;
  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(r) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerResponse(r);
      showToast('ลบคู่แข่งขัน ' + id + ' เรียบร้อยแล้ว', 'success');
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .deleteMatchById(id, getToken_());
}

function openMatchPosterModal(matchId) {
  const all = DB.matches || [];
  const idx = all.findIndex(function(x) { return x.matchId === matchId; });
  if (idx === -1) return;
  const m = all[idx];
  const tName = (DB.settings && DB.settings.tournamentName) || 'BAD WEB Tournament';
  const tA = getTeamDetailsFromPlayers(m.teamA, m.avatarA1, m.avatarA2, m.category);
  const tB = getTeamDetailsFromPlayers(m.teamB, m.avatarB1, m.avatarB2, m.category);
  const isD = isDoubleCategory(m.category);
  const namesA = stripSeedBadge_(m.teamA || '-').split('/').map(function(s) { return s.trim(); });
  const namesB = stripSeedBadge_(m.teamB || '-').split('/').map(function(s) { return s.trim(); });

  let centerScoreHtml = '<div class="vs-big-text">VS</div>';
  if (m.status === 'Live' || m.status === 'Finished' || (m.scoreSummary && m.scoreSummary !== '0-0')) {
    const st = safeParseState(m.liveJson);
    const statusBadge = m.status === 'Live'
      ? '<div class="vs-live-pill"><span class="pulse-dot"></span> LIVE สด</div>'
      : '<div class="vs-live-pill" style="color:#fbbf24;">' + esc(getThaiMatchStatusLabel_(m.status)) + '</div>';
    centerScoreHtml =
      '<div class="vs-live-score-box">' + statusBadge +
        '<div class="vs-big-score tabular-nums">' + (m.status === 'Live' ? (st.scoreA + ' - ' + st.scoreB) : esc(m.scoreSummary || '0-0')) + '</div>' +
        '<div class="vs-games-mini">' + esc(m.scoreSummary || '') + '</div></div>';
  }

  document.getElementById('matchPosterContent').innerHTML =
    '<div class="vs-header"><div class="vs-logo-box">PRO</div><div><div class="vs-tname">' + esc(tName) + '</div>' +
    '<div class="vs-meta-pill">' + esc(m.matchId) + ' • ' + esc(m.category) + ' • ' + esc(m.court || '-') + '</div></div></div>' +
    '<div class="vs-arena">' +
      '<div class="vs-side"><div class="vs-club-tag">' + esc(tA.club || 'ฝ่าย A') + '</div><div class="vs-players-stack">' +
        '<div><img class="vs-avatar ring-a" src="' + tA.av1 + '"><div class="vs-pname">' + esc(namesA[0] || '-') + '</div></div>' +
        (isD && namesA[1] ? '<div><img class="vs-avatar ring-a" src="' + tA.av2 + '"><div class="vs-pname">' + esc(namesA[1]) + '</div></div>' : '') +
      '</div></div>' +
      '<div class="vs-center"><div class="vs-round-lbl">' + esc(m.round || '') + '</div><div class="vs-time-badge">🕘 ' + esc(m.time || '-') + '</div>' + centerScoreHtml + '</div>' +
      '<div class="vs-side"><div class="vs-club-tag">' + esc(tB.club || 'ฝ่าย B') + '</div><div class="vs-players-stack">' +
        '<div><img class="vs-avatar ring-b" src="' + tB.av1 + '"><div class="vs-pname">' + esc(namesB[0] || '-') + '</div></div>' +
        (isD && namesB[1] ? '<div><img class="vs-avatar ring-b" src="' + tB.av2 + '"><div class="vs-pname">' + esc(namesB[1]) + '</div></div>' : '') +
      '</div></div>' +
    '</div>' +
    '<div class="vs-footer-actions">' +
      '<button type="button" class="btn btn-gold" onclick="closeMatchPosterModal(); openMatchInUmpire(\'' + esc(m.matchId) + '\')">🏸 เปิดหน้ากรรมการ</button>' +
      (isManagerRole_() ? '<button type="button" class="btn btn-outline" onclick="closeMatchPosterModal(); openMatchModal(\'' + esc(m.matchId) + '\')">✏️ แก้ไข</button>' : '') +
      '<button type="button" class="btn btn-dark" onclick="closeMatchPosterModal()">ปิด</button></div>';

  document.getElementById('matchPosterModal').classList.add('show');
}

function closeMatchPosterModal() {
  const el = document.getElementById('matchPosterModal');
  if (el) el.classList.remove('show');
}

function scrollToCurrentMatch() {
  const liveCard = document.querySelector('#scheduleTimelineContainer .match-card-tl.is-live');
  const target = liveCard || document.querySelector('#scheduleTimelineContainer .match-card-tl');
  if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  else showToast('ยังไม่มีแมตช์ในตารางแข่งขัน', 'info');
}

/* ================= 4. STANDINGS & LIVE SCOREBOARD ================= */

function parseScoreSummaryPoints(summary) {
  let ptsA = 0, ptsB = 0, gamesA = 0, gamesB = 0, valid = false;
  const str = String(summary || '').trim();
  if (!str || str === '0-0') return { ptsA: 0, ptsB: 0, gamesA: 0, gamesB: 0, valid: false };
  str.split(',').forEach(function(s) {
    const m = s.trim().match(/^(\d+)\s*[-:]\s*(\d+)/);
    if (m) {
      const a = parseInt(m[1], 10), b = parseInt(m[2], 10);
      ptsA += a; ptsB += b;
      if (a > b) gamesA++; else if (b > a) gamesB++;
      valid = true;
    }
  });
  return { ptsA: ptsA, ptsB: ptsB, gamesA: gamesA, gamesB: gamesB, valid: valid };
}
let currentBracketViewCat = '';

function renderCategoryPickerCards_(wrapId, modeType, onSelectFnName) {
  const wrap = document.getElementById(wrapId);
  if (!wrap) return;
  const cats = (typeof getCategoryList === 'function') ? getCategoryList() : (DB.categories || []);
  if (!cats.length) {
    wrap.innerHTML = '<div class="card" style="text-align:center; padding:28px; color:#64748b;">ยังไม่มีประเภทการแข่งขันในระบบ</div>';
    return;
  }

  const cardsHtml = cats.map(function(c) {
    const code = String(c.code || '').trim().toUpperCase();
    const name = c.name || code;
    const isD = (typeof isDoubleCategory === 'function') ? isDoubleCategory(code) : (String(c.mode || '').toUpperCase() !== 'SINGLE');
    const teamCount = (DB.players || []).filter(function(p) {
      return String(p.category || '').trim().toUpperCase() === code;
    }).length;
    const matchList = (DB.matches || []).filter(function(m) {
      return String(m.category || '').trim().toUpperCase() === code;
    });
    const finCount = matchList.filter(function(m) { return m.status === 'Finished'; }).length;
    const subStat = modeType === 'STANDINGS'
      ? ('ทีมลงทะเบียน ' + teamCount + ' ทีม • แข่งแล้ว ' + finCount + '/' + matchList.length + ' คู่')
      : ('ทั้งหมด ' + matchList.length + ' คู่ • จบแล้ว ' + finCount + ' คู่');

    return '<div class="cat-picker-card" onclick="' + onSelectFnName + '(\'' + esc(code) + '\')">' +
      '<div class="cat-picker-top">' +
        '<span class="cat-picker-code">' + esc(code) + '</span>' +
        '<span class="cat-picker-mode">' + (isD ? 'คู่ (2 คน)' : 'เดี่ยว (1 คน)') + '</span>' +
      '</div>' +
      '<div class="cat-picker-name">' + esc(name) + '</div>' +
      '<div class="cat-picker-stat">' + esc(subStat) + '</div>' +
      '<div class="cat-picker-cta">เข้าดูข้อมูล →</div>' +
    '</div>';
  }).join('');

  wrap.innerHTML = '<div class="cat-picker-grid">' + cardsHtml + '</div>';
}

function brSelectCategory(catCode) {
  currentBracketViewCat = String(catCode || '').trim().toUpperCase();
  const sel = document.getElementById('bracketCatFilter');
  if (sel) {
    let hasOpt = false;
    for (let i = 0; i < sel.options.length; i++) {
      if (String(sel.options[i].value).toUpperCase() === currentBracketViewCat) { hasOpt = true; break; }
    }
    if (!hasOpt) {
      const opt = document.createElement('option');
      opt.value = currentBracketViewCat;
      opt.text = currentBracketViewCat;
      sel.appendChild(opt);
    }
    sel.value = currentBracketViewCat;
  }
  if (typeof renderBracketAndLogs === 'function') renderBracketAndLogs();
}

function brBackToCategories() {
  currentBracketViewCat = '';
  if (typeof renderBracketAndLogs === 'function') renderBracketAndLogs();
}

function stSelectCategory(catCode) {
  currentStandingsCat = String(catCode || '').trim().toUpperCase();
  renderStandings(currentStandingsCat);
}

function stBackToCategories() {
  currentStandingsCat = '';
  renderStandings('');
}
function renderStandings(catFilter, btnEl) {
  if (typeof catFilter === 'string') currentStandingsCat = catFilter;
  const cf = String(currentStandingsCat || '').trim().toUpperCase();

  const ovWrap = document.getElementById('standingsOverviewWrap');
  const detailBar = document.getElementById('standingsDetailBar');
  const toolbar = document.getElementById('stFilterToolbar');
  const printBtn = document.getElementById('stPrintBtn');
  const wrap = document.getElementById('standingsGroupsGrid');
  if (!wrap) return;

  // ถ้ายังไม่เลือกประเภท (หรือเป็น ALL) ให้แสดงหน้าเลือกประเภทก่อน
  if (!cf || cf === 'ALL') {
    if (ovWrap) { ovWrap.style.display = 'block'; renderCategoryPickerCards_('standingsOverviewWrap', 'STANDINGS', 'stSelectCategory'); }
    if (detailBar) detailBar.style.display = 'none';
    if (toolbar) toolbar.style.display = 'none';
    if (printBtn) printBtn.style.display = 'none';
    wrap.style.display = 'none';
    wrap.innerHTML = '';
    return;
  }

  const qCfg = (typeof getCatQualifyConfig_ === 'function')
    ? getCatQualifyConfig_(cf)
    : { qualifyPerGroup: 2, bestExtraCount: 0, extraRank: 3, thirdPlaceMatch: false };
  const canManage = (typeof isManagerRole_ === 'function') ? isManagerRole_() : false;

  if (ovWrap) ovWrap.style.display = 'none';
  if (toolbar) toolbar.style.display = 'flex';
  if (printBtn) printBtn.style.display = 'inline-flex';
  wrap.style.display = '';

  // อัปเดตแถบคำอธิบายอันดับเข้ารอบให้ตรงกับค่าที่ตั้งไว้ของรุ่นนั้น
  const legendEl = document.getElementById('stQualifyLegend');
  if (legendEl) {
    const legParts = [];
    if (qCfg.qualifyPerGroup >= 1) legParts.push('<span>🟡 อันดับ 1 เข้ารอบ</span>');
    if (qCfg.qualifyPerGroup >= 2) legParts.push('<span>🔵 อันดับ 2 เข้ารอบ</span>');
    if (qCfg.qualifyPerGroup === 3) legParts.push('<span>🟣 อันดับ 3 เข้ารอบ</span>');
    else if (qCfg.qualifyPerGroup >= 4) legParts.push('<span>🟣 อันดับ 3–' + qCfg.qualifyPerGroup + ' เข้ารอบ</span>');
    if (qCfg.bestExtraCount > 0) {
      legParts.push('<span style="color:#15803d;">🟢 อันดับ ' + qCfg.extraRank + ' ดีสุด ' + qCfg.bestExtraCount + ' ทีมเข้ารอบ</span>');
    }
    legParts.push('<span style="color:#64748b; font-weight:600;">🥉 อันดับ 3 ร่วม</span>');
    legendEl.innerHTML = legParts.join('');
  }

  const groupsMap = {};
  const lockedCats = {};
  const lockedGroupsByCat = {};

  // 1) ดึงรายชื่อกลุ่มและทีมตั้งต้นจากผลจับฉลากที่ยืนยันแล้ว (Categories.groupLockJson)
  (DB.categories || []).forEach(function(catObj) {
    const catCode = String((catObj && catObj.code) || '').trim().toUpperCase();
    if (!catCode) return;
    if (cf !== 'ALL' && catCode !== cf) return;
    const lockObj = (typeof gdParseLockJson_ === 'function') ? gdParseLockJson_(catCode) : null;
    if (!lockObj || lockObj.locked !== true || !lockObj.groups || typeof lockObj.groups !== 'object') return;

    const groupKeys = Object.keys(lockObj.groups).sort();
    if (!groupKeys.length) return;

    lockedCats[catCode] = true;
    lockedGroupsByCat[catCode] = [];
    const isD = isDoubleCategory(catCode);

    groupKeys.forEach(function(gk) {
      const ch = String(gk).replace(/^G/i, '') || gk;
      const gName = 'รอบแบ่งกลุ่ม Group ' + ch;
      const key = catCode + '||' + gName;
      const g = { cat: catCode, group: gName, teams: {} };
      groupsMap[key] = g;
      lockedGroupsByCat[catCode].push(g);

      const items = Array.isArray(lockObj.groups[gk]) ? lockObj.groups[gk] : [];
      items.forEach(function(it, idx) {
        const liveP = (DB.players || []).find(function(p) {
          return String(p.id || '') === String(it.id || '') &&
            String(p.category || '').trim().toUpperCase() === catCode;
        });
        const rawClean = liveP
          ? (isD && liveP.name2 ? (liveP.name1 + ' / ' + liveP.name2) : (liveP.name1 || it.playersText || '-'))
          : (it.playersText || it.teamLabel || '-');
        const det = getTeamDetailsFromPlayers(
          rawClean,
          liveP ? liveP.avatar1 : '',
          liveP ? liveP.avatar2 : '',
          catCode
        );
        const fullPlayers = (isD && det && det.p2) ? (det.p1 + ' / ' + det.p2) : ((det && det.p1) || rawClean);
        const clubVal = (det && det.club && det.club !== 'อิสระ' && det.club !== '-')
          ? det.club
          : ((liveP && liveP.club) || it.teamLabel || 'อิสระ');
        const tId = String((liveP && liveP.teamId) || it.teamId || '');
        const av1 = (det && det.av1) || ('https://api.dicebear.com/7.x/avataaars/svg?seed=' + encodeURIComponent(rawClean || ('p' + idx)));
        const av2 = (det && det.av2) || '';
        const matchKeys = [rawClean, fullPlayers, it.playersText || '']
          .map(function(s) { return stripSeedBadge_(String(s || '')).trim().toLowerCase(); })
          .filter(Boolean);
        const entryKey = tId || (String(it.id || '') + '-' + idx);

        g.teams[entryKey] = {
          teamId: tId,
          matchKeys: matchKeys,
          club: clubVal,
          players: fullPlayers,
          p2: (det && det.p2) || '',
          av1: av1,
          av2: av2,
          isDouble: isD,
          played: 0,
          win: 0,
          loss: 0,
          pf: 0,
          pa: 0,
          diff: 0,
          pts: 0
        };
      });
    });
  });

  const findLockedTeamInGroup = function(g, rawName, rawTeamId) {
    const tid = String(rawTeamId || '').trim();
    const cn = stripSeedBadge_(rawName || '').trim().toLowerCase();
    const keys = Object.keys(g.teams);
    for (let i = 0; i < keys.length; i++) {
      const tm = g.teams[keys[i]];
      if (tid && tm.teamId && tid === tm.teamId) return tm;
      if (cn && tm.matchKeys && tm.matchKeys.indexOf(cn) !== -1) return tm;
    }
    return null;
  };

  // 2) นับคะแนนจากแมตช์รอบแบ่งกลุ่มที่รับรองผลแล้ว
  const filtered = (DB.matches || []).filter(function(m) {
    if (!m || m.teamA === 'BYE' || m.teamB === 'BYE') return false;
    const rd = String(m.round || '').toLowerCase();
    const isGrp = rd.indexOf('กลุ่ม') !== -1 || rd.indexOf('group') !== -1 || String(m.stage || '').toUpperCase() === 'GROUP';
    if (!isGrp) return false;
    const mCat = String(m.category || '').trim().toUpperCase();
    return cf === 'ALL' || mCat === cf;
  });

  filtered.forEach(function(m) {
    const mCat = String(m.category || '').trim().toUpperCase();
    const isCert = String(m.certified || '').trim().toLowerCase() === 'yes';
    let tA = null;
    let tB = null;

    if (lockedCats[mCat]) {
      if (!isCert) return;
      const gList = lockedGroupsByCat[mCat] || [];
      for (let gi = 0; gi < gList.length; gi++) {
        const candA = findLockedTeamInGroup(gList[gi], m.teamA, m.teamAId);
        const candB = findLockedTeamInGroup(gList[gi], m.teamB, m.teamBId);
        if (candA && candB && candA !== candB) {
          tA = candA;
          tB = candB;
          break;
        }
      }
      if (!tA || !tB) return;
    } else {
      const gName = String(m.round || 'ตารางรวม').trim();
      const key = mCat + '||' + gName;
      if (!groupsMap[key]) groupsMap[key] = { cat: mCat, group: gName, teams: {} };
      const g = groupsMap[key];

      const ensureTeam = function(name, fb1, fb2) {
        const clean = stripSeedBadge_(name);
        if (!clean || clean.indexOf('รอผู้ชนะ') !== -1 || clean.indexOf('ผู้แพ้') !== -1) return null;
        if (!g.teams[clean]) {
          const det = getTeamDetailsFromPlayers(clean, fb1, fb2, m.category);
          const isD = isDoubleCategory(m.category);
          const fullPlayers = (isD && det.p2) ? (det.p1 + ' / ' + det.p2) : (det.p1 || clean);
          g.teams[clean] = {
            club: det.club || 'อิสระ',
            players: fullPlayers,
            p2: det.p2 || '',
            av1: det.av1,
            av2: det.av2,
            isDouble: isD,
            played: 0,
            win: 0,
            loss: 0,
            pf: 0,
            pa: 0,
            diff: 0,
            pts: 0
          };
        }
        return g.teams[clean];
      };

      tA = ensureTeam(m.teamA, m.avatarA1, m.avatarA2);
      tB = ensureTeam(m.teamB, m.avatarB1, m.avatarB2);
    }

    if (isCert && tA && tB) {
      const sc = parseScoreSummaryPoints(m.scoreSummary);
      let ws = '';
      if (stripSeedBadge_(m.winnerName) === stripSeedBadge_(m.teamA)) ws = 'A';
      else if (stripSeedBadge_(m.winnerName) === stripSeedBadge_(m.teamB)) ws = 'B';
      else if (sc.valid) ws = sc.gamesA > sc.gamesB ? 'A' : (sc.gamesB > sc.gamesA ? 'B' : '');

      if (ws === 'A' || ws === 'B') {
        tA.played++; tB.played++;
        tA.pf += sc.ptsA; tA.pa += sc.ptsB;
        tB.pf += sc.ptsB; tB.pa += sc.ptsA;
        tA.diff = tA.pf - tA.pa;
        tB.diff = tB.pf - tB.pa;
        if (ws === 'A') { tA.win++; tA.pts += 2; tB.loss++; }
        else { tB.win++; tB.pts += 2; tA.loss++; }
      }
    }
  });

  const groupMapKeys = Object.keys(groupsMap).sort();

  // อัปเดตแถบหัวประเภท พร้อมสรุปจำนวนทีมเข้ารอบและปุ่มลัดปรับเงื่อนไข
  if (detailBar) {
    const catLbl = (typeof getCategoryLabel_ === 'function') ? getCategoryLabel_(cf) : cf;
    const isD = (typeof isDoubleCategory === 'function') ? isDoubleCategory(cf) : true;
    const gCnt = groupMapKeys.length;
    const totalQ = gCnt > 0 ? ((gCnt * qCfg.qualifyPerGroup) + (gCnt > 1 ? qCfg.bestExtraCount : 0)) : 0;
    const qDesc = 'เข้ารอบกลุ่มละ ' + qCfg.qualifyPerGroup + ' ทีม' +
      (qCfg.bestExtraCount > 0 ? (' + อันดับ ' + qCfg.extraRank + ' ดีสุด ' + qCfg.bestExtraCount + ' ทีม') : '') +
      (totalQ > 0 ? (' (รวม ' + totalQ + ' ทีม)') : '');
    detailBar.style.display = 'flex';
    detailBar.innerHTML =
      '<button type="button" class="btn btn-outline btn-sm" onclick="stBackToCategories()">← กลับหน้าประเภท</button>' +
      '<div style="flex:1; min-width:180px;">' +
        '<div class="cat-detail-title">ประเภท ' + esc(catLbl) + '</div>' +
        '<div class="cat-detail-sub">' + (isD ? 'คู่ (2 คน)' : 'เดี่ยว (1 คน)') + ' • ' + esc(qDesc) + '</div>' +
      '</div>' +
      (canManage
        ? '<button type="button" class="btn btn-outline btn-sm" onclick="editCategoryByCode(\'' + esc(cf) + '\')">⚙️ ปรับจำนวนเข้ารอบ</button>'
        : '');
  }

  if (!groupMapKeys.length) {
    wrap.innerHTML = '<div class="card" style="text-align:center; padding:32px; color:#64748b; grid-column:1/-1;">ยังไม่มีกลุ่มหรือแมตช์รอบแบ่งกลุ่มในรุ่นที่เลือก</div>';
    return;
  }

  const teamSort = function(a, b) {
    return b.win - a.win || b.diff - a.diff || b.pf - a.pf || b.played - a.played || a.players.localeCompare(b.players);
  };

  // จัดเรียงอันดับในแต่ละกลุ่มก่อน เพื่อคัดโควต้าอันดับถัดไปที่ดีที่สุดข้ามทุกกลุ่ม
  const sortedGroups = groupMapKeys.map(function(key) {
    const g = groupsMap[key];
    const arr = Object.keys(g.teams).map(function(k) { return g.teams[k]; }).sort(teamSort);
    return { key: key, g: g, arr: arr };
  });

  if (qCfg.bestExtraCount > 0 && sortedGroups.length > 1) {
    const extraIdx = qCfg.qualifyPerGroup; // 0-based index ของอันดับถัดไป
    const candidates = [];
    sortedGroups.forEach(function(sg) {
      if (sg.arr[extraIdx]) candidates.push(sg.arr[extraIdx]);
    });
    candidates.sort(teamSort);
    candidates.slice(0, qCfg.bestExtraCount).forEach(function(tm, idx) {
      tm.isBestExtra = true;
      tm.bestExtraNo = idx + 1;
    });
  }

  wrap.innerHTML = sortedGroups.map(function(sg) {
    const g = sg.g;
    const arr = sg.arr;
    const rows = arr.map(function(t, i) {
      const r = i + 1;
      const isAutoQ = r <= qCfg.qualifyPerGroup;
      const isExtraQ = !!t.isBestExtra;

      let rowCls = '';
      let rowStyle = '';
      let badgeCls = '';
      let badgeStyle = '';

      if (isAutoQ) {
        if (r === 1) { rowCls = 'rank-1'; badgeCls = 'r1'; }
        else if (r === 2) { rowCls = 'rank-2'; badgeCls = 'r2'; }
        else {
          rowStyle = ' style="background:#f5f3ff;"';
          badgeStyle = ' style="background:#7c3aed; color:#ffffff;"';
        }
      } else if (isExtraQ) {
        rowStyle = ' style="background:#f0fdf4;"';
        badgeStyle = ' style="background:#16a34a; color:#ffffff;"';
      }

      const extraPill = isExtraQ
        ? ' <span style="display:inline-block; margin-left:4px; padding:1px 6px; border-radius:999px; font-size:0.65rem; font-weight:700; background:#dcfce7; color:#15803d; border:1px solid #86efac;">✓ ดีสุด #' + t.bestExtraNo + '</span>'
        : '';

      const dCls = t.diff > 0 ? 'st-diff-pos' : (t.diff < 0 ? 'st-diff-neg' : '');
      const avHtml = '<span class="tm-av"><img src="' + esc(t.av1) + '" alt="">' +
        (t.isDouble && t.p2 ? '<img src="' + esc(t.av2) + '" alt="">' : '') + '</span>';
      const safeCat = String(g.cat || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const safeGrp = String(g.group || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const safeTid = String(t.teamId || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const safePl = String(t.players || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const safeClub = String(t.club || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      return '<tr class="st-row-clickable ' + rowCls + '"' + rowStyle + ' title="คลิกเพื่อดูประวัติการแข่งขันเป็นเซตและสกอร์" onclick="openTeamStandingsHistory(\'' + esc(safeCat) + '\', \'' + esc(safeGrp) + '\', \'' + esc(safeTid) + '\', \'' + esc(safePl) + '\', \'' + esc(safeClub) + '\')">' +
        '<td><span class="st-rank-badge ' + badgeCls + '"' + badgeStyle + '>' + r + '</span></td>' +
        '<td class="col-team"><div class="tm">' + avHtml + '<div class="tm-text"><b>' + esc(t.club !== 'อิสระ' ? t.club : t.players) + extraPill + '</b>' +
        '<span class="tm-names">' + esc(t.players) + '</span></div></div></td>' +
        '<td>' + t.played + '</td><td style="color:#059669; font-weight:800;">' + t.win + '</td><td style="color:#dc2626;">' + t.loss + '</td>' +
        '<td class="' + dCls + '">' + (t.diff > 0 ? '+' + t.diff : t.diff) + '</td>' +
        '<td style="font-weight:900; color:#0b1120;">' + t.pts + '</td></tr>';
    }).join('');
    return '<div class="st-group-card"><div class="st-group-head"><div class="st-group-title">' + esc(g.group) + ' (' + esc(g.cat) + ')</div><span class="badge badge-navy">' + arr.length + ' ทีม</span></div>' +
      '<table class="st-table"><thead><tr><th>#</th><th class="col-team">ทีม / นักกีฬา</th><th>แข่ง</th><th>ชนะ</th><th>แพ้</th><th>ได้เสีย</th><th>แต้ม</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }).join('');
}
function openTeamStandingsHistory(catCode, groupName, teamId, playersText, clubName) {
  const titleEl = document.getElementById('stTeamHistoryTitle');
  const subEl = document.getElementById('stTeamHistorySub');
  const bodyEl = document.getElementById('stTeamHistoryBody');
  if (!bodyEl) return;

  const targetCat = String(catCode || '').trim().toUpperCase();
  const targetTid = String(teamId || '').trim();
  const targetNorm = stripSeedBadge_(playersText || '').trim().toLowerCase();
  const isD = isDoubleCategory(targetCat);
  const myDet = getTeamDetailsFromPlayers(playersText, '', '', targetCat) || {};
  const myDisplayName = (clubName && clubName !== 'อิสระ' && clubName !== '-') ? clubName : (playersText || '-');

  const renderAvatarsHtml = function(det, fallbackName, sizeCls) {
    const cls = sizeCls || '';
    const av1 = (det && det.av1) ? det.av1 : ('https://api.dicebear.com/7.x/avataaars/svg?seed=' + encodeURIComponent(fallbackName || 'p1'));
    const hasP2 = isD && det && det.p2;
    const av2 = hasP2
      ? (det.av2 || ('https://api.dicebear.com/7.x/avataaars/svg?seed=' + encodeURIComponent(det.p2)))
      : '';
    return '<div class="st-av-stack ' + cls + '">' +
      '<img src="' + esc(av1) + '" alt="" onerror="this.style.visibility=\'hidden\'">' +
      (hasP2 ? '<img src="' + esc(av2) + '" alt="" onerror="this.style.visibility=\'hidden\'">' : '') +
    '</div>';
  };

  if (titleEl) titleEl.innerText = '📊 ประวัติการแข่งขัน';
  if (subEl) subEl.innerText = (groupName || 'รอบแบ่งกลุ่ม') + ' • ประเภท ' + targetCat;

  const isTargetSide = function(rawTid, rawName) {
    if (targetTid && String(rawTid || '').trim() === targetTid) return true;
    const cn = stripSeedBadge_(rawName || '').trim().toLowerCase();
    return !!(targetNorm && cn && cn === targetNorm);
  };

  // ดึงแมตช์รอบแบ่งกลุ่มทั้งหมดของทีมนี้
  const teamMatches = (DB.matches || []).filter(function(m) {
    if (!m || m.teamA === 'BYE' || m.teamB === 'BYE') return false;
    if (String(m.category || '').trim().toUpperCase() !== targetCat) return false;
    const rd = String(m.round || '').toLowerCase();
    const isGrp = rd.indexOf('กลุ่ม') !== -1 || rd.indexOf('group') !== -1 || String(m.stage || '').toUpperCase() === 'GROUP';
    if (!isGrp) return false;
    return isTargetSide(m.teamAId, m.teamA) || isTargetSide(m.teamBId, m.teamB);
  });

  const heroHtml =
    '<div class="st-hist-hero">' +
      renderAvatarsHtml(myDet, playersText || myDisplayName, 'is-lg') +
      '<div class="st-hist-hero-info">' +
        '<div class="st-hist-hero-name">' + esc(myDisplayName) + '</div>' +
        '<div class="st-hist-hero-players">' + esc(playersText || '-') + '</div>' +
        '<div class="st-hist-hero-tags">' +
          '<span class="st-hero-tag">' + esc(groupName || 'รอบแบ่งกลุ่ม') + '</span>' +
          '<span class="st-hero-tag is-cat">' + esc(targetCat) + '</span>' +
        '</div>' +
      '</div>' +
    '</div>';

  if (!teamMatches.length) {
    bodyEl.innerHTML = heroHtml +
      '<div class="st-hist-empty">ยังไม่มีรายการแข่งขันรอบแบ่งกลุ่มของทีมนี้</div>';
    if (typeof smOpenModal_ === 'function') smOpenModal_('stTeamHistoryModal');
    else { const el = document.getElementById('stTeamHistoryModal'); if (el) { el.classList.add('show'); el.style.display = 'flex'; } }
    return;
  }

  let winCnt = 0, lossCnt = 0, totalPF = 0, totalPA = 0;

  const cardsHtml = teamMatches.map(function(m) {
    const amA = isTargetSide(m.teamAId, m.teamA);
    const oppRaw = amA ? (m.teamB || '-') : (m.teamA || '-');
    const oppClean = stripSeedBadge_(oppRaw);
    const oppDet = getTeamDetailsFromPlayers(
      oppClean,
      amA ? m.avatarB1 : m.avatarA1,
      amA ? m.avatarB2 : m.avatarA2,
      targetCat
    ) || {};
    const oppClub = (oppDet.club && oppDet.club !== 'อิสระ' && oppDet.club !== '-') ? oppDet.club : oppClean;
    const isCert = String(m.certified || '').trim().toLowerCase() === 'yes';
    const isFin = m.status === 'Finished';
    const isLive = m.status === 'Live';

    // แยกสกอร์เป็นรายเซตจาก liveJson (ถ้ามี) หรือ fallback จาก scoreSummary
    let sets = [];
    if (m.liveJson) {
      try {
        const lj = typeof m.liveJson === 'string' ? JSON.parse(m.liveJson) : m.liveJson;
        if (lj && Array.isArray(lj.games)) {
          lj.games.forEach(function(g, idx) {
            const sa = Number(g.a || 0), sb = Number(g.b || 0);
            sets.push({ no: idx + 1, my: amA ? sa : sb, opp: amA ? sb : sa, ongoing: !!g.ongoing });
          });
        }
        if (lj && !lj.isOver && (Number(lj.scoreA || 0) > 0 || Number(lj.scoreB || 0) > 0 || isLive)) {
          const sa = Number(lj.scoreA || 0), sb = Number(lj.scoreB || 0);
          sets.push({ no: sets.length + 1, my: amA ? sa : sb, opp: amA ? sb : sa, ongoing: true });
        }
      } catch (e) {}
    }
    if (!sets.length && m.scoreSummary && m.scoreSummary !== '0-0') {
      const re = /(\d+)\s*[-–:]\s*(\d+)/g;
      let mt, idx = 1;
      while ((mt = re.exec(String(m.scoreSummary))) !== null) {
        const sa = parseInt(mt[1], 10), sb = parseInt(mt[2], 10);
        sets.push({ no: idx++, my: amA ? sa : sb, opp: amA ? sb : sa, ongoing: false });
      }
    }

    let cardTone = 'is-wait';
    let resultBadge = '<span class="st-hist-badge is-wait">รอแข่งขัน</span>';
    if (isLive) {
      cardTone = 'is-live';
      resultBadge = '<span class="st-hist-badge is-live">● กำลังแข่งขัน</span>';
    } else if (isFin) {
      const myName = amA ? stripSeedBadge_(m.teamA || '') : stripSeedBadge_(m.teamB || '');
      const wName = stripSeedBadge_(m.winnerName || '');
      const isWin = (wName && wName === myName) || (sets.length > 0 && sets.filter(function(s) { return s.my > s.opp; }).length > sets.filter(function(s) { return s.opp > s.my; }).length);
      if (isCert) {
        if (isWin) winCnt++; else lossCnt++;
        sets.forEach(function(s) { if (!s.ongoing) { totalPF += s.my; totalPA += s.opp; } });
      }
      cardTone = isWin ? 'is-win' : 'is-loss';
      resultBadge = isWin
        ? '<span class="st-hist-badge is-win">ชนะ' + (isCert ? ' ✓' : ' (รอรับรอง)') + '</span>'
        : '<span class="st-hist-badge is-loss">แพ้' + (isCert ? ' ✓' : ' (รอรับรอง)') + '</span>';
    }

    const setsHtml = sets.length
      ? sets.map(function(s) {
          const sCls = s.ongoing ? 'is-live' : (s.my > s.opp ? 'is-win' : (s.my < s.opp ? 'is-loss' : ''));
          return '<div class="st-set-pill ' + sCls + '">' +
            '<span class="st-set-lbl">เซต ' + s.no + (s.ongoing ? ' • สด' : '') + '</span>' +
            '<b class="tabular-nums">' + s.my + ' <em>-</em> ' + s.opp + '</b>' +
          '</div>';
        }).join('')
      : '<span class="st-no-score">ยังไม่มีสกอร์</span>';

    return '<div class="st-hist-card ' + cardTone + '">' +
      '<div class="st-hist-top">' +
        '<span class="st-hist-mid">' + esc(m.matchId) + '</span>' +
        '<span class="st-hist-meta">' + esc(m.court || 'คิวรอ') + ' • ' + esc(m.time || '-') + (isCert ? ' • รับรองผลแล้ว' : '') + '</span>' +
        resultBadge +
      '</div>' +
      '<div class="st-hist-opp-row">' +
        renderAvatarsHtml(oppDet, oppClean, 'is-sm') +
        '<div class="st-hist-opp-txt">' +
          '<div class="st-hist-vs-lbl">พบกับ</div>' +
          '<div class="st-hist-opp-name">' + esc(oppClub) + '</div>' +
          (oppClub !== oppClean ? '<div class="st-hist-opp-pl">' + esc(oppClean) + '</div>' : '') +
        '</div>' +
      '</div>' +
      '<div class="st-sets-row">' + setsHtml + '</div>' +
    '</div>';
  }).join('');

  const diff = totalPF - totalPA;
  const summaryHtml =
    '<div class="st-hist-sum">' +
      '<div><span>แมตช์ทั้งหมด</span><b>' + teamMatches.length + '</b></div>' +
      '<div class="is-win"><span>ชนะ (รับรองแล้ว)</span><b>' + winCnt + '</b></div>' +
      '<div class="is-loss"><span>แพ้ (รับรองแล้ว)</span><b>' + lossCnt + '</b></div>' +
      '<div><span>ได้ / เสีย (ผลต่าง)</span><b>' + totalPF + '-' + totalPA + ' <em>(' + (diff > 0 ? '+' + diff : diff) + ')</em></b></div>' +
    '</div>';

  bodyEl.innerHTML = heroHtml + summaryHtml + '<div class="st-hist-list">' + cardsHtml + '</div>';

  if (typeof smOpenModal_ === 'function') {
    smOpenModal_('stTeamHistoryModal');
  } else {
    const el = document.getElementById('stTeamHistoryModal');
    if (el) { el.classList.add('show'); el.style.display = 'flex'; }
  }
}
let ASE_STATE = { matchId: '', teamA: '', teamB: '', games: [{ a: 0, b: 0 }], winnerSide: '' };

function openAdminScoreEditModal(matchId) {
  if (!currentUser || String(currentUser.role || '').toUpperCase() !== 'ADMIN') {
    showToast('เฉพาะแอดมินเท่านั้นที่แก้ไขสกอร์ได้', 'error');
    return;
  }
  const m = (DB.matches || []).find(function(x) { return String(x.matchId) === String(matchId); });
  if (!m) return;
  if (String(m.certified || '').toLowerCase() === 'yes') {
    showToast('กรุณากดปลดล็อกแมตช์ก่อนแก้ไขสกอร์', 'warning');
    return;
  }

  let games = [];
  if (m.liveJson) {
    try {
      const lj = typeof m.liveJson === 'string' ? JSON.parse(m.liveJson) : m.liveJson;
      if (lj && Array.isArray(lj.games)) {
        games = lj.games.map(function(g) { return { a: Number(g.a || 0), b: Number(g.b || 0) }; });
      }
    } catch (e) {}
  }
  if (!games.length && m.scoreSummary && m.scoreSummary !== '0-0') {
    const re = /(\d+)\s*[-–:]\s*(\d+)/g;
    let mt;
    while ((mt = re.exec(String(m.scoreSummary))) !== null) {
      games.push({ a: parseInt(mt[1], 10), b: parseInt(mt[2], 10) });
    }
  }
  if (!games.length) games = [{ a: 0, b: 0 }];

  const wName = stripSeedBadge_(m.winnerName || '');
  let wSide = '';
  if (wName && wName === stripSeedBadge_(m.teamA || '')) wSide = 'A';
  else if (wName && wName === stripSeedBadge_(m.teamB || '')) wSide = 'B';

  ASE_STATE = {
    matchId: m.matchId,
    teamA: stripSeedBadge_(m.teamA || 'ทีม A'),
    teamB: stripSeedBadge_(m.teamB || 'ทีม B'),
    games: games,
    winnerSide: wSide
  };

  document.getElementById('aseTitle').innerText = '✏️ แก้ไขสกอร์: ' + m.matchId;
  document.getElementById('aseSub').innerText = (m.round || '') + ' • ประเภท ' + (m.category || '');
  renderAdminScoreEditBody_();
  if (typeof smOpenModal_ === 'function') smOpenModal_('adminScoreEditModal');
  else { const el = document.getElementById('adminScoreEditModal'); if (el) { el.classList.add('show'); el.style.display = 'flex'; } }
}

function aseAddSet_() {
  if (ASE_STATE.games.length >= 5) return;
  ASE_STATE.games.push({ a: 0, b: 0 });
  renderAdminScoreEditBody_();
}

function aseRemoveSet_(idx) {
  if (ASE_STATE.games.length <= 1) return;
  ASE_STATE.games.splice(idx, 1);
  aseAutoDetectWinner_();
  renderAdminScoreEditBody_();
}

function aseAutoDetectWinner_() {
  let gA = 0, gB = 0;
  ASE_STATE.games.forEach(function(g) {
    if (Number(g.a) > Number(g.b)) gA++;
    else if (Number(g.b) > Number(g.a)) gB++;
  });
  if (gA > gB) ASE_STATE.winnerSide = 'A';
  else if (gB > gA) ASE_STATE.winnerSide = 'B';
  else ASE_STATE.winnerSide = '';
  const sel = document.getElementById('aseWinnerSelect');
  if (sel) sel.value = ASE_STATE.winnerSide || '';
}

function renderAdminScoreEditBody_() {
  const body = document.getElementById('aseBody');
  if (!body) return;

  const setRows = ASE_STATE.games.map(function(g, i) {
    return '<div class="ase-set-row">' +
      '<span class="ase-set-lbl">เซต ' + (i + 1) + '</span>' +
      '<input type="number" min="0" max="99" class="form-control ase-num" value="' + g.a + '" oninput="ASE_STATE.games[' + i + '].a=Number(this.value)||0; aseAutoDetectWinner_();">' +
      '<span class="ase-dash">-</span>' +
      '<input type="number" min="0" max="99" class="form-control ase-num" value="' + g.b + '" oninput="ASE_STATE.games[' + i + '].b=Number(this.value)||0; aseAutoDetectWinner_();">' +
      (ASE_STATE.games.length > 1
        ? '<button type="button" class="btn btn-danger btn-sm" onclick="aseRemoveSet_(' + i + ')">ลบ</button>'
        : '<span></span>') +
    '</div>';
  }).join('');

  body.innerHTML =
    '<div class="ase-teams-head">' +
      '<div><small>ทีม A</small><b>' + esc(ASE_STATE.teamA) + '</b></div>' +
      '<span class="ase-vs">VS</span>' +
      '<div><small>ทีม B</small><b>' + esc(ASE_STATE.teamB) + '</b></div>' +
    '</div>' +
    '<div class="ase-sets-box">' + setRows + '</div>' +
    '<div style="display:flex; justify-content:flex-end; margin-bottom:10px;">' +
      '<button type="button" class="btn btn-outline btn-sm" onclick="aseAddSet_()">+ เพิ่มเซต</button>' +
    '</div>' +
    '<div class="form-group">' +
      '<label class="field-label">ทีมผู้ชนะ</label>' +
      '<select id="aseWinnerSelect" class="form-control" onchange="ASE_STATE.winnerSide=this.value">' +
        '<option value="">-- คำนวณอัตโนมัติจากจำนวนเซต --</option>' +
        '<option value="A"' + (ASE_STATE.winnerSide === 'A' ? ' selected' : '') + '>ทีม A: ' + esc(ASE_STATE.teamA) + '</option>' +
        '<option value="B"' + (ASE_STATE.winnerSide === 'B' ? ' selected' : '') + '>ทีม B: ' + esc(ASE_STATE.teamB) + '</option>' +
      '</select>' +
    '</div>' +
    '<div class="form-group">' +
      '<label class="field-label">เหตุผลในการแก้ไขสกอร์</label>' +
      '<input type="text" id="aseReasonInput" class="form-control" placeholder="เช่น แก้ไขคะแนนผิดพลาดหลังตรวจสอบใบสกอร์" value="แอดมินแก้ไขสกอร์หลังปลดล็อก">' +
    '</div>' +
    '<div style="display:flex; justify-content:flex-end; gap:8px; margin-top:12px;">' +
      '<button type="button" class="btn btn-outline" onclick="closeModal(\'adminScoreEditModal\')">ยกเลิก</button>' +
      '<button type="button" class="btn btn-success" onclick="submitAdminScoreEdit()">💾 บันทึกสกอร์ใหม่</button>' +
    '</div>';
}

function submitAdminScoreEdit() {
  const reason = ((document.getElementById('aseReasonInput') || {}).value || '').trim();
  const winnerSide = ((document.getElementById('aseWinnerSelect') || {}).value || ASE_STATE.winnerSide || '').trim();
  const payload = {
    matchId: ASE_STATE.matchId,
    games: ASE_STATE.games,
    winnerSide: winnerSide,
    reason: reason
  };
  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      if (!res || !res.ok) {
        showToast((res && res.message) || 'แก้ไขสกอร์ไม่สำเร็จ', 'error');
        return;
      }
      if (res.data && typeof handleServerResponse === 'function') handleServerResponse(res.data);
      if (typeof smCloseModal_ === 'function') smCloseModal_('adminScoreEditModal');
      else closeModal('adminScoreEditModal');
      showToast('บันทึกการแก้ไขสกอร์แมตช์ ' + ASE_STATE.matchId + ' เรียบร้อยแล้ว', 'success');
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .adminEditMatchScore(payload, getToken_());
}
function changeLiveBgColor(hex) {
  liveScoreBgColor = hex;
  const pk = document.getElementById('liveBgColorPicker'); if (pk) pk.value = hex;
  const pe = document.getElementById('liveScorePage');
  if (pe) { pe.style.setProperty('--live-bg', hex); if (pe.classList.contains('tv-fullscreen')) pe.style.backgroundColor = hex; }
  renderLiveScoreboard();
}

function toggleLiveFullscreen() {
  const pe = document.getElementById('liveScorePage'), btn = document.getElementById('btnToggleLiveFullscreen');
  if (!pe) return;
  const full = pe.classList.toggle('tv-fullscreen');
  if (full) {
    pe.style.backgroundColor = liveScoreBgColor;
    if (btn) { btn.innerText = '✕ ออกจากเต็มจอ'; btn.className = 'btn btn-danger btn-sm'; }
    try { if (document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(function() {}); } catch (e) {}
  } else {
    pe.style.backgroundColor = '';
    if (btn) { btn.innerText = '⛶ เต็มจอ'; btn.className = 'btn btn-primary btn-sm'; }
    try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function() {}); } catch (e) {}
  }
}

function renderLiveScoreboard() {
  const cf = document.getElementById('liveCourtFilter'), mf = document.getElementById('liveMatchFilter'), ct = document.getElementById('liveScoreboardContainer');
  if (!cf || !mf || !ct) return;

  const all = DB.matches || [];
  const cs = {};
  all.forEach(function(m) { if (m.court && m.court !== 'ชนะบาย (BYE)') cs[m.court] = true; });
  const prevC = cf.value || 'ALL', prevM = mf.value || 'LIVE_ONLY';
  cf.innerHTML = ['ALL'].concat(Object.keys(cs)).map(function(c) {
    return '<option value="' + esc(c) + '"' + (c === prevC ? ' selected' : '') + '>' + (c === 'ALL' ? 'ทุกสนาม' : esc(c)) + '</option>';
  }).join('');

  const live = all.filter(function(m) { return m.status === 'Live'; });
  const play = all.filter(function(m) { return m.teamA !== 'BYE' && m.teamB !== 'BYE' && m.teamA.indexOf('รอผู้ชนะ') === -1 && m.teamB.indexOf('รอผู้ชนะ') === -1; });
  mf.innerHTML = '<option value="LIVE_ONLY"' + (prevM === 'LIVE_ONLY' ? ' selected' : '') + '>🔴 เฉพาะคู่กำลังแข่ง (' + live.length + ')</option>' +
    '<option value="ALL"' + (prevM === 'ALL' ? ' selected' : '') + '>📋 แสดงทุกคู่ (' + play.length + ')</option>' +
    play.map(function(m) {
      return '<option value="' + esc(m.matchId) + '"' + (prevM === m.matchId ? ' selected' : '') + '>' + esc(m.matchId) + ' (' + esc(m.court) + '): ' + esc(stripSeedBadge_(m.teamA)) + ' vs ' + esc(stripSeedBadge_(m.teamB)) + '</option>';
    }).join('');

  const flt = play.filter(function(m) {
    if (prevC !== 'ALL' && m.court !== prevC) return false;
    return prevM === 'LIVE_ONLY' ? m.status === 'Live' : (prevM === 'ALL' ? true : m.matchId === prevM);
  });

  if (!flt.length) {
    ct.innerHTML = '<div class="card" style="grid-column:1/-1; text-align:center; padding:32px; color:#64748b;">🏸 ยังไม่มีคู่ที่กำลังแข่งขัน (Live) ในขณะนี้</div>';
    return;
  }

  ct.innerHTML = flt.map(function(m) {
    const st = safeParseState(m.liveJson), isD = isDoubleCategory(m.category);
    const tA = getTeamDetailsFromPlayers(m.teamA, m.avatarA1, m.avatarA2, m.category);
    const tB = getTeamDetailsFromPlayers(m.teamB, m.avatarB1, m.avatarB2, m.category);
    const clubA = (tA && tA.club && tA.club !== 'อิสระ' && tA.club !== '-') ? tA.club : '';
    const clubB = (tB && tB.club && tB.club !== 'อิสระ' && tB.club !== '-') ? tB.club : '';

    const aA = (isD && tA.p2)
      ? '<div style="display:flex; justify-content:center; gap:6px; margin-bottom:8px;"><img class="avatar-sm" style="width:62px; height:62px; border:2.5px solid #00D1FF;" src="' + tA.av1 + '"><img class="avatar-sm" style="width:62px; height:62px; border:2.5px solid #00D1FF;" src="' + tA.av2 + '"></div>'
      : '<div style="margin-bottom:8px;"><img class="avatar-sm" style="width:72px; height:72px; border:2.5px solid #00D1FF;" src="' + tA.av1 + '"></div>';
    const aB = (isD && tB.p2)
      ? '<div style="display:flex; justify-content:center; gap:6px; margin-bottom:8px;"><img class="avatar-sm" style="width:62px; height:62px; border:2.5px solid #FACC15;" src="' + tB.av1 + '"><img class="avatar-sm" style="width:62px; height:62px; border:2.5px solid #FACC15;" src="' + tB.av2 + '"></div>'
      : '<div style="margin-bottom:8px;"><img class="avatar-sm" style="width:72px; height:72px; border:2.5px solid #FACC15;" src="' + tB.av1 + '"></div>';

    const srvA = st.serverSide === 'A';
    const srvB = st.serverSide === 'B';
    const sideStyleA = 'padding:14px 10px; border-radius:16px; border:1.5px solid ' + (srvA ? 'rgba(16,185,129,0.75)' : 'rgba(255,255,255,0.08)') + '; background:' + (srvA ? 'radial-gradient(circle at top, rgba(16,185,129,0.18), rgba(255,255,255,0.02) 72%)' : 'rgba(255,255,255,0.02)') + ';';
    const sideStyleB = 'padding:14px 10px; border-radius:16px; border:1.5px solid ' + (srvB ? 'rgba(16,185,129,0.75)' : 'rgba(255,255,255,0.08)') + '; background:' + (srvB ? 'radial-gradient(circle at top, rgba(16,185,129,0.18), rgba(255,255,255,0.02) 72%)' : 'rgba(255,255,255,0.02)') + ';';

    const cleanSummary = String(m.scoreSummary || '').trim();
    const showSummary = cleanSummary && cleanSummary !== '0-0';

    return '<div class="card live-match-card" style="background:linear-gradient(160deg, ' + liveScoreBgColor + ' 0%, #0D1F44 100%); color:#fff; border:1px solid rgba(0,209,255,0.22); margin-bottom:0; padding:16px;">' +
      '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:12px; color:#cbd5e1; font-size:0.82rem;">' +
        '<span><b style="color:#fff;">' + esc(m.court) + '</b> • ' + esc(m.category) + ' • ' + esc(m.round) + '</span>' +
        '<span style="color:#34d399; font-weight:800; background:rgba(16,185,129,0.14); border:1px solid rgba(16,185,129,0.35); padding:2px 10px; border-radius:999px; font-size:0.74rem;">● ' + esc(getThaiMatchStatusLabel_(m.status)) + '</span>' +
      '</div>' +
      '<div style="display:grid; grid-template-columns:1fr auto 1fr; align-items:center; gap:10px; text-align:center;">' +
        '<div style="' + sideStyleA + '">' +
          aA +
          (clubA ? '<div class="bw-club-tag" data-club-patched="1">' + esc(clubA) + '</div>' : '') +
          '<div data-club-patched="1" style="font-weight:700; font-size:0.96rem; line-height:1.25;">' + esc(stripSeedBadge_(m.teamA)) + '</div>' +
          '<div class="live-score-num tabular-nums" style="font-size:3.2rem; font-weight:900; color:#00D1FF; line-height:1.05; margin:6px 0;">' + st.scoreA + '</div>' +
          '<div style="font-size:0.76rem; color:#34d399; min-height:18px; font-weight:700;">' + (srvA ? '🏸 เสิร์ฟ (' + (st.scoreA % 2 === 0 ? 'ขวา' : 'ซ้าย') + ')' : '') + '</div>' +
        '</div>' +
        '<div style="padding:10px 12px; border-radius:16px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.12); min-width:78px;">' +
          '<div style="font-size:0.68rem; color:#94a3b8; font-weight:700; letter-spacing:0.08em;">SETS</div>' +
          '<div class="live-sets-num tabular-nums" style="font-size:1.75rem; font-weight:900; color:#FACC15; line-height:1.2;">' + st.setsA + ' - ' + st.setsB + '</div>' +
          (showSummary ? '<div style="font-size:0.74rem; color:#cbd5e1; margin-top:4px; font-variant-numeric:tabular-nums;">' + esc(cleanSummary) + '</div>' : '') +
        '</div>' +
        '<div style="' + sideStyleB + '">' +
          aB +
          (clubB ? '<div class="bw-club-tag" data-club-patched="1">' + esc(clubB) + '</div>' : '') +
          '<div data-club-patched="1" style="font-weight:700; font-size:0.96rem; line-height:1.25;">' + esc(stripSeedBadge_(m.teamB)) + '</div>' +
          '<div class="live-score-num tabular-nums" style="font-size:3.2rem; font-weight:900; color:#FACC15; line-height:1.05; margin:6px 0;">' + st.scoreB + '</div>' +
          '<div style="font-size:0.76rem; color:#34d399; min-height:18px; font-weight:700;">' + (srvB ? '🏸 เสิร์ฟ (' + (st.scoreB % 2 === 0 ? 'ขวา' : 'ซ้าย') + ')' : '') + '</div>' +
        '</div>' +
      '</div></div>';
  }).join('');
}
/* ============================================================================
   5. PROTECTED UI — UMPIRE CONSOLE & OFFLINE QUEUE (คงรูปแบบเดิม 100%)
   ============================================================================ */

function loadOfflineQueue_() {
  try { return JSON.parse(localStorage.getItem(OFFLINE_SCORE_QUEUE_KEY_V2) || '[]'); }
  catch (e) { return []; }
}

function saveOfflineQueue_(q) {
  try { localStorage.setItem(OFFLINE_SCORE_QUEUE_KEY_V2, JSON.stringify(q)); } catch (e) {}
}

function pushMatchUpdateToSheet(m) {
  lastScoreActionTime = Date.now();
  const payload = {
    matchId: m.matchId,
    status: m.status,
    winnerName: m.winnerName || '',
    scoreSummary: m.scoreSummary || '0-0',
    liveJson: m.liveJson || '',
    clientSeq: Date.now()
  };
  const q = loadOfflineQueue_().filter(function(x) { return String(x.matchId) !== String(payload.matchId); });
  q.push(payload);
  saveOfflineQueue_(q);

  updateSyncBadge_(navigator.onLine ? '💾 รอบันทึกคะแนน...' : '📴 ออฟไลน์ (เก็บคะแนนในเครื่องแล้ว)', navigator.onLine ? 'syncing' : 'offline');
  if (saveDebounceTimer) clearTimeout(saveDebounceTimer);
  if (m.status === 'Finished') {
    flushOfflineScoreQueue();
  } else {
    saveDebounceTimer = setTimeout(flushOfflineScoreQueue, 350);
  }
}

function flushOfflineScoreQueue() {
  if (!navigator.onLine || isSavingNow || !getToken_()) return;
  const q = loadOfflineQueue_();
  if (!q.length) return;

  const payload = q[0];
  isSavingNow = true;
  pendingWrites++;

  google.script.run
    .withSuccessHandler(function(res) {
      isSavingNow = false;
      pendingWrites = Math.max(0, pendingWrites - 1);
      lastScoreActionTime = Date.now();
      const rem = loadOfflineQueue_().filter(function(x) {
        return !(String(x.matchId) === String(payload.matchId) && Number(x.clientSeq) <= Number(payload.clientSeq));
      });
      saveOfflineQueue_(rem);
      if (rem.length) flushOfflineScoreQueue();
      else if (pendingWrites === 0 && res) handleServerResponse(res);
    })
    .withFailureHandler(function(err) {
      isSavingNow = false;
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(err);
      if (navigator.onLine) setTimeout(flushOfflineScoreQueue, 3000);
    })
    .updateMatchLive(payload.matchId, payload.status, payload.winnerName, payload.scoreSummary, payload.liveJson, payload.clientSeq, getToken_());
}

window.addEventListener('online', function() {
  showToast('กลับมาเชื่อมต่ออินเทอร์เน็ตแล้ว กำลังซิงก์คะแนนที่ค้างอยู่...', 'info');
  flushOfflineScoreQueue();
});
window.addEventListener('offline', function() {
  updateSyncBadge_('📴 ออฟไลน์ (บันทึกในเครื่องอัตโนมัติ)', 'offline');
});

function toggleUmpireFullscreen() {
  const pe = document.getElementById('umpirePage'); if (!pe) return;
  const full = pe.classList.toggle('umpire-fullscreen');
  try {
    if (full && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(function() {});
    else if (!full && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function() {});
  } catch (e) {}
}

function findLiveCourtConflict_(targetMatch) {
  if (!targetMatch) return null;
  const myPlayers = smGetMatchPlayers_(targetMatch);
  if (!myPlayers.length) return null;
  const myMap = {};
  myPlayers.forEach(function(p) { myMap[p.key] = true; });
  return (DB.matches || []).find(function(other) {
    if (!other || String(other.matchId) === String(targetMatch.matchId)) return false;
    if (other.status === 'Finished' || smIsDeferredMatch_(other)) return false;
    const otherPaused = !!(other.holdReason && String(other.holdReason).trim());
    const otherCourt = smHasCourt_(other.assignedCourt) ? other.assignedCourt : (smHasCourt_(other.court) ? other.court : '');
    const isOtherActive = (other.status === 'Live') || (other.status === 'Scheduled' && !!otherCourt && !otherPaused);
    if (!isOtherActive) return false;
    return smGetMatchPlayers_(other).some(function(p) { return !!myMap[p.key]; });
  }) || null;
}

function openMatchInUmpire(id) {
  const targetId = String(id || '').trim();
  if (!targetId) return;

  const fromMine = (UMPIRE_MY_MATCHES || []).find(function(m) { return String(m.matchId) === targetId; });
  const matches = DB.matches || [];
  const idx = matches.findIndex(function(m) { return String(m.matchId) === targetId; });
  if (fromMine) {
    const merged = Object.assign(idx !== -1 ? matches[idx] : {}, fromMine, { court: fromMine.assignedCourt || fromMine.court || 'Court 1' });
    if (idx === -1) matches.push(merged); else matches[idx] = merged;
    DB.matches = matches;
    ACTIVE_UMPIRE_MATCH = merged;
  }

  const m = (DB.matches || []).find(function(x) { return String(x.matchId) === targetId; });
  if (m && smIsDeferredMatch_(m)) {
    showToast('แมตช์ ' + m.matchId + ' อยู่ในสถานะตกค้าง/เลื่อน กรุณากด "ปลดตกค้าง" ก่อนเปิดสนาม', 'warning');
    return;
  }
  if (m && m.status !== 'Live' && m.status !== 'Finished') {
 const conflict = findLiveCourtConflict_(m);
    if (conflict) {
      const cfCourt = smHasCourt_(conflict.assignedCourt) ? conflict.assignedCourt : (conflict.court || 'สนามอื่น');
      const cfStatus = conflict.status === 'Live' ? 'กำลังแข่งขันอยู่ที่ ' : 'รอเรียกแข่งขันอยู่ที่ ';
      showToast('ไม่สามารถเปิดสนามได้ มีนักกีฬาซ้ำกับแมตช์ ' + conflict.matchId + ' ที่' + cfStatus + cfCourt, 'error');
      return;
    }
  }

  activeUmpireMatchId = targetId;
  activeTimerAlert = null;
  stopUmpireIntervalTimer(false);
  umpireOpenDirectBoard_ = true;
  umpireViewMode = 'BOARD';
  navigateTo('umpirePage');
  umpireViewMode = 'BOARD';
  renderUmpireConsole();
}

function selectUmpireMatch() {
  activeUmpireMatchId = document.getElementById('umpireMatchSelect').value;
  activeTimerAlert = null;
  stopUmpireIntervalTimer(false);
  renderUmpireConsole();
}

function computeSpecialStatusBanner(m, st, rule) {
  if (st.isOver) return { theme: 'gold', icon: '🏆', title: 'จบการแข่งขัน — ผู้ชนะ: ' + stripSeedBadge_(m.winnerName || (st.winnerSide === 'A' ? m.teamA : m.teamB)), sub: 'ผลรวม ' + st.setsA + ' – ' + st.setsB + ' เกม (' + m.scoreSummary + ')' };
  if (intervalCountdownSec > 0 && activeTimerAlert) return activeTimerAlert;
  if (activeTimerAlert && activeTimerAlert.theme === 'green') return activeTimerAlert;
  const a = st.scoreA, b = st.scoreB;
  const wp = rule.winPoints, mpMax = rule.maxPoints, sw = rule.switchPoint;
  const setsNeeded = Math.ceil(rule.gamesCount / 2);

  if (rule.deuce && a === mpMax - 1 && b === mpMax - 1) {
    return { theme: 'red', icon: '🔥', title: 'SUDDEN DEATH (' + a + ' – ' + b + ')', sub: 'แต้มตัดสินเกม! ฝ่ายที่ได้แต้มที่ ' + mpMax + ' ชนะเกมนี้ทันที' };
  }
  if (rule.deuce && a >= wp - 1 && b >= wp - 1 && a === b) {
    return { theme: 'purple', icon: '⚖️', title: 'DEUCE (ดิวส์ ' + a + ' – ' + b + ')', sub: 'ต้องนำห่าง 2 แต้มเพื่อปิดเกม (สูงสุด ' + mpMax + ' แต้ม)' };
  }
  if ((a >= wp - 1 && a > b) || (b >= wp - 1 && b > a)) {
    const ld = a > b ? 'A' : 'B';
    const isMP = (ld === 'A' && st.setsA === setsNeeded - 1) || (ld === 'B' && st.setsB === setsNeeded - 1);
    return { theme: 'red', icon: isMP ? '🔥' : '⚡', title: (isMP ? 'MATCH POINT — ' : 'GAME POINT — ') + stripSeedBadge_(ld === 'A' ? m.teamA : m.teamB), sub: isMP ? 'ต้องการอีก 1 แต้มเพื่อชนะแมตช์!' : 'ต้องการอีก 1 แต้มเพื่อปิดเกม!' };
  }
  if (sw > 0 && st.games.length === rule.gamesCount - 1 && ((a === sw && b < sw) || (b === sw && a < sw))) {
    return { theme: 'gold', icon: '⇄', title: 'เปลี่ยนแดนสนาม! (' + sw + ' แต้มในเกมตัดสิน)', sub: 'พัก 60 วินาที และสลับแดนตามกติกา' };
  }
  return null;
}
let umpireViewMode = 'LOBBY';
let umpireLobbyFilter = 'ALL';
let umpireOpenDirectBoard_ = false;

if (typeof navigateTo === 'function' && !navigateTo._umpWrapped) {
  const _origNavigateTo_ = navigateTo;
  navigateTo = function(pageId) {
    if (pageId === 'umpirePage') {
      if (umpireOpenDirectBoard_) {
        umpireOpenDirectBoard_ = false;
        umpireViewMode = 'BOARD';
      } else {
        umpireViewMode = 'LOBBY';
      }
    }
    return _origNavigateTo_.apply(this, arguments);
  };
  navigateTo._umpWrapped = true;
}

function setUmpireLobbyFilter(f) {
  umpireLobbyFilter = f || 'ALL';
  renderUmpireConsole();
}

function backToUmpireLobby() {
  stopUmpireIntervalTimer(false);
  activeTimerAlert = null;
  umpireViewMode = 'LOBBY';
  renderUmpireConsole();
}

function getUmpireMatchStatusKey_(m) {
  if (isMatchCertifiedOrLocked_(m)) return 'CERTIFIED';
  if (String((m && m.status) || '') === 'Finished') return 'FINISHED';
  if (String((m && m.status) || '') === 'Live') return 'LIVE';
  return 'PENDING';
}

function buildSortedMatchNoMap_(list) {
  const sorted = (list || []).slice().sort(function(a, b) {
    const da = (typeof smExtractDayNo_ === 'function') ? smExtractDayNo_(a) : 1;
    const db = (typeof smExtractDayNo_ === 'function') ? smExtractDayNo_(b) : 1;
    if (da !== db) return da - db;
    const qa = parseInt(a.queueOrder, 10) || 999999;
    const qb = parseInt(b.queueOrder, 10) || 999999;
    if (qa !== qb) return qa - qb;
    return String(a.matchId || '').localeCompare(String(b.matchId || ''), undefined, { numeric: true });
  });
  const map = {};
  sorted.forEach(function(m, i) {
    map[String(m.matchId)] = parseInt(m.queueOrder, 10) || (i + 1);
  });
  return { sorted: sorted, map: map };
}

function renderUmpireLobbyTeam_(teamName, det, category) {
  const clean = stripSeedBadge_(teamName || '-');
  const isD = isDoubleCategory(category);
  const isPlaceholder = !clean || clean === 'BYE' || clean.indexOf('รอผู้ชนะ') !== -1 || clean.indexOf('ผู้แพ้') !== -1;
  const players = [];
  if (det && det.p1) players.push(det.p1);
  if (isD && det && det.p2) players.push(det.p2);
  const clubTitle = (det && det.club) ? det.club : (isPlaceholder ? clean : '-');
  const avHtml = !isPlaceholder && det && det.av1
    ? ('<div class="ul-team-avs">' +
        '<img src="' + esc(det.av1) + '" alt="" loading="lazy">' +
        (isD && det.av2 ? '<img src="' + esc(det.av2) + '" alt="" loading="lazy">' : '') +
      '</div>')
    : '<div class="ul-team-avs ul-team-avs-empty"><span>—</span></div>';
  const rosterHtml = isPlaceholder
    ? esc(clean)
    : (players.length > 1
        ? esc(players[0]) + ' / ' + esc(players[1])
        : esc(players[0] || clean));
  return '<div class="ul-team">' +
    avHtml +
    '<div class="ul-team-txt">' +
      '<div class="ul-team-club">' + esc(clubTitle) + '</div>' +
      '<div class="ul-team-names">' + rosterHtml + '</div>' +
    '</div>' +
  '</div>';
}

function renderUmpireLobby_(area, visible) {
  const isAdmin = currentUser && String(currentUser.role || '').toUpperCase() === 'ADMIN';
  const noDataAll = buildSortedMatchNoMap_(DB.matches || []);
  const visSorted = buildSortedMatchNoMap_(visible).sorted;

  const counts = { ALL: visSorted.length, PENDING: 0, LIVE: 0, FINISHED: 0, CERTIFIED: 0 };
  visSorted.forEach(function(m) {
    counts[getUmpireMatchStatusKey_(m)]++;
  });

  const filtered = visSorted.filter(function(m) {
    return umpireLobbyFilter === 'ALL' || getUmpireMatchStatusKey_(m) === umpireLobbyFilter;
  });

  const pills = [
    { k: 'ALL', label: 'ทั้งหมด' },
    { k: 'PENDING', label: 'รอตัดสิน' },
    { k: 'LIVE', label: 'กำลังตัดสิน' },
    { k: 'FINISHED', label: 'ตัดสินแล้ว' },
    { k: 'CERTIFIED', label: 'รับรองแล้ว' }
  ];

  const filterHtml = '<div class="ul-filter-bar">' +
    pills.map(function(p) {
      const act = umpireLobbyFilter === p.k ? ' active' : '';
      return '<button type="button" class="ul-pill' + act + '" onclick="setUmpireLobbyFilter(\'' + p.k + '\')">' +
        p.label + ' <span class="ul-pill-cnt">' + (counts[p.k] || 0) + '</span></button>';
    }).join('') +
  '</div>';

  const rowsHtml = filtered.length
    ? filtered.map(function(m, idx) {
        const stKey = getUmpireMatchStatusKey_(m);
        const matchNo = noDataAll.map[String(m.matchId)] || (idx + 1);
        const st = safeParseState(m.liveJson);
        const tA = getTeamDetailsFromPlayers(m.teamA, m.avatarA1, m.avatarA2, m.category);
        const tB = getTeamDetailsFromPlayers(m.teamB, m.avatarB1, m.avatarB2, m.category);
        const courtTxt = m.assignedCourt || m.court || '-';
        const timeTxt = m.time || '-';
        const hasSig = !!(st && st.winnerSignature && String(st.winnerSignature).indexOf('data:image/') === 0);
        const scoreTxt = m.scoreSummary || '0-0';

        let statusBadge = '<span class="ul-st is-pending">รอตัดสิน</span>';
        if (stKey === 'LIVE') statusBadge = '<span class="ul-st is-live">กำลังตัดสิน</span>';
        else if (stKey === 'FINISHED') statusBadge = '<span class="ul-st is-done">ตัดสินแล้ว</span>';
        else if (stKey === 'CERTIFIED') statusBadge = '<span class="ul-st is-cert">รับรองแล้ว</span>';

        let actionHtml = '';
        if (stKey === 'CERTIFIED') {
          actionHtml = isAdmin
            ? '<button type="button" class="btn btn-outline btn-sm ul-act-btn" onclick="openMatchInUmpire(\'' + esc(m.matchId) + '\')">✏️ แก้ไขผล</button>'
            : '<span class="ul-lock-badge">🔒 ล็อกแล้ว (เฉพาะแอดมิน)</span>';
        } else if (stKey === 'FINISHED') {
          actionHtml = '<button type="button" class="btn btn-outline btn-sm ul-act-btn" onclick="openMatchInUmpire(\'' + esc(m.matchId) + '\')">✏️ แก้ไขผล</button>';
        } else {
          actionHtml = '<button type="button" class="btn btn-primary btn-sm ul-act-btn" onclick="openMatchInUmpire(\'' + esc(m.matchId) + '\')">' +
            (stKey === 'LIVE' ? '▶ ตัดสินต่อ' : '⚖️ เข้าไปตัดสิน') + '</button>';
        }

        let winnerTeamLabel = '';
        if (stKey === 'FINISHED' || stKey === 'CERTIFIED') {
          const cleanW = stripSeedBadge_(m.winnerName || '').trim();
          const cleanA = stripSeedBadge_(m.teamA || '').trim();
          const cleanB = stripSeedBadge_(m.teamB || '').trim();
          const clubA = (tA && tA.club && tA.club !== '-') ? tA.club : cleanA;
          const clubB = (tB && tB.club && tB.club !== '-') ? tB.club : cleanB;
          if (cleanW && cleanW === cleanA && cleanW !== cleanB) {
            winnerTeamLabel = clubA;
          } else if (cleanW && cleanW === cleanB && cleanW !== cleanA) {
            winnerTeamLabel = clubB;
          } else if (st && st.winnerSide === 'A') {
            winnerTeamLabel = clubA;
          } else if (st && st.winnerSide === 'B') {
            winnerTeamLabel = clubB;
          } else if (cleanW) {
            const tW = getTeamDetailsFromPlayers(m.winnerName, '', '', m.category);
            winnerTeamLabel = (tW && tW.club && tW.club !== '-') ? tW.club : cleanW;
          }
        }

        const winTxt = winnerTeamLabel
          ? '<div class="ul-meta-win">🏆 ' + esc(winnerTeamLabel) +
              (hasSig ? ' <img class="ul-sig-mini" src="' + esc(st.winnerSignature) + '" alt="ลายเซ็นผู้ชนะ" title="ลายเซ็นผู้ชนะ">' : '') +
            '</div>'
          : '';
        const shuttleTxt = (stKey === 'FINISHED' || stKey === 'CERTIFIED' || stKey === 'LIVE')
          ? '<span class="ul-shuttles">🏸 ' + getShuttleCount_(st) + ' ลูก</span>'
          : '';

        return '<div class="ul-row is-' + stKey.toLowerCase() + '">' +
          '<div class="ul-meta">' +
            '<div class="ul-meta-top">' +
              '<span class="mc-num-badge">แมตช์ที่ ' + matchNo + '</span>' +
              '<span class="mc-cat-badge">' + esc(m.category || '-') + '</span>' +
            '</div>' +
            '<div class="ul-meta-sub">' + esc(courtTxt) + ' • ' + esc(timeTxt) + (m.round ? ' · ' + esc(m.round) : '') + '</div>' +
          '</div>' +
          '<div class="ul-matchup">' +
            renderUmpireLobbyTeam_(m.teamA, tA, m.category) +
            '<div class="ul-vs">VS</div>' +
            renderUmpireLobbyTeam_(m.teamB, tB, m.category) +
          '</div>' +
          '<div class="ul-right">' +
            '<div class="ul-score-box">' +
              '<div class="ul-score">' + esc(scoreTxt) + '</div>' +
              '<div class="ul-badges">' + statusBadge + shuttleTxt + '</div>' +
              winTxt +
            '</div>' +
            '<div class="ul-action">' + actionHtml + '</div>' +
          '</div>' +
        '</div>';
      }).join('')
    : '<div class="card" style="text-align:center; padding:32px; color:#64748b;">ไม่พบแมตช์ในสถานะที่เลือก</div>';

  area.innerHTML = '<div class="ul-wrap">' + filterHtml + '<div class="ul-list">' + rowsHtml + '</div></div>';
}
function renderUmpireConsole() {
  const sel = document.getElementById('umpireMatchSelect'), area = document.getElementById('umpireConsoleArea');
  if (!sel || !area || !currentUser) return;
  const isUmp = currentUser.role === 'UMPIRE';
  const myIds = (UMPIRE_MY_MATCHES || []).map(function(x) { return String(x.matchId); });
  const visible = (DB.matches || []).filter(function(x) {
    return !isUmp || myIds.indexOf(String(x.matchId)) !== -1;
  });

  if (!visible.length) {
    area.innerHTML = '<div class="card" style="text-align:center; padding:28px;">' + (isUmp ? 'ยังไม่มีแมตช์ที่ได้รับมอบหมาย' : 'ยังไม่มีข้อมูลแมตช์แข่งขัน') + '</div>';
    sel.innerHTML = '';
    return;
  }
  const selWrap = sel.closest('.card, .page-header, .filter-toolbar');
  if (umpireViewMode === 'LOBBY') {
    if (selWrap && !selWrap.contains(area)) selWrap.style.display = 'none';
    else sel.style.display = 'none';
    renderUmpireLobby_(area, visible);
    return;
  }
  if (selWrap && !selWrap.contains(area)) selWrap.style.display = '';
  else sel.style.display = '';
  if (!activeUmpireMatchId || !visible.some(function(x) { return String(x.matchId) === String(activeUmpireMatchId); })) {
    activeUmpireMatchId = visible[0].matchId;
  }
  sel.innerHTML = visible.map(function(x) {
    return '<option value="' + esc(x.matchId) + '"' + (String(x.matchId) === String(activeUmpireMatchId) ? ' selected' : '') + '>' + esc(x.matchId) + ' | ' + esc(x.court) + ' (' + esc(stripSeedBadge_(x.teamA)) + ' vs ' + esc(stripSeedBadge_(x.teamB)) + ')</option>';
  }).join('');

  const m = visible.find(function(x) { return String(x.matchId) === String(activeUmpireMatchId); }) || visible[0];
  const st = safeParseState(m.liveJson);
  const rule = getCategoryRuleForMatch_(m.category, m.round);
  const tA = getTeamDetailsFromPlayers(m.teamA, m.avatarA1, m.avatarA2, m.category);
  const tB = getTeamDetailsFromPlayers(m.teamB, m.avatarB1, m.avatarB2, m.category);
  const dbl = isDoubleCategory(m.category);
  const isRight = ((st.serverSide === 'A' ? st.scoreA : st.scoreB) % 2 === 0);

  const isCertified = String(m.certified || '').toLowerCase() === 'yes' || String(m.locked || '').toUpperCase() === 'TRUE';
const canControl = canEditMatchScore_(m);

  document.getElementById('umpireAccessNote').innerHTML = isCertified
    ? '<span style="color:#f59e0b; font-weight:700;">🔒 แมตช์นี้รับรองผลแล้ว (ล็อกการแก้ไข)</span>'
    : (canControl
      ? '<span style="color:#10b981; font-weight:700;">✅ คุณมีสิทธิ์ควบคุมสนาม ' + esc(m.court) + ' (กติกา ' + rule.gamesCount + '×' + rule.winPoints + ')</span>'
      : '<span style="color:#ef4444; font-weight:700;">🔒 โหมดดูอย่างเดียว</span>');

  const lK = st.visualSwapped ? 'B' : 'A', rK = st.visualSwapped ? 'A' : 'B';
  const lCls = lK === 'A' ? 'team-a' : 'team-b', rCls = rK === 'A' ? 'team-a' : 'team-b';
  const lSc = lK === 'A' ? st.scoreA : st.scoreB, rSc = rK === 'A' ? st.scoreA : st.scoreB;
  const lSets = lK === 'A' ? st.setsA : st.setsB, rSets = rK === 'A' ? st.setsA : st.setsB;
  const lName = stripSeedBadge_(lK === 'A' ? m.teamA : m.teamB), rName = stripSeedBadge_(rK === 'A' ? m.teamA : m.teamB);

  function dots(won, key) {
    const wc = key === 'A' ? 'won-a' : 'won-b';
    const need = Math.ceil(rule.gamesCount / 2);
    let dHtml = '<span class="ump-set-dots" title="เกมที่ชนะ: ' + won + '">';
    for (let i = 1; i <= need; i++) dHtml += '<span class="ump-set-dot ' + (won >= i ? wc : '') + '"></span>';
    return dHtml + '</span>';
  }

  const ban = computeSpecialStatusBanner(m, st, rule);
  let alertHTML = '';
  if (ban) {
    const cmap = { gold: 'bwf-alert-gold', red: 'bwf-alert-red', purple: 'bwf-alert-purple', green: 'bwf-alert-green' };
    let tp = '';
    if (intervalCountdownSec > 0) {
      const mm = Math.floor(intervalCountdownSec / 60).toString().padStart(2, '0'), ss = (intervalCountdownSec % 60).toString().padStart(2, '0');
      tp = '<div style="display:flex; align-items:center; gap:8px; background:rgba(0,0,0,0.35); padding:6px 12px; border-radius:10px;"><span style="font-size:0.78rem;">เหลือเวลา:</span><span id="umpireCountdownText" class="tabular-nums" style="font-size:1.35rem; font-weight:900; color:#fff;">' + mm + ':' + ss + '</span><button type="button" onclick="stopUmpireIntervalTimer(true)" style="background:rgba(255,255,255,0.22); border:none; color:#fff; padding:6px 10px; border-radius:8px; font-size:0.78rem; font-weight:700; cursor:pointer;">ข้าม</button></div>';
    }
    alertHTML = '<div class="bwf-alert-box ' + (cmap[ban.theme] || 'bwf-alert-gold') + '"><div style="display:flex; align-items:center; gap:10px;"><span style="font-size:1.5rem;">' + ban.icon + '</span><div><div style="font-size:0.98rem;">' + esc(ban.title) + '</div><div style="font-size:0.78rem; font-weight:400; opacity:0.92;">' + esc(ban.sub) + '</div></div></div>' + tp + '</div>';
  }

  function sidePlayers(tk) {
    const det = tk === 'A' ? tA : tB, pos = tk === 'A' ? st.posA : st.posB, tc = tk === 'A' ? 'team-a' : 'team-b';
    if (!dbl) { const p = { name: det.p1, avatar: det.av1, teamKey: tk, tc: tc }; return { right: isRight ? p : null, left: !isRight ? p : null }; }
    const p1 = { name: det.p1, avatar: det.av1, teamKey: tk, tc: tc }, p2 = { name: det.p2 || det.p1, avatar: det.av2 || det.av1, teamKey: tk, tc: tc };
    return { right: pos.R === 1 ? p1 : p2, left: pos.L === 1 ? p1 : p2 };
  }
  const lp = sidePlayers(lK), rp = sidePlayers(rK);
  const srvLeft = st.serverSide === lK;
  const bLY = isRight ? '120' : '10', bRY = isRight ? '10' : '120';
  const lFill = srvLeft ? 'rgba(52,211,153,0.34)' : 'rgba(255,255,255,0.14)';
  const rFill = !srvLeft ? 'rgba(52,211,153,0.34)' : 'rgba(255,255,255,0.14)';
  const lStr = srvLeft ? '#34d399' : 'rgba(255,255,255,0.48)', rStr = !srvLeft ? '#34d399' : 'rgba(255,255,255,0.48)';
  const lCoords = isRight
    ? (srvLeft ? 'x1="125" y1="175" x2="275" y2="65"' : 'x1="275" y1="65" x2="125" y2="175"')
    : (srvLeft ? 'x1="125" y1="65" x2="275" y2="175"' : 'x1="275" y1="175" x2="125" y2="65"');

  function pNode(p, qc, active) {
    if (!p) return '';
    const isSrv = !st.isOver && active && st.serverSide === p.teamKey;
    const isRcv = !st.isOver && active && st.serverSide !== p.teamKey;
    return '<div class="court-quadrant ' + qc + '"><div class="court-avatar-wrap">' +
      '<img class="court-avatar' + (isSrv ? ' is-server' : (isRcv ? ' is-receiver' : '')) + '" src="' + p.avatar + '" alt="' + esc(p.name) + '">' +
      (isSrv ? '<span class="server-shuttle-badge" title="ผู้เสิร์ฟ">🏸</span>' : '') + '</div>' +
      '<div class="court-name-pill ' + p.tc + '" title="' + esc(p.name) + '">' + esc(p.name) + '</div></div>';
  }

  const hl = (matchUndoHistory[m.matchId] || []).length;

  area.innerHTML =
    '<div class="bwf-arena-wrapper">' +
    '<button type="button" class="btn-exit-umpire-fs" onclick="toggleUmpireFullscreen()">✕ ออกจากเต็มจอ</button>' +
    '<div class="ump-top-pills">' +
      '<span class="ump-pill" style="color:#38bdf8;">' + esc((m.court || '').toUpperCase()) + '</span>' +
      '<span class="ump-pill" style="color:#10b981;">' + esc(getCategoryLabel_(m.category)) + '</span>' +
      '<span class="ump-pill" style="color:#cbd5e1;">🏸 ลูกขนไก่ที่ใช้: <b style="color:#fff;">' + getShuttleCount_(st) + '</b></span></div>' +

    '<div class="ump-hero-scorebar">' +
      '<div class="ump-hero-side"><div class="ump-hero-num tabular-nums ' + lCls + '">' + lSc + '</div><div class="ump-hero-meta"><span class="ump-team-tag ' + lCls + '">ทีม ' + lK + '</span>' + dots(lSets, lK) + '</div></div>' +
      '<div class="ump-hero-mid"><span class="ump-game-pill">' + (st.isOver ? 'จบการแข่งขัน' : 'เกมที่ ' + (st.games.length + 1)) + '</span><span class="ump-hero-dash">–</span></div>' +
      '<div class="ump-hero-side"><div class="ump-hero-num tabular-nums ' + rCls + '">' + rSc + '</div><div class="ump-hero-meta">' + dots(rSets, rK) + '<span class="ump-team-tag ' + rCls + '">ทีม ' + rK + '</span></div></div>' +
    '</div>' +

    alertHTML +

    '<div class="bwf-court-large">' +
      '<svg style="width:100%; height:100%; display:block;" viewBox="0 0 400 240" preserveAspectRatio="none">' +
      '<defs><marker id="srvArr" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto"><polygon points="0 0, 7 3.5, 0 7" fill="#fde047"/></marker></defs>' +
      '<rect x="10" y="10" width="380" height="220" fill="#065f46" stroke="#fff" stroke-width="2.5"/>' +
      '<rect x="10" y="' + bLY + '" width="135" height="110" fill="' + lFill + '" stroke="' + lStr + '" stroke-width="2"/>' +
      '<rect x="255" y="' + bRY + '" width="135" height="110" fill="' + rFill + '" stroke="' + rStr + '" stroke-width="2"/>' +
      '<line x1="10" y1="26" x2="390" y2="26" stroke="#fff" stroke-width="1.4" opacity="0.85"/>' +
      '<line x1="10" y1="214" x2="390" y2="214" stroke="#fff" stroke-width="1.4" opacity="0.85"/>' +
      '<line x1="32" y1="10" x2="32" y2="230" stroke="#fff" stroke-width="1.4" opacity="0.85"/>' +
      '<line x1="368" y1="10" x2="368" y2="230" stroke="#fff" stroke-width="1.4" opacity="0.85"/>' +
      '<line x1="145" y1="10" x2="145" y2="230" stroke="#fff" stroke-width="2"/>' +
      '<line x1="255" y1="10" x2="255" y2="230" stroke="#fff" stroke-width="2"/>' +
      '<line x1="10" y1="120" x2="145" y2="120" stroke="#fff" stroke-width="2"/>' +
      '<line x1="255" y1="120" x2="390" y2="120" stroke="#fff" stroke-width="2"/>' +
      '<line x1="200" y1="4" x2="200" y2="236" stroke="#facc15" stroke-width="3" stroke-dasharray="6,4"/>' +
      (!st.isOver ? '<line ' + lCoords + ' stroke="#fde047" stroke-width="2.6" stroke-dasharray="6,5" marker-end="url(#srvArr)" opacity="0.9"/>' : '') +
      '</svg>' +
      pNode(lp.left, 'q-lt', !isRight) + pNode(lp.right, 'q-lb', isRight) +
      pNode(rp.right, 'q-rt', isRight) + pNode(rp.left, 'q-rb', !isRight) +
    '</div>' +

    '<div class="ump-primary-score-row">' +
      '<button type="button" class="btn-ump-score ' + lCls + '"' + (!canControl || st.isOver ? ' disabled' : '') + ' onclick="scorePoint(\'' + lK + '\', 1)"><span class="btn-ump-score-main">+1 แต้ม (ทีม ' + lK + ')</span><span class="btn-ump-score-sub">' + esc(lName) + '</span></button>' +
      '<button type="button" class="btn-ump-score ' + rCls + '"' + (!canControl || st.isOver ? ' disabled' : '') + ' onclick="scorePoint(\'' + rK + '\', 1)"><span class="btn-ump-score-main">+1 แต้ม (ทีม ' + rK + ')</span><span class="btn-ump-score-sub">' + esc(rName) + '</span></button>' +
    '</div>' +

    (dbl
      ? '<div class="ump-side-swap-row">' +
        '<button type="button" class="btn-ump-side-swap ' + lCls + '"' + (!canControl || st.isOver ? ' disabled' : '') + ' onclick="swapDoublesPos(\'' + lK + '\')">🔄 สลับคู่ฝั่งซ้าย (ทีม ' + lK + ')</button>' +
        '<button type="button" class="btn-ump-side-swap ' + rCls + '"' + (!canControl || st.isOver ? ' disabled' : '') + ' onclick="swapDoublesPos(\'' + rK + '\')">🔄 สลับคู่ฝั่งขวา (ทีม ' + rK + ')</button>' +
        '</div>'
      : '') +

    '<div class="ump-secondary-bar"><div class="ump-sec-group">' +
      '<button type="button" class="btn-ump-sec btn-ump-undo"' + (!canControl || hl === 0 ? ' disabled' : '') + ' onclick="undoLastPoint()">↩️ ย้อนกลับ 1 แต้ม (' + hl + ')</button>' +
      '<button type="button" class="btn-ump-sec"' + (!canControl ? ' disabled' : '') + ' onclick="swapCourtEnds()">⇄ สลับแดน</button>' +
      '<button type="button" class="btn-ump-sec" style="color:#34d399;"' + (!canControl ? ' disabled' : '') + ' onclick="manualSwitchServe()">🏸 สลับเสิร์ฟ</button>' +

      '<button type="button" class="btn-ump-sec" style="color:#fbbf24;"' + (!canControl ? ' disabled' : '') + ' onclick="triggerUmpireInterval(60, \'INTERVAL — พักครึ่งเกม 60 วินาที\')">⏱️ พัก 60 วิ</button>' +
      (isUmp ? '<button type="button" class="btn-ump-sec" onclick="navigateTo(\'umpireMyMatchesPage\')">📋 แมตช์ของฉัน</button>' : '') +
'</div>' +
      '<div class="ump-end-group">' +
        '<div class="ump-shuttle-wrap">' +
          '<span class="ump-shuttle-label">จำนวนลูกแบดที่ใช้</span>' +
          '<div class="ump-shuttle-stepper">' +
            '<button type="button" class="ump-st-btn" ' + ((!canControl || getShuttleCount_(st) <= 0) ? 'disabled' : '') + ' onclick="changeShuttleCount(-1)" title="ลดจำนวนลูกแบด">−</button>' +
            '<span class="ump-st-val">🏸 ' + getShuttleCount_(st) + '</span>' +
            '<button type="button" class="ump-st-btn" ' + (!canControl ? 'disabled' : '') + ' onclick="changeShuttleCount(1)" title="เพิ่มจำนวนลูกแบด">+</button>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="btn-ump-end" ' + (!canControl ? ' disabled' : '') + ' onclick="openEndMatchModal()">🛑 จบแมตช์</button>' +
      '</div></div>' +
    '</div>';
    const backBar = document.createElement('div');
  backBar.className = 'ul-board-backbar';
  const allNoMap = buildSortedMatchNoMap_(DB.matches || []).map;
  const curNo = allNoMap[String(m.matchId)] || '';
  const curStKey = getUmpireMatchStatusKey_(m);
  const stBadgeTxt = curStKey === 'CERTIFIED' ? 'รับรองแล้ว' : (curStKey === 'FINISHED' ? 'ตัดสินแล้ว' : (curStKey === 'LIVE' ? 'กำลังตัดสิน' : 'รอตัดสิน'));
  backBar.innerHTML =
    '<button type="button" class="btn btn-outline btn-sm" onclick="backToUmpireLobby()">← กลับหน้ารายการแมตช์</button>' +
    '<div class="ul-board-meta">' +
      (curNo ? '<span class="mc-num-badge">แมตช์ที่ ' + curNo + '</span>' : '') +
      '<span class="mc-cat-badge">' + esc(m.category || '-') + '</span>' +
      '<span class="ul-board-st is-' + curStKey.toLowerCase() + '">' + stBadgeTxt + '</span>' +
      (curStKey === 'CERTIFIED' && !canEditMatchScore_(m) ? '<span class="ul-lock-badge">🔒 แก้ไขได้เฉพาะแอดมิน</span>' : '') +
    '</div>';
  area.insertBefore(backBar, area.firstChild);
}

function saveHistorySnapshot(id, st) {
  if (!matchUndoHistory[id]) matchUndoHistory[id] = [];
  matchUndoHistory[id].push(JSON.parse(JSON.stringify(st)));
  if (matchUndoHistory[id].length > 50) matchUndoHistory[id].shift();
}

function getEffectiveUmpireRule_(m) {
  // 1. ยึดกติกาล่าสุดจากหน้าต่างตั้งค่าแยกรอบ (รอบแบ่งกลุ่ม / รอบน็อกเอาต์) เป็นหลักเสมอ
  const cfg = (typeof SM_STATE !== 'undefined' && SM_STATE && (SM_STATE.config || SM_STATE.draftConfig)) || null;
  if (cfg) {
    const isKo = (typeof smIsKnockoutMatch_ === 'function') ? smIsKnockoutMatch_(m) : false;
    const r = isKo ? cfg.knockoutRule : cfg.groupRule;
    if (r && Number(r.winPoints) > 0) {
      return {
        gamesCount: Number(r.gamesCount) || 1,
        winPoints: Number(r.winPoints) || 21,
        deuce: !!r.deuce,
        maxPoints: Number(r.maxPoints) || Number(r.winPoints) || 30,
        switchPoint: Number(r.switchPoint) || 0
      };
    }
  }

  // 2. สำรอง: กติกาที่บันทึกแนบมากับตัวแมตช์ (กรณีหน้าตั้งค่ายังโหลดไม่เสร็จ)
  const mWin = Number(m.winPoints || (m.rule && m.rule.winPoints) || 0);
  const mGames = Number(m.gamesCount || (m.rule && m.rule.gamesCount) || 0);
  if (mWin > 0 && mGames > 0) {
    const rawDeuce = (m.deuce !== undefined && m.deuce !== '') ? m.deuce : (m.rule && m.rule.deuce);
    const isDeuce = (rawDeuce === true || String(rawDeuce).toLowerCase() === 'true' || rawDeuce === '1');
    return {
      gamesCount: mGames,
      winPoints: mWin,
      deuce: isDeuce,
      maxPoints: Number(m.maxPoints || (m.rule && m.rule.maxPoints) || mWin),
      switchPoint: Number(
        m.switchPoint !== undefined && m.switchPoint !== ''
          ? m.switchPoint
          : (m.rule && m.rule.switchPoint !== undefined ? m.rule.switchPoint : 0)
      )
    };
  }

  // 3. สำรองสุดท้าย: กติกาเดิมของประเภท
  return (typeof getCategoryRuleForMatch_ === 'function')
    ? getCategoryRuleForMatch_(m.category, m.round)
    : { gamesCount: 3, winPoints: 21, deuce: true, maxPoints: 30, switchPoint: 11 };
}

function scorePoint(side, delta) {
  const m = (DB.matches || []).find(function(x) { return x.matchId === activeUmpireMatchId; });
  if (!m) return;
  if (!canEditMatchScore_(m)) { showToast('แมตช์นี้รับรองผลแล้ว แก้ไขได้เฉพาะแอดมินเท่านั้น', 'error'); return; }
  const st = safeParseState(m.liveJson);
  if (st.isOver && delta > 0) return;

  saveHistorySnapshot(m.matchId, st);
  activeTimerAlert = null;
  const dbl = isDoubleCategory(m.category), wasSrv = st.serverSide === side;
  const rule = getEffectiveUmpireRule_(m);
  const prevMax = Math.max(st.scoreA, st.scoreB);

  if (delta > 0) {
    if (side === 'A') { if (dbl && wasSrv) { const t = st.posA.R; st.posA.R = st.posA.L; st.posA.L = t; } st.scoreA++; st.serverSide = 'A'; }
    else { if (dbl && wasSrv) { const t = st.posB.R; st.posB.R = st.posB.L; st.posB.L = t; } st.scoreB++; st.serverSide = 'B'; }
    evaluateBwfRules(st, rule, prevMax);
  } else {
    if (side === 'A') st.scoreA = Math.max(0, st.scoreA - 1); else st.scoreB = Math.max(0, st.scoreB - 1);
    st.isOver = false; st.winnerSide = '';
  }
  syncStateToMatchAndSheet(m, st);
}

function evaluateBwfRules(st, rule, prevMax) {
  const r = rule || RULE_PRESETS_V1['3x21'];
  const a = st.scoreA, b = st.scoreB;
  const setsNeeded = Math.ceil(r.gamesCount / 2);
  let gw = null;

  if (r.deuce) {
    if ((a >= r.winPoints && a - b >= 2) || a >= r.maxPoints) gw = 'A';
    if ((b >= r.winPoints && b - a >= 2) || b >= r.maxPoints) gw = 'B';
  } else {
    if (a >= r.winPoints) gw = 'A';
    if (b >= r.winPoints) gw = 'B';
  }

  if (gw) {
    st.games.push({ a: a, b: b });
    if (gw === 'A') st.setsA++; else st.setsB++;
    if (st.setsA >= setsNeeded || st.setsB >= setsNeeded) {
      st.isOver = true; st.winnerSide = gw;
      stopUmpireIntervalTimer(false);
      return;
    }
    st.scoreA = 0; st.scoreB = 0; st.serverSide = gw; st.visualSwapped = !st.visualSwapped;
    triggerUmpireInterval(120, 'จบเกมที่ ' + st.games.length + ' (' + a + '–' + b + ') • พัก 2 นาที & เปลี่ยนแดน');
    return;
  }

  const newMax = Math.max(a, b);
  const justHitSwitch = (typeof prevMax === 'number')
    ? (prevMax < r.switchPoint && newMax === r.switchPoint)
    : ((a === r.switchPoint && b < r.switchPoint) || (b === r.switchPoint && a < r.switchPoint));

  if (r.switchPoint > 0 && justHitSwitch) {
    if (st.games.length === r.gamesCount - 1) {
      st.visualSwapped = !st.visualSwapped;
      triggerUmpireInterval(60, 'เปลี่ยนแดนที่ ' + r.switchPoint + ' แต้ม (เกมตัดสิน) • พัก 60 วิ!');
    } else {
      triggerUmpireInterval(60, 'INTERVAL ' + r.switchPoint + ' แต้ม • พักครึ่งเกม 60 วินาที');
    }
  }
}

function syncStateToMatchAndSheet(m, st, suffix) {
  const arr = st.games.map(function(g) { return g.a + '-' + g.b; });
  if (!st.isOver) arr.push(st.scoreA + '-' + st.scoreB);
  else if (suffix) arr.push(st.scoreA + '-' + st.scoreB + ' (' + suffix + ')');
  else if (!arr.length) arr.push(st.scoreA + '-' + st.scoreB);

  m.liveJson = JSON.stringify(st);
  m.scoreSummary = arr.join(', ');
  m.status = st.isOver ? 'Finished' : 'Live';
  m.winnerName = st.isOver ? (st.winnerSide === 'A' ? m.teamA : m.teamB) : '';

  ACTIVE_UMPIRE_MATCH = m;
  UMPIRE_MY_MATCHES = (UMPIRE_MY_MATCHES || []).map(function(item) {
    return String(item.matchId) === String(m.matchId) ? Object.assign({}, item, m) : item;
  });
  renderUmpireConsole();
  pushMatchUpdateToSheet(m);
}

function undoLastPoint() {
  const m = (DB.matches || []).find(function(x) { return x.matchId === activeUmpireMatchId; });
  if (!m || !(matchUndoHistory[m.matchId] || []).length) return;
  activeTimerAlert = null; stopUmpireIntervalTimer(false);
  syncStateToMatchAndSheet(m, matchUndoHistory[m.matchId].pop());
}

function swapCourtEnds() {
  const m = (DB.matches || []).find(function(x) { return x.matchId === activeUmpireMatchId; }); if (!m) return;
  const st = safeParseState(m.liveJson); st.visualSwapped = !st.visualSwapped; syncStateToMatchAndSheet(m, st);
}

function manualSwitchServe() {
  const m = (DB.matches || []).find(function(x) { return x.matchId === activeUmpireMatchId; }); if (!m) return;
  const st = safeParseState(m.liveJson); st.serverSide = st.serverSide === 'A' ? 'B' : 'A'; syncStateToMatchAndSheet(m, st);
}

function swapDoublesPos(side) {
  const m = (DB.matches || []).find(function(x) { return x.matchId === activeUmpireMatchId; }); if (!m) return;
  const st = safeParseState(m.liveJson);
  if (side === 'A') { const t = st.posA.R; st.posA.R = st.posA.L; st.posA.L = t; }
  else { const t = st.posB.R; st.posB.R = st.posB.L; st.posB.L = t; }
  syncStateToMatchAndSheet(m, st);
}

function getShuttleCount_(st) {
  if (!st || st.shuttles === undefined || st.shuttles === null || st.shuttles === '') return 1;
  const n = Number(st.shuttles);
  return isNaN(n) ? 1 : Math.max(0, Math.floor(n));
}

function isMatchCertifiedOrLocked_(m) {
  if (!m) return false;
  return String(m.certified || '').toLowerCase() === 'yes' || String(m.locked || '').toUpperCase() === 'TRUE';
}

function canEditMatchScore_(m) {
  if (!m || !currentUser) return false;
  const role = String(currentUser.role || '').toUpperCase();
  if (isMatchCertifiedOrLocked_(m)) return role === 'ADMIN';
  return ['ADMIN', 'ORGANIZER', 'REFEREE', 'UMPIRE'].indexOf(role) !== -1;
}

function changeShuttleCount(delta) {
  const m = (DB.matches || []).find(function(x) { return x.matchId === activeUmpireMatchId; });
  if (!m) return;
  if (!canEditMatchScore_(m)) {
    showToast('แมตช์นี้รับรองผลแล้ว แก้ไขได้เฉพาะแอดมินเท่านั้น', 'error');
    return;
  }
  const st = safeParseState(m.liveJson);
  const cur = getShuttleCount_(st);
  const next = Math.max(0, cur + Number(delta || 0));
  if (next === cur) return;
  st.shuttles = next;
  syncStateToMatchAndSheet(m, st);
}

function addShuttleCount() {
  changeShuttleCount(1);
}
function triggerUmpireInterval(sec, title) {
  stopUmpireIntervalTimer(false); intervalCountdownSec = sec;
  activeTimerAlert = { theme: 'gold', icon: '⏱️', title: title, sub: 'นาฬิกาจับเวลาพักตามกติกา BWF กำลังทำงาน' };
  renderUmpireConsole();
  intervalTimerObj = setInterval(function() {
    intervalCountdownSec--;
    if (intervalCountdownSec <= 0) {
      stopUmpireIntervalTimer(false);
      activeTimerAlert = { theme: 'green', icon: '🏸', title: 'LOVE ALL PLAY! — หมดเวลาพัก', sub: 'พร้อมเริ่มการแข่งขันต่อได้ทันที' };
      renderUmpireConsole();
    } else {
      const el = document.getElementById('umpireCountdownText');
      if (el) el.innerText = Math.floor(intervalCountdownSec / 60).toString().padStart(2, '0') + ':' + (intervalCountdownSec % 60).toString().padStart(2, '0');
    }
  }, 1000);
}

function stopUmpireIntervalTimer(rr) {
  if (intervalTimerObj) { clearInterval(intervalTimerObj); intervalTimerObj = null; }
  intervalCountdownSec = 0; if (rr) { activeTimerAlert = null; renderUmpireConsole(); }
}

let winnerSigHasInk_ = false;
let winnerSigBound_ = false;
let winnerSigDrawing_ = false;

function initWinnerSignaturePad_(existingDataUrl) {
  const canvas = document.getElementById('winnerSigCanvas');
  const wrap = document.getElementById('winnerSigWrap');
  const hint = document.getElementById('winnerSigHint');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (wrap) wrap.classList.remove('is-error');

  // เติมพื้นขาวก่อน กันพื้นโปร่งกลายเป็นสีดำตอนส่งออก JPEG
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  winnerSigHasInk_ = false;

  if (existingDataUrl && String(existingDataUrl).indexOf('data:image/') === 0) {
    const img = new Image();
    img.onload = function() {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      winnerSigHasInk_ = true;
      if (hint) hint.textContent = 'มีลายเซ็นเดิมบันทึกไว้แล้ว (กด "ล้างลายเซ็น" หากต้องการเซ็นใหม่)';
    };
    img.src = existingDataUrl;
  } else if (hint) {
    hint.textContent = 'ใช้นิ้วหรือเมาส์เซ็นชื่อในกรอบสีขาวด้านบน';
  }

  if (winnerSigBound_) return;
  winnerSigBound_ = true;

  const getPos = function(e) {
    const rect = canvas.getBoundingClientRect();
    const sx = rect.width ? (canvas.width / rect.width) : 1;
    const sy = rect.height ? (canvas.height / rect.height) : 1;
    return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy };
  };

  canvas.addEventListener('pointerdown', function(e) {
    e.preventDefault();
    if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
    const p = getPos(e);
    winnerSigDrawing_ = true;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 0.1, p.y + 0.1);
    ctx.stroke();
    winnerSigHasInk_ = true;
    if (wrap) wrap.classList.remove('is-error');
  });

  canvas.addEventListener('pointermove', function(e) {
    if (!winnerSigDrawing_) return;
    e.preventDefault();
    const p = getPos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  });

  const stopDraw = function() { winnerSigDrawing_ = false; };
  canvas.addEventListener('pointerup', stopDraw);
  canvas.addEventListener('pointercancel', stopDraw);
  canvas.addEventListener('pointerleave', stopDraw);
}

function clearWinnerSignature_() {
  const canvas = document.getElementById('winnerSigCanvas');
  const wrap = document.getElementById('winnerSigWrap');
  const hint = document.getElementById('winnerSigHint');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  winnerSigHasInk_ = false;
  if (wrap) wrap.classList.remove('is-error');
  if (hint) hint.textContent = 'ใช้นิ้วหรือเมาส์เซ็นชื่อในกรอบสีขาวด้านบน';
}

function exportWinnerSignatureDataUrl_() {
  const canvas = document.getElementById('winnerSigCanvas');
  if (!canvas || !winnerSigHasInk_) return '';
  let url = canvas.toDataURL('image/jpeg', 0.7);
  if (url.length > 25000) url = canvas.toDataURL('image/jpeg', 0.45);
  return url;
}

function detectMatchWinnerSide_(st) {
  if (!st) return { side: '', auto: false };
  if (st.isOver && (st.winnerSide === 'A' || st.winnerSide === 'B')) {
    return { side: st.winnerSide, auto: true };
  }
  if (Number(st.setsA || 0) !== Number(st.setsB || 0)) {
    return { side: Number(st.setsA || 0) > Number(st.setsB || 0) ? 'A' : 'B', auto: true };
  }
  if (Number(st.scoreA || 0) !== Number(st.scoreB || 0)) {
    return { side: Number(st.scoreA || 0) > Number(st.scoreB || 0) ? 'A' : 'B', auto: true };
  }
  return { side: '', auto: false };
}

function getRealTeamDisplayName_(m, side) {
  const raw = side === 'A' ? (m.teamA || '') : (m.teamB || '');
  const clean = (typeof stripSeedBadge_ === 'function') ? stripSeedBadge_(raw) : raw;
  const det = (typeof getTeamDetailsFromPlayers === 'function')
    ? getTeamDetailsFromPlayers(
        raw,
        side === 'A' ? (m.avatarA1 || '') : (m.avatarB1 || ''),
        side === 'A' ? (m.avatarA2 || '') : (m.avatarB2 || ''),
        m.category || ''
      )
    : null;
  if (det && det.club && det.club !== 'อิสระ' && det.club !== '-') return det.club;
  return clean || (side === 'A' ? 'ฝ่าย A' : 'ฝ่าย B');
}

function updateEndMatchWinnerUI_() {
  const m = (DB.matches || []).find(function(x) { return x.matchId === activeUmpireMatchId; });
  if (!m) return;
  const st = safeParseState(m.liveJson);
  const reason = (document.getElementById('endMatchReasonSelect') || {}).value || '';
  const autoBox = document.getElementById('endMatchWinnerAutoBox');
  const selWrap = document.getElementById('endMatchWinnerSelectWrap');
  const sel = document.getElementById('endMatchWinnerSelect');
  const det = detectMatchWinnerSide_(st);
  const useAuto = (!reason && det.auto);

  if (useAuto && sel) sel.value = det.side;
  const activeSide = useAuto ? det.side : (sel ? sel.value : '');

  if (autoBox) {
    if (useAuto) {
      const realTeamName = getRealTeamDisplayName_(m, det.side);
      const wPlayers = det.side === 'A' ? stripSeedBadge_(m.teamA) : stripSeedBadge_(m.teamB);
      const labelLine = (realTeamName !== wPlayers) ? (realTeamName + ' — ' + wPlayers) : wPlayers;
      autoBox.style.display = 'block';
      autoBox.innerHTML = '🏆 <b>ผู้ชนะ (อัตโนมัติตามสกอร์):</b> ' + esc(labelLine) +
        '<div style="font-size:0.75rem; color:#a7f3d0; margin-top:2px;">หากถอนตัวหรือไม่มาแข่ง ให้เปลี่ยน "หมายเหตุการจบแมตช์" ด้านล่างเพื่อเลือกผู้ชนะเอง</div>';
    } else {
      autoBox.style.display = 'none';
    }
  }
  if (selWrap) selWrap.style.display = useAuto ? 'none' : 'block';
  renderEndMatchWinnerHero_(m, st, activeSide, reason);
}

function renderEndMatchWinnerHero_(m, st, winnerSide, reasonText) {
  const box = document.getElementById('endMatchInfoBox');
  if (!box || !m) return;

  const sideNorm = String(winnerSide || '').toUpperCase();
  const hasWinner = (sideNorm === 'A' || sideNorm === 'B');
  const isA = sideNorm === 'A';
  const shuttles = (typeof getShuttleCount_ === 'function') ? getShuttleCount_(st) : 0;
  const isD = (typeof isDoubleCategory === 'function') ? isDoubleCategory(m.category) : false;

  const teamALabel = (typeof stripSeedBadge_ === 'function') ? stripSeedBadge_(m.teamA || '-') : (m.teamA || '-');
  const teamBLabel = (typeof stripSeedBadge_ === 'function') ? stripSeedBadge_(m.teamB || '-') : (m.teamB || '-');
  const clubAName = getRealTeamDisplayName_(m, 'A');
  const clubBName = getRealTeamDisplayName_(m, 'B');

  const buildAvs = function(rawName, av1, av2, extraCls) {
    const det = (typeof getTeamDetailsFromPlayers === 'function')
      ? getTeamDetailsFromPlayers(rawName, av1 || '', av2 || '', m.category)
      : null;
    let h = '';
    if (det && det.av1) h += '<img class="em-hero-av ' + (extraCls || '') + '" src="' + esc(det.av1) + '" alt="">';
    if ((isD || (det && det.p2)) && det && det.av2) h += '<img class="em-hero-av em-hero-av-2 ' + (extraCls || '') + '" src="' + esc(det.av2) + '" alt="">';
    if (!h) h = '<div class="em-hero-av em-hero-av-fallback ' + (extraCls || '') + '">🏸</div>';
    return { html: h, det: det };
  };

  let tagHtml = '';
  let avatarsHtml = '';
  let nameText = '';
  let playerSub = '';

  if (hasWinner) {
    const winRawName = isA ? m.teamA : m.teamB;
    const winClean = isA ? teamALabel : teamBLabel;
    const winClub = isA ? clubAName : clubBName;
    const built = buildAvs(winRawName, isA ? m.avatarA1 : m.avatarB1, isA ? m.avatarA2 : m.avatarB2, '');
    tagHtml = '<div class="em-hero-winner-tag">🏆 MATCH WINNER • ' + esc(winClub) + (reasonText ? (' • ' + esc(reasonText)) : '') + '</div>';
    avatarsHtml = built.html;
    nameText = winClean;
    const det = built.det;
    playerSub = (det && det.p1) ? (det.p1 + ((isD || det.p2) && det.p2 ? ' / ' + det.p2 : '')) : '';
  } else {
    const aBuilt = buildAvs(m.teamA, m.avatarA1, m.avatarA2, 'is-neutral');
    const bBuilt = buildAvs(m.teamB, m.avatarB1, m.avatarB2, 'is-neutral');
    tagHtml = '<div class="em-hero-winner-tag is-undecided">⚖️ สกอร์เสมอ / ยังไม่ระบุผู้ชนะ' + (reasonText ? (' • ' + esc(reasonText)) : '') + '</div>';
    avatarsHtml = '<div class="em-hero-vs-wrap">' + aBuilt.html + '<span class="em-hero-vs-dot">VS</span>' + bBuilt.html + '</div>';
    nameText = 'กรุณาเลือกทีมผู้ชนะด้านล่าง';
    playerSub = clubAName + ' vs ' + clubBName;
  }

  // รวมรายการคะแนนรายเซตจาก st.games และเซตล่าสุดที่ยังไม่จบ (ถ้ามี)
  const setList = [];
  if (Array.isArray(st.games)) {
    st.games.forEach(function(g, idx) {
      setList.push({ no: idx + 1, a: Number(g.a || 0), b: Number(g.b || 0), ongoing: false });
    });
  }
  if (!st.isOver && (Number(st.scoreA || 0) > 0 || Number(st.scoreB || 0) > 0 || !setList.length)) {
    setList.push({ no: setList.length + 1, a: Number(st.scoreA || 0), b: Number(st.scoreB || 0), ongoing: !st.isOver });
  }
  const lastGame = setList.length ? setList[setList.length - 1] : null;
  const dispScoreA = (st.isOver && lastGame) ? lastGame.a : (st.scoreA || 0);
  const dispScoreB = (st.isOver && lastGame) ? lastGame.b : (st.scoreB || 0);

  const setsChipsHtml = setList.length
    ? '<div class="em-hero-sets-chips">' + setList.map(function(s) {
        return '<span class="em-set-chip' + (s.ongoing ? ' is-current' : '') + '">เซต ' + s.no + ': <b>' + s.a + '-' + s.b + '</b></span>';
      }).join('') + '</div>'
    : '';

  box.innerHTML =
    '<div class="em-hero-card' + (!hasWinner ? ' is-undecided' : '') + '">' +
      '<div class="em-hero-top">' +
        '<span class="em-hero-pill">' + esc(m.matchId) + '</span>' +
        '<span class="em-hero-pill">' + esc(m.court || '-') + ' • ' + esc(m.category || '-') + '</span>' +
        '<span class="em-hero-pill em-hero-shuttle">🏸 ' + shuttles + ' ลูก</span>' +
      '</div>' +
      tagHtml +
      '<div class="em-hero-avatars">' + avatarsHtml + '</div>' +
      '<div class="em-hero-name">' + esc(nameText) + '</div>' +
      (playerSub && playerSub !== nameText ? '<div class="em-hero-players">' + esc(playerSub) + '</div>' : '') +
      '<div class="em-hero-scorebar">' +
        '<div class="em-hero-side ' + (hasWinner && isA ? 'is-win' : '') + '">' +
          '<div class="em-hero-side-lbl">' + esc(clubAName) + '</div>' +
          '<div class="em-hero-side-team">' + esc(teamALabel) + '</div>' +
        '</div>' +
        '<div class="em-hero-score-center">' +
          '<div class="em-hero-pts">' +
            '<span class="em-pt-a">' + dispScoreA + '</span>' +
            '<span class="em-pt-sep">-</span>' +
            '<span class="em-pt-b">' + dispScoreB + '</span>' +
          '</div>' +
          '<div class="em-hero-sets">เซต ' + (st.setsA || 0) + ' - ' + (st.setsB || 0) + '</div>' +
        '</div>' +
        '<div class="em-hero-side ' + (hasWinner && !isA ? 'is-win' : '') + '">' +
          '<div class="em-hero-side-lbl">' + esc(clubBName) + '</div>' +
          '<div class="em-hero-side-team">' + esc(teamBLabel) + '</div>' +
        '</div>' +
      '</div>' +
      setsChipsHtml +
    '</div>';
}

function openEndMatchModal() {
  const m = (DB.matches || []).find(function(x) { return x.matchId === activeUmpireMatchId; });
  if (!m) return;
  if (!canEditMatchScore_(m)) {
    showToast('แมตช์นี้รับรองผลแล้ว แก้ไขได้เฉพาะแอดมินเท่านั้น', 'error');
    return;
  }
  const st = safeParseState(m.liveJson);
  const det = detectMatchWinnerSide_(st);
  const defaultSide = (det.side === 'A' || det.side === 'B') ? det.side : '';
  const clubAName = getRealTeamDisplayName_(m, 'A');
  const clubBName = getRealTeamDisplayName_(m, 'B');
  const nameA = stripSeedBadge_(m.teamA);
  const nameB = stripSeedBadge_(m.teamB);

  const sel = document.getElementById('endMatchWinnerSelect');
  if (sel) {
    sel.innerHTML =
      '<option value=""' + (!defaultSide ? ' selected' : '') + '>-- กรุณาเลือกทีมผู้ชนะ --</option>' +
      '<option value="A"' + (defaultSide === 'A' ? ' selected' : '') + '>' + esc(clubAName !== nameA ? (clubAName + ' — ' + nameA) : nameA) + '</option>' +
      '<option value="B"' + (defaultSide === 'B' ? ' selected' : '') + '>' + esc(clubBName !== nameB ? (clubBName + ' — ' + nameB) : nameB) + '</option>';
    sel.onchange = function() {
      updateEndMatchWinnerUI_();
    };
  }
  const rSel = document.getElementById('endMatchReasonSelect');
  if (rSel) {
    rSel.value = '';
    rSel.onchange = function() {
      updateEndMatchWinnerUI_();
    };
  }
  updateEndMatchWinnerUI_();
  openModal('endMatchConfirmModal');
  initWinnerSignaturePad_(st.winnerSignature || '');
}

function confirmEndMatchAction() {
  const m = (DB.matches || []).find(function(x) { return x.matchId === activeUmpireMatchId; });
  if (!m) return;
  if (!canEditMatchScore_(m)) {
    showToast('แมตช์นี้รับรองผลแล้ว แก้ไขได้เฉพาะแอดมินเท่านั้น', 'error');
    return;
  }
  const st = safeParseState(m.liveJson);
  const reason = (document.getElementById('endMatchReasonSelect') || {}).value || '';
  const det = detectMatchWinnerSide_(st);
  const chosenSide = (!reason && det.auto) ? det.side : ((document.getElementById('endMatchWinnerSelect') || {}).value || '');
  if (chosenSide !== 'A' && chosenSide !== 'B') {
    showToast('กรุณาเลือกทีมผู้ชนะก่อนยืนยันจบแมตช์', 'warning');
    return;
  }
  const sigUrl = exportWinnerSignatureDataUrl_();
  if (!sigUrl) {
    const wrap = document.getElementById('winnerSigWrap');
    if (wrap) wrap.classList.add('is-error');
    showToast('กรุณาให้ผู้ชนะเซ็นลายเซ็นก่อนยืนยันจบแมตช์', 'error');
    return;
  }
  saveHistorySnapshot(m.matchId, st);
  st.winnerSide = chosenSide;
  st.shuttles = getShuttleCount_(st);
  st.winnerSignature = sigUrl;
  st.isOver = true;
  stopUmpireIntervalTimer(false);
  activeTimerAlert = null;
  closeModal('endMatchConfirmModal');
  syncStateToMatchAndSheet(m, st, reason);
  showToast('บันทึกการจบแมตช์ ' + m.matchId + ' เรียบร้อยแล้ว', 'success');
  umpireViewMode = 'LOBBY';
  renderUmpireConsole();
}
function confirmResetMatchFromModal() {
  const m = (DB.matches || []).find(function(x) { return x.matchId === activeUmpireMatchId; }); if (!m) return;
  if (!canEditMatchScore_(m)) { showToast('แมตช์นี้รับรองผลแล้ว แก้ไขได้เฉพาะแอดมินเท่านั้น', 'error'); return; }
  if (!confirm('ยืนยันรีเซ็ตคะแนนแมตช์นี้ทั้งหมดกลับเป็น 0-0?')) return;
  matchUndoHistory[m.matchId] = []; activeTimerAlert = null; stopUmpireIntervalTimer(false); closeModal('endMatchConfirmModal');
  syncStateToMatchAndSheet(m, { scoreA: 0, scoreB: 0, setsA: 0, setsB: 0, serverSide: 'A', posA: { R: 1, L: 2 }, posB: { R: 1, L: 2 }, visualSwapped: false, games: [], shuttles: 1, isOver: false, winnerSide: '' });
}

function openUmpireSummaryModal() {
  const m = (DB.matches || []).find(function(x) { return x.matchId === activeUmpireMatchId; }); if (!m) return;
  const st = safeParseState(m.liveJson);
  document.getElementById('umpireSummaryText').innerText =
    '========================================\n' + ((DB.settings && DB.settings.tournamentName) || 'BAD WEB Tournament') + '\n' +
    'แมตช์: ' + m.matchId + ' | สนาม: ' + m.court + ' | ประเภท: ' + m.category + '\n========================================\n' +
    'ฝ่าย A: ' + stripSeedBadge_(m.teamA) + '\nฝ่าย B: ' + stripSeedBadge_(m.teamB) + '\n----------------------------------------\n' +
    'ผลการแข่งขันรวม (Sets): ' + st.setsA + ' - ' + st.setsB + '\nคะแนนรายเกม: ' + (m.scoreSummary || '0-0') + '\n' +
    'สถานะ: ' + (st.isOver ? 'จบการแข่งขัน (ผู้ชนะ: ' + stripSeedBadge_(m.winnerName) + ')' : 'กำลังแข่งขัน') + '\nจำนวนลูกขนไก่ที่ใช้: ' + getShuttleCount_(st) + ' ลูก\n========================================';
  openModal('umpireSummaryModal');
}

function copyUmpireSummary() {
  const txt = document.getElementById('umpireSummaryText').innerText;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(function() { showToast('คัดลอกใบบันทึกผลการแข่งขันแล้ว', 'success'); });
  } else {
    const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
    showToast('คัดลอกใบบันทึกผลการแข่งขันแล้ว', 'success');
  }
}

/* ================= 6. UMPIRE ASSIGNMENT & PORTAL ================= */

function ensureScheduleUmpireDirectoryLoaded_() {
  if (!isManagerRole_() || !getToken_()) return;
  if (Date.now() - scheduleUmpireDirLoadedAt_ < 30000) return;
  scheduleUmpireDirLoadedAt_ = Date.now();
  google.script.run
    .withSuccessHandler(function(list) {
      const next = Array.isArray(list) ? list : [];
      const changed = next.length !== UMPIRES_CACHE.length;
      UMPIRES_CACHE = next;
      if (changed && currentPageId === 'schedulePage') renderScheduleAndOverview();
    })
    .getUmpireDirectory(getToken_());
}

function refreshAssignBoard() {
  if (!isManagerRole_() || !getToken_()) return;
  google.script.run
    .withSuccessHandler(function(list) {
      UMPIRES_CACHE = Array.isArray(list) ? list : [];
      const sel = document.getElementById('assignFilterCategory');
      if (sel) {
        const cur = sel.value || 'ALL';
        const cats = getCategoryList();
        sel.innerHTML = '<option value="ALL">ทุกประเภท/รุ่น</option>' + cats.map(function(c) {
          return '<option value="' + esc(c.code) + '">' + esc(c.name || c.code) + '</option>';
        }).join('');
        sel.value = cur;
      }
      renderAssignTable(true);
    })
    .withFailureHandler(handleServerError)
    .getUmpireDirectory(getToken_());
}

function renderAssignTable(force) {
  const tbody = document.getElementById('assignTableBody');
  const bar = document.getElementById('umpireWorkloadBar');
  if (!tbody) return;
  if (!force && (currentPageId !== 'umpireAssignPage' || tbody.contains(document.activeElement))) return;

  const matches = DB.matches || [];
  const catF = ((document.getElementById('assignFilterCategory') || {}).value) || 'ALL';
  const stF = ((document.getElementById('assignFilterStatus') || {}).value) || 'ALL';

  if (bar) {
    const counts = {};
    matches.filter(function(m) { return m.status !== 'Finished'; }).forEach(function(m) {
      if (m.assignedUmpireId) counts[m.assignedUmpireId] = (counts[m.assignedUmpireId] || 0) + 1;
    });
    bar.innerHTML = UMPIRES_CACHE.map(function(u) {
      return '<span class="badge badge-umpire">' + esc(u.fullName) + ' (' + esc(u.umpireId) + '): ' + (counts[u.umpireId] || 0) + ' คู่</span>';
    }).join('');
  }

  const filtered = matches.filter(function(m) {
    if (catF !== 'ALL' && String(m.category).toUpperCase() !== catF) return false;
    if (stF !== 'ALL' && String(m.status).toLowerCase() !== stF.toLowerCase()) return false;
    return true;
  });

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:20px; color:#64748b;">ไม่พบแมตช์ตามตัวกรอง</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map(function(m) {
    const assignedId = String(m.assignedUmpireId || '').trim();
    const courtVal = smHasCourt_(m.assignedCourt) ? m.assignedCourt : (smHasCourt_(m.court) ? m.court : '');
    const opts = ['<option value="">-- ยังไม่มอบหมาย --</option>'].concat(
      UMPIRES_CACHE.map(function(u) {
        return '<option value="' + esc(u.umpireId) + '"' + (String(u.umpireId) === assignedId ? ' selected' : '') + '>' + esc(u.fullName) + ' (' + esc(u.umpireId) + ')</option>';
      })
    ).join('');
   const cOpts = ['<option value="">คิวรอ (ว่าง)</option>'].concat(
      getConfiguredCourtsList_(courtVal || undefined).map(function(cn) {
        return '<option value="' + esc(cn) + '"' + (cn === courtVal ? ' selected' : '') + '>' + esc(cn) + '</option>';
      })
    ).join('');

    const fA = formatFullTeamLabel_(m.teamA, m.category).fullLine;
    const fB = formatFullTeamLabel_(m.teamB, m.category).fullLine;

    return '<tr>' +
      '<td><b>' + esc(m.matchId) + '</b></td>' +
      '<td>' + esc(m.category) + ' • ' + esc(m.round || '') + '</td>' +
      '<td><b>' + esc(fA) + '</b><br><span style="color:#64748b; font-size:0.78rem;">vs</span> <b>' + esc(fB) + '</b></td>' +
      '<td><select id="court_ump_' + esc(m.matchId) + '" class="form-control" style="padding:5px 8px; width:110px;">' + cOpts + '</select></td>' +
      '<td>' + esc(getThaiMatchStatusLabel_(m.status)) + '</td>' +
      '<td><select id="sel_ump_' + esc(m.matchId) + '" class="form-control" style="padding:5px 8px;">' + opts + '</select></td>' +
      '<td><button type="button" class="btn btn-primary btn-sm" onclick="saveAssignRow(\'' + esc(m.matchId) + '\')">มอบหมาย</button></td></tr>';
  }).join('');
}

function saveAssignRow(matchId) {
  const sel = document.getElementById('sel_ump_' + matchId);
  const courtEl = document.getElementById('court_ump_' + matchId);
  doAssignUmpire_(matchId, sel ? sel.value : '', courtEl ? courtEl.value : '', true);
}

function saveScheduleCardAssign(matchId) {
  const sel = document.getElementById('sched_ump_' + matchId);
  const courtEl = document.getElementById('sched_court_' + matchId);
  doAssignUmpire_(matchId, sel ? sel.value : '', courtEl ? courtEl.value : '', false);
}

function doAssignUmpire_(matchId, umpireId, courtVal, fromAssignPage) {
  const umpire = UMPIRES_CACHE.find(function(u) { return String(u.umpireId) === String(umpireId); });
  const matchObj = (DB.matches || []).find(function(m) { return String(m.matchId) === String(matchId); });
  const targetCourt = String(courtVal || '').trim();
  const isTargetRealCourt = smHasCourt_(targetCourt);

  if (matchObj) {
    const curCourt = smHasCourt_(matchObj.assignedCourt) ? matchObj.assignedCourt : (smHasCourt_(matchObj.court) ? matchObj.court : '');
    const isSameCourt = String(curCourt).trim() === targetCourt;

    // 1) ห้ามล้างคอร์ทของแมตช์ที่กำลังแข่งขันอยู่ (Live)
    if (!isTargetRealCourt && matchObj.status === 'Live') {
      showToast('แมตช์ ' + matchId + ' กำลังแข่งขันอยู่ ไม่สามารถนำกลับคิวรอตรงนี้ได้ (ให้ใช้ปุ่มจัดการ/ย้าย หรือตกค้าง/เลื่อน)', 'error');
      return;
    }

    // 2) ถ้าแมตช์ตกค้าง ห้ามจ่ายลงสนามจนกว่าจะปลดตกค้าง
    if (isTargetRealCourt && smIsDeferredMatch_(matchObj)) {
      showToast('แมตช์ ' + matchId + ' อยู่ในสถานะตกค้าง/เลื่อน กรุณากด "ปลดตกค้าง" ก่อนเรียกเข้าสนาม', 'warning');
      return;
    }

    // 3) ตรวจนักกีฬาซ้ำข้ามสนาม + ตรวจว่าคอร์ทปลายทางว่างหรือไม่ (เฉพาะตอนเปลี่ยน/เพิ่มคอร์ทใหม่)
    if (isTargetRealCourt && !isSameCourt) {
      const playerConflicts = smFindActivePlayerConflicts_(matchId, targetCourt);
      if (playerConflicts.length) {
        const lines = playerConflicts.map(function(c) {
          return '• ' + c.player + ' (' + c.matchId + ' | ' + c.court + ' | ' + c.statusText + ')';
        }).join('\n');
        alert('ไม่สามารถเรียกนักกีฬาลงสนามซ้ำได้!\n\nนักกีฬาติดสถานะกำลังแข่ง/รอเรียกแข่งอยู่อีกสนาม:\n' + lines);
        showToast('ห้ามลงซ้ำ 2 สนาม: ' + playerConflicts[0].player + ' อยู่ที่ ' + playerConflicts[0].court, 'error');
        return;
      }

      const courtHolder = (DB.matches || []).find(function(other) {
        if (!other || String(other.matchId) === String(matchId)) return false;
        if (other.status === 'Finished' || smIsDeferredMatch_(other)) return false;
        const otherPaused = !!(other.holdReason && String(other.holdReason).trim());
        if (otherPaused) return false;
        const oc = smHasCourt_(other.assignedCourt) ? other.assignedCourt : (smHasCourt_(other.court) ? other.court : '');
        return oc === targetCourt;
      });
      if (courtHolder) {
        const hTxt = courtHolder.status === 'Live' ? 'กำลังแข่งขัน' : 'รอเรียกแข่งขัน';
        alert('สนาม ' + targetCourt + ' ไม่ว่าง!\n\nมีแมตช์ใช้งานอยู่: ' + courtHolder.matchId + ' (' + hTxt + ')');
        showToast('สนาม ' + targetCourt + ' มีแมตช์ ' + courtHolder.matchId + ' ใช้งานอยู่แล้ว', 'error');
        return;
      }
    }

    if (matchObj.status === 'Live' && !confirm('แมตช์นี้กำลังแข่งขันอยู่ (Live) ยืนยันบันทึกการเปลี่ยนแปลง?')) return;
  }

  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      if (!res || !res.ok) { showToast((res && res.message) || 'มอบหมายไม่สำเร็จ', 'error'); return; }
      if (matchObj) {
        matchObj.assignedUmpireId = umpireId;
        matchObj.assignedUmpireName = umpire ? umpire.fullName : '';
        matchObj.assignedCourt = isTargetRealCourt ? targetCourt : '';
        matchObj.court = isTargetRealCourt ? targetCourt : '';
      }
      if (typeof smFetchControlData_ === 'function') smFetchControlData_(true);
      if (fromAssignPage) renderAssignTable(true);
      else renderScheduleAndOverview(true);
      showToast('บันทึกการมอบหมายเรียบร้อยแล้ว', 'success');
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .assignUmpireToMatch({
      token: getToken_(),
      matchId: matchId,
      umpireId: umpireId,
      umpireName: umpire ? umpire.fullName : '',
      court: isTargetRealCourt ? targetCourt : '',
      forceReassign: !!(matchObj && matchObj.status === 'Live')
    });
}

function loadUmpireAssignedMatches() {
  if (!currentUser || currentUser.role !== 'UMPIRE' || !getToken_()) return;
  const lbl = document.getElementById('umpireIdentityLabel');
  if (lbl) lbl.innerText = 'กรรมการ: ' + currentUser.name + ' (' + currentUser.umpireId + ')';

  google.script.run
    .withSuccessHandler(function(list) {
      UMPIRE_MY_MATCHES = Array.isArray(list) ? list : [];
      const box = document.getElementById('umpireAssignedList');
      if (!box) return;
      if (!UMPIRE_MY_MATCHES.length) {
        box.innerHTML = '<div class="card" style="text-align:center; padding:28px; color:#64748b;">ยังไม่มีแมตช์ที่ได้รับมอบหมายในขณะนี้</div>';
        return;
      }
      box.innerHTML = UMPIRE_MY_MATCHES.map(function(m) {
        return '<div class="card" style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">' +
          '<div><b>' + esc(m.matchId) + '</b> • <span class="badge badge-navy">' + esc(m.category) + '</span> • ' + esc(m.assignedCourt || m.court || '-') + ' • <i>' + esc(getThaiMatchStatusLabel_(m.status)) + '</i>' +
          '<div style="margin-top:4px; font-weight:700;">' + esc(stripSeedBadge_(m.teamA)) + ' vs ' + esc(stripSeedBadge_(m.teamB)) + '</div></div>' +
          '<button type="button" class="btn btn-gold btn-sm" onclick="openMatchInUmpire(\'' + esc(m.matchId) + '\')">🎯 เปิดหน้าตัดสิน</button></div>';
      }).join('');
    })
    .withFailureHandler(handleServerError)
    .getAssignedMatchesForUmpire(getToken_());
}

/* ================= 7. CERTIFY, UNLOCK, PODIUM, REPORTS & ANALYTICS ================= */

function renderCertifyAndPodium() {
  const tbody = document.getElementById('certifyTableBody'), pod = document.getElementById('podiumContainer');
  if (!tbody || !pod) return;
  const matches = DB.matches || [];
  const canUnlock = currentUser && (currentUser.role === 'ADMIN' || currentUser.role === 'REFEREE');

  tbody.innerHTML = matches.map(function(m) {
    const isCert = String(m.certified || '').toLowerCase() === 'yes';
    const fA = formatFullTeamLabel_(m.teamA, m.category);
    const fB = formatFullTeamLabel_(m.teamB, m.category);
    const fW = m.winnerName ? formatFullTeamLabel_(m.winnerName, m.category).fullLine : '-';

 const isDeferred = (typeof smIsDeferredMatch_ === 'function') && smIsDeferredMatch_(m);
      const isPaused = !isDeferred && !!(m.holdReason && String(m.holdReason).trim()) && m.status !== 'Finished';
      const hasWinner = !!String(m.winnerName || '').trim();
      const isFinished = (m.status === 'Finished' && hasWinner);
      const isFinishedNoWinner = (m.status === 'Finished' && !hasWinner);
      const isLive = (m.status === 'Live');
      const isAdminRole = !!(currentUser && String(currentUser.role || '').toUpperCase() === 'ADMIN');

      const statusBadgeHtml = isCert
        ? '<span class="badge badge-player">✓ รับรองแล้ว' + (m.rank ? ' (' + esc(m.rank) + ')' : '') + '</span>'
        : isFinished
          ? '<span class="badge badge-referee">รอรับรอง</span>'
          : isFinishedNoWinner
            ? '<span class="badge" style="background:#fee2e2; color:#b91c1c;">จบแล้ว (ไม่มีชื่อผู้ชนะ)</span>'
            : isDeferred
              ? '<span class="badge" style="background:#fee2e2; color:#b91c1c;">ตกค้าง / เลื่อน</span>'
              : isPaused
                ? '<span class="badge" style="background:#fef3c7; color:#92400e;">พักแมตช์</span>'
                : isLive
                  ? '<span class="badge" style="background:#fef3c7; color:#92400e;">● กำลังแข่งขัน</span>'
                  : '<span class="badge" style="background:#f1f5f9; color:#64748b;">รอแข่งขัน</span>';

      const actionHtml = isCert
        ? (canUnlock
            ? '<button type="button" class="btn btn-outline btn-sm" onclick="unlockMatch(\'' + esc(m.matchId) + '\')">🔓 ปลดล็อกผล</button>'
            : '<span style="color:#64748b; font-size:0.78rem;">ล็อกแล้ว</span>')
        : isFinished
          ? '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
              '<select id="rankSel_' + esc(m.matchId) + '" class="form-control" style="width:auto; padding:4px 8px; font-size:0.78rem;">' +
                '<option value="">ผลรอบปกติ</option>' +
                '<option value="ชนะเลิศ (อันดับ 1)">🥇 ชนะเลิศ (อันดับ 1)</option>' +
                '<option value="รองชนะเลิศอันดับ 1">🥈 รองชนะเลิศอันดับ 1</option>' +
                '<option value="รองชนะเลิศอันดับ 2">🥉 รองชนะเลิศอันดับ 2</option>' +
              '</select>' +
              '<button type="button" class="btn btn-success btn-sm" onclick="certifyMatch(\'' + esc(m.matchId) + '\')">✓ รับรองผล</button>' +
              (isAdminRole
                ? '<button type="button" class="btn btn-outline btn-sm" onclick="openAdminScoreEditModal(\'' + esc(m.matchId) + '\')">✏️ แก้ไขสกอร์</button>'
                : '') +
            '</div>'
          : isFinishedNoWinner
            ? '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
                '<span style="color:#b91c1c; font-size:0.78rem;">ยังไม่ระบุผู้ชนะ</span>' +
                (isAdminRole
                  ? '<button type="button" class="btn btn-outline btn-sm" onclick="openAdminScoreEditModal(\'' + esc(m.matchId) + '\')">✏️ แก้ไขสกอร์</button>'
                  : '') +
              '</div>'
            : isDeferred
              ? '<span style="color:#b91c1c; font-size:0.8rem;">ตกค้าง/เลื่อน' + (m.holdReason ? (' • ' + esc(m.holdReason)) : '') + '</span>'
              : isPaused
                ? '<span style="color:#92400e; font-size:0.8rem;">พักแมตช์ชั่วคราว</span>'
                : '<span style="color:#94a3b8; font-size:0.8rem;">' + (isLive ? 'กำลังแข่งขัน...' : 'รอตัดสินให้เสร็จ') + '</span>';

      return '<tr>' +
        '<td><b>' + esc(m.matchId) + '</b><div style="font-size:0.78rem; color:#475569;">' + esc(fA.fullLine) + ' vs ' + esc(fB.fullLine) + '</div></td>' +
        '<td><span class="badge badge-navy">' + esc(m.category) + '</span></td>' +
        '<td><b>' + esc(fW) + '</b></td>' +
        '<td class="tabular-nums"><b>' + esc(m.scoreSummary || '0-0') + '</b></td>' +
        '<td>' + statusBadgeHtml +
        (m.certifiedBy ? '<div style="font-size:0.7rem; color:#64748b;">โดย ' + esc(m.certifiedBy) + '</div>' : '') + '</td>' +
        '<td>' + actionHtml + '</td></tr>';
  }).join('') || '<tr><td colspan="6" style="text-align:center; padding:20px; color:#64748b;">ยังไม่มีแมตช์การแข่งขัน</td></tr>';

  const podiumMatches = matches.filter(function(m) { return String(m.certified || '').toLowerCase() === 'yes' && m.rank; });
  if (!podiumMatches.length) {
    pod.innerHTML = '<div class="card" style="text-align:center; color:#64748b; grid-column:1/-1;">ยังไม่มีรายการที่รับรองผลอันดับ Podium</div>';
  } else {
    pod.innerHTML = podiumMatches.map(function(m) {
      const fW = formatFullTeamLabel_(m.winnerName, m.category);
      const wAv = fW.det || getTeamDetailsFromPlayers(m.winnerName, '', '', m.category);
      const r1 = String(m.rank).indexOf('ชนะเลิศ (') !== -1;
      return '<div class="podium-card' + (r1 ? ' rank-1' : '') + '">' +
        '<div style="font-size:2rem;">' + (r1 ? '🥇' : '🥈') + '</div>' +
        '<h3 style="color:#0b1120; margin:6px 0;">' + esc(m.rank) + '</h3>' +
        '<span class="badge badge-navy">' + esc(getCategoryLabel_(m.category)) + '</span>' +
        '<div class="podium-avatars"><img src="' + wAv.av1 + '">' + (wAv.p2 ? '<img src="' + wAv.av2 + '">' : '') + '</div>' +
        '<div style="font-size:1.05rem; font-weight:800;">' + esc(fW.fullLine) + '</div>' +
        '<div style="font-size:0.82rem; color:#64748b; margin-top:4px;">สกอร์: ' + esc(m.scoreSummary) + '</div></div>';
    }).join('');
  }
}

function certifyMatch(id) {
  const rankVal = (document.getElementById('rankSel_' + id) || {}).value || '';
  if (!confirm('ยืนยันรับรองผลการแข่งขันแมตช์ ' + id + '? (หลังรับรองระบบจะล็อกผลคะแนนอัตโนมัติ)')) return;
  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(r) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerResponse(r);
      showToast('รับรองผลการแข่งขัน ' + id + ' เรียบร้อยแล้ว', 'success');
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .certifyMatchResult(id, rankVal, getToken_());
}

function unlockMatch(id) {
  const reason = prompt('ระบุเหตุผลในการปลดล็อกผลการแข่งขันแมตช์ ' + id + ':');
  if (reason === null) return;
  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(r) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerResponse(r);
      showToast('ปลดล็อกแมตช์ ' + id + ' เรียบร้อยแล้ว', 'info');
    })
    .withFailureHandler(function(e) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      handleServerError(e);
    })
    .unlockCertifiedMatch(id, reason || 'ปลดล็อกโดยผู้มีสิทธิ์', getToken_());
}

function renderResultsReportTable() {
  const tbody = document.getElementById('resultsReportTableBody');
  if (!tbody) return;
  const courtSel = document.getElementById('repCourtFilter');
  if (courtSel && courtSel.options.length <= 1) {
    courtSel.innerHTML = '<option value="ALL">ทุกสนาม</option>' + getConfiguredCourtsList_().map(function(c) {
      return '<option value="' + esc(c) + '">' + esc(c) + '</option>';
    }).join('');
  }
  const catF = ((document.getElementById('repCatFilter') || {}).value) || 'ALL';
  const courtF = (courtSel && courtSel.value) || 'ALL';
  const q = ((document.getElementById('repSearchInput') || {}).value || '').trim().toLowerCase();

  const rows = (DB.matches || []).filter(function(m) {
    if (catF !== 'ALL' && String(m.category).toUpperCase() !== catF) return false;
    if (courtF !== 'ALL' && String(m.court || '') !== courtF) return false;
    if (q && [m.matchId, m.round, m.teamA, m.teamB, m.winnerName].join(' ').toLowerCase().indexOf(q) === -1) return false;
    return true;
  });

  tbody.innerHTML = rows.map(function(m) {
    return '<tr><td><b>' + esc(m.matchId) + '</b></td><td>' + esc(m.category) + '</td><td>' + esc(m.round) + '</td>' +
      '<td>' + esc(m.court) + ' (' + esc(m.time) + ')</td>' +
      '<td>' + esc(stripSeedBadge_(m.teamA)) + ' vs ' + esc(stripSeedBadge_(m.teamB)) + '</td>' +
      '<td class="tabular-nums"><b>' + esc(m.scoreSummary || '0-0') + '</b></td>' +
      '<td><b>' + esc(stripSeedBadge_(m.winnerName || '-')) + '</b></td>' +
      '<td>' + (String(m.certified).toLowerCase() === 'yes' ? '<span class="badge badge-player">✓ รับรอง</span>' : '<span class="badge badge-viewer">ยังไม่รับรอง</span>') + '</td></tr>';
  }).join('') || '<tr><td colspan="8" style="text-align:center; padding:20px; color:#64748b;">ไม่พบข้อมูลรายงาน</td></tr>';
}

function exportResultsToCsv() {
  const header = ['MatchID', 'Category', 'Round', 'Court', 'Time', 'TeamA', 'TeamB', 'Score', 'Winner', 'Status', 'Certified', 'Rank'];
  const lines = [header.join(',')];
  (DB.matches || []).forEach(function(m) {
    const vals = [m.matchId, m.category, m.round, m.court, m.time, stripSeedBadge_(m.teamA), stripSeedBadge_(m.teamB), m.scoreSummary, stripSeedBadge_(m.winnerName), m.status, m.certified, m.rank];
    lines.push(vals.map(function(v) { return '"' + String(v || '').replace(/"/g, '""') + '"'; }).join(','));
  });
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'BADWEB_Results_' + new Date().toISOString().slice(0, 10) + '.csv';
  a.click();
  showToast('ส่งออกไฟล์รายงาน CSV เรียบร้อยแล้ว', 'success');
}

function renderStatsAnalytics() {
  const box = document.getElementById('statsSummaryContainer');
  if (!box) return;
  const matches = DB.matches || [];
  let totalShuttles = 0;
  const byCat = {};

  matches.forEach(function(m) {
    const st = safeParseState(m.liveJson);
    if (m.status === 'Live' || m.status === 'Finished') totalShuttles += getShuttleCount_(st);
    const c = m.category || 'อื่นๆ';
    if (!byCat[c]) byCat[c] = { total: 0, done: 0, live: 0, cert: 0 };
    byCat[c].total++;
    if (m.status === 'Finished') byCat[c].done++;
    if (m.status === 'Live') byCat[c].live++;
    if (String(m.certified).toLowerCase() === 'yes') byCat[c].cert++;
  });

  const rows = Object.keys(byCat).map(function(c) {
    const x = byCat[c];
    return '<tr><td><b>' + esc(getCategoryLabel_(c)) + '</b></td><td>' + x.total + '</td><td>' + x.live + '</td><td>' + x.done + '</td><td>' + x.cert + '</td></tr>';
  }).join('');

  box.innerHTML =
    '<div class="pl-kpi-row">' +
      '<div class="pl-kpi-card"><div class="pl-kpi-num">' + (DB.players || []).length + '</div><div class="pl-kpi-lbl">ทีมทั้งหมด</div></div>' +
      '<div class="pl-kpi-card"><div class="pl-kpi-num">' + matches.length + '</div><div class="pl-kpi-lbl">แมตช์ทั้งหมด</div></div>' +
      '<div class="pl-kpi-card"><div class="pl-kpi-num" style="color:#059669;">' + matches.filter(function(m) { return m.status === 'Finished'; }).length + '</div><div class="pl-kpi-lbl">แข่งจบแล้ว</div></div>' +
      '<div class="pl-kpi-card"><div class="pl-kpi-num" style="color:#b45309;">' + totalShuttles + '</div><div class="pl-kpi-lbl">ลูกขนไก่ที่ใช้รวม (ลูก)</div></div>' +
    '</div>' +
    '<div class="card"><h3 style="margin-bottom:12px;">สรุปความคืบหน้าแยกตามประเภท</h3><div class="table-responsive"><table><thead><tr><th>ประเภท</th><th>แมตช์ทั้งหมด</th><th>กำลังแข่ง</th><th>แข่งจบแล้ว</th><th>รับรองผลแล้ว</th></tr></thead><tbody>' +
    (rows || '<tr><td colspan="5" style="text-align:center; color:#64748b;">ยังไม่มีข้อมูล</td></tr>') + '</tbody></table></div></div>';
}
function formatUmpirePairLabel(umpireId, pairCount) {
  const countText = `${Number(pairCount || 0)} คู่`;
  if (!umpireId) return countText;
  const key = String(umpireId).trim().toLowerCase();
  const p = (typeof DB !== 'undefined' && DB && DB._profileById) ? DB._profileById[key] : null;
  const name = p ? (p.display_name || p.username || p.umpire_code || '') : '';
  return name ? `${name}: ${countText}` : countText;
}