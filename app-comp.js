/* ============================================================================
   BAD WEB — app-comp.js (ไฟล์หน้าเว็บ 4/4 • สมบูรณ์ + ตัวนับแมตช์กรรมการ)
   ============================================================================ */

let GROUP_STATE_V2 = { cat: 'MS', buckets: [], locked: false, audit: [] };
let DRAGGED_GROUP_ITEM_V2 = null;
let scheduleUmpireDirLoadedAt_ = 0;
let isBulkSaving_ = false;
let currentBracketViewCat = '';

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
  phase: 'IDLE',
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

let ASE_STATE = { matchId: '', teamA: '', teamB: '', games: [{ a: 0, b: 0 }], winnerSide: '' };
let umpireViewMode = 'LOBBY';
let umpireLobbyFilter = 'ALL';
let umpireOpenDirectBoard_ = false;

let winnerSigHasInk_ = false;
let winnerSigBound_ = false;
let winnerSigDrawing_ = false;

function smJsStr_(s) {
  return esc(String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
}

function getMatchUmpireKey_(m) {
  return String((m && (m.assignedUmpireId || m.umpireId)) || '').trim();
}

function getMatchUmpireName_(m) {
  const uid = getMatchUmpireKey_(m);
  const rawName = (m && (m.assignedUmpireName || m.umpireName)) || '';
  if (typeof resolveUmpireDisplayName_ === 'function') {
    return resolveUmpireDisplayName_(uid, rawName);
  }
  return String(rawName || '').trim();
}

function buildUmpireWorkloadSummary_(matches, umpiresList) {
  const list = Array.isArray(matches) ? matches : [];
  const statsByKey = {};

  list.forEach(function(m) {
    const uid = getMatchUmpireKey_(m);
    const name = getMatchUmpireName_(m);
    const key = uid ? uid.toLowerCase() : (name ? ('name:' + name.toLowerCase()) : '');
    if (!key) return;

    if (!statsByKey[key]) {
      statsByKey[key] = {
        umpireId: uid,
        name: name,
        active: 0,
        live: 0,
        finished: 0,
        total: 0
      };
    }
    if (name && !statsByKey[key].name) statsByKey[key].name = name;
    statsByKey[key].total++;
    if (m.status === 'Finished') statsByKey[key].finished++;
    else statsByKey[key].active++;
    if (m.status === 'Live') statsByKey[key].live++;
  });

  const known = Array.isArray(umpiresList) ? umpiresList : [];
  const seenKeys = {};
  const merged = [];

  known.forEach(function(u) {
    const uid = String((u && (u.umpireId || u.id)) || '').trim();
    const name = (typeof resolveUmpireDisplayName_ === 'function')
      ? resolveUmpireDisplayName_(uid, (u && (u.fullName || u.name)) || '')
      : String((u && (u.fullName || u.name)) || '').trim();
    const key = uid ? uid.toLowerCase() : (name ? ('name:' + name.toLowerCase()) : '');
    if (!key || seenKeys[key]) return;
    seenKeys[key] = true;
    const st = statsByKey[key] || { umpireId: uid, name: name, active: 0, live: 0, finished: 0, total: 0 };
    if (name) st.name = name;
    merged.push(st);
  });

  Object.keys(statsByKey).forEach(function(key) {
    if (seenKeys[key]) return;
    const st = statsByKey[key];
    if (!st.name) return;
    seenKeys[key] = true;
    merged.push(st);
  });

  return merged;
}

function renderUmpireWorkloadChips_(containerEl, matches, umpiresList, showZero) {
  if (!containerEl) return;
  const rows = buildUmpireWorkloadSummary_(matches, umpiresList).filter(function(r) {
    if (!r.name) return false;
    return showZero ? true : (r.total > 0);
  });

  if (!rows.length) {
    containerEl.style.display = 'none';
    containerEl.innerHTML = '';
    return;
  }

  containerEl.style.display = 'flex';
  containerEl.innerHTML = rows.map(function(r) {
    const livePart = r.live > 0 ? (' • สด ' + r.live) : '';
    const detail = 'ค้าง ' + r.active + livePart + ' / รวม ' + r.total + ' คู่';
    return '<span class="badge badge-umpire" title="' + esc(r.name + ' (' + detail + ')') + '">' +
      esc(r.name) + ': <b>' + r.active + '</b> <span style="opacity:0.82; font-weight:600;">(' + esc(detail) + ')</span>' +
    '</span>';
  }).join('');
}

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
  if (m && m.groupCode) return 'กลุ่ม ' + String(m.groupCode).replace(/^G/i, '');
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
    try { rule = typeof m.matchRuleJson === 'string' ? JSON.parse(m.matchRuleJson) : m.matchRuleJson; }
    catch (e) { rule = null; }
  }
  if (!rule && SM_STATE.config) {
    rule = smIsKoMatchClient_(m) ? SM_STATE.config.knockoutRule : SM_STATE.config.groupRule;
  }
  if (!rule || !rule.winPoints) return '';
  return rule.gamesCount + '×' + rule.winPoints + (rule.deuce ? ' ดิวซ์(สูงสุด' + rule.maxPoints + ')' : ' ไม่มีดิวซ์');
}

function smGetCourtNamesClient_() {
  if (Array.isArray(SM_STATE.courtNames) && SM_STATE.courtNames.length > 0) return SM_STATE.courtNames;
  if (typeof getConfiguredCourtsList_ === 'function') return getConfiguredCourtsList_();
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
  const clean = stripSeedBadge_(teamName || '');
  if (smIsPlaceholderName_(clean)) return out;
  const det = getTeamDetailsFromPlayers(teamName, av1 || '', av2 || '', category || '');
  if (det && det.p1) add(det.p1);
  if (det && det.p2) add(det.p2);
  if (!out.length) clean.split('/').forEach(function(part) { add(part); });
  return out;
}

function smGetMatchPlayers_(m) {
  if (!m) return [];
  return smExtractIndividualPlayers_(m.teamA, m.avatarA1, m.avatarA2, m.category)
    .concat(smExtractIndividualPlayers_(m.teamB, m.avatarB1, m.avatarB2, m.category));
}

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
    if (!other || String(other.matchId) === String(cur.matchId) || other.status === 'Finished' || smIsDeferredMatch_(other)) return;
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

function renderScheduleAndOverview(skipFetch) {
  const ae = document.activeElement;
  if (ae && ae.closest && ae.closest('.mc-assign-box')) return;

  const tlWrap = document.getElementById('scheduleTimelineContainer');
  if (!tlWrap) return;

  const canManage = isManagerRole_();
  const all = DB.matches || [];
  if (canManage && typeof ensureScheduleUmpireDirectoryLoaded_ === 'function') {
    ensureScheduleUmpireDirectoryLoaded_();
  }

  const wlBar = document.getElementById('scheduleUmpireWorkloadBar');
  if (wlBar) {
    if (canManage) {
      renderUmpireWorkloadChips_(wlBar, all, (typeof UMPIRES_CACHE !== 'undefined' ? UMPIRES_CACHE : []), false);
    } else {
      wlBar.style.display = 'none';
    }
  }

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

  const groups = {};
  all.slice().sort(function(a, b) {
    const da = smExtractDayNo_(a), db = smExtractDayNo_(b);
    if (da !== db) return da - db;
    return (parseInt(a.queueOrder, 10) || 999999) - (parseInt(b.queueOrder, 10) || 999999);
  }).forEach(function(m, idx) {
    const isKo = smIsKoMatchClient_(m);
    if (stageF === 'GROUP' && isKo) return;
    if (stageF === 'KO' && !isKo) return;
    if (catF !== 'ALL' && String(m.category || '').trim().toUpperCase() !== catF) return;

    const hay = [m.matchId, m.round, m.court, m.teamA, m.teamB, getMatchUmpireName_(m)].join(' ').toLowerCase();
    if (searchQ && hay.indexOf(searchQ) === -1) return;

    const gKey = 'วันที่ ' + smExtractDayNo_(m) + ' - ' + (stageF === 'KO' ? 'รอบน็อคเอาท์' : 'รอบแบ่งกลุ่ม');
    if (!groups[gKey]) groups[gKey] = [];
    groups[gKey].push({ m: m, no: parseInt(m.queueOrder, 10) || (idx + 1) });
  });

  const keys = Object.keys(groups);
  if (!keys.length) {
    tlWrap.innerHTML = '<div class="card" style="text-align:center; padding:32px; color:#64748b;">ไม่พบแมตช์ตามเงื่อนไขที่เลือก</div>';
    return;
  }

  const courtList = smGetCourtNamesClient_();
  tlWrap.innerHTML = keys.map(function(k) {
    const cards = groups[k].map(function(item) {
      const m = item.m;
      const isFinished = m.status === 'Finished';
      const isLive = m.status === 'Live';
      const assignedId = getMatchUmpireKey_(m);
      const assignedName = getMatchUmpireName_(m);
      const courtVal = smHasCourt_(m.assignedCourt) ? m.assignedCourt : (smHasCourt_(m.court) ? m.court : '');

      let assignHtml = '';
      if (canManage && !isFinished) {
        const uOpts = ['<option value="">-- เลือกกรรมการ --</option>'].concat(
          (UMPIRES_CACHE || []).map(function(u) {
            const uid = String(u.umpireId || u.id || '');
            const uname = (typeof resolveUmpireDisplayName_ === 'function')
              ? resolveUmpireDisplayName_(uid, u.fullName || u.name || '')
              : (u.fullName || u.name || uid);
            return '<option value="' + esc(uid) + '"' + (uid === assignedId ? ' selected' : '') + '>' + esc(uname) + '</option>';
          })
        ).join('');
        const cOpts = ['<option value="">คิวรอ (ว่าง)</option>'].concat(
          courtList.map(function(cn) {
            return '<option value="' + esc(cn) + '"' + (cn === courtVal ? ' selected' : '') + '>' + esc(cn) + '</option>';
          })
        ).join('');

        assignHtml =
          '<div class="mc-assign-box" onclick="event.stopPropagation()">' +
            '<div style="display:flex; justify-content:space-between; font-size:0.72rem; color:#475569;">' +
              '<span>กรรมการ: <b>' + esc(assignedName || 'ยังไม่มอบหมาย') + '</b></span>' +
              '<span><b>' + esc(courtVal || 'คิวรอ') + '</b></span>' +
            '</div>' +
            '<div class="mc-assign-row">' +
              '<select id="sched_ump_' + esc(m.matchId) + '" class="mc-assign-select">' + uOpts + '</select>' +
              '<select id="sched_court_' + esc(m.matchId) + '" class="mc-assign-court">' + cOpts + '</select>' +
              '<button type="button" class="mc-assign-btn" onclick="saveScheduleCardAssign(\'' + smJsStr_(m.matchId) + '\')">บันทึก</button>' +
            '</div>' +
          '</div>';
      }

      return '<div class="match-card-tl ' + (isLive ? 'is-live' : '') + '">' +
        '<div class="mc-head">' +
          '<span class="mc-num-badge">คิว ' + item.no + '</span>' +
          '<span class="mc-cat-badge">' + esc(m.category) + '</span>' +
          '<span class="mc-status-badge ' + getThaiMatchStatusClass_(m.status) + '">' + esc(getThaiMatchStatusLabel_(m.status)) + '</span>' +
        '</div>' +
        '<div style="font-weight:700; font-size:0.88rem;">' + esc(stripSeedBadge_(m.teamA)) + ' <span style="color:#94a3b8;">vs</span> ' + esc(stripSeedBadge_(m.teamB)) + '</div>' +
        assignHtml +
        '<div class="mc-foot">' +
          '<span class="mc-score-pill tabular-nums">' + esc(m.scoreSummary || '0-0') + '</span>' +
          '<button type="button" class="btn btn-primary btn-sm" onclick="openMatchInUmpire(\'' + smJsStr_(m.matchId) + '\')">เปิดสนาม</button>' +
        '</div>' +
      '</div>';
    }).join('');

    return '<div class="tl-time-group"><div class="tl-time-col"><div class="tl-time-big">📅 ' + esc(k) + '</div><div class="tl-time-sub">' + groups[k].length + ' คู่</div></div><div class="tl-cards-grid">' + cards + '</div></div>';
  }).join('');
}

function renderAssignTable(force) {
  const tbody = document.getElementById('assignTableBody');
  const bar = document.getElementById('umpireWorkloadBar');
  if (!tbody) return;
  if (!force && (currentPageId !== 'umpireAssignPage' || tbody.contains(document.activeElement))) return;

  const matches = DB.matches || [];
  const catF = ((document.getElementById('assignFilterCategory') || {}).value) || 'ALL';
  const stF = ((document.getElementById('assignFilterStatus') || {}).value) || 'ALL';

  renderUmpireWorkloadChips_(bar, matches, UMPIRES_CACHE, true);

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
    const assignedId = getMatchUmpireKey_(m);
    const courtVal = smHasCourt_(m.assignedCourt) ? m.assignedCourt : (smHasCourt_(m.court) ? m.court : '');
    const opts = ['<option value="">-- ยังไม่มอบหมาย --</option>'].concat(
      (UMPIRES_CACHE || []).map(function(u) {
        const uid = String(u.umpireId || u.id || '');
        const uname = (typeof resolveUmpireDisplayName_ === 'function')
          ? resolveUmpireDisplayName_(uid, u.fullName || u.name || '')
          : (u.fullName || u.name || uid);
        return '<option value="' + esc(uid) + '"' + (uid === assignedId ? ' selected' : '') + '>' + esc(uname) + '</option>';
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
  const umpire = (UMPIRES_CACHE || []).find(function(u) { return String(u.umpireId || u.id) === String(umpireId); });
  const umpireName = (typeof resolveUmpireDisplayName_ === 'function')
    ? resolveUmpireDisplayName_(umpireId, umpire ? (umpire.fullName || umpire.name) : '')
    : (umpire ? (umpire.fullName || umpire.name || '') : '');
  const matchObj = (DB.matches || []).find(function(m) { return String(m.matchId) === String(matchId); });
  const targetCourt = String(courtVal || '').trim();
  const isTargetRealCourt = smHasCourt_(targetCourt);

  pendingWrites++;
  google.script.run
    .withSuccessHandler(function(res) {
      pendingWrites = Math.max(0, pendingWrites - 1);
      if (!res || !res.ok) { showToast((res && res.message) || 'มอบหมายไม่สำเร็จ', 'error'); return; }
      if (matchObj) {
        matchObj.assignedUmpireId = umpireId;
        matchObj.umpireId = umpireId;
        matchObj.assignedUmpireName = umpireName;
        matchObj.umpireName = umpireName;
        matchObj.assignedCourt = isTargetRealCourt ? targetCourt : '';
        matchObj.court = isTargetRealCourt ? targetCourt : '';
      }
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
      umpireName: umpireName,
      court: isTargetRealCourt ? targetCourt : '',
      forceReassign: !!(matchObj && matchObj.status === 'Live')
    });
}