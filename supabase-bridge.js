/* ============================================================================
   BAD WEB — supabase-bridge.js (ตัวเชื่อม ScriptComp -> Supabase อัตโนมัติ)
   ทำหน้าที่:
   1) ซิงก์ชื่อฟิลด์ระหว่าง DB ของ Supabase กับตัวแปรที่ ScriptComp ใช้งาน
   2) แปลงคำสั่ง google.script.run ทั้ง 28 ฟังก์ชันให้ทำงานบน Supabase + RPC จริง
   ============================================================================ */

(function() {
  const DEFAULT_REST_MINS_ = 10;
  const NO_AVATAR_ = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Ccircle cx='32' cy='32' r='32' fill='%23cbd5e1'/%3E%3C/svg%3E";

 /* ---------- 1. Field Compatibility Sync ---------- */
  function syncCompAliases_() {
    if (typeof DB === 'undefined' || !DB) return;

    (DB.categories || []).forEach(function(c) {
      const key = 'group_lock_' + String(c.code || '').toUpperCase();
      if (DB.appSettings && DB.appSettings[key]) {
        c.groupLockJson = JSON.stringify(DB.appSettings[key]);
      } else if (!c.groupLockJson) {
        c.groupLockJson = '';
      }
    });

    (DB.matches || []).forEach(function(m) {
      // 1) ดึงสถานะสกอร์และตรวจว่าเป็น JSON ที่สมบูรณ์จริง (กัน "[object Object]" หรือ "{}")
      let parsedObj = null;
      const cands = [m.liveJson, m.scoreStateJson, m.score_json];
      for (let i = 0; i < cands.length; i++) {
        const v = cands[i];
        if (!v) continue;
        if (typeof v === 'object' && Object.keys(v).length > 0 && (v.scoreA !== undefined || v.scoreB !== undefined || Array.isArray(v.games))) {
          parsedObj = v;
          break;
        }
        if (typeof v === 'string') {
          const s = v.trim();
          if (s.startsWith('{') && s !== '{}') {
            try {
              const obj = JSON.parse(s);
              if (obj && typeof obj === 'object' && (obj.scoreA !== undefined || obj.scoreB !== undefined || Array.isArray(obj.games))) {
                parsedObj = obj;
                break;
              }
            } catch (e) {}
          }
        }
      }

      // 2) ถ้า JSON ว่างหรือเสีย แต่ scoreSummary มีแต้ม (เช่น "4-9") ให้สร้าง state คืนจาก scoreSummary
      if (!parsedObj && m.scoreSummary && m.scoreSummary !== '0-0' && String(m.scoreSummary).indexOf('BYE') === -1) {
        const parts = String(m.scoreSummary).split(',').map(function(p) {
          const ab = p.trim().split('-');
          return { a: parseInt(ab[0], 10) || 0, b: parseInt(ab[1], 10) || 0 };
        }).filter(function(g) { return !isNaN(g.a) && !isNaN(g.b); });
        if (parts.length) {
          const last = parts[parts.length - 1];
          const prevGames = parts.slice(0, -1);
          let sA = 0, sB = 0;
          prevGames.forEach(function(g) { if (g.a > g.b) sA++; else if (g.b > g.a) sB++; });
          parsedObj = {
            scoreA: last.a,
            scoreB: last.b,
            setsA: sA,
            setsB: sB,
            games: prevGames,
            serverSide: 'A',
            posA: { R: 1, L: 2 },
            posB: { R: 1, L: 2 },
            visualSwapped: false,
            shuttles: 1,
            isOver: m.status === 'Finished'
          };
        }
      }

      m.liveJson = parsedObj ? JSON.stringify(parsedObj) : '{}';
      m.scoreStateJson = m.liveJson;

      if (m.winnerName === undefined) m.winnerName = m.winner || '';
      if (m.assignedCourt === undefined) m.assignedCourt = m.court || '';
      if (m.assignedUmpireId === undefined) m.assignedUmpireId = m.umpireId || '';
      if (m.assignedUmpireName === undefined) m.assignedUmpireName = m.umpireName || '';
      if (m.rank === undefined) m.rank = m.rankLabel || '';
      if (m.scheduledDuration === undefined) m.scheduledDuration = m.duration || 30;
    });
  }
  window.addEventListener('DOMContentLoaded', function() {
    if (typeof window.renderAllViews === 'function' && !window.renderAllViews._sbAliased) {
      const origRender = window.renderAllViews;
      window.renderAllViews = function() {
        syncCompAliases_();
        return origRender.apply(this, arguments);
      };
      window.renderAllViews._sbAliased = true;
    }
  });

  /* ---------- 2. Helper Functions ---------- */
  async function must_(query) {
    const { data, error } = await query;
    if (error) throw error;
    return data;
  }

  function escHtml_(s) {
    return String(s ?? '').replace(/[&<>"']/g, function(c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function safeParseState_(raw) {
    if (typeof window.safeParseState === 'function') {
      try { return window.safeParseState(raw) || {}; } catch (e) {}
    }
    if (raw && typeof raw === 'object') return Object.assign({}, raw);
    try { return JSON.parse(String(raw || '{}')) || {}; } catch (e) { return {}; }
  }

  function queueBase_(stage, skip) {
    return (DB.matches || []).reduce(function(max, m) {
      if ((stage !== 'KNOCKOUT' && m.stage !== 'GROUP') || skip(m)) return max;
      return Math.max(max, Number(m.queueOrder) || 0);
    }, 0);
  }

  function findMatchByCode_(matchId) {
    const id = String(matchId || '').trim();
    return (DB.matches || []).find(function(m) {
      return String(m.matchId) === id || String(m.uuid) === id;
    }) || null;
  }

  function findTeamUuid_(teamIdOrName, catCode) {
    if (!teamIdOrName) return null;
    const raw = String(teamIdOrName).trim();
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) return raw;
    const clean = (typeof stripSeedBadge_ === 'function') ? stripSeedBadge_(raw) : raw;
    const cat = String(catCode || '').trim().toUpperCase();
    const hit = (DB.players || []).find(function(p) {
      if (cat && String(p.category || '').toUpperCase() !== cat) return false;
      return String(p.teamId || '') === raw ||
             String(p.teamName || '').trim() === clean ||
             String(p.name1 || '').trim() === clean;
    });
    return hit ? hit.id : null;
  }

  function findCourtUuid_(courtLabel) {
    if (!courtLabel) return null;
    const lbl = String(courtLabel).trim();
    if (!lbl || lbl === '-' || lbl.indexOf('BYE') !== -1 || lbl.indexOf('ชนะบาย') !== -1) return null;
    const c = (DB._courtByLabel && DB._courtByLabel[lbl]) ||
      (DB.courts || []).find(function(x) { return (x.label || x.name) === lbl; });
    return c ? c.id : null;
  }

  function defaultScheduleConfig_() {
    const courtsCount = (DB.courts && DB.courts.length) || (DB.settings && DB.settings.courtsCount) || 6;
    return {
      activeCourtsCount: courtsCount,
      avgMatchMinutes: 20,
      restMinutes: DEFAULT_REST_MINS_,
      autoDispatch: true,
      lunchBreak: { enabled: false, start: '12:00', end: '13:00' },
      pauseWindows: [],
      days: [
        { dayNo: 1, date: (DB.settings && DB.settings.tournamentDate) || '', label: 'วันที่ 1 (รอบแบ่งกลุ่ม)', startTime: '09:00', stage: 'GROUP' },
        { dayNo: 2, date: '', label: 'วันที่ 2 (รอบน็อกเอาต์)', startTime: '09:00', stage: 'KNOCKOUT' }
      ],
      groupRule: { gamesCount: 1, winPoints: 30, deuce: false, maxPoints: 30, switchPoint: 15 },
      knockoutRule: { gamesCount: 3, winPoints: 21, deuce: true, maxPoints: 30, switchPoint: 11 },
      categoryOrder: (DB.categories || []).map(function(c) { return c.code; }),
      groupOrder: []
    };
  }

  function buildCourtStatesObj_() {
    const courtsMap = {};
    const names = [];
    (DB.courts || []).slice().sort(function(a, b) { return (a.court_no || 0) - (b.court_no || 0); }).forEach(function(c) {
      const lbl = c.label || c.name || ('Court ' + c.court_no);
      names.push(lbl);
      const curM = c.current_match_id ? (DB.matches || []).find(function(m) { return m.uuid === c.current_match_id; }) : null;
      courtsMap[lbl] = {
        court: lbl,
        state: String(c.status || 'IDLE').toUpperCase(),
        matchId: curM ? curM.matchId : '',
        reason: c.reason || ''
      };
    });
    return { courtNames: names, courtStates: { courts: courtsMap, revision: Date.now() } };
  }

  async function refreshAndReturn_(extra) {
    const prevPending = (typeof pendingWrites !== 'undefined') ? pendingWrites : 0;
    const prevSaving = (typeof isSavingNow !== 'undefined') ? isSavingNow : false;
    try {
      if (typeof pendingWrites !== 'undefined') pendingWrites = 0;
      if (typeof isSavingNow !== 'undefined') isSavingNow = false;
      if (typeof syncFromSupabase === 'function') await syncFromSupabase(false);
    } finally {
      if (typeof pendingWrites !== 'undefined') pendingWrites = prevPending;
      if (typeof isSavingNow !== 'undefined') isSavingNow = prevSaving;
    }
    syncCompAliases_();
    const cs = buildCourtStatesObj_();
    return Object.assign({ ok: true, courtStates: cs.courtStates }, extra || {});
  }

  /* ---------- 2.5 Schedule Queue & Time-Slot Engine ---------- */
  function toMins_(tStr) {
    const p = String(tStr || '09:00').split(':');
    return (parseInt(p[0], 10) || 9) * 60 + (parseInt(p[1], 10) || 0);
  }

  function fmtMins_(m) {
    const hh = String(Math.floor(m / 60) % 24).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    return hh + ':' + mm;
  }

  function skipPauseWindows_(mins, avgMins, pauseWindows) {
    let cur = mins;
    const wins = Array.isArray(pauseWindows) ? pauseWindows : [];
    for (let guard = 0; guard < 20; guard++) {
      let shifted = false;
      for (let i = 0; i < wins.length; i++) {
        const w = wins[i];
        if (!w || !w.start || !w.end) continue;
        const ws = toMins_(w.start), we = toMins_(w.end);
        if (we > ws && cur < we && (cur + avgMins) > ws) {
          cur = we;
          shifted = true;
        }
      }
      if (!shifted) break;
    }
    return cur;
  }

  function buildGroupBlocks_(cats, cfg) {
    const blocks = [];
    (cats || []).forEach(function(rawCat) {
      const catCode = String(rawCat || '').trim().toUpperCase();
      const catObj = DB._catByCode && DB._catByCode[catCode];
      const lk = DB.appSettings && DB.appSettings['group_lock_' + catCode];
      if (!catObj || !lk || !lk.groups) return;

      const groupKeys = Object.keys(lk.groups).sort();
      let totalTeams = 0;
      const groupRounds = {};
      let maxRounds = 0;

      groupKeys.forEach(function(gk) {
        const members = (lk.groups[gk] || []).slice();
        totalTeams += members.length;
        if (members.length < 2) { groupRounds[gk] = []; return; }
        if (members.length % 2 === 1) members.push(null);
        const n = members.length;
        const rounds = [];
        for (let r = 0; r < n - 1; r++) {
          const pairs = [];
          for (let i = 0; i < n / 2; i++) {
            const a = members[i], b = members[n - 1 - i];
            if (a && b) pairs.push([a, b]);
          }
          rounds.push(pairs);
          members.splice(1, 0, members.pop());
        }
        groupRounds[gk] = rounds;
        if (rounds.length > maxRounds) maxRounds = rounds.length;
      });

      const gCounter = {};
      for (let r = 0; r < maxRounds; r++) {
        const blockMatches = [];
        groupKeys.forEach(function(gk) {
          const pairs = (groupRounds[gk] && groupRounds[gk][r]) || [];
          const ch = gk.replace(/^G/i, '');
          pairs.forEach(function(pair) {
            gCounter[gk] = (gCounter[gk] || 0) + 1;
            blockMatches.push({
              category_id: catObj.id,
              catCode: catCode,
              match_code: catCode + '-G' + ch + String(gCounter[gk]).padStart(2, '0'),
              stage: 'GROUP',
              group_code: gk,
              round_name: 'รอบแบ่งกลุ่ม Group ' + ch + ' (นัดที่ ' + (r + 1) + ')',
              round_order: r + 1,
              team_a_id: pair[0].id || findTeamUuid_(pair[0].teamId, catCode),
              team_b_id: pair[1].id || findTeamUuid_(pair[1].teamId, catCode),
              teamAName: pair[0].playersText || pair[0].teamLabel || '',
              teamBName: pair[1].playersText || pair[1].teamLabel || ''
            });
          });
        });
        if (blockMatches.length) {
          blocks.push({
            id: catCode + '|R' + (r + 1),
            catCode: catCode,
            roundNo: r + 1,
            totalTeams: totalTeams,
            isSmallCat: totalTeams <= 16,
            matches: blockMatches
          });
        }
      }
    });
    return blocks;
  }

  function autoOrderGroupBlocks_(blocks, cfg) {
    const warnings = [];
    const byKey = {};
    blocks.forEach(function(b) { byKey[b.id] = b; });

    const seq = (cfg && Array.isArray(cfg.groupSequence)) ? cfg.groupSequence : [];
    const ordered = [];
    const used = {};
    if (seq.length) {
      seq.forEach(function(item) {
        const c = String(item.cat || '').trim().toUpperCase();
        const rd = String(item.round || 'ALL').trim().toUpperCase();
        if (rd === 'ALL') {
          blocks.filter(function(b) { return b.catCode === c && !used[b.id]; })
            .sort(function(a, b) { return a.roundNo - b.roundNo; })
            .forEach(function(b) { used[b.id] = true; ordered.push(b); });
        } else {
          const k = c + '|' + rd;
          if (byKey[k] && !used[k]) { used[k] = true; ordered.push(byKey[k]); }
        }
      });
    }

    const rem = blocks.filter(function(b) { return !used[b.id]; });
    const largeByCat = {};
    const smallQueues = {};
    rem.forEach(function(b) {
      if (!b.isSmallCat) {
        if (!largeByCat[b.catCode]) largeByCat[b.catCode] = [];
        largeByCat[b.catCode].push(b);
      } else {
        if (!smallQueues[b.catCode]) smallQueues[b.catCode] = [];
        smallQueues[b.catCode].push(b);
      }
    });
    Object.keys(largeByCat).forEach(function(c) {
      largeByCat[c].sort(function(a, b) { return a.roundNo - b.roundNo; });
      largeByCat[c].forEach(function(b) { ordered.push(b); });
    });
    Object.keys(smallQueues).forEach(function(c) {
      smallQueues[c].sort(function(a, b) { return a.roundNo - b.roundNo; });
    });

    while (true) {
      const avail = Object.keys(smallQueues).filter(function(c) { return smallQueues[c].length > 0; });
      if (!avail.length) break;
      const lastCat = ordered.length ? ordered[ordered.length - 1].catCode : '';
      avail.sort(function(a, b) { return smallQueues[b].length - smallQueues[a].length; });
      const pickCat = avail.find(function(c) { return c !== lastCat; }) || avail[0];
      ordered.push(smallQueues[pickCat].shift());
    }

    for (let i = 1; i < ordered.length; i++) {
      const prev = ordered[i - 1], cur = ordered[i];
      if (cur.isSmallCat && prev.catCode === cur.catCode) {
        warnings.push('ประเภท ' + cur.catCode + ' (' + cur.totalTeams + ' ทีม) มีนัดที่ ' + prev.roundNo + ' และนัดที่ ' + cur.roundNo + ' ต่อกัน เนื่องจากไม่มีประเภทอื่นคั่น');
      }
    }
    return { orderedBlocks: ordered, warnings: warnings };
  }

  function extractMatchPlayers_(m) {
    const names = [];
    const addStr = function(str) {
      String(str || '').replace(/^\s*\[[^\]]+\]\s*/, '').split('/').forEach(function(s) {
        const clean = String(s || '').replace(/^\d+\.\s*/, '').trim().toLowerCase();
        if (clean && clean !== '-' && clean !== 'bye' && clean.indexOf('รอผู้ชนะ') === -1 && clean.indexOf('ที่ ') !== 0) {
          names.push(clean);
        }
      });
    };
    if (m.teamAName || m.teamA) addStr(m.teamAName || m.teamA);
    if (m.teamBName || m.teamB) addStr(m.teamBName || m.teamB);
    if (!names.length && typeof DB !== 'undefined' && Array.isArray(DB.players)) {
      const ids = [String(m.team_a_id || m.teamAId || ''), String(m.team_b_id || m.teamBId || '')];
      ids.forEach(function(id) {
        if (!id) return;
        const p = DB.players.find(function(x) { return String(x.id) === id; });
        if (p) { addStr(p.name1); addStr(p.name2); }
      });
    }
    return names;
  }

  function assignEstimatedTimes_(matches, cfg, dayNo) {
    const courtsCount = Math.max(1, Number((cfg && cfg.activeCourtsCount) || (DB.courts && DB.courts.length) || 6));
    const avgMins = Math.max(5, Number((cfg && cfg.avgMatchMinutes) || 20));
    const dayCfg = ((cfg && cfg.days) || []).find(function(d) { return Number(d.dayNo) === Number(dayNo); }) || {};
    const startMins = toMins_(dayCfg.startTime || '09:00');
    const pauseWins = (cfg && cfg.pauseWindows) || [];

    let slotTime = skipPauseWindows_(startMins, avgMins, pauseWins);
    let slotCount = 0;
    let slotTeams = {};
    let slotPlayers = {};
    let slotStageByCat = {};

    return (matches || []).map(function(m, idx) {
      const tA = String(m.team_a_id || m.teamAId || '');
      const tB = String(m.team_b_id || m.teamBId || '');
      const players = extractMatchPlayers_(m);
      const cat = String(m.catCode || m.category || '').toUpperCase();
      const rdOrd = Number(m.round_order || m.roundOrder || 0);

      const teamConflict = (tA && slotTeams[tA]) || (tB && slotTeams[tB]);
      const playerConflict = players.some(function(p) { return !!slotPlayers[p]; });
      const koRoundConflict = (m.stage === 'KNOCKOUT' && cat && slotStageByCat[cat] !== undefined && slotStageByCat[cat] < rdOrd);

      if (slotCount >= courtsCount || teamConflict || playerConflict || koRoundConflict) {
        slotTime = skipPauseWindows_(slotTime + avgMins, avgMins, pauseWins);
        slotCount = 0;
        slotTeams = {};
        slotPlayers = {};
        slotStageByCat = {};
      }
      if (tA) slotTeams[tA] = true;
      if (tB) slotTeams[tB] = true;
      players.forEach(function(p) { slotPlayers[p] = true; });
      if (m.stage === 'KNOCKOUT' && cat) slotStageByCat[cat] = Math.max(slotStageByCat[cat] || 0, rdOrd);
      slotCount++;

      m.queue_order = idx + 1;
      m.scheduled_time = fmtMins_(slotTime) + ':00';
      m.scheduled_duration = avgMins;
      return m;
    });
  }

  window.BADWEB_SCHED_ENGINE = {
    buildGroupBlocks: buildGroupBlocks_,
    autoOrderGroupBlocks: autoOrderGroupBlocks_,
    assignEstimatedTimes: assignEstimatedTimes_
  };
/* ---------- 3. Supabase Implementations for all 28 Methods ---------- */
  const API = {
    async createMatchesBulk(list, clrCat) {
      const sb = getSb_();
      const tid = await ensureActiveTournamentId_();
      const clrCode = String(clrCat || '').toUpperCase();
      const clrObj = clrCat ? DB._catByCode[clrCode] : null;
      const koOnly = (list || []).length > 0 && list.every(function(m) { return m.stage !== 'GROUP'; });
      const cfg = (DB.appSettings && DB.appSettings.schedule_config) || defaultScheduleConfig_();
      const koDay = ((cfg.days || []).find(function(d) { return d.stage === 'KNOCKOUT'; }) || { dayNo: 2 }).dayNo;
      const isKoBatch = (list || []).some(function(m) { return m.stage !== 'GROUP'; });
      const base = queueBase_(isKoBatch ? 'KNOCKOUT' : 'GROUP', function(m) {
        return clrObj && m.category === clrCode && (!koOnly || m.stage === 'KNOCKOUT');
      });

      const queueByCode = {};
      (list || []).forEach(function(m, idx) {
        if (m.matchId) queueByCode[m.matchId] = base + idx + 1;
      });

      const draftRows = (list || []).map(function(m, idx) {
        const catCode = String(m.category || '').toUpperCase();
        const catObj = DB._catByCode[catCode];
        const isGroup = m.stage === 'GROUP';
        const isBye = m.teamA === 'BYE' || m.teamB === 'BYE';
        const tAId = findTeamUuid_(m.teamAId || m.teamA, catCode);
        const tBId = findTeamUuid_(m.teamBId || m.teamB, catCode);
        const winId = isBye ? findTeamUuid_(m.teamA === 'BYE' ? m.teamB : m.teamA, catCode) : null;

        const fmtPh = function(rawLabel) {
          const txt = String(rawLabel || '').trim();
          const wm = txt.match(/รอผู้ชนะ[:\s]*([A-Za-z0-9_-]+)/);
          if (wm && queueByCode[wm[1]]) return 'ผู้ชนะคิว ' + queueByCode[wm[1]];
          return txt;
        };
        const phA = (!isGroup && !tAId && !isBye) ? fmtPh(m.teamA) : '';
        const phB = (!isGroup && !tBId && !isBye) ? fmtPh(m.teamB) : '';

        return {
          tournament_id: tid,
          category_id: catObj ? catObj.id : null,
          catCode: catCode,
          match_code: m.matchId,
          stage: isGroup ? 'GROUP' : 'KNOCKOUT',
          group_code: m.groupCode || '',
          round_name: m.round || '',
          round_order: Number(m.roundOrder || 0),
          bracket_slot: m.bracketSlot || (idx + 1),
          court_id: isGroup ? findCourtUuid_(m.court) : null,
          team_a_id: tAId,
          team_b_id: tBId,
          teamAName: m.teamA || phA,
          teamBName: m.teamB || phB,
          winner_team_id: winId,
          status: isBye ? 'Finished' : 'Scheduled',
          score_summary: isBye ? 'ชนะบาย (BYE)' : '0-0',
          score_json: (phA || phB) ? { placeholderA: phA, placeholderB: phB, srcA: m.teamA || '', srcB: m.teamB || '' } : {}
        };
      });

      const timed = isKoBatch ? assignEstimatedTimes_(draftRows, cfg, koDay) : assignEstimatedTimes_(draftRows, cfg, 1);
      const rows = timed.map(function(r) {
        const clean = Object.assign({}, r);
        delete clean.catCode;
        delete clean.teamAName;
        delete clean.teamBName;
        clean.queue_order += base;
        return clean;
      });

      if (clrObj) {
        await must_(sb.rpc('replace_matches', {
          p_tournament: tid,
          p_category: clrObj.id,
          p_stage: koOnly ? 'KNOCKOUT' : null,
          p_rows: rows
        }));
      } else if (rows.length) {
        await must_(sb.from('matches').insert(rows));
      }
      return refreshAndReturn_();
    },

    async confirmGroupDraw(cat, assignments, meta) {
      const sb = getSb_();
      const tid = await ensureActiveTournamentId_();
      const catCode = String(cat || '').toUpperCase();
      const groups = {};
      for (let i = 0; i < (assignments || []).length; i++) {
        const a = assignments[i];
        if (!groups[a.groupCode]) groups[a.groupCode] = [];
        groups[a.groupCode].push(a);
        if (a.id) {
          await must_(sb.from('teams').update({ group_code: a.groupCode }).eq('id', a.id));
        }
      }
      const prev = (DB.appSettings && DB.appSettings['group_lock_' + catCode]) || {};
      const lockObj = {
        locked: true,
        category: catCode,
        groupCount: (meta && meta.groupCount) || Object.keys(groups).length,
        quotaMode: (meta && meta.quotaMode) || 'AUTO',
        quotas: (meta && meta.quotas) || [],
        drawOrder: (meta && meta.drawOrder) || [],
        manualMoves: (meta && meta.manualMoves) || [],
        groups: groups,
        totalTeams: (assignments || []).length,
        confirmedAt: new Date().toLocaleString('th-TH'),
        confirmedBy: currentUser ? currentUser.username : 'ADMIN',
        confirmedByName: currentUser ? currentUser.name : 'ADMIN',
        history: Array.isArray(prev.history) ? prev.history : []
      };
      await must_(sb.from('app_settings').upsert({
        tournament_id: tid,
        key: 'group_lock_' + catCode,
        value: lockObj,
        updated_at: new Date().toISOString()
      }, { onConflict: 'tournament_id,key' }));
      DB.appSettings = DB.appSettings || {};
      DB.appSettings['group_lock_' + catCode] = lockObj;
      return refreshAndReturn_({ lock: lockObj });
    },

    async unlockGroupDraw(cat, reason) {
      const sb = getSb_();
      const tid = await ensureActiveTournamentId_();
      const catCode = String(cat || '').toUpperCase();
      const prev = (DB.appSettings && DB.appSettings['group_lock_' + catCode]) || {};
      const hist = Array.isArray(prev.history) ? prev.history.slice() : [];
      if (prev.locked) {
        hist.push({
          confirmedAt: prev.confirmedAt,
          confirmedByName: prev.confirmedByName,
          groups: prev.groups,
          reason: reason || ''
        });
      }
      const nextLock = Object.assign({}, prev, { locked: false, history: hist });
      await must_(sb.from('app_settings').upsert({
        tournament_id: tid,
        key: 'group_lock_' + catCode,
        value: nextLock,
        updated_at: new Date().toISOString()
      }, { onConflict: 'tournament_id,key' }));
      DB.appSettings = DB.appSettings || {};
      DB.appSettings['group_lock_' + catCode] = nextLock;
      return refreshAndReturn_({ lock: nextLock });
    },

    async saveCategory(payload) {
      const rulesObj = payload.rulesJson
        ? (typeof payload.rulesJson === 'string' ? JSON.parse(payload.rulesJson) : payload.rulesJson)
        : {};
      await upsertCategorySupabase_(payload, rulesObj);
      await loadCategoriesFromServer(false);
      return { ok: true, categories: DB.categories };
    },

    async getScheduleControlData() {
      syncCompAliases_();
      const cfg = (DB.appSettings && DB.appSettings.schedule_config) || defaultScheduleConfig_();
      const cs = buildCourtStatesObj_();
      return {
        ok: true,
        config: cfg,
        courtNames: cs.courtNames,
        courtStates: cs.courtStates,
        conflicts: []
      };
    },

    async saveScheduleConfig(cfg) {
      const sb = getSb_();
      const tid = await ensureActiveTournamentId_();
      await must_(sb.from('app_settings').upsert({
        tournament_id: tid,
        key: 'schedule_config',
        value: cfg,
        updated_at: new Date().toISOString()
      }, { onConflict: 'tournament_id,key' }));
      DB.appSettings = DB.appSettings || {};
      DB.appSettings.schedule_config = cfg;
      return refreshAndReturn_({ config: cfg });
    },

    async autoAllocateCourts() {
      const sb = getSb_();
      const idleCourts = (DB.courts || []).filter(function(c) { return String(c.status || 'IDLE').toUpperCase() === 'IDLE'; });
      const readyMatches = (DB.matches || []).filter(function(m) {
        return m.status === 'Scheduled' && !m.courtId && !m.holdReason && m.teamAId && m.teamBId;
      }).sort(function(a, b) { return (a.queueOrder || 9999) - (b.queueOrder || 9999); });

      const allocated = [];
      const skippedConflicts = [];
      for (let i = 0; i < idleCourts.length; i++) {
        const c = idleCourts[i];
        const lbl = c.label || c.name || ('Court ' + c.court_no);
        const pickIdx = readyMatches.findIndex(function(m) {
          if (typeof smFindActivePlayerConflicts_ === 'function') {
            const cf = smFindActivePlayerConflicts_(m.matchId, lbl);
            if (cf && cf.length) { skippedConflicts.push(m.matchId); return false; }
          }
          return true;
        });
        if (pickIdx === -1) break;
        const m = readyMatches.splice(pickIdx, 1)[0];
        await must_(sb.from('matches').update({ court_id: c.id, called_at: new Date().toISOString() }).eq('id', m.uuid));
        allocated.push({ matchId: m.matchId, court: lbl });
      }
      return refreshAndReturn_({ allocated: allocated, skippedConflicts: skippedConflicts });
    },

    async recalculateScheduleTimes() {
      const sb = getSb_();
      const cfg = (DB.appSettings && DB.appSettings.schedule_config) || defaultScheduleConfig_();
      const koDay = ((cfg.days || []).find(function(d) { return d.stage === 'KNOCKOUT'; }) || { dayNo: 2 }).dayNo;
      let count = 0;
      for (const stage of ['GROUP', 'KNOCKOUT']) {
        const list = (DB.matches || [])
          .filter(function(m) { return m.status === 'Scheduled' && m.stage === stage; })
          .sort(function(a, b) { return (a.queueOrder || 9999) - (b.queueOrder || 9999); })
          .map(function(m) {
            return {
              uuid: m.uuid,
              catCode: m.category,
              stage: m.stage,
              round_order: m.roundOrder || 0,
              team_a_id: m.teamAId || '',
              team_b_id: m.teamBId || ''
            };
          });
        for (const t of assignEstimatedTimes_(list, cfg, stage === 'KNOCKOUT' ? koDay : 1)) {
          await must_(sb.from('matches').update({
            scheduled_time: t.scheduled_time,
            scheduled_duration: t.scheduled_duration
          }).eq('id', t.uuid));
          count++;
        }
      }
      return refreshAndReturn_({ updatedCount: count });
    },

    async moveMatchCourt(matchId, courtName) {
      const sb = getSb_();
      const m = findMatchByCode_(matchId);
      if (!m) throw new Error('ไม่พบแมตช์ ' + matchId);
      const cId = findCourtUuid_(courtName);
      await must_(sb.from('matches').update({
        court_id: cId,
        called_at: cId ? new Date().toISOString() : null
      }).eq('id', m.uuid));
      return refreshAndReturn_();
    },

    async smSetMatchDeferred(matchId, toDeferred, reason) {
      const sb = getSb_();
      const m = findMatchByCode_(matchId);
      if (!m) throw new Error('ไม่พบแมตช์ ' + matchId);
      const upd = toDeferred
        ? { hold_reason: 'ตกค้าง: ' + (reason || 'เลื่อนแข่ง'), court_id: null }
        : { hold_reason: '' };
      await must_(sb.from('matches').update(upd).eq('id', m.uuid));
      return refreshAndReturn_();
    },

    async smApplyQueueOrder(updates) {
      const sb = getSb_();
      for (let i = 0; i < (updates || []).length; i++) {
        const m = findMatchByCode_(updates[i].matchId);
        if (m) await must_(sb.from('matches').update({ queue_order: updates[i].queueOrder }).eq('id', m.uuid));
      }
      return refreshAndReturn_();
    },

    async smUndeferAndOpenMatch(matchId) {
      return API.smSetMatchDeferred(matchId, false, '');
    },

    async generateGroupMatchesFromDraw(opts) {
      const sb = getSb_();
      const tid = await ensureActiveTournamentId_();
      const cats = (opts && opts.categories) || [];
      const dayNo = Number((opts && opts.dayNo) || 1);
      const cfg = (DB.appSettings && DB.appSettings.schedule_config) || defaultScheduleConfig_();
      const blocks = buildGroupBlocks_(cats, cfg);
      const plan = autoOrderGroupBlocks_(blocks, cfg);
      const flat = [];
      plan.orderedBlocks.forEach(function(b) {
        b.matches.forEach(function(m) {
          flat.push({
            tournament_id: tid,
            category_id: m.category_id,
            catCode: m.catCode,
            match_code: m.match_code,
            stage: 'GROUP',
            group_code: m.group_code,
            round_name: m.round_name,
            round_order: m.round_order,
            court_id: null,
            team_a_id: m.team_a_id,
            team_b_id: m.team_b_id,
            status: 'Scheduled',
            score_summary: '0-0'
          });
        });
      });

      const replace = !!(opts && opts.replaceExisting);
      const catIds = flat.map(function(m) { return m.category_id; });
      const base = queueBase_('GROUP', function(m) {
        const c = DB._catByCode[m.category];
        return replace && c && catIds.indexOf(c.id) !== -1;
      });
      const rows = assignEstimatedTimes_(flat, cfg, dayNo).map(function(m) {
        const r = Object.assign({}, m);
        delete r.catCode;
        r.queue_order += base;
        return r;
      });

      if (replace) {
        for (const catId of new Set(catIds)) {
          await must_(sb.rpc('replace_matches', {
            p_tournament: tid,
            p_category: catId,
            p_stage: 'GROUP',
            p_rows: rows.filter(function(r) { return r.category_id === catId; })
          }));
        }
      } else if (rows.length) {
        await must_(sb.from('matches').insert(rows));
      }
      return refreshAndReturn_({ totalMatches: rows.length, warnings: plan.warnings });
    },

    async previewKnockoutFromStandings(cat, opts) {
      const catCode = String(cat || '').toUpperCase();
      const qPer = Number((opts && opts.qualifyPerGroup) || 2);
      const lk = DB.appSettings && DB.appSettings['group_lock_' + catCode];
      if (!lk || !lk.groups) return { ok: false, message: 'ยังไม่พบผลจับฉลากกลุ่มที่ยืนยันแล้วของรุ่น ' + catCode };

      const groups = [];
      let allComplete = true;
      const qualifiers = [];

      Object.keys(lk.groups).sort().forEach(function(gk) {
        const ch = gk.replace(/^G/i, '');
        const mems = lk.groups[gk] || [];
        const expected = (mems.length * (mems.length - 1)) / 2;
        const gMatches = (DB.matches || []).filter(function(m) {
          return m.category === catCode && m.stage === 'GROUP' && (m.groupCode === gk || String(m.round || '').indexOf('Group ' + ch) !== -1);
        });
        const certMatches = gMatches.filter(function(m) { return m.certified === 'Yes'; });
        const isComplete = expected > 0 && certMatches.length >= expected;
        if (!isComplete) allComplete = false;

        const stats = {};
        mems.forEach(function(it) {
          stats[it.id] = { id: it.id, teamLabel: it.playersText || it.teamLabel, win: 0, loss: 0, pf: 0, pa: 0, diff: 0 };
        });
        certMatches.forEach(function(m) {
          const sA = stats[m.teamAId], sB = stats[m.teamBId];
          if (!sA || !sB) return;
          const sc = (typeof parseScoreSummaryPoints === 'function') ? parseScoreSummaryPoints(m.scoreSummary) : { ptsA: 0, ptsB: 0 };
          sA.pf += sc.ptsA; sA.pa += sc.ptsB; sA.diff = sA.pf - sA.pa;
          sB.pf += sc.ptsB; sB.pa += sc.ptsA; sB.diff = sB.pf - sB.pa;
          if (m.winnerId === m.teamAId) { sA.win++; sB.loss++; }
          else if (m.winnerId === m.teamBId) { sB.win++; sA.loss++; }
        });
        const ranked = Object.keys(stats).map(function(k) { return stats[k]; })
          .sort(function(a, b) { return b.win - a.win || b.diff - a.diff || b.pf - a.pf; });
        ranked.forEach(function(t, idx) {
          t.rank = idx + 1;
          if (t.rank <= qPer) qualifiers.push({ id: t.id, name1: t.teamLabel, name2: '', teamId: t.id, category: catCode });
        });
        groups.push({ groupLabel: 'กลุ่ม ' + ch, teams: ranked, expectedMatches: expected, certifiedMatches: certMatches.length, isComplete: isComplete });
      });

      const previewMatches = (typeof buildDynamicSizeFullTournament === 'function' && qualifiers.length >= 2)
        ? buildDynamicSizeFullTournament(qualifiers, catCode, !!(opts && opts.thirdPlaceMatch))
        : [];
      const cfg = (DB.appSettings && DB.appSettings.schedule_config) || defaultScheduleConfig_();
      return {
        ok: true,
        groups: groups,
        allGroupsComplete: allComplete,
        bracketSize: Math.pow(2, Math.ceil(Math.log2(Math.max(2, qualifiers.length)))),
        previewMatches: previewMatches,
        knockoutRule: cfg.knockoutRule
      };
    },

    async createKnockoutFromPreview(cat, opts) {
      const sb = getSb_();
      const tid = await ensureActiveTournamentId_();
      const catCode = String(cat || '').toUpperCase();
      const catObj = DB._catByCode && DB._catByCode[catCode];
      const pv = await API.previewKnockoutFromStandings(catCode, opts);
      if (!pv.ok || !pv.previewMatches.length) throw new Error(pv.message || 'ไม่สามารถสร้างสาย KO ได้');
      if (!pv.allGroupsComplete) throw new Error('รอบกลุ่มยังรับรองผลไม่ครบ');
      if (!catObj) throw new Error('ไม่พบประเภท ' + catCode);

      const cfg = (DB.appSettings && DB.appSettings.schedule_config) || defaultScheduleConfig_();
      const koDay = ((cfg.days || []).find(function(d) { return d.stage === 'KNOCKOUT'; }) || { dayNo: 2 }).dayNo;

      const koSeq = Array.isArray(cfg.koSequence) ? cfg.koSequence : [];
      const rankKoRound = function(m) {
        const rName = String(m.round || '').toLowerCase();
        const hitIdx = koSeq.findIndex(function(s) {
          return String(s.cat || '').toUpperCase() === catCode && rName.indexOf(String(s.round || '').toLowerCase()) !== -1;
        });
        return hitIdx >= 0 ? hitIdx : (Number(m.roundOrder || 99) + 100);
      };

      const sortedPv = pv.previewMatches.slice().sort(function(a, b) {
        const ra = Number(a.roundOrder || 0), rb = Number(b.roundOrder || 0);
        if (ra !== rb) return ra - rb;
        return rankKoRound(a) - rankKoRound(b) || (Number(a.bracketSlot || 0) - Number(b.bracketSlot || 0));
      });

      const base = queueBase_('KNOCKOUT', function(m) {
        return m.category === catCode && m.stage === 'KNOCKOUT';
      });
      const queueByMatchCode = {};
      sortedPv.forEach(function(m, idx) { queueByMatchCode[m.matchId] = base + idx + 1; });

      const draftRows = sortedPv.map(function(m, idx) {
        const isBye = m.teamA === 'BYE' || m.teamB === 'BYE';
        const tAId = findTeamUuid_(m.teamAId || m.teamA, catCode);
        const tBId = findTeamUuid_(m.teamBId || m.teamB, catCode);
        const winId = isBye ? findTeamUuid_(m.teamA === 'BYE' ? m.teamB : m.teamA, catCode) : null;

        const formatPlaceholder = function(rawLabel) {
          const txt = String(rawLabel || '').trim();
          const winMatch = txt.match(/รอผู้ชนะ[:\s]*([A-Za-z0-9_-]+)/);
          if (winMatch && queueByMatchCode[winMatch[1]]) {
            return 'ผู้ชนะคิว ' + queueByMatchCode[winMatch[1]];
          }
          return txt || 'รอผู้ชนะรอบก่อน';
        };
        const phA = !tAId && !isBye ? formatPlaceholder(m.teamA) : '';
        const phB = !tBId && !isBye ? formatPlaceholder(m.teamB) : '';

        return {
          tournament_id: tid,
          category_id: catObj ? catObj.id : null,
          catCode: catCode,
          match_code: m.matchId,
          stage: 'KNOCKOUT',
          group_code: '',
          round_name: m.round || ('รอบที่ ' + (m.roundOrder || 1)),
          round_order: Number(m.roundOrder || 1),
          bracket_slot: m.bracketSlot || (idx + 1),
          court_id: null,
          team_a_id: tAId,
          team_b_id: tBId,
          teamAName: m.teamA || phA,
          teamBName: m.teamB || phB,
          winner_team_id: winId,
          status: isBye ? 'Finished' : 'Scheduled',
          score_summary: isBye ? 'ชนะบาย (BYE)' : '0-0',
          score_json: (phA || phB) ? { placeholderA: phA, placeholderB: phB, srcA: m.teamA || '', srcB: m.teamB || '' } : {}
        };
      });

      const timed = assignEstimatedTimes_(draftRows, cfg, koDay);
      const insertRows = timed.map(function(r) {
        const clean = Object.assign({}, r);
        delete clean.catCode;
        delete clean.teamAName;
        delete clean.teamBName;
        clean.queue_order += base;
        return clean;
      });

      await must_(sb.rpc('replace_matches', {
        p_tournament: tid,
        p_category: catObj.id,
        p_stage: 'KNOCKOUT',
        p_rows: insertRows
      }));
      return refreshAndReturn_({ count: insertRows.length });
    },

    async swapMatchCourts(matchIdA, matchIdB) {
      const sb = getSb_();
      const mA = findMatchByCode_(matchIdA);
      const mB = findMatchByCode_(matchIdB);
      if (!mA || !mB) throw new Error('ไม่พบแมตช์ที่จะสลับสนาม');
      await must_(sb.from('matches').update({ court_id: null }).eq('id', mA.uuid));
      await must_(sb.from('matches').update({ court_id: mA.courtId || null }).eq('id', mB.uuid));
      await must_(sb.from('matches').update({ court_id: mB.courtId || null }).eq('id', mA.uuid));
      return refreshAndReturn_();
    },

    async returnMatchToQueue(matchId) {
      return API.moveMatchCourt(matchId, '');
    },

    async pauseOrResumeMatch(matchId, action, reason) {
      return API.smSetMatchDeferred(matchId, action === 'PAUSE', reason || 'พักแมตช์ชั่วคราว');
    },

    async setCourtState(courtName, newState, reason, opts) {
      const sb = getSb_();
      const cId = findCourtUuid_(courtName);
      if (!cId) throw new Error('ไม่พบสนาม ' + courtName);
      await must_(sb.from('courts').update({
        status: String(newState || 'IDLE').toUpperCase(),
        reason: reason || '',
        updated_at: new Date().toISOString()
      }).eq('id', cId));
      return refreshAndReturn_();
    },

    async saveMatch(payload) {
      const sb = getSb_();
      const tid = await ensureActiveTournamentId_();
      const catObj = DB._catByCode[String(payload.category || '').toUpperCase()];
      const row = {
        tournament_id: tid,
        category_id: catObj ? catObj.id : null,
        match_code: payload.matchId,
        round_name: payload.round || 'รอบแข่งขัน',
        court_id: findCourtUuid_(payload.court),
        scheduled_time: payload.time ? (payload.time + ':00') : null,
        scheduled_duration: Number(payload.scheduledDuration || 30),
        team_a_id: findTeamUuid_(payload.teamAId || payload.teamA, payload.category),
        team_b_id: findTeamUuid_(payload.teamBId || payload.teamB, payload.category)
      };
      if (payload.originalMatchId) {
        const old = findMatchByCode_(payload.originalMatchId);
        if (old) {
          await must_(sb.from('matches').update(row).eq('id', old.uuid));
          return refreshAndReturn_();
        }
      }
      row.status = 'Scheduled';
      row.stage = 'GROUP';
      row.queue_order = (DB.matches || []).length + 1;
      await must_(sb.from('matches').insert([row]));
      return refreshAndReturn_();
    },

    async deleteMatchById(id) {
      const sb = getSb_();
      const m = findMatchByCode_(id);
      if (!m) throw new Error('ไม่พบแมตช์ ' + id);
      await must_(sb.from('matches').delete().eq('id', m.uuid));
      return refreshAndReturn_();
    },

    async adminEditMatchScore(payload) {
      const sb = getSb_();
      const m = findMatchByCode_(payload.matchId);
      if (!m) throw new Error('ไม่พบแมตช์ ' + payload.matchId);
      const games = payload.games || [];
      let sA = 0, sB = 0;
      games.forEach(function(g) { if (g.a > g.b) sA++; else if (g.b > g.a) sB++; });
      const winSide = payload.winnerSide || (sA > sB ? 'A' : (sB > sA ? 'B' : ''));
      const winUuid = winSide === 'A' ? m.teamAId : (winSide === 'B' ? m.teamBId : null);
      if (m.certified === 'Yes') throw new Error('รับรองผลแล้ว ต้องปลดล็อกก่อน');
      if (!winUuid) throw new Error('คะแนนนี้ยังหาผู้ชนะไม่ได้');
      const summary = games.map(function(g) { return g.a + '-' + g.b; }).join(', ');
      const stateObj = Object.assign(safeParseState_(m.liveJson), {
        games: games, setsA: sA, setsB: sB, isOver: true, winnerSide: winSide
      });
      await must_(sb.from('matches').update({
        status: 'Finished',
        score_json: stateObj,
        score_summary: summary,
        winner_team_id: winUuid
      }).eq('id', m.uuid));
      return refreshAndReturn_();
    },

    async updateMatchLive(matchId, status, winnerName, scoreSummary, liveJson, clientSeq) {
      const sb = getSb_();
      const m = findMatchByCode_(matchId);
      if (!m) throw new Error('ไม่พบแมตช์ ' + matchId);
      const stateObj = typeof liveJson === 'string' ? JSON.parse(liveJson || '{}') : (liveJson || {});
      const winUuid = (status === 'Finished')
        ? (stateObj.winnerSide === 'A' ? m.teamAId : (stateObj.winnerSide === 'B' ? m.teamBId : findTeamUuid_(winnerName, m.category)))
        : null;

      await must_(sb.rpc('submit_score', {
        p_match_id: m.uuid,
        p_status: status === 'Finished' ? 'Finished' : 'Live',
        p_state: stateObj,
        p_summary: scoreSummary || '0-0',
        p_winner: winUuid,
        p_seq: Number(clientSeq || Date.now())
      }));

      if (status !== 'Finished') {
        m.status = 'Live';
        m.scoreSummary = scoreSummary || '0-0';
        m.scoreStateJson = m.liveJson = JSON.stringify(stateObj);
        return { ok: true, courtStates: buildCourtStatesObj_().courtStates };
      }
      return refreshAndReturn_();
    },

    async getUmpireDirectory() {
      const sb = getSb_();
      const data = await must_(sb
        .from('profiles')
        .select('id, display_name, username, court, status')
        .eq('role', 'UMPIRE')
        .eq('status', 'Active'));
      return (data || []).map(function(u) {
        return { umpireId: u.id, fullName: u.display_name || u.username, court: u.court || '' };
      });
    },

    async assignUmpireToMatch(payload) {
      const sb = getSb_();
      const m = findMatchByCode_(payload.matchId);
      if (!m) throw new Error('ไม่พบแมตช์ ' + payload.matchId);
      await must_(sb.from('matches').update({
        umpire_id: payload.umpireId || null,
        court_id: findCourtUuid_(payload.court)
      }).eq('id', m.uuid));
      return refreshAndReturn_();
    },

    async getAssignedMatchesForUmpire() {
      await syncFromSupabase(false);
      syncCompAliases_();
      const uid = currentUser ? currentUser.id : '';
      return (DB.matches || []).filter(function(m) {
        return m.umpireId === uid;
      });
    },

    async certifyMatchResult(id, rankVal) {
      const sb = getSb_();
      const m = findMatchByCode_(id);
      if (!m) throw new Error('ไม่พบแมตช์ ' + id);
      await must_(sb.from('matches').update({
        certified: true,
        locked: true,
        rank_label: rankVal || '',
        certified_by: currentUser ? currentUser.id : null,
        certified_at: new Date().toISOString()
      }).eq('id', m.uuid));
      return refreshAndReturn_();
    },

    async unlockCertifiedMatch(id) {
      const sb = getSb_();
      const m = findMatchByCode_(id);
      if (!m) throw new Error('ไม่พบแมตช์ ' + id);
      await must_(sb.from('matches').update({
        certified: false,
        locked: false
      }).eq('id', m.uuid));
      return refreshAndReturn_();
    }
  };

  /* ---------- 4. Proxy google.script.run -> Supabase API ---------- */
  function createRunner_(onSuccess, onFailure) {
    const runner = {
      withSuccessHandler: function(fn) { return createRunner_(fn, onFailure); },
      withFailureHandler: function(fn) { return createRunner_(onSuccess, fn); }
    };
    Object.keys(API).forEach(function(methodName) {
      runner[methodName] = function() {
        if (window.BADWEB_PUBLIC_MODE && methodName !== 'getScheduleControlData') {
          console.warn('Blocked write in Public Mode:', methodName);
          return;
        }
        const args = Array.prototype.slice.call(arguments);
        Promise.resolve()
          .then(function() { return API[methodName].apply(null, args); })
          .then(function(res) { if (typeof onSuccess === 'function') onSuccess(res); })
          .catch(function(err) {
            console.error('Supabase Bridge [' + methodName + '] error:', err);
            if (typeof onFailure === 'function') onFailure(err);
            else if (typeof showToast === 'function') showToast((err && err.message) || String(err), 'error');
          });
      };
    });
    return runner;
  }

  window.google = window.google || {};
  window.google.script = window.google.script || {};
  Object.defineProperty(window.google.script, 'run', {
    get: function() { return createRunner_(null, null); },
    configurable: true
  });

  /* ---------- 5. UI Enhancements: Draw Split View (42%/58%), Step 1 Avatars, Remove Step 6 ---------- */
  function installDrawUiEnhancements_() {
    if (!document.getElementById('gdEnhancementStylesV1')) {
      const st = document.createElement('style');
      st.id = 'gdEnhancementStylesV1';
      st.textContent =
        '.gd-stepper{grid-template-columns:repeat(5,minmax(0,1fr)) !important;}' +
        '@media (max-width:900px){.gd-stepper{grid-template-columns:repeat(3,minmax(0,1fr)) !important;}}' +
        '.gd-split-stage-wrap{display:grid;grid-template-columns:minmax(330px,42%) minmax(0,58%);gap:16px;align-items:start;}' +
        '.gd-split-left{position:sticky;top:76px;}' +
        '.gd-split-left .gd-stage{padding:16px;}' +
        '.gd-split-left .gd-stage-spotlight{padding:18px 14px;margin-bottom:12px;}' +
        '.gd-split-left .gd-stage-controls{margin-bottom:12px;}' +
        '.gd-split-right .gd-card{margin-bottom:0;}' +
        '@media (max-width:1080px){.gd-split-stage-wrap{grid-template-columns:1fr;}.gd-split-left{position:static;}}' +
        '.gd-step1-pl{display:inline-flex;align-items:center;gap:8px;}' +
        '.gd-step1-avs{display:inline-flex;align-items:center;flex-shrink:0;}' +
        '.gd-step1-avs img{width:30px;height:30px;border-radius:50%;object-fit:cover;border:2px solid #ffffff;box-shadow:0 1px 3px rgba(15,23,42,0.16);background:#f1f5f9;}' +
        '.gd-step1-avs img+img{margin-left:-9px;}';
      document.head.appendChild(st);
    }

    window.gdRenderStepperHtml_ = function() {
      const steps = [
        { n: 1, title: 'ตรวจสอบทีม', done: true },
        { n: 2, title: 'ตั้งค่ากลุ่ม', done: GD_STATE.phase !== 'IDLE' },
        { n: 3, title: 'เวทีจับฉลาก', done: GD_STATE.phase === 'DRAWN' || GD_STATE.phase === 'CONFIRMED', active: GD_STATE.phase === 'DRAWING' },
        { n: 4, title: 'ผลแบ่งกลุ่ม', done: GD_STATE.phase === 'DRAWN' || GD_STATE.phase === 'CONFIRMED' },
        { n: 5, title: 'ยืนยันและล็อก', done: GD_STATE.phase === 'CONFIRMED', active: GD_STATE.phase === 'DRAWN' }
      ];
      return '<div class="gd-stepper">' + steps.map(function(s) {
        const cls = s.done ? ' is-done' : (s.active ? ' is-active' : '');
        return '<div class="gd-step' + cls + '">' +
          '<span class="gd-step-num">' + (s.done ? '✓' : s.n) + '</span>' +
          '<span class="gd-step-title">' + s.title + '</span>' +
        '</div>';
      }).join('') + '</div>';
    };

    window.gdRenderStep1Html_ = function(cat, insp) {
      const catName = gdGetCatDisplayName_(cat);
      const isD = (typeof isDoubleCategory === 'function') ? isDoubleCategory(cat) : true;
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
            const p = r.player || {};
            const av1 = p.avatar1 || NO_AVATAR_;
            const av2 = (isD && p.name2) ? (p.avatar2 || NO_AVATAR_) : '';
            const avHtml = '<span class="gd-step1-avs"><img src="' + escHtml_(av1) + '" alt="">' + (av2 ? '<img src="' + escHtml_(av2) + '" alt="">' : '') + '</span>';
            const regTxt = 'ตรวจ: ' + r.verifyStatus + ' • ชำระ: ' + r.payStatus;
            const readyBadge = r.ready
              ? '<span class="gd-badge is-ok">พร้อมจับฉลาก</span>'
              : '<span class="gd-badge is-err">ไม่พร้อม</span><div class="gd-reason">' + escHtml_(r.reasons.join(' / ')) + '</div>';
            return '<tr class="' + (r.ready ? '' : 'is-muted') + '">' +
              '<td class="gd-tc">' + r.no + '</td>' +
              '<td><b>' + escHtml_(r.teamName) + '</b></td>' +
              '<td><div class="gd-step1-pl">' + avHtml + '<span>' + escHtml_(r.playersText) + '</span></div></td>' +
              '<td>' + escHtml_(catName) + '</td>' +
              '<td><span class="gd-reg-text">' + escHtml_(regTxt) + '</span></td>' +
              '<td>' + readyBadge + '</td>' +
            '</tr>';
          }).join('')
        : '<tr><td colspan="6" class="gd-empty">ยังไม่มีทีมสมัครในประเภทนี้</td></tr>';

      return '<div class="gd-card">' +
        '<div class="gd-card-head">' +
          '<div>' +
            '<h3 class="gd-card-title">ขั้นตอนที่ 1: ตรวจสอบข้อมูลก่อนจับฉลาก</h3>' +
            '<div class="gd-card-sub">ประเภท: <b>' + escHtml_(catName) + '</b> • นำเฉพาะทีมที่ผ่านและชำระเงินแล้วเข้าจับฉลาก (ป้องกันข้อมูลซ้ำและแยกชื่อทีมซ้ำคนละกลุ่ม)</div>' +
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
    };

    if (typeof window.gdRenderStep5Html_ === 'function' && !window.gdRenderStep5Html_._shortcutPatched) {
      const origStep5 = window.gdRenderStep5Html_;
      window.gdRenderStep5Html_ = function(cat) {
        let html = origStep5.apply(this, arguments);
        if (GD_STATE.phase === 'CONFIRMED') {
          const btnHtml = '<button type="button" class="btn btn-primary" onclick="navigateTo(\'schedulePage\'); setTimeout(function(){ if(typeof smOpenGroupGenModal===\'function\') smOpenGroupGenModal(); }, 250);">📅 ไปสร้างตารางแข่งขันรอบกลุ่ม →</button>';
          html = html.replace('<div class="gd-confirm-actions">', '<div class="gd-confirm-actions">' + btnHtml + ' ');
        }
        return html;
      };
      window.gdRenderStep5Html_._shortcutPatched = true;
    }

    window.renderGroupBuilder = function() {
      const root = document.getElementById('groupBuilderCard');
      if (!root) return;
      if (typeof gdForceShowBuilder_ === 'function') gdForceShowBuilder_();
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
        '<div class="gd-split-stage-wrap">' +
          '<div class="gd-split-left">' + gdRenderStep3Html_(cat, insp, quotas, qVal) + '</div>' +
          '<div class="gd-split-right">' + gdRenderStep4Html_(quotas) + '</div>' +
        '</div>' +
        gdRenderStep5Html_(cat);
    };
  }

  window.addEventListener('DOMContentLoaded', function() {
    setTimeout(installDrawUiEnhancements_, 0);
  });

  /* ---------- 6. Luxury Category Picker Cards (Standings + Bracket) ---------- */
  function patchCategoryPickerCards_() {
    const wrapIds = ['standingsOverviewWrap', 'bracketOverviewWrap'];
    const accents = [
      'linear-gradient(180deg,#0f172a,#fbbf24)',
      'linear-gradient(180deg,#059669,#34d399)',
      'linear-gradient(180deg,#2563eb,#38bdf8)',
      'linear-gradient(180deg,#e11d48,#fb7185)'
    ];

    wrapIds.forEach(function(wrapId) {
      const wrap = document.getElementById(wrapId);
      if (!wrap) return;
      const oldCards = wrap.querySelectorAll('.cat-picker-card');
      if (!oldCards.length) return;

      const isStandings = wrapId === 'standingsOverviewWrap';
      const allPlayers = (typeof DB !== 'undefined' && Array.isArray(DB.players)) ? DB.players : [];
      const allMatches = (typeof DB !== 'undefined' && Array.isArray(DB.matches)) ? DB.matches : [];

      wrap.innerHTML = Array.from(oldCards).map(function(card, i) {
        const onclickAttr = card.getAttribute('onclick') || '';
        const code = ((card.querySelector('.cat-picker-code') || {}).textContent || '').trim();
        const modeLabel = ((card.querySelector('.cat-picker-mode') || {}).textContent || '').trim() || 'คู่ (2 คน)';
        const title = ((card.querySelector('.cat-picker-title, .cat-picker-name') || {}).textContent || code).trim();

        const teamCount = allPlayers.filter(function(p) {
          return String(p.category || '').toUpperCase() === code.toUpperCase();
        }).length;

        const catMatches = allMatches.filter(function(m) {
          const matchCat = String(m.category || '').toUpperCase() === code.toUpperCase();
          return isStandings ? (matchCat && m.stage === 'GROUP') : matchCat;
        });

        const doneCount = catMatches.filter(function(m) {
          return m.status === 'Finished' || m.certified === 'Yes';
        }).length;
        const certCount = catMatches.filter(function(m) {
          return m.certified === 'Yes';
        }).length;

        const total = catMatches.length;
        const pct = total > 0 ? Math.min(100, Math.round((doneCount / total) * 100)) : 0;
        const isDoneAll = total > 0 && doneCount >= total;
        const badgeTxt = isStandings
          ? (isDoneAll ? '✅ ครบทุกคู่แล้ว' : '⏳ รับรองผล ' + certCount + '/' + total)
          : (isDoneAll ? '🏆 จบสายแล้ว' : '⚡ แข่งแล้ว ' + doneCount + '/' + total);

        return '<div class="lux-cat-card" style="--cat-accent:' + accents[i % accents.length] + ';" onclick="' + escHtml_(onclickAttr) + '">' +
          '<div>' +
            '<div class="lux-cat-top">' +
              '<span class="lux-cat-code">' + escHtml_(code) + '</span>' +
              '<span class="lux-cat-mode">' + escHtml_(modeLabel) + '</span>' +
            '</div>' +
            '<div class="lux-cat-title" style="margin-top:12px;">' + escHtml_(title) + '</div>' +
            '<div class="lux-cat-stats" style="margin-top:12px;">' +
              '<div class="lux-cat-stat"><b>' + teamCount + '</b><span>ทีมสมัคร</span></div>' +
              '<div class="lux-cat-stat"><b>' + doneCount + '/' + total + '</b><span>แข่งแล้ว</span></div>' +
              '<div class="lux-cat-stat"><b>' + certCount + '</b><span>รับรองผล</span></div>' +
            '</div>' +
          '</div>' +
          '<div>' +
            '<div class="lux-cat-meter"><i style="width:' + pct + '%;"></i></div>' +
            '<div class="lux-cat-foot" style="margin-top:12px;">' +
              '<span class="lux-cat-pill' + (isDoneAll ? '' : ' is-wait') + '">' + escHtml_(badgeTxt) + '</span>' +
              '<span class="lux-cat-arrow">→</span>' +
            '</div>' +
          '</div>' +
        '</div>';
      }).join('');
    });
  }

  function bindCategoryPickerObserver_() {
    ['standingsOverviewWrap', 'bracketOverviewWrap'].forEach(function(id) {
      const el = document.getElementById(id);
      if (!el || el._luxObs) return;
      el._luxObs = true;
      new MutationObserver(function() {
        if (el.querySelector('.cat-picker-card')) patchCategoryPickerCards_();
      }).observe(el, { childList: true, subtree: true });
    });
  }

  window.addEventListener('DOMContentLoaded', function() {
    setTimeout(function() {
      patchCategoryPickerCards_();
      bindCategoryPickerObserver_();
    }, 120);

    if (typeof window.renderAllViews === 'function' && !window.renderAllViews._luxCatPatched) {
      const origRenderAll = window.renderAllViews;
      window.renderAllViews = function() {
        const res = origRenderAll.apply(this, arguments);
        patchCategoryPickerCards_();
        bindCategoryPickerObserver_();
        return res;
      };
      window.renderAllViews._luxCatPatched = true;
    }
  });
/* ---------- 7. Step 2: Schedule Block Reorder & Live Preview Modal ---------- */
  let sboBlocks_ = [];
  let sboExpanded_ = {};
  let sboDragIdx_ = -1;
  let sboStage_ = 'GROUP';

  function installBlockOrderModal_() {
    if (!document.getElementById('smBlockOrderStyles')) {
      const st = document.createElement('style');
      st.id = 'smBlockOrderStyles';
      st.textContent =
        '.sbo-backdrop{position:fixed;inset:0;background:rgba(15,23,42,0.58);backdrop-filter:blur(4px);z-index:9999;display:none;align-items:center;justify-content:center;padding:14px;}' +
        '.sbo-backdrop.open{display:flex;}' +
        '.sbo-modal{background:#f8fafc;width:100%;max-width:780px;max-height:90vh;border-radius:18px;box-shadow:0 24px 60px rgba(15,23,42,0.32);display:flex;flex-direction:column;overflow:hidden;border:1px solid #cbd5e1;}' +
        '.sbo-head{background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%);color:#ffffff;padding:14px 18px;display:flex;align-items:center;justify-content:space-between;gap:10px;}' +
        '.sbo-body{padding:14px 18px;overflow-y:auto;flex:1;display:flex;flex-direction:column;gap:10px;}' +
        '.sbo-foot{padding:12px 18px;background:#ffffff;border-top:1px solid #e2e8f0;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;}' +
        '.sbo-warn{background:#fffbeb;border:1px solid #fcd34d;color:#92400e;padding:9px 12px;border-radius:10px;font-size:0.8rem;font-weight:700;line-height:1.45;}' +
        '.sbo-card{background:#ffffff;border:1.5px solid #cbd5e1;border-radius:14px;padding:11px 14px;box-shadow:0 2px 6px rgba(15,23,42,0.04);transition:border-color 0.15s,box-shadow 0.15s;}' +
        '.sbo-card.dragging{opacity:0.55;border-color:#f59e0b;box-shadow:0 8px 20px rgba(245,158,11,0.22);}' +
        '.sbo-card-top{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;}' +
        '.sbo-left{display:flex;align-items:center;gap:10px;min-width:0;cursor:grab;}' +
        '.sbo-drag{font-size:1.1rem;color:#94a3b8;user-select:none;}' +
        '.sbo-badge{background:#0f172a;color:#fbbf24;font-size:0.78rem;font-weight:900;padding:4px 10px;border-radius:8px;white-space:nowrap;}' +
        '.sbo-title{font-size:0.9rem;font-weight:800;color:#0f172a;}' +
        '.sbo-meta{font-size:0.76rem;color:#475569;font-weight:600;margin-top:2px;}' +
        '.sbo-btns{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}' +
        '.sbo-btn{border:1px solid #cbd5e1;background:#ffffff;color:#0f172a;border-radius:8px;padding:5px 10px;font-size:0.78rem;font-weight:700;cursor:pointer;}' +
        '.sbo-btn:hover{background:#f1f5f9;border-color:#94a3b8;}' +
        '.sbo-btn:disabled{opacity:0.4;cursor:not-allowed;}' +
        '.sbo-detail{margin-top:10px;padding-top:10px;border-top:1px dashed #cbd5e1;display:none;flex-direction:column;gap:5px;}' +
        '.sbo-detail.open{display:flex;}' +
        '.sbo-mrow{display:grid;grid-template-columns:64px 62px 72px minmax(0,1fr);gap:8px;align-items:center;padding:6px 10px;border-radius:8px;background:#f8fafc;border:1px solid #e2e8f0;font-size:0.78rem;}' +
        '@media(max-width:640px){.sbo-mrow{grid-template-columns:56px 56px 1fr;}.sbo-mrow .sbo-mgrp{display:none;}}';
      document.head.appendChild(st);
    }

    if (!document.getElementById('smBlockOrderModal')) {
      const wrap = document.createElement('div');
      wrap.id = 'smBlockOrderModal';
      wrap.className = 'sbo-backdrop';
      wrap.innerHTML =
        '<div class="sbo-modal">' +
          '<div class="sbo-head">' +
            '<div>' +
              '<div style="font-size:1rem;font-weight:800;">🗂️ จัดลำดับบล็อกคิวแข่งขัน & ดูตัวอย่างเวลา</div>' +
              '<div style="font-size:0.75rem;color:#cbd5e1;">ลากวางหรือกดลูกศร ↑↓ เพื่อย้ายทั้งบล็อก — เลขคิวและเวลาคำนวณใหม่ทันที</div>' +
            '</div>' +
            '<button type="button" class="sbo-btn" onclick="smCloseBlockOrderModal()">✕ ปิด</button>' +
          '</div>' +
          '<div class="sbo-body" id="sboModalBody"></div>' +
          '<div class="sbo-foot">' +
            '<button type="button" class="btn btn-outline btn-sm" onclick="smAutoSortBlocksPreview()">⚡ จัดคิวอัตโนมัติ</button>' +
            '<div style="display:flex;gap:8px;">' +
              '<button type="button" class="btn btn-outline btn-sm" onclick="smCloseBlockOrderModal()">ยกเลิก</button>' +
              '<button type="button" id="sboSaveBtn" class="btn btn-gold btn-sm" onclick="smSaveBlockOrderToSupabase()">💾 บันทึกลำดับคิวและเวลา</button>' +
            '</div>' +
          '</div>' +
        '</div>';
      wrap.addEventListener('click', function(e) {
        if (e.target === wrap) window.smCloseBlockOrderModal();
      });
      document.body.appendChild(wrap);
    }

    const schedPage = document.getElementById('schedulePage');
    if (schedPage && !document.getElementById('btnOpenBlockOrderModal')) {
      const genBtn = schedPage.querySelector('button[onclick*="smOpenGroupGenModal"]');
      if (genBtn && genBtn.parentNode) {
        const b = document.createElement('button');
        b.id = 'btnOpenBlockOrderModal';
        b.type = 'button';
        b.className = 'btn btn-outline btn-sm';
        b.setAttribute('data-role', 'manager-only');
        b.textContent = '🗂️ จัดลำดับบล็อก';
        b.onclick = function() { window.smOpenBlockOrderModal(); };
        genBtn.parentNode.insertBefore(b, genBtn.nextSibling);
      }
    }
  }

  function sboRecalcPreview_() {
    const cfg = (DB.appSettings && DB.appSettings.schedule_config) || defaultScheduleConfig_();
    const dayNo = sboStage_ === 'KNOCKOUT'
      ? (((cfg.days || []).find(function(d) { return d.stage === 'KNOCKOUT'; }) || { dayNo: 2 }).dayNo)
      : 1;
    const flat = [];
    sboBlocks_.forEach(function(b) {
      b.matches.forEach(function(m) {
        flat.push({
          uuid: m.uuid,
          matchId: m.matchId,
          catCode: b.catCode,
          stage: sboStage_,
          groupCode: m.groupCode || '',
          round_order: b.roundNo,
          team_a_id: m.teamAId || '',
          team_b_id: m.teamBId || '',
          teamAName: m.teamA || '-',
          teamBName: m.teamB || '-',
          _ref: m
        });
      });
    });

    const base = queueBase_(sboStage_, function(m) {
      return m.stage === sboStage_ && m.status === 'Scheduled';
    });
    const timed = assignEstimatedTimes_(flat, cfg, dayNo);
    timed.forEach(function(t) {
      t._ref._previewQueue = base + t.queue_order;
      t._ref._previewTime = String(t.scheduled_time || '').slice(0, 5);
    });

    const warnings = [];
    if (sboStage_ === 'GROUP') {
      for (let i = 1; i < sboBlocks_.length; i++) {
        const prev = sboBlocks_[i - 1], cur = sboBlocks_[i];
        if (cur.isSmallCat && prev.catCode === cur.catCode) {
          warnings.push('⚠️ ประเภท ' + cur.catCode + ' (' + cur.totalTeams + ' ทีม) มีนัดที่ ' + prev.roundNo + ' และนัดที่ ' + cur.roundNo + ' ต่อกัน');
        }
      }
    } else {
      const seenMaxRound = {};
      sboBlocks_.forEach(function(b) {
        if (seenMaxRound[b.catCode] && b.roundNo < seenMaxRound[b.catCode]) {
          warnings.push('⚠️ ประเภท ' + b.catCode + ': รอบ ' + b.roundLabel + ' อยู่หลังรอบที่สูงกว่า กรุณาลากจัดลำดับใหม่');
        }
        seenMaxRound[b.catCode] = Math.max(seenMaxRound[b.catCode] || 0, b.roundNo);
      });
    }
    return warnings;
  }

  function sboRenderModal_() {
    const body = document.getElementById('sboModalBody');
    if (!body) return;

    const switcherHtml =
      '<div style="display:flex;gap:8px;margin-bottom:4px;">' +
        '<button type="button" class="sbo-btn" data-sbo-stage="GROUP" style="' + (sboStage_ === 'GROUP' ? 'background:#0f172a;color:#fbbf24;border-color:#0f172a;' : '') + '">📋 รอบแบ่งกลุ่ม</button>' +
        '<button type="button" class="sbo-btn" data-sbo-stage="KNOCKOUT" style="' + (sboStage_ === 'KNOCKOUT' ? 'background:#0f172a;color:#fbbf24;border-color:#0f172a;' : '') + '">🏆 รอบน็อคเอาท์</button>' +
      '</div>';

    if (!sboBlocks_.length) {
      if (sboStage_ === 'KNOCKOUT') {
        body.innerHTML = switcherHtml +
          '<div style="text-align:center;padding:28px;color:#475569;font-weight:700;line-height:1.6;">' +
            '<div style="font-size:1.5rem;margin-bottom:6px;">🏆</div>' +
            'ยังไม่มีสายการแข่งขันรอบน็อคเอาท์ จึงยังไม่สามารถจัดตารางน็อคเอาท์ได้<br>' +
            '<span style="font-size:0.8rem;color:#64748b;font-weight:600;">กรุณาสร้างสายการแข่งขัน (Bracket) ให้เรียบร้อยก่อน</span><br>' +
            '<button type="button" class="btn btn-gold btn-sm" style="margin-top:12px;" onclick="smCloseBlockOrderModal(); if(typeof navigateTo===\'function\') navigateTo(\'bracketPage\');">🏆 ไปหน้าสายการแข่งขัน Bracket →</button>' +
          '</div>';
      } else {
        body.innerHTML = switcherHtml + '<div style="text-align:center;padding:28px;color:#64748b;font-weight:700;">ยังไม่มีแมตช์รอบแบ่งกลุ่มที่รอแข่งขัน (กรุณากด "สร้างโปรแกรมรอบกลุ่ม" ก่อน)</div>';
      }
      body.querySelectorAll('[data-sbo-stage]').forEach(function(btn) {
        btn.addEventListener('click', function() { window.smOpenBlockOrderModal(btn.getAttribute('data-sbo-stage')); });
      });
      return;
    }

    const warnings = sboRecalcPreview_();
    let html = switcherHtml;

    if (warnings.length) {
      html += '<div class="sbo-warn">' + warnings.map(escHtml_).join('<br>') + '</div>';
    }

    html += sboBlocks_.map(function(b, idx) {
      const firstM = b.matches[0];
      const lastM = b.matches[b.matches.length - 1];
      const qRange = firstM && lastM ? ('คิว ' + firstM._previewQueue + '–' + lastM._previewQueue) : '-';
      const tRange = firstM && lastM
        ? (firstM._previewTime === lastM._previewTime ? (firstM._previewTime + ' น.') : (firstM._previewTime + ' – ' + lastM._previewTime + ' น.'))
        : '-';
      const isOpen = !!sboExpanded_[b.id];

      const rowsHtml = b.matches.map(function(m) {
        return '<div class="sbo-mrow">' +
          '<b style="color:#0f172a;">คิว ' + m._previewQueue + '</b>' +
          '<span style="color:#1d4ed8;font-weight:700;">' + escHtml_(m._previewTime) + '</span>' +
          '<span class="sbo-mgrp" style="color:#64748b;">' + (sboStage_ === 'KNOCKOUT' ? escHtml_(b.roundLabel || '-') : ('กลุ่ม ' + escHtml_(String(m.groupCode || '-').replace(/^G/i, '')))) + '</span>' +
          '<span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escHtml_(m.teamA) + ' <b>VS</b> ' + escHtml_(m.teamB) + '</span>' +
        '</div>';
      }).join('');

      return '<div class="sbo-card" draggable="true" data-idx="' + idx + '">' +
        '<div class="sbo-card-top">' +
          '<div class="sbo-left">' +
            '<span class="sbo-drag" title="ลากเพื่อย้ายบล็อก">⋮⋮</span>' +
            '<span class="sbo-badge">' + escHtml_(b.catCode) + ' • ' + escHtml_(b.roundLabel || ('นัด ' + b.roundNo)) + '</span>' +
            '<div>' +
              '<div class="sbo-title">' + escHtml_(qRange) + ' &nbsp;|&nbsp; เวลา ' + escHtml_(tRange) + '</div>' +
              '<div class="sbo-meta">' + b.matches.length + ' คู่ • ' + b.totalTeams + ' ทีม' + (b.isSmallCat ? ' (ทีมน้อย ≤16)' : ' (ทีมมาก >16)') + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="sbo-btns">' +
            '<button type="button" class="sbo-btn" data-move="-1" data-idx="' + idx + '" ' + (idx === 0 ? 'disabled' : '') + '>↑ ขึ้น</button>' +
            '<button type="button" class="sbo-btn" data-move="1" data-idx="' + idx + '" ' + (idx === sboBlocks_.length - 1 ? 'disabled' : '') + '>↓ ลง</button>' +
            '<button type="button" class="sbo-btn" data-toggle="' + idx + '">' + (isOpen ? '▲ ซ่อนคู่' : '▼ ดูคู่ (' + b.matches.length + ')') + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="sbo-detail' + (isOpen ? ' open' : '') + '">' + rowsHtml + '</div>' +
      '</div>';
    }).join('');

    body.innerHTML = html;

    body.querySelectorAll('[data-sbo-stage]').forEach(function(btn) {
      btn.addEventListener('click', function() { window.smOpenBlockOrderModal(btn.getAttribute('data-sbo-stage')); });
    });
    body.querySelectorAll('[data-move]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        window.smMoveBlockPreview(Number(btn.getAttribute('data-idx')), Number(btn.getAttribute('data-move')));
      });
    });
    body.querySelectorAll('[data-toggle]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        window.smToggleBlockDetail(sboBlocks_[Number(btn.dataset.toggle)].id);
      });
    });
    body.querySelectorAll('.sbo-card').forEach(function(card) {
      card.addEventListener('dragstart', function() {
        sboDragIdx_ = Number(card.getAttribute('data-idx'));
        card.classList.add('dragging');
      });
      card.addEventListener('dragend', function() {
        card.classList.remove('dragging');
        sboDragIdx_ = -1;
      });
      card.addEventListener('dragover', function(e) { e.preventDefault(); });
      card.addEventListener('drop', function(e) {
        e.preventDefault();
        const toIdx = Number(card.getAttribute('data-idx'));
        if (sboDragIdx_ >= 0 && toIdx >= 0 && sboDragIdx_ !== toIdx) {
          const moved = sboBlocks_.splice(sboDragIdx_, 1)[0];
          sboBlocks_.splice(toIdx, 0, moved);
          sboRenderModal_();
        }
      });
    });
  }

  window.smOpenBlockOrderModal = function(stageOpt) {
    installBlockOrderModal_();
    sboStage_ = stageOpt || (typeof smCurrentStageTab !== 'undefined' && smCurrentStageTab === 'KO' ? 'KNOCKOUT' : 'GROUP');

    const sched = (DB.matches || []).filter(function(m) {
      return m.stage === sboStage_ && m.status === 'Scheduled';
    }).sort(function(a, b) { return (a.queueOrder || 9999) - (b.queueOrder || 9999); });

    const blockMap = {};
    const orderKeys = [];
    sched.forEach(function(m) {
      const cat = String(m.category || '').toUpperCase();
      const rd = Number(m.roundOrder || 1);
      const rdLbl = sboStage_ === 'KNOCKOUT' ? (m.round || ('รอบ ' + rd)) : ('นัด ' + rd);
      const key = cat + '|' + sboStage_ + '|' + rdLbl;
      if (!blockMap[key]) {
        const teamCnt = (DB.players || []).filter(function(p) { return String(p.category || '').toUpperCase() === cat; }).length;
        blockMap[key] = {
          id: key,
          catCode: cat,
          roundNo: rd,
          roundLabel: rdLbl,
          totalTeams: teamCnt,
          isSmallCat: teamCnt <= 16,
          matches: []
        };
        orderKeys.push(key);
      }
      blockMap[key].matches.push(m);
    });

    sboBlocks_ = orderKeys.map(function(k) { return blockMap[k]; });
    sboExpanded_ = {};
    sboRenderModal_();

    const modal = document.getElementById('smBlockOrderModal');
    if (modal) modal.classList.add('open');
  };

  window.smCloseBlockOrderModal = function() {
    const modal = document.getElementById('smBlockOrderModal');
    if (modal) modal.classList.remove('open');
  };

  window.smMoveBlockPreview = function(idx, delta) {
    const to = idx + delta;
    if (to < 0 || to >= sboBlocks_.length) return;
    const item = sboBlocks_.splice(idx, 1)[0];
    sboBlocks_.splice(to, 0, item);
    sboRenderModal_();
  };

  window.smToggleBlockDetail = function(id) {
    sboExpanded_[id] = !sboExpanded_[id];
    sboRenderModal_();
  };

  window.smAutoSortBlocksPreview = function() {
    const plan = autoOrderGroupBlocks_(sboBlocks_, {});
    sboBlocks_ = plan.orderedBlocks;
    sboRenderModal_();
  };

  window.smSaveBlockOrderToSupabase = async function() {
    const btn = document.getElementById('sboSaveBtn');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ กำลังบันทึก...'; }
    try {
      const sb = getSb_();
      const cfg = (DB.appSettings && DB.appSettings.schedule_config) || defaultScheduleConfig_();
      const avgMins = Math.max(5, Number(cfg.avgMatchMinutes || 20));
      sboRecalcPreview_();

      const newQueueByCode = {};
      sboBlocks_.forEach(function(b) {
        b.matches.forEach(function(m) {
          if (m.matchId) newQueueByCode[m.matchId] = m._previewQueue;
        });
      });

      const tasks = [];
      sboBlocks_.forEach(function(b) {
        b.matches.forEach(function(m) {
          const upd = {
            queue_order: m._previewQueue,
            scheduled_time: m._previewTime + ':00',
            scheduled_duration: avgMins
          };

          if (sboStage_ === 'KNOCKOUT') {
            const stObj = safeParseState_(m.liveJson);
            let changedPh = false;
            ['A', 'B'].forEach(function(side) {
              const src = stObj['src' + side] || m['team' + side] || '';
              const wm = String(src).match(/รอผู้ชนะ[:\s]*([A-Za-z0-9_-]+)/);
              if (wm && newQueueByCode[wm[1]]) {
                stObj['placeholder' + side] = 'ผู้ชนะคิว ' + newQueueByCode[wm[1]];
                stObj['src' + side] = src;
                changedPh = true;
              }
            });
            if (changedPh) upd.score_json = stObj;
          }

          tasks.push(sb.from('matches').update(upd).eq('id', m.uuid));
        });
      });

      const results = await Promise.all(tasks);
      const failed = results.find(function(r) { return r.error; });
      if (failed) throw failed.error;
      await refreshAndReturn_();
      if (typeof renderScheduleAndOverview === 'function') renderScheduleAndOverview();
      if (typeof showToast === 'function') showToast('บันทึกลำดับบล็อกและเวลาใหม่เรียบร้อยแล้ว', 'success');
      window.smCloseBlockOrderModal();
    } catch (err) {
      console.error('Save block order error:', err);
      if (typeof showToast === 'function') showToast('บันทึกไม่สำเร็จ: ' + (err.message || err), 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '💾 บันทึกลำดับคิวและเวลา'; }
    }
  };

  window.addEventListener('DOMContentLoaded', function() {
    setTimeout(installBlockOrderModal_, 150);
  });

  /* ---------- 8. Step 3: Rest Countdown Badge, Tight-Schedule Warning & Modern UI ---------- */
  function installStep3RestAndUi_() {
    if (!document.getElementById('smStep3Styles')) {
      const st = document.createElement('style');
      st.id = 'smStep3Styles';
      st.textContent =
        '#schedulePage{background:#f8fafc;}' +
        '#schedulePage .match-card-tl{border-radius:16px !important;border-width:1.5px !important;box-shadow:0 4px 14px rgba(15,23,42,0.06) !important;transition:transform 0.15s ease,box-shadow 0.15s ease;}' +
        '#schedulePage .match-card-tl:hover{transform:translateY(-2px);box-shadow:0 10px 24px rgba(15,23,42,0.10) !important;}' +
        '#schedulePage .btn, #schedulePage select{min-height:36px;border-radius:10px;font-size:0.84rem;}' +
        '#schedulePage .btn-gold, #schedulePage .btn-primary{background:linear-gradient(135deg,#f59e0b 0%,#d97706 100%) !important;color:#0f172a !important;border:none !important;font-weight:800 !important;}' +
        '.match-card-tl[data-cat-color="0"]{border-left:5px solid #2563eb !important;}' +
        '.match-card-tl[data-cat-color="1"]{border-left:5px solid #7c3aed !important;}' +
        '.match-card-tl[data-cat-color="2"]{border-left:5px solid #059669 !important;}' +
        '.match-card-tl[data-cat-color="3"]{border-left:5px solid #db2777 !important;}' +
        '.sm-cat-pill-0{background:#dbeafe !important;color:#1d4ed8 !important;border:1px solid #93c5fd !important;}' +
        '.sm-cat-pill-1{background:#ede9fe !important;color:#6d28d9 !important;border:1px solid #c4b5fd !important;}' +
        '.sm-cat-pill-2{background:#d1fae5 !important;color:#047857 !important;border:1px solid #6ee7b7 !important;}' +
        '.sm-cat-pill-3{background:#fce7f3 !important;color:#be185d !important;border:1px solid #f9a8d4 !important;}' +
        '.sm-rest-badge{display:inline-flex;align-items:center;gap:4px;margin-left:6px;padding:2px 8px;border-radius:999px;background:#fef3c7;color:#92400e;border:1px solid #f59e0b;font-size:0.72rem;font-weight:800;white-space:nowrap;vertical-align:middle;}' +
        '.sm-tight-warn{display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:999px;background:#fff7ed;color:#c2410c;border:1px solid #fb923c;font-size:0.72rem;font-weight:800;white-space:nowrap;}' +
        'input[type="date"]{min-width:142px !important;padding:6px 8px !important;font-size:0.84rem !important;}' +
        'input[type="time"]{min-width:128px !important;padding:6px 8px !important;font-size:0.84rem !important;}';
      document.head.appendChild(st);
    }
  }

  function normPlayerNames_(teamStr) {
    const clean = (typeof stripSeedBadge_ === 'function')
      ? stripSeedBadge_(teamStr)
      : String(teamStr || '').replace(/^\s*\[[^\]]+\]\s*/, '').trim();
    return clean.split('/').map(function(s) {
      return String(s || '').replace(/^\d+\.\s*/, '').trim().toLowerCase();
    }).filter(function(s) { return s && s !== '-' && s !== 'bye' && s.indexOf('รอผู้ชนะ') === -1; });
  }

  function getMatchFinishMs_(m) {
    const raw = m.finishedAt || m.finished_at || m.updatedAt || m.updated_at || m.certifiedAt || m.certified_at;
    if (raw) {
      const t = Date.parse(raw);
      if (!isNaN(t)) return t;
    }
    try {
      const store = JSON.parse(localStorage.getItem('badweb_match_fin_times') || '{}');
      return store[m.matchId] ? Number(store[m.matchId]) : 0;
    } catch (e) { return 0; }
  }

  function recordFinishedMatchesLocal_() {
    try {
      const store = JSON.parse(localStorage.getItem('badweb_match_fin_times') || '{}');
      let changed = false;
      (DB.matches || []).forEach(function(m) {
        if (m.status === 'Finished' && m.matchId && !store[m.matchId]) {
          const t = Date.parse(m.updatedAt || m.updated_at || m.certifiedAt || '') || Date.now();
          store[m.matchId] = t;
          changed = true;
        }
      });
      if (changed) localStorage.setItem('badweb_match_fin_times', JSON.stringify(store));
    } catch (e) {}
  }

  function computePlayerRestAndTightMaps_() {
    recordFinishedMatchesLocal_();
    const cfg = (DB.appSettings && DB.appSettings.schedule_config) || defaultScheduleConfig_();
    const restMins = Math.max(0, Number(cfg.restMinutes ?? DEFAULT_REST_MINS_));
    const avgMins = Math.max(5, Number(cfg.avgMatchMinutes || 20));
    const now = Date.now();

    const restLeftByPlayer = {};
    if (restMins > 0) {
      (DB.matches || []).forEach(function(m) {
        if (m.status !== 'Finished') return;
        const finMs = getMatchFinishMs_(m);
        if (!finMs) return;
        const elapsedMins = (now - finMs) / 60000;
        const left = Math.ceil(restMins - elapsedMins);
        if (left > 0 && left <= restMins + 1) {
          const players = normPlayerNames_(m.teamA).concat(normPlayerNames_(m.teamB));
          players.forEach(function(p) {
            if (!restLeftByPlayer[p] || left > restLeftByPlayer[p]) {
              restLeftByPlayer[p] = left;
            }
          });
        }
      });
    }

    const tightMatchIds = {};
    const sched = (DB.matches || []).filter(function(m) {
      return m.status === 'Scheduled' && m.time && m.time !== '-';
    });
    const playerSlots = {};
    sched.forEach(function(m) {
      const mins = toMins_(m.time);
      const players = normPlayerNames_(m.teamA).concat(normPlayerNames_(m.teamB));
      players.forEach(function(p) {
        if (!playerSlots[p]) playerSlots[p] = [];
        playerSlots[p].push({ matchId: m.matchId, mins: mins });
      });
    });
    Object.keys(playerSlots).forEach(function(p) {
      const list = playerSlots[p].sort(function(a, b) { return a.mins - b.mins; });
      for (let i = 1; i < list.length; i++) {
        const gap = list[i].mins - list[i - 1].mins;
        if (gap >= 0 && gap <= avgMins) {
          tightMatchIds[list[i].matchId] = true;
        }
      }
    });

    return { restLeftByPlayer: restLeftByPlayer, tightMatchIds: tightMatchIds };
  }

  function decorateScheduleCardsStep3_() {
    const schedPage = document.getElementById('schedulePage');
    if (!schedPage || typeof DB === 'undefined' || !DB.matches) return;
    installStep3RestAndUi_();

    const catOrder = (DB.categories || []).map(function(c) { return String(c.code || '').toUpperCase(); });
    const maps = computePlayerRestAndTightMaps_();

    schedPage.querySelectorAll('.match-card-tl').forEach(function(card) {
      const oc = card.getAttribute('onclick') || '';
      const mHit = oc.match(/openMatchPosterModal\('([^']+)'\)/);
      if (!mHit) return;
      const m = findMatchByCode_(mHit[1]);
      if (!m) return;

      const catCode = String(m.category || '').toUpperCase();
      const cIdx = Math.max(0, catOrder.indexOf(catCode)) % 4;
      card.setAttribute('data-cat-color', String(cIdx));

      card.querySelectorAll('.sm-rest-badge, .sm-tight-warn').forEach(function(el) { el.remove(); });

      if (m.status === 'Scheduled' && maps.tightMatchIds[m.matchId]) {
        const headRow = card.querySelector('.mc-top, .mc-head, .match-card-head') || card.firstElementChild;
        if (headRow) {
          const w = document.createElement('span');
          w.className = 'sm-tight-warn';
          w.textContent = '⚠️ อาจพักไม่ครบ';
          headRow.appendChild(w);
        }
      }

      if (m.status !== 'Finished') {
        const players = normPlayerNames_(m.teamA).concat(normPlayerNames_(m.teamB));
        const resting = players.filter(function(p) { return maps.restLeftByPlayer[p] > 0; });
        if (resting.length) {
          card.querySelectorAll('.tm-row, .mc-team-score-row, div, span').forEach(function(el) {
            if (el.children.length > 2) return;
            const txt = String(el.textContent || '').trim().toLowerCase();
            if (!txt || txt.length > 60) return;
            for (let i = 0; i < resting.length; i++) {
              const pName = resting[i];
              if (txt.indexOf(pName) !== -1 && !el.querySelector('.sm-rest-badge')) {
                const b = document.createElement('span');
                b.className = 'sm-rest-badge';
                b.textContent = '⏱ พัก เหลือ ' + maps.restLeftByPlayer[pName] + ' นาที';
                el.appendChild(b);
                break;
              }
            }
          });
        }
      }
    });
  }

  window.addEventListener('DOMContentLoaded', function() {
    installStep3RestAndUi_();
    setTimeout(decorateScheduleCardsStep3_, 300);

    const tlWrap = document.getElementById('scheduleTimelineContainer');
    if (tlWrap) {
      new MutationObserver(function() {
        setTimeout(decorateScheduleCardsStep3_, 40);
      }).observe(tlWrap, { childList: true });
    }
    setInterval(decorateScheduleCardsStep3_, 30000);
  });

  /* ---------- 9. Step A: Split Day Settings & Rules Modals + Navy & Gold Toolbar ---------- */
  let smaDraftDays_ = [];

  function installStepASplitSettingsUi_() {
    if (!document.getElementById('smStepAStyles')) {
      const st = document.createElement('style');
      st.id = 'smStepAStyles';
      st.textContent =
        '.sm-nav-bar-styled{display:flex;flex-wrap:wrap;gap:8px;align-items:center;}' +
        '#schedulePage .sm-btn-navy{background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%) !important;color:#ffffff !important;border:none !important;font-weight:800 !important;min-height:38px;padding:0 14px;border-radius:10px;box-shadow:0 3px 10px rgba(15,23,42,0.18);}' +
'.sma-modal .sm-btn-navy{background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%) !important;color:#ffffff !important;border:none !important;font-weight:800 !important;min-height:38px;padding:0 16px;border-radius:10px;box-shadow:0 3px 10px rgba(15,23,42,0.18);cursor:pointer;}' +
        '.sma-modal .sm-btn-navy:hover{filter:brightness(1.1);}' +
        '#schedulePage .sm-btn-gold{background:linear-gradient(135deg,#f59e0b 0%,#d97706 100%) !important;color:#0f172a !important;border:none !important;font-weight:800 !important;min-height:38px;padding:0 14px;border-radius:10px;box-shadow:0 3px 10px rgba(245,158,11,0.22);}' +
        '#schedulePage .sm-btn-outline{background:#ffffff !important;color:#0f172a !important;border:1.5px solid #cbd5e1 !important;font-weight:700 !important;min-height:38px;padding:0 13px;border-radius:10px;}' +
        '#schedulePage .sm-btn-outline:hover{background:#f1f5f9 !important;border-color:#1e3a8a !important;}' +
        '.sma-backdrop{position:fixed;inset:0;background:rgba(15,23,42,0.6);backdrop-filter:blur(4px);z-index:10010;display:none;align-items:center;justify-content:center;padding:14px;}' +
        '.sma-backdrop.open{display:flex;}' +
        '.sma-modal{background:#f8fafc;width:100%;max-width:740px;max-height:90vh;border-radius:18px;box-shadow:0 24px 60px rgba(15,23,42,0.34);display:flex;flex-direction:column;overflow:hidden;border:1px solid #cbd5e1;}' +
        '.sma-head{background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%);color:#ffffff;padding:14px 18px;display:flex;align-items:center;justify-content:space-between;gap:10px;}' +
        '.sma-body{padding:16px 18px;overflow-y:auto;flex:1;display:flex;flex-direction:column;gap:14px;}' +
        '.sma-foot{padding:12px 18px;background:#ffffff;border-top:1px solid #e2e8f0;display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;}' +
        '.sma-sec{background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;padding:14px 16px;box-shadow:0 2px 6px rgba(15,23,42,0.03);}' +
        '.sma-sec-title{font-size:0.92rem;font-weight:800;color:#0f172a;margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:8px;}' +
        '.sma-grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;}' +
        '.sma-grid5{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;}' +
        '.sma-field label{display:block;font-size:0.75rem;font-weight:700;color:#475569;margin-bottom:4px;}' +
        '.sma-field input,.sma-field select{width:100%;min-height:38px;padding:6px 10px;border:1.5px solid #cbd5e1;border-radius:10px;font-size:0.86rem;font-weight:600;color:#0f172a;background:#ffffff;box-sizing:border-box;}' +
        '.sma-day-row{display:grid;grid-template-columns:56px 146px 132px minmax(0,1fr) 124px 56px;gap:8px;align-items:center;margin-bottom:8px;}' +
        '@media(max-width:720px){.sma-grid3,.sma-grid5{grid-template-columns:1fr 1fr;}.sma-day-row{grid-template-columns:1fr 1fr;}}';
      document.head.appendChild(st);
    }

    const schedPage = document.getElementById('schedulePage');
    if (schedPage) {
      const cfgBtn = schedPage.querySelector('#btnOpenDaySettingsModal, button[onclick*="smOpenScheduleConfigModal"], button[onclick*="Config"]');
      if (cfgBtn && !cfgBtn.dataset.stepAPatched) {
        cfgBtn.dataset.stepAPatched = '1';
        cfgBtn.id = 'btnOpenDaySettingsModal';
        cfgBtn.textContent = '📅 ตั้งค่าวันแข่ง';
        cfgBtn.className = 'btn btn-sm sm-btn-outline';
        cfgBtn.removeAttribute('onclick');
        cfgBtn.addEventListener('click', function() { window.smOpenDaySettingsModal(); });

        if (!document.getElementById('btnOpenRulesSettingsModal')) {
          const rBtn = document.createElement('button');
          rBtn.id = 'btnOpenRulesSettingsModal';
          rBtn.type = 'button';
          rBtn.className = 'btn btn-sm sm-btn-outline';
          rBtn.setAttribute('data-role', 'manager-only');
          rBtn.textContent = '🏸 กติกาการแข่ง';
          rBtn.addEventListener('click', function() { window.smOpenRulesSettingsModal(); });
          cfgBtn.parentNode.insertBefore(rBtn, cfgBtn.nextSibling);
        }
        if (cfgBtn.parentNode) cfgBtn.parentNode.classList.add('sm-nav-bar-styled');
      }

      const grpBtn = schedPage.querySelector('button[onclick*="smOpenGroupGenModal"]');
      if (grpBtn) grpBtn.className = 'btn btn-sm sm-btn-navy';
      const koBtn = schedPage.querySelector('button[onclick*="smOpenKnockoutGenModal"], button[onclick*="Knockout"]');
      if (koBtn) koBtn.className = 'btn btn-sm sm-btn-gold';
      const blkBtn = document.getElementById('btnOpenBlockOrderModal');
      if (blkBtn) blkBtn.className = 'btn btn-sm sm-btn-outline';
    }

    if (!document.getElementById('smDaySettingsModal')) {
      const m1 = document.createElement('div');
      m1.id = 'smDaySettingsModal';
      m1.className = 'sma-backdrop';
      m1.innerHTML =
        '<div class="sma-modal">' +
          '<div class="sma-head">' +
            '<div>' +
              '<div style="font-size:1rem;font-weight:800;">📅 ตั้งค่าวันแข่ง สนาม และเวลา</div>' +
              '<div style="font-size:0.75rem;color:#cbd5e1;">กำหนดจำนวนคอร์ท เวลาเฉลี่ย เวลาพักนักกีฬา และวันแข่งขันแยกตามรอบ</div>' +
            '</div>' +
            '<button type="button" class="sbo-btn" onclick="smCloseDaySettingsModal()">✕ ปิด</button>' +
          '</div>' +
          '<div class="sma-body" id="smDaySettingsBody"></div>' +
          '<div class="sma-foot">' +
            '<button type="button" class="btn btn-outline btn-sm" onclick="smCloseDaySettingsModal()">ยกเลิก</button>' +
            '<button type="button" id="smSaveDaySettingsBtn" class="btn btn-sm sm-btn-navy" onclick="smSaveDaySettingsModal()">💾 บันทึกการตั้งค่าวันแข่ง</button>' +
          '</div>' +
        '</div>';
      m1.addEventListener('click', function(e) { if (e.target === m1) window.smCloseDaySettingsModal(); });
      document.body.appendChild(m1);
    }

    if (!document.getElementById('smRulesSettingsModal')) {
      const m2 = document.createElement('div');
      m2.id = 'smRulesSettingsModal';
      m2.className = 'sma-backdrop';
      m2.innerHTML =
        '<div class="sma-modal">' +
          '<div class="sma-head">' +
            '<div>' +
              '<div style="font-size:1rem;font-weight:800;">🏸 กติกาการแข่งขัน (ส่งผลต่อหน้ากรรมการ)</div>' +
              '<div style="font-size:0.75rem;color:#cbd5e1;">ตั้งค่าจำนวนเกม แต้มชนะ ดิวซ์ แต้มสูงสุด และแต้มเปลี่ยนแดนแยกรอบ</div>' +
            '</div>' +
            '<button type="button" class="sbo-btn" onclick="smCloseRulesSettingsModal()">✕ ปิด</button>' +
          '</div>' +
          '<div class="sma-body" id="smRulesSettingsBody"></div>' +
          '<div class="sma-foot">' +
            '<button type="button" class="btn btn-outline btn-sm" onclick="smCloseRulesSettingsModal()">ยกเลิก</button>' +
            '<button type="button" id="smSaveRulesSettingsBtn" class="btn btn-sm sm-btn-navy" onclick="smSaveRulesSettingsModal()">💾 บันทึกกติกาการแข่ง</button>' +
          '</div>' +
        '</div>';
      m2.addEventListener('click', function(e) { if (e.target === m2) window.smCloseRulesSettingsModal(); });
      document.body.appendChild(m2);
    }
  }

  function renderDayRowsHtml_() {
    return smaDraftDays_.map(function(d, i) {
      return '<div class="sma-day-row" data-didx="' + i + '">' +
        '<input type="number" min="1" class="sma-d-no" value="' + Number(d.dayNo || (i + 1)) + '">' +
        '<input type="date" class="sma-d-date" value="' + escHtml_(d.date || '') + '">' +
        '<input type="time" class="sma-d-time" value="' + escHtml_(d.startTime || '09:00') + '">' +
        '<input type="text" class="sma-d-label" value="' + escHtml_(d.label || '') + '" placeholder="ชื่อวันแข่งขัน">' +
        '<select class="sma-d-stage">' +
          '<option value="GROUP"' + (d.stage === 'GROUP' ? ' selected' : '') + '>รอบกลุ่ม</option>' +
          '<option value="KNOCKOUT"' + (d.stage === 'KNOCKOUT' ? ' selected' : '') + '>น็อกเอาต์</option>' +
        '</select>' +
        '<button type="button" class="btn btn-sm" style="background:#dc2626;color:#fff;border:none;border-radius:8px;min-height:36px;font-weight:700;" onclick="smRemoveDraftDay(' + i + ')">ลบ</button>' +
      '</div>';
    }).join('');
  }

  function syncDraftDaysFromDom_() {
    const wrap = document.getElementById('smaDaysListWrap');
    if (!wrap) return;
    smaDraftDays_ = Array.from(wrap.querySelectorAll('.sma-day-row')).map(function(row, idx) {
      return {
        dayNo: Number((row.querySelector('.sma-d-no') || {}).value || (idx + 1)),
        date: (row.querySelector('.sma-d-date') || {}).value || '',
        startTime: (row.querySelector('.sma-d-time') || {}).value || '09:00',
        label: (row.querySelector('.sma-d-label') || {}).value || ('วันที่ ' + (idx + 1)),
        stage: (row.querySelector('.sma-d-stage') || {}).value || 'GROUP'
      };
    });
  }

  window.smAddDraftDay = function() {
    syncDraftDaysFromDom_();
    const nextNo = smaDraftDays_.length + 1;
    smaDraftDays_.push({ dayNo: nextNo, date: '', startTime: '09:00', label: 'วันที่ ' + nextNo, stage: 'KNOCKOUT' });
    const wrap = document.getElementById('smaDaysListWrap');
    if (wrap) wrap.innerHTML = renderDayRowsHtml_();
  };

  window.smRemoveDraftDay = function(idx) {
    syncDraftDaysFromDom_();
    if (smaDraftDays_.length <= 1) return;
    smaDraftDays_.splice(idx, 1);
    const wrap = document.getElementById('smaDaysListWrap');
    if (wrap) wrap.innerHTML = renderDayRowsHtml_();
  };

  window.smOpenDaySettingsModal = function() {
    installStepASplitSettingsUi_();
    const cfg = Object.assign(defaultScheduleConfig_(), (DB.appSettings && DB.appSettings.schedule_config) || {});
    smaDraftDays_ = Array.isArray(cfg.days) && cfg.days.length ? cfg.days.map(function(d) { return Object.assign({}, d); }) : defaultScheduleConfig_().days;

    const body = document.getElementById('smDaySettingsBody');
    if (body) {
      body.innerHTML =
        '<div class="sma-sec">' +
          '<div class="sma-sec-title"><span>🏟️ สนามและเวลาเฉลี่ย</span></div>' +
          '<div class="sma-grid3">' +
            '<div class="sma-field"><label>จำนวนคอร์ทใช้งาน</label><input type="number" id="smaCourtsCnt" min="1" max="30" value="' + Number(cfg.activeCourtsCount || 6) + '"></div>' +
            '<div class="sma-field"><label>เฉลี่ย/แมตช์ (นาที)</label><input type="number" id="smaAvgMins" min="5" max="90" value="' + Number(cfg.avgMatchMinutes || 20) + '"></div>' +
            '<div class="sma-field"><label>พักระหว่างแมตช์ (นาที)</label><input type="number" id="smaRestMins" min="0" max="60" value="' + Number(cfg.restMinutes ?? DEFAULT_REST_MINS_) + '"></div>' +
          '</div>' +
        '</div>' +
        '<div class="sma-sec">' +
          '<div class="sma-sec-title">' +
            '<span>📅 วันแข่งขันแยกตามรอบ (เพิ่มวันได้)</span>' +
            '<button type="button" class="btn btn-sm sm-btn-outline" onclick="smAddDraftDay()">+ เพิ่มวันแข่งขัน</button>' +
          '</div>' +
          '<div style="font-size:0.74rem;color:#64748b;margin-bottom:8px;">ลำดับวัน • วันที่ • เวลาเริ่ม • ชื่อวัน • ประเภทรอบ</div>' +
          '<div id="smaDaysListWrap">' + renderDayRowsHtml_() + '</div>' +
        '</div>';
    }
    const modal = document.getElementById('smDaySettingsModal');
    if (modal) modal.classList.add('open');
  };

  window.smCloseDaySettingsModal = function() {
    const modal = document.getElementById('smDaySettingsModal');
    if (modal) modal.classList.remove('open');
  };

  window.smSaveDaySettingsModal = async function() {
    const btn = document.getElementById('smSaveDaySettingsBtn');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ กำลังบันทึก...'; }
    try {
      syncDraftDaysFromDom_();
      const prev = Object.assign(defaultScheduleConfig_(), (DB.appSettings && DB.appSettings.schedule_config) || {});
      const nextCfg = Object.assign({}, prev, {
        activeCourtsCount: Math.max(1, Number((document.getElementById('smaCourtsCnt') || {}).value || prev.activeCourtsCount)),
        avgMatchMinutes: Math.max(5, Number((document.getElementById('smaAvgMins') || {}).value || prev.avgMatchMinutes)),
        restMinutes: Math.max(0, Number((document.getElementById('smaRestMins') || {}).value ?? prev.restMinutes)),
        pauseWindows: [],
        days: smaDraftDays_
      });
      await API.saveScheduleConfig(nextCfg);
      if (typeof showToast === 'function') showToast('บันทึกการตั้งค่าวันแข่งเรียบร้อยแล้ว', 'success');
      window.smCloseDaySettingsModal();
    } catch (err) {
      if (typeof showToast === 'function') showToast('บันทึกไม่สำเร็จ: ' + (err.message || err), 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '💾 บันทึกการตั้งค่าวันแข่ง'; }
    }
  };

  function renderRuleBlockHtml_(prefix, title, rule) {
    const r = rule || {};
    return '<div class="sma-sec">' +
      '<div class="sma-sec-title"><span>' + title + '</span></div>' +
      '<div class="sma-grid5">' +
        '<div class="sma-field"><label>รูปแบบการแข่ง</label><select id="' + prefix + '_games">' +
          '<option value="1"' + (Number(r.gamesCount) === 1 ? ' selected' : '') + '>1 เกม (เกมเดียวจบ)</option>' +
          '<option value="3"' + (Number(r.gamesCount) === 3 ? ' selected' : '') + '>3 เกม (ชนะ 2 ใน 3)</option>' +
        '</select></div>' +
        '<div class="sma-field"><label>แต้มชนะ</label><input type="number" id="' + prefix + '_win" min="5" max="50" value="' + Number(r.winPoints || 21) + '"></div>' +
        '<div class="sma-field"><label>กติกาการดิวซ์</label><select id="' + prefix + '_deuce">' +
          '<option value="0"' + (!r.deuce ? ' selected' : '') + '>ไม่มีดิวซ์ (แต้มเดียวจบ)</option>' +
          '<option value="1"' + (r.deuce ? ' selected' : '') + '>มีดิวซ์ (ห่าง 2 แต้ม)</option>' +
        '</select></div>' +
        '<div class="sma-field"><label>แต้มสูงสุด</label><input type="number" id="' + prefix + '_max" min="5" max="50" value="' + Number(r.maxPoints || 30) + '"></div>' +
        '<div class="sma-field"><label>เปลี่ยนแดน</label><input type="number" id="' + prefix + '_sw" min="1" max="30" value="' + Number(r.switchPoint || 11) + '"></div>' +
      '</div>' +
    '</div>';
  }

  window.smOpenRulesSettingsModal = function() {
    installStepASplitSettingsUi_();
    const cfg = Object.assign(defaultScheduleConfig_(), (DB.appSettings && DB.appSettings.schedule_config) || {});
    const body = document.getElementById('smRulesSettingsBody');
    if (body) {
      body.innerHTML =
        renderRuleBlockHtml_('smrGrp', '🏸 กติการอบแบ่งกลุ่ม (Group Stage)', cfg.groupRule) +
        renderRuleBlockHtml_('smrKo', '🏆 กติการอบน็อกเอาต์ (Knockout Stage)', cfg.knockoutRule);
    }
    const modal = document.getElementById('smRulesSettingsModal');
    if (modal) modal.classList.add('open');
  };

  window.smCloseRulesSettingsModal = function() {
    const modal = document.getElementById('smRulesSettingsModal');
    if (modal) modal.classList.remove('open');
  };

  window.smSaveRulesSettingsModal = async function() {
    const btn = document.getElementById('smSaveRulesSettingsBtn');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ กำลังบันทึก...'; }
    try {
      const readRule = function(p) {
        return {
          gamesCount: Number((document.getElementById(p + '_games') || {}).value || 1),
          winPoints: Number((document.getElementById(p + '_win') || {}).value || 21),
          deuce: (document.getElementById(p + '_deuce') || {}).value === '1',
          maxPoints: Number((document.getElementById(p + '_max') || {}).value || 30),
          switchPoint: Number((document.getElementById(p + '_sw') || {}).value || 11)
        };
      };
      const prev = Object.assign(defaultScheduleConfig_(), (DB.appSettings && DB.appSettings.schedule_config) || {});
      const nextCfg = Object.assign({}, prev, {
        groupRule: readRule('smrGrp'),
        knockoutRule: readRule('smrKo')
      });
      await API.saveScheduleConfig(nextCfg);
      if (typeof showToast === 'function') showToast('บันทึกกติกาการแข่งเรียบร้อยแล้ว (ซิงก์กับหน้ากรรมการทันที)', 'success');
      window.smCloseRulesSettingsModal();
    } catch (err) {
      if (typeof showToast === 'function') showToast('บันทึกไม่สำเร็จ: ' + (err.message || err), 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '💾 บันทึกกติกาการแข่ง'; }
    }
  };

  window.addEventListener('DOMContentLoaded', function() {
    setTimeout(installStepASplitSettingsUi_, 220);
  });

  /* ---------- 10. Step B: Embedded Auto-Order Block Preview inside Group & KO Gen Modals ---------- */
  let smbGroupBlocks_ = [];
  let smbKoBlocks_ = [];
  let smbDragIdx_ = -1;

  function installStepBStyles_() {
    if (document.getElementById('smStepBStyles')) return;
    const st = document.createElement('style');
    st.id = 'smStepBStyles';
    st.textContent =
      '.smb-box{margin:12px 0;padding:12px 14px;border-radius:14px;background:#f8fafc;border:1.5px solid #cbd5e1;text-align:left;width:100%;box-sizing:border-box;}' +
      '.smb-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;}' +
      '.smb-title{font-size:0.88rem;font-weight:800;color:#0f172a;}' +
      '.smb-sub{font-size:0.74rem;color:#64748b;font-weight:600;}' +
      '.smb-list{display:flex;flex-direction:column;gap:7px;max-height:210px;overflow-y:auto;padding-right:2px;}' +
      '.smb-item{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 11px;border-radius:10px;background:#ffffff;border:1.5px solid #e2e8f0;cursor:grab;transition:border-color 0.15s,box-shadow 0.15s;}' +
      '.smb-item.dragging{opacity:0.55;border-color:#f59e0b;box-shadow:0 6px 16px rgba(245,158,11,0.22);}' +
      '.smb-item-left{display:flex;align-items:center;gap:8px;min-width:0;}' +
      '.smb-badge{background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%);color:#fbbf24;font-size:0.74rem;font-weight:800;padding:3px 9px;border-radius:7px;white-space:nowrap;}' +
      '.smb-info{font-size:0.8rem;font-weight:700;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
      '.smb-meta{font-size:0.72rem;color:#64748b;font-weight:600;}' +
      '.smb-acts{display:flex;align-items:center;gap:4px;flex-shrink:0;}' +
      '.smb-btn{border:1px solid #cbd5e1;background:#ffffff;color:#0f172a;border-radius:7px;padding:3px 8px;font-size:0.76rem;font-weight:800;cursor:pointer;min-height:28px;}' +
      '.smb-btn:hover{background:#f1f5f9;border-color:#1e3a8a;}' +
      '.smb-btn:disabled{opacity:0.35;cursor:not-allowed;}';
    document.head.appendChild(st);
  }

  function findPopupBySubmitBtn_(btnKeywords, preferModalId) {
    if (preferModalId) {
      const m = document.getElementById(preferModalId);
      if (m && m.offsetWidth > 0 && m.offsetHeight > 0) {
        const card = m.querySelector('.modal-body, .sm-modal-body, .modal-content') || m;
        const foot = card.querySelector('.modal-footer, .sm-modal-footer') || null;
        return { card: card, foot: foot };
      }
    }

    const btns = Array.from(document.querySelectorAll('button')).filter(function(b) {
      if (b.closest('#smBlockOrderModal, #smDaySettingsModal, #smRulesSettingsModal')) return false;
      if (b.offsetWidth === 0 || b.offsetHeight === 0) return false;
      const txt = (b.textContent || '').trim();
      return btnKeywords.some(function(k) { return txt.indexOf(k) !== -1; });
    });

    for (let i = 0; i < btns.length; i++) {
      const btn = btns[i];
      let cur = btn.parentElement;
      let fixedOverlay = null;
      while (cur && cur !== document.body) {
        if (window.getComputedStyle(cur).position === 'fixed') {
          fixedOverlay = cur;
          break;
        }
        cur = cur.parentElement;
      }
      if (!fixedOverlay) continue;

      let card = btn.parentElement;
      while (card && card.parentElement && card.parentElement !== fixedOverlay) {
        if (card.querySelector('input, select')) break;
        card = card.parentElement;
      }
      if (!card) continue;

      let foot = btn;
      while (foot.parentElement && foot.parentElement !== card) {
        foot = foot.parentElement;
      }
      return { card: card, foot: foot };
    }
    return null;
  }

  function getSelectedGroupCatsFromModal_(container) {
    const catCodes = (DB.categories || []).map(function(c) { return String(c.code || '').toUpperCase(); });
    const checked = container ? Array.from(container.querySelectorAll('input[type="checkbox"]:checked')) : [];
    const cats = [];
    checked.forEach(function(cb) {
      const val = String(cb.value || cb.getAttribute('data-cat') || '').trim().toUpperCase();
      if (val && DB._catByCode && DB._catByCode[val]) {
        if (cats.indexOf(val) === -1) cats.push(val);
        return;
      }
      const rowTxt = ((cb.closest('label, div') || {}).textContent || '').toUpperCase();
      catCodes.forEach(function(code) {
        if (rowTxt.indexOf(code) !== -1 && cats.indexOf(code) === -1) cats.push(code);
      });
    });
    if (cats.length) return cats;
    return catCodes.filter(function(code) {
      return DB.appSettings && DB.appSettings['group_lock_' + code] && DB.appSettings['group_lock_' + code].groups;
    });
  }

  function renderSmbGroupList_(box) {
    const listEl = box.querySelector('.smb-list');
    const warnEl = box.querySelector('.smb-warn-slot');
    if (!listEl) return;
    if (!smbGroupBlocks_.length) {
      listEl.innerHTML = '<div style="text-align:center;padding:14px;color:#64748b;font-size:0.8rem;font-weight:700;">ยังไม่มีรุ่นที่ยืนยันผลแบ่งกลุ่ม</div>';
      if (warnEl) warnEl.innerHTML = '';
      return;
    }

    const cfg = (DB.appSettings && DB.appSettings.schedule_config) || defaultScheduleConfig_();
    const flat = [];
    smbGroupBlocks_.forEach(function(b) {
      b.matches.forEach(function(m) { flat.push(Object.assign({ _ref: m }, m)); });
    });
    const timed = assignEstimatedTimes_(flat, cfg, 1);
    timed.forEach(function(t) {
      t._ref._q = t.queue_order;
      t._ref._t = String(t.scheduled_time || '').slice(0, 5);
    });

    const warns = [];
    for (let i = 1; i < smbGroupBlocks_.length; i++) {
      const prev = smbGroupBlocks_[i - 1], cur = smbGroupBlocks_[i];
      if (cur.isSmallCat && prev.catCode === cur.catCode) {
        warns.push('⚠️ ประเภท ' + cur.catCode + ' (' + cur.totalTeams + ' ทีม) มีนัดที่ ' + prev.roundNo + ' และนัดที่ ' + cur.roundNo + ' ต่อกัน');
      }
    }
    if (warnEl) {
      warnEl.innerHTML = warns.length ? ('<div class="sbo-warn" style="margin-bottom:8px;">' + warns.map(escHtml_).join('<br>') + '</div>') : '';
    }

    listEl.innerHTML = smbGroupBlocks_.map(function(b, idx) {
      const f = b.matches[0], l = b.matches[b.matches.length - 1];
      const qTxt = f && l ? ('คิว ' + f._q + '–' + l._q) : '-';
      const tTxt = f && l ? (f._t === l._t ? (f._t + ' น.') : (f._t + '–' + l._t + ' น.')) : '-';
      return '<div class="smb-item" draggable="true" data-bidx="' + idx + '">' +
        '<div class="smb-item-left">' +
          '<span style="color:#94a3b8;font-weight:900;">⋮⋮</span>' +
          '<span class="smb-badge">' + escHtml_(b.catCode) + ' • นัด ' + b.roundNo + '</span>' +
          '<div style="min-width:0;">' +
            '<div class="smb-info">' + escHtml_(qTxt) + ' • ' + escHtml_(tTxt) + '</div>' +
            '<div class="smb-meta">' + b.matches.length + ' คู่ (' + b.totalTeams + ' ทีม)</div>' +
          '</div>' +
        '</div>' +
        '<div class="smb-acts">' +
          '<button type="button" class="smb-btn" data-mv="-1" ' + (idx === 0 ? 'disabled' : '') + '>↑</button>' +
          '<button type="button" class="smb-btn" data-mv="1" ' + (idx === smbGroupBlocks_.length - 1 ? 'disabled' : '') + '>↓</button>' +
        '</div>' +
      '</div>';
    }).join('');

    listEl.querySelectorAll('.smb-item').forEach(function(item) {
      const idx = Number(item.getAttribute('data-bidx'));
      item.querySelectorAll('button[data-mv]').forEach(function(btn) {
        btn.addEventListener('click', function() {
          const to = idx + Number(btn.getAttribute('data-mv'));
          if (to < 0 || to >= smbGroupBlocks_.length) return;
          const moved = smbGroupBlocks_.splice(idx, 1)[0];
          smbGroupBlocks_.splice(to, 0, moved);
          renderSmbGroupList_(box);
        });
      });
      item.addEventListener('dragstart', function() { smbDragIdx_ = idx; item.classList.add('dragging'); });
      item.addEventListener('dragend', function() { item.classList.remove('dragging'); smbDragIdx_ = -1; });
      item.addEventListener('dragover', function(e) { e.preventDefault(); });
      item.addEventListener('drop', function(e) {
        e.preventDefault();
        if (smbDragIdx_ >= 0 && smbDragIdx_ !== idx) {
          const moved = smbGroupBlocks_.splice(smbDragIdx_, 1)[0];
          smbGroupBlocks_.splice(idx, 0, moved);
          renderSmbGroupList_(box);
        }
      });
    });
  }

  function injectGroupGenBlockOrder_() {
    installStepBStyles_();
    const hit = findPopupBySubmitBtn_(['สร้างโปรแกรมรอบแบ่งกลุ่ม'], 'smGroupGenModal');
    if (!hit || hit.card.querySelector('#smbGroupOrderBox')) return;

    hit.card.style.maxHeight = '90vh';
    hit.card.style.overflowY = 'auto';

    const box = document.createElement('div');
    box.id = 'smbGroupOrderBox';
    box.className = 'smb-box';
    box.innerHTML =
      '<div class="smb-head">' +
        '<div>' +
          '<div class="smb-title">📋 ลำดับบล็อกรอบแบ่งกลุ่ม (จัดอัตโนมัติ)</div>' +
          '<div class="smb-sub">ลากวางหรือกด ↑ ↓ เพื่อปรับลำดับก่อนกดสร้างโปรแกรม</div>' +
        '</div>' +
        '<button type="button" class="smb-btn" id="smbGroupAutoBtn">⚡ จัดคิวอัตโนมัติ</button>' +
      '</div>' +
      '<div class="smb-warn-slot"></div>' +
      '<div class="smb-list"></div>';
    if (hit.foot) hit.card.insertBefore(box, hit.foot);
    else hit.card.appendChild(box);

    const refresh = function() {
      const cats = getSelectedGroupCatsFromModal_(hit.card);
      const raw = buildGroupBlocks_(cats, {});
      smbGroupBlocks_ = autoOrderGroupBlocks_(raw, {}).orderedBlocks;
      renderSmbGroupList_(box);
    };
    box.querySelector('#smbGroupAutoBtn').addEventListener('click', refresh);
    hit.card.addEventListener('change', function(e) {
      if (e.target && e.target.type === 'checkbox') refresh();
    });
    refresh();
  }

  function renderSmbKoList_(box) {
    const listEl = box.querySelector('.smb-list');
    if (!listEl) return;
    if (!smbKoBlocks_.length) {
      listEl.innerHTML = '<div style="text-align:center;padding:14px;color:#64748b;font-size:0.8rem;font-weight:700;">เลือกรุ่นเพื่อดูลำดับรอบน็อคเอาท์</div>';
      return;
    }
    listEl.innerHTML = smbKoBlocks_.map(function(b, idx) {
      return '<div class="smb-item" draggable="true" data-kidx="' + idx + '">' +
        '<div class="smb-item-left">' +
          '<span style="color:#94a3b8;font-weight:900;">⋮⋮</span>' +
          '<span class="smb-badge">' + escHtml_(b.catCode) + '</span>' +
          '<div class="smb-info">' + escHtml_(b.roundName) + '</div>' +
        '</div>' +
        '<div class="smb-acts">' +
          '<button type="button" class="smb-btn" data-mv="-1" ' + (idx === 0 ? 'disabled' : '') + '>↑</button>' +
          '<button type="button" class="smb-btn" data-mv="1" ' + (idx === smbKoBlocks_.length - 1 ? 'disabled' : '') + '>↓</button>' +
        '</div>' +
      '</div>';
    }).join('');

    listEl.querySelectorAll('.smb-item').forEach(function(item) {
      const idx = Number(item.getAttribute('data-kidx'));
      item.querySelectorAll('button[data-mv]').forEach(function(btn) {
        btn.addEventListener('click', function() {
          const to = idx + Number(btn.getAttribute('data-mv'));
          if (to < 0 || to >= smbKoBlocks_.length) return;
          const moved = smbKoBlocks_.splice(idx, 1)[0];
          smbKoBlocks_.splice(to, 0, moved);
          renderSmbKoList_(box);
        });
      });
      item.addEventListener('dragstart', function() { smbDragIdx_ = idx; item.classList.add('dragging'); });
      item.addEventListener('dragend', function() { item.classList.remove('dragging'); smbDragIdx_ = -1; });
      item.addEventListener('dragover', function(e) { e.preventDefault(); });
      item.addEventListener('drop', function(e) {
        e.preventDefault();
        if (smbDragIdx_ >= 0 && smbDragIdx_ !== idx) {
          const moved = smbKoBlocks_.splice(smbDragIdx_, 1)[0];
          smbKoBlocks_.splice(idx, 0, moved);
          renderSmbKoList_(box);
        }
      });
    });
  }

  function buildDefaultKoBlocksForModal_(card) {
    const sel = card ? card.querySelector('select') : null;
    const cat = sel && sel.value ? String(sel.value).toUpperCase() : ((DB.categories && DB.categories[0] && DB.categories[0].code) || '');
    if (!cat) return [];
    return ['รอบ 16 ทีม', 'รอบ 8 ทีม (ก่อนรองฯ)', 'รอบรองชนะเลิศ', 'รอบชิงชนะเลิศ'].map(function(r) {
      return { catCode: cat, roundName: r };
    });
  }

  function injectKoGenBlockOrder_() {
    installStepBStyles_();
    const hit = findPopupBySubmitBtn_(['ยืนยันสร้างสาย KO', 'สร้างสาย KO', 'สร้างสายการแข่งขัน'], 'smKoGenModal');
    if (!hit || hit.card.querySelector('#smbKoOrderBox')) return;

    hit.card.style.maxHeight = '90vh';
    hit.card.style.overflowY = 'auto';

    const box = document.createElement('div');
    box.id = 'smbKoOrderBox';
    box.className = 'smb-box';
    box.innerHTML =
      '<div class="smb-head">' +
        '<div>' +
          '<div class="smb-title">🏆 ลำดับรอบน็อคเอาท์ (จัดอัตโนมัติ)</div>' +
          '<div class="smb-sub">ลากวางหรือกด ↑ ↓ เพื่อปรับลำดับก่อนกดสร้างสาย KO</div>' +
        '</div>' +
        '<button type="button" class="smb-btn" id="smbKoAutoBtn">⚡ จัดคิวอัตโนมัติ</button>' +
      '</div>' +
      '<div class="smb-list"></div>';
    if (hit.foot) hit.card.insertBefore(box, hit.foot);
    else hit.card.appendChild(box);

    const refresh = function() {
      smbKoBlocks_ = buildDefaultKoBlocksForModal_(hit.card);
      renderSmbKoList_(box);
    };
    box.querySelector('#smbKoAutoBtn').addEventListener('click', refresh);
    hit.card.addEventListener('change', function(e) {
      if (e.target && e.target.tagName === 'SELECT') refresh();
    });
    refresh();
  }

  const origGenGroupStepB_ = API.generateGroupMatchesFromDraw;
  API.generateGroupMatchesFromDraw = async function(opts) {
    if (Array.isArray(smbGroupBlocks_) && smbGroupBlocks_.length) {
      DB.appSettings = DB.appSettings || {};
      DB.appSettings.schedule_config = Object.assign(defaultScheduleConfig_(), DB.appSettings.schedule_config || {});
      DB.appSettings.schedule_config.groupSequence = smbGroupBlocks_.map(function(b) {
        return { cat: b.catCode, round: 'R' + b.roundNo };
      });
    }
    return origGenGroupStepB_.apply(this, arguments);
  };

  const origCreateKoStepB_ = API.createKnockoutFromPreview;
  API.createKnockoutFromPreview = async function(cat, opts) {
    if (Array.isArray(smbKoBlocks_) && smbKoBlocks_.length) {
      DB.appSettings = DB.appSettings || {};
      DB.appSettings.schedule_config = Object.assign(defaultScheduleConfig_(), DB.appSettings.schedule_config || {});
      DB.appSettings.schedule_config.koSequence = smbKoBlocks_.map(function(b) {
        return { cat: b.catCode, round: b.roundName };
      });
    }
    return origCreateKoStepB_.apply(this, arguments);
  };

  window.addEventListener('DOMContentLoaded', function() {
    const runCheck = function() {
      injectGroupGenBlockOrder_();
      injectKoGenBlockOrder_();
    };
    let smbTimer = null;
    const obs = new MutationObserver(function() {
      clearTimeout(smbTimer);
      smbTimer = setTimeout(runCheck, 80);
    });
    ['smGroupGenModal', 'smKoPreviewModal'].forEach(function(mid) {
      const el = document.getElementById(mid);
      if (el) obs.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
    });
  });

  /* ---------- 11. Fallback for legacy handleServerResponse callback ---------- */
  if (typeof window.handleServerResponse !== 'function') {
    window.handleServerResponse = function(res) {
      try {
        if (typeof syncCompAliases_ === 'function') syncCompAliases_();
        if (res && res.ok === false && typeof showToast === 'function') {
          showToast(res.message || 'เกิดข้อผิดพลาดจากเซิร์ฟเวอร์', 'error');
        }
      } catch (e) {
        console.warn('handleServerResponse fallback:', e);
      }
    };
  }
/* ---------- 12. Live Court Control Redesign + Umpire Picker + Ready Queue Compact ---------- */
  function installLiveCourtRedesignStyles_() {
    if (document.getElementById('smLiveCourtRedesignStyles')) return;
    const st = document.createElement('style');
    st.id = 'smLiveCourtRedesignStyles';
    st.textContent =
      /* การ์ดสนามสด */
      '.lcc-pro-card{background:#0b1324 !important;border:1.5px solid #1e293b !important;border-radius:16px !important;padding:14px 15px !important;color:#f8fafc !important;display:flex;flex-direction:column;gap:10px;box-shadow:0 10px 26px rgba(2,6,23,0.28);}' +
      '.lcc-pro-card.is-playing{border-color:#10b981 !important;box-shadow:0 0 0 1px rgba(16,185,129,0.28),0 12px 28px rgba(2,6,23,0.34);}' +
      '.lcc-top{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;}' +
      '.lcc-court-title{font-size:1.02rem;font-weight:900;letter-spacing:0.4px;color:#ffffff;line-height:1.2;}' +
      /* แถบป้ายเด่น: คิว + ประเภท + รอบ */
      '.lcc-badge-strip{display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin-top:6px;}' +
      '.lcc-q-badge{background:#facc15;color:#0b1324;padding:2px 8px;border-radius:6px;font-size:0.78rem;font-weight:900;line-height:1.25;white-space:nowrap;box-shadow:0 1px 4px rgba(250,204,21,0.28);}' +
      '.lcc-cat-badge{padding:2px 9px;border-radius:6px;font-size:0.78rem;font-weight:900;line-height:1.25;color:#ffffff;white-space:nowrap;letter-spacing:0.3px;}' +
      '.lcc-cat-0{background:#2563eb !important;border:1px solid #60a5fa !important;color:#ffffff !important;}' +
      '.lcc-cat-1{background:#7c3aed !important;border:1px solid #a78bfa !important;color:#ffffff !important;}' +
      '.lcc-cat-2{background:#059669 !important;border:1px solid #34d399 !important;color:#ffffff !important;}' +
      '.lcc-cat-3{background:#db2777 !important;border:1px solid #f472b6 !important;color:#ffffff !important;}' +
      '.lcc-round-badge{background:rgba(56,189,248,0.16);border:1px solid rgba(56,189,248,0.55);color:#e0f2fe;padding:2px 8px;border-radius:6px;font-size:0.73rem;font-weight:800;line-height:1.25;white-space:nowrap;}' +
      '.lcc-status-pill{padding:3px 10px;border-radius:999px;font-size:0.72rem;font-weight:800;white-space:nowrap;border:1px solid rgba(16,185,129,0.5);background:rgba(6,78,59,0.65);color:#34d399;flex-shrink:0;}' +
      '.lcc-status-pill.is-wait{border-color:rgba(245,158,11,0.5);background:rgba(120,53,15,0.5);color:#fbbf24;}' +
      '.lcc-divider{height:1px;background:#1e293b;width:100%;}' +
      '.lcc-teams{display:flex;flex-direction:column;gap:10px;padding:2px 0;}' +
      '.lcc-team-row{display:flex;align-items:center;justify-content:space-between;gap:10px;}' +
      '.lcc-team-left{display:flex;align-items:center;gap:9px;min-width:0;flex:1;}' +
      '.lcc-avs{display:inline-flex;align-items:center;flex-shrink:0;}' +
      '.lcc-avs img{width:32px;height:32px;border-radius:50%;object-fit:cover;border:2px solid #0b1324;background:#1e293b;box-shadow:0 1px 4px rgba(0,0,0,0.4);}' +
      '.lcc-avs img+img{margin-left:-10px;}' +
      '.lcc-team-info{min-width:0;flex:1;}' +
      '.lcc-team-name{font-size:0.9rem;font-weight:900;color:#fbbf24;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.2;}' +
      '.lcc-team-players{font-size:0.76rem;font-weight:600;color:#e2e8f0;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
      /* กรอบคะแนนแยกเซต (กำลังแข่ง = เขียว, จบเซตแล้ว = เทา) */
      '.lcc-sets{display:flex;align-items:center;gap:5px;flex-shrink:0;}' +
      '.lcc-set-box{min-width:34px;height:34px;padding:0 6px;border-radius:8px;display:inline-flex;align-items:center;justify-content:center;font-size:1.15rem;font-weight:900;font-variant-numeric:tabular-nums;border:1.5px solid #475569;background:#1e293b;color:#94a3b8;}' +
      '.lcc-set-box.is-active{border-color:#10b981;background:rgba(6,78,59,0.55);color:#facc15;box-shadow:0 0 8px rgba(16,185,129,0.28);}' +
      '.lcc-set-box.is-done{border-color:#64748b;background:#334155;color:#e2e8f0;}' +
      '.lcc-meta-row{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:0.74rem;color:#94a3b8;font-weight:700;}' +
      /* แถบด้านล่าง: เลือกกรรมการ + ปุ่มสลับสนาม + ตั้งค่าสนาม */
      '.lcc-bottom-bar{display:flex;align-items:center;gap:6px;margin-top:2px;}' +
      '.lcc-ump-bar{flex:1;min-width:0;min-height:38px;display:flex;align-items:center;justify-content:space-between;gap:6px;padding:0 9px;border-radius:10px;background:#111c33;border:1px solid #334155;cursor:pointer;transition:border-color 0.15s,background 0.15s;}' +
      '.lcc-ump-bar:hover{border-color:#f59e0b;background:#162442;}' +
      '.lcc-ump-left{font-size:0.74rem;font-weight:700;color:#e2e8f0;display:flex;align-items:center;gap:4px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
      '.lcc-ump-left.is-missing{color:#fbbf24;}' +
      '.lcc-ump-edit{font-size:0.7rem;font-weight:800;color:#38bdf8;white-space:nowrap;flex-shrink:0;}' +
      '.lcc-icon-btn{min-width:36px;width:36px;min-height:38px;padding:0 !important;border-radius:10px !important;background:#1e293b !important;border:1px solid #334155 !important;color:#e2e8f0 !important;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;}' +
      '.lcc-icon-btn:hover{background:#334155 !important;}' +
      /* หน้าต่างเลือกกรรมการ */
      '.ump-backdrop{position:fixed;inset:0;background:rgba(15,23,42,0.62);backdrop-filter:blur(4px);z-index:10020;display:none;align-items:center;justify-content:center;padding:14px;}' +
      '.ump-backdrop.open{display:flex;}' +
      '.ump-modal{background:#ffffff;width:100%;max-width:520px;max-height:86vh;border-radius:16px;box-shadow:0 24px 60px rgba(15,23,42,0.34);display:flex;flex-direction:column;overflow:hidden;border:1px solid #e2e8f0;}' +
      '.ump-head{background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%);color:#ffffff;padding:14px 18px;display:flex;align-items:center;justify-content:space-between;gap:10px;}' +
      '.ump-body{padding:14px 18px;overflow-y:auto;flex:1;display:flex;flex-direction:column;gap:8px;}' +
      '.ump-foot{padding:12px 18px;background:#f8fafc;border-top:1px solid #e2e8f0;display:flex;align-items:center;justify-content:flex-end;gap:8px;}' +
      '.ump-row{display:flex;align-items:center;gap:12px;padding:11px 12px;border-radius:12px;border:1.5px solid #e2e8f0;background:#ffffff;cursor:pointer;transition:border-color 0.15s,background 0.15s;}' +
      '.ump-row:hover:not(.is-busy){border-color:#1e3a8a;background:#f8fafc;}' +
      '.ump-row.is-selected{border-color:#0f172a;background:#f1f5f9;}' +
      '.ump-row.is-busy{opacity:0.65;background:#f8fafc;cursor:not-allowed;}' +
      '.ump-radio{width:20px;height:20px;accent-color:#0f172a;cursor:pointer;flex-shrink:0;}' +
      '.ump-name{font-size:0.94rem;font-weight:800;color:#0f172a;}' +
      '.ump-st-free{font-size:0.8rem;font-weight:700;color:#047857;margin-left:8px;}' +
      '.ump-st-busy{font-size:0.8rem;font-weight:700;color:#b45309;margin-left:8px;}' +
      /* แถบ NEXT MATCH */
      '.rq-next-banner{background:linear-gradient(135deg,#0b1324 0%,#172554 100%) !important;border:1.5px solid #10b981 !important;color:#ffffff !important;border-radius:12px !important;padding:10px 14px !important;}' +
      '.rq-next-banner .rq-nm-vs{color:#facc15 !important;font-weight:900 !important;margin:0 6px !important;}' +
      '.rq-next-banner .rq-nm-team{color:#ffffff !important;font-weight:900 !important;}' +
      '.rq-next-banner .rq-nm-nick{color:#cbd5e1 !important;font-weight:600 !important;font-size:0.84em !important;}' +
      /* ตารางคิวรอแข่ง (Ready Queue) */
      '.rq-row-pro{border-radius:12px !important;padding:6px 8px !important;margin-bottom:6px !important;gap:6px !important;align-items:center !important;box-shadow:0 2px 6px rgba(15,23,42,0.06) !important;}' +
      '.rq-row-pro.is-ready{background:#f8fafc !important;border:2px solid #475569 !important;}' +
      '.rq-row-pro.is-waiting{background:#fef9e7 !important;border:2px solid #d97706 !important;}' +
      '.rq-row-pro img{width:24px !important;height:24px !important;min-width:24px !important;border-width:1.5px !important;}' +
      '.rq-row-pro img+img{margin-left:-8px !important;}' +
      '.rq-row-pro button{padding:4px 7px !important;font-size:0.68rem !important;line-height:1.1 !important;min-height:28px !important;border-radius:7px !important;white-space:nowrap !important;}' +
      '.rq-row-pro.is-waiting button{background:#fef3c7 !important;border:1.5px solid #d97706 !important;color:#92400e !important;font-weight:800 !important;}' +
      '.rq-btn-group-compact{gap:4px !important;flex-wrap:wrap !important;justify-content:flex-end !important;}' +
      '.rq-q-pill-boost{background:#facc15 !important;color:#0b1324 !important;font-weight:900 !important;padding:3px 8px !important;border-radius:6px !important;font-size:0.78rem !important;border:1px solid #eab308 !important;white-space:nowrap !important;}' +
      '.rq-cat-pill-boost{font-weight:900 !important;padding:3px 8px !important;border-radius:6px !important;font-size:0.76rem !important;white-space:nowrap !important;}' +
      /* กล่องทีมภายในแถวคิว */
      '.rq-team-box{border-radius:10px !important;padding:4px 8px !important;gap:6px !important;flex:1 1 0% !important;min-width:0 !important;max-width:none !important;align-items:center !important;}' +
      '.rq-team-box-ready{background:#e2e8f0 !important;border:1.5px solid #475569 !important;}' +
      '.rq-team-box-free{background:#bbf7d0 !important;border:1.5px solid #15803d !important;}' +
      '.rq-team-box-c1{background:#fecdd3 !important;border:1.5px solid #dc2626 !important;}' +
      '.rq-team-box-c2{background:#bfdbfe !important;border:1.5px solid #2563eb !important;}' +
      '.rq-team-box-c3{background:#ddd6fe !important;border:1.5px solid #7c3aed !important;}' +
      '.rq-team-box-c4{background:#99f6e4 !important;border:1.5px solid #0f766e !important;}' +
      '.rq-team-box-c5{background:#fed7aa !important;border:1.5px solid #c2410c !important;}' +
      '.rq-team-box-c6{background:#fbcfe8 !important;border:1.5px solid #be185d !important;}' +
      '.rq-text-wrap{min-width:0 !important;flex:1 1 auto !important;max-width:none !important;overflow:visible !important;}' +
      '.rq-team-title-fix{font-size:0.78rem !important;font-weight:800 !important;color:#0f172a !important;line-height:1.15 !important;white-space:normal !important;overflow:visible !important;text-overflow:clip !important;max-width:none !important;}' +
      '.rq-team-nick-fix{font-size:0.70rem !important;font-weight:600 !important;color:#1e293b !important;line-height:1.15 !important;white-space:normal !important;overflow:visible !important;text-overflow:clip !important;max-width:none !important;}' +
      '.rq-st-pill-hide{display:none !important;}' +
      '.rq-st-pill-base{font-size:0.65rem !important;font-weight:800 !important;padding:2px 7px !important;border-radius:999px !important;white-space:nowrap !important;flex-shrink:0 !important;line-height:1.25 !important;}' +
      '.rq-st-pill-free{background:#15803d !important;color:#ffffff !important;border:1px solid #14532d !important;}' +
      '.rq-st-pill-c1{background:#dc2626 !important;color:#ffffff !important;border:1px solid #991b1b !important;}' +
      '.rq-st-pill-c2{background:#2563eb !important;color:#ffffff !important;border:1px solid #1e40af !important;}' +
      '.rq-st-pill-c3{background:#7c3aed !important;color:#ffffff !important;border:1px solid #5b21b6 !important;}' +
      '.rq-st-pill-c4{background:#0f766e !important;color:#ffffff !important;border:1px solid #115e59 !important;}' +
      '.rq-st-pill-c5{background:#c2410c !important;color:#ffffff !important;border:1px solid #9a3412 !important;}' +
      '.rq-st-pill-c6{background:#be185d !important;color:#ffffff !important;border:1px solid #9d174d !important;}' +
      '@media(max-width:1100px){.rq-row-pro{flex-wrap:wrap !important;}}';
    document.head.appendChild(st);
  }

  function formatRoundLabel_(m) {
    const raw = String(m.round || '').trim();
    if (raw) {
      const gMatch = raw.match(/Group\s*([A-Za-z0-9]+)(?:.*นัดที่\s*(\d+))?/i);
      if (gMatch) {
        return 'แบ่งกลุ่ม ' + gMatch[1].toUpperCase() + (gMatch[2] ? (' · นัด ' + gMatch[2]) : '');
      }
      return raw;
    }
    if (m.groupCode) {
      return 'แบ่งกลุ่ม ' + String(m.groupCode).replace(/^G/i, '').toUpperCase();
    }
    return m.stage === 'KNOCKOUT' ? 'รอบน็อกเอาต์' : 'รอบแบ่งกลุ่ม';
  }

  function getCategoryColorIdx_(catCode) {
    const code = String(catCode || '').toUpperCase();
    const catOrder = ((typeof DB !== 'undefined' && DB.categories) || []).map(function(c) {
      return String(c.code || '').toUpperCase();
    });
    return Math.max(0, catOrder.indexOf(code)) % 4;
  }

  function isPlayerJoinName_(val, p) {
    const s = String(val || '').trim();
    if (!s || s === '-') return true;
    if (!p) return s.indexOf('/') !== -1;
    const n1 = String(p.name1 || '').trim();
    const n2 = String(p.name2 || '').trim();
    if (n1 && n2 && s.indexOf(n1) !== -1 && s.indexOf(n2) !== -1) return true;
    if (n1 && s === n1) return true;
    return false;
  }

  function getPlayerNickname_(p, idx) {
    if (!p) return '';
    const nick = p['nickname' + idx] || p['nick' + idx] || p['player' + idx + '_nickname'] || p['p' + idx + 'Nick'] || p['nickName' + idx] || '';
    if (String(nick).trim()) return String(nick).trim();
    const full = String(p['name' + idx] || '').trim();
    return full ? full.split(/\s+/)[0] : '';
  }

  function findPlayerRecord_(teamId, fallbackName, catCode) {
    const players = (typeof DB !== 'undefined' && Array.isArray(DB.players)) ? DB.players : [];
    let p = teamId ? players.find(function(x) {
      return String(x.id) === String(teamId) || String(x.teamId || '') === String(teamId);
    }) : null;
    if (!p && fallbackName) {
      const uid = findTeamUuid_(fallbackName, catCode);
      if (uid) p = players.find(function(x) { return String(x.id) === String(uid); }) || null;
    }
    return p || null;
  }

  function resolveTeamDisplayForCard_(teamId, fallbackName, catCode, domTitleHint) {
    const p = findPlayerRecord_(teamId, fallbackName, catCode);
    let realTeamTitle = '';

    if (p) {
      const keys = ['club', 'team', 'team_name', 'teamLabel', 'teamTitle', 'clubName', 'club_name', 'team_label', 'rawTeamName', 'org', 'organization', 'affiliation', 'sponsor', 'teamDisplay', 'shortTeam', 'teamName'];
      for (let i = 0; i < keys.length; i++) {
        const v = String(p[keys[i]] || '').trim();
        if (v && v !== '-' && !isPlayerJoinName_(v, p)) {
          realTeamTitle = v;
          break;
        }
      }
      if (!realTeamTitle && typeof DB !== 'undefined' && Array.isArray(DB.teams)) {
        const tRec = DB.teams.find(function(t) { return String(t.id) === String(p.id) || String(t.id) === String(p.teamId || ''); });
        if (tRec) {
          const tv = String(tRec.team_name || tRec.name || tRec.club || '').trim();
          if (tv && !isPlayerJoinName_(tv, p)) realTeamTitle = tv;
        }
      }
    }

    const hint = String(domTitleHint || '').trim();
    if (!realTeamTitle && hint && hint.indexOf('...') === -1 && hint.indexOf('..') === -1 && !isPlayerJoinName_(hint, p)) {
      realTeamTitle = hint;
    }

    if (p) {
      const n1 = getPlayerNickname_(p, 1);
      const n2 = p.name2 ? getPlayerNickname_(p, 2) : '';
      const players = [n1, n2].filter(Boolean).join(' / ');
      const fallbackTitle = realTeamTitle || p.teamName || p.name1 || fallbackName || '-';
      return {
        title: fallbackTitle,
        hasRealTeamName: !!realTeamTitle,
        players: players || fallbackTitle,
        av1: p.avatar1 || NO_AVATAR_,
        av2: p.name2 ? (p.avatar2 || NO_AVATAR_) : ''
      };
    }

    const cleanFb = String(realTeamTitle || fallbackName || '-').trim();
    return { title: cleanFb, hasRealTeamName: !!realTeamTitle, players: '', av1: NO_AVATAR_, av2: '' };
  }

  function extractDomTeamTitles_(card, m) {
    const pA = findPlayerRecord_(m.teamAId, m.teamA, m.category);
    const pB = findPlayerRecord_(m.teamBId, m.teamB, m.category);
    const catU = String(m.category || '').toUpperCase();
    const mIdU = String(m.matchId || '').toUpperCase();

    const hits = [];
    Array.from(card.querySelectorAll('div, span, b, strong')).forEach(function(el) {
      if (el.children.length > 0 || el.closest('button')) return;
      const t = (el.textContent || '').trim();
      if (!t || t.length < 2 || t.length > 40) return;
      const u = t.toUpperCase();
      if (u === catU || u === mIdU) return;
      if (/court\s*\d+/i.test(t) || /คิว\s*\d+/.test(t) || /playing/i.test(t) || /ดิวซ์|สูงสุด|กรรมการ|กำลังแข่ง|รอเริ่ม|พร้อมลง/.test(t)) return;
      if (/^\d+[\s\-:]\d+$/.test(t) || t.indexOf('/') !== -1 || t.indexOf('...') !== -1) return;
      if (isPlayerJoinName_(t, pA) || isPlayerJoinName_(t, pB)) return;
      hits.push(t);
    });
    return hits.length === 2 ? hits : ['', ''];
  }

  function extractLiveSetScores_(m) {
    const st = safeParseState_(m.liveJson);
    let games = [];
    if (Array.isArray(st.games) && st.games.length) {
      games = st.games.map(function(g) { return { a: Number(g.a || 0), b: Number(g.b || 0) }; });
    } else if (m.scoreSummary && m.scoreSummary.indexOf('-') !== -1) {
      games = String(m.scoreSummary).split(',').map(function(part) {
        const ab = part.trim().split('-');
        return { a: Number(ab[0] || 0), b: Number(ab[1] || 0) };
      });
    }
    if (!games.length) games = [{ a: 0, b: 0 }];
    const activeIdx = (m.status === 'Finished' || st.isOver) ? -1 : (games.length - 1);
    return { games: games, activeIdx: activeIdx, gameNo: games.length };
  }

  let umpModalMatchId_ = '';
  let umpModalCourt_ = '';

  function ensureUmpirePickerModal_() {
    installLiveCourtRedesignStyles_();
    if (document.getElementById('smUmpirePickerModal')) return;
    const wrap = document.createElement('div');
    wrap.id = 'smUmpirePickerModal';
    wrap.className = 'ump-backdrop';
    wrap.innerHTML =
      '<div class="ump-modal">' +
        '<div class="ump-head">' +
          '<div>' +
            '<div style="font-size:1rem;font-weight:800;">👤 เลือกกรรมการตัดสิน</div>' +
            '<div id="umpModalSub" style="font-size:0.76rem;color:#cbd5e1;"></div>' +
          '</div>' +
          '<button type="button" class="sbo-btn" onclick="smCloseUmpirePickerModal()">✕ ปิด</button>' +
        '</div>' +
        '<div class="ump-body" id="umpModalBody"></div>' +
        '<div class="ump-foot">' +
          '<button type="button" class="btn btn-outline btn-sm" onclick="smCloseUmpirePickerModal()">ยกเลิก</button>' +
          '<button type="button" id="umpSaveBtn" class="btn btn-sm" style="background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%);color:#fff;border:none;font-weight:800;min-height:38px;padding:0 16px;border-radius:10px;" onclick="smSaveUmpirePicker()">💾 บันทึกกรรมการ</button>' +
        '</div>' +
      '</div>';
    wrap.addEventListener('click', function(e) { if (e.target === wrap) window.smCloseUmpirePickerModal(); });
    document.body.appendChild(wrap);
  }

  window.smCloseUmpirePickerModal = function() {
    const m = document.getElementById('smUmpirePickerModal');
    if (m) m.classList.remove('open');
  };

  window.smOpenUmpirePickerModal = async function(matchId, courtLabel) {
    if (window.BADWEB_PUBLIC_MODE) return;
    ensureUmpirePickerModal_();
    umpModalMatchId_ = matchId;
    umpModalCourt_ = courtLabel || '';
    const m = findMatchByCode_(matchId);
    const sub = document.getElementById('umpModalSub');
    if (sub) sub.textContent = (courtLabel ? courtLabel + ' • ' : '') + 'คิว ' + (m ? (m.queueOrder || '-') : '-') + (m ? (' (' + (m.category || '') + ')') : '');

    const body = document.getElementById('umpModalBody');
    if (body) body.innerHTML = '<div style="text-align:center;padding:24px;color:#64748b;font-weight:700;">⏳ กำลังโหลดรายชื่อและสถานะกรรมการ...</div>';
    document.getElementById('smUmpirePickerModal').classList.add('open');

    try {
      const umpires = await API.getUmpireDirectory();
      const busyMap = {};
      (DB.matches || []).forEach(function(x) {
        if (!x.umpireId || x.matchId === matchId) return;
        const isActive = x.status === 'Live' || (x.status === 'Scheduled' && x.court && x.court !== '-');
        if (isActive) busyMap[x.umpireId] = x.court || 'สนามอื่น';
      });

      const currentUmpId = m ? (m.umpireId || '') : '';
      let html =
        '<label class="ump-row' + (!currentUmpId ? ' is-selected' : '') + '">' +
          '<input type="radio" class="ump-radio" name="smUmpirePick" value="" ' + (!currentUmpId ? 'checked' : '') + '>' +
          '<div><span class="ump-name">ยังไม่ระบุกรรมการ (ถอดออก)</span></div>' +
        '</label>';

      if (!umpires.length) {
        html += '<div style="text-align:center;padding:18px;color:#64748b;font-size:0.84rem;">ยังไม่มีรายชื่อกรรมการในระบบ (เพิ่มได้ที่เมนู ผู้ใช้และสิทธิ์)</div>';
      } else {
        html += umpires.map(function(u) {
          const busyCourt = busyMap[u.umpireId] || '';
          const isChecked = currentUmpId === u.umpireId;
          const disabled = !!busyCourt && !isChecked;
          return '<label class="ump-row' + (isChecked ? ' is-selected' : '') + (disabled ? ' is-busy' : '') + '">' +
            '<input type="radio" class="ump-radio" name="smUmpirePick" value="' + escHtml_(u.umpireId) + '" ' + (isChecked ? 'checked' : '') + (disabled ? ' disabled' : '') + '>' +
            '<div>' +
              '<span class="ump-name">' + escHtml_(u.fullName) + '</span>' +
              (busyCourt
                ? '<span class="ump-st-busy">• กำลังปฏิบัติหน้าที่ ' + escHtml_(busyCourt) + '</span>'
                : '<span class="ump-st-free">• ว่าง · พร้อมปฏิบัติหน้าที่</span>') +
            '</div>' +
          '</label>';
        }).join('');
      }
      body.innerHTML = html;

      body.querySelectorAll('input[name="smUmpirePick"]').forEach(function(r) {
        r.addEventListener('change', function() {
          body.querySelectorAll('.ump-row').forEach(function(row) { row.classList.remove('is-selected'); });
          if (r.closest('.ump-row')) r.closest('.ump-row').classList.add('is-selected');
        });
      });
    } catch (err) {
      if (body) body.innerHTML = '<div style="color:#dc2626;padding:16px;font-weight:700;">โหลดรายชื่อกรรมการไม่สำเร็จ: ' + escHtml_(err.message || err) + '</div>';
    }
  };

  window.smSaveUmpirePicker = async function() {
    const btn = document.getElementById('umpSaveBtn');
    const picked = document.querySelector('input[name="smUmpirePick"]:checked');
    const umpireId = picked ? picked.value : '';
    if (btn) { btn.disabled = true; btn.textContent = '⏳ กำลังบันทึก...'; }
    try {
      await API.assignUmpireToMatch({
        matchId: umpModalMatchId_,
        umpireId: umpireId,
        court: umpModalCourt_
      });
      if (typeof renderAllViews === 'function') renderAllViews();
      if (typeof showToast === 'function') showToast('อัปเดตกรรมการเรียบร้อยแล้ว (ซิงก์กับหน้าตารางแข่งทันที)', 'success');
      window.smCloseUmpirePickerModal();
    } catch (err) {
      if (typeof showToast === 'function') showToast('บันทึกกรรมการไม่สำเร็จ: ' + (err.message || err), 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '💾 บันทึกกรรมการ'; }
    }
  };

  function enhanceLiveCourtCards_() {
    installLiveCourtRedesignStyles_();
    if (typeof DB === 'undefined' || !Array.isArray(DB.matches)) return;

    const seenCards = new Set();
    const candidateCards = [];

    const decideBtns = Array.from(document.querySelectorAll('button')).filter(function(b) {
      if (b.closest('#smUmpirePickerModal, #smBlockOrderModal, #smDaySettingsModal, #smRulesSettingsModal')) return false;
      const txt = (b.textContent || '').trim();
      return txt.indexOf('ตัดสิน') !== -1;
    });

    decideBtns.forEach(function(decBtn) {
      let card = decBtn.parentElement;
      let courtLabel = '';
      while (card && card !== document.body) {
        const txt = card.textContent || '';
        const cHit = txt.match(/Court\s*\d+/i);
        if (cHit && card.offsetWidth > 200 && card.offsetWidth < 760) {
          courtLabel = cHit[0].replace(/\s+/g, ' ').trim();
          break;
        }
        card = card.parentElement;
      }
      if (card && courtLabel && !seenCards.has(card)) {
        seenCards.add(card);
        candidateCards.push({ card: card, decBtn: decBtn, courtLabel: courtLabel });
      }
    });

    document.querySelectorAll('.lcc-pro-card[data-lcc-match-id]').forEach(function(card) {
      if (seenCards.has(card)) return;
      seenCards.add(card);
      candidateCards.push({ card: card, decBtn: null, courtLabel: card.dataset.lccCourtLabel || '' });
    });

    candidateCards.forEach(function(item) {
      const card = item.card;
      const courtLabel = item.courtLabel;
      if (!courtLabel) return;

      const m = DB.matches.find(function(x) {
        return x.status !== 'Finished' && String(x.court || '').trim().toLowerCase() === courtLabel.toLowerCase();
      });
      if (!m) return;

      const sig = [
        m.matchId, m.status, m.queueOrder || '', m.category || '',
        m.round || '', m.groupCode || '', m.time || '',
        m.scoreSummary || '', m.liveJson || '',
        m.umpireName || m.assignedUmpireName || ''
      ].join('|');

      const isIntact = card.dataset.lccEnhanced === '1' && !!card.querySelector('.lcc-top');
      if (isIntact && card.dataset.lccSig === sig) return;

      let hintA = card.dataset.lccTitleA || '';
      let hintB = card.dataset.lccTitleB || '';
      if (!isIntact || card.dataset.lccMatchId !== m.matchId) {
        const domHints = extractDomTeamTitles_(card, m);
        hintA = domHints[0] || '';
        hintB = domHints[1] || '';
        card.dataset.lccTitleA = hintA;
        card.dataset.lccTitleB = hintB;
      }

      card.dataset.lccEnhanced = '1';
      card.dataset.lccSig = sig;
      card.dataset.lccMatchId = m.matchId;
      card.dataset.lccCourtLabel = courtLabel;
      card.classList.add('lcc-pro-card');
      card.classList.toggle('is-playing', m.status === 'Live');

      const allBtns = Array.from(card.querySelectorAll('button'));
      const extraBtns = allBtns.filter(function(b) { return b !== item.decBtn; });

      const sc = extractLiveSetScores_(m);
      const tA = resolveTeamDisplayForCard_(m.teamAId, m.teamA, m.category, hintA);
      const tB = resolveTeamDisplayForCard_(m.teamBId, m.teamB, m.category, hintB);
      const isPlaying = m.status === 'Live';
      const umpName = m.umpireName || m.assignedUmpireName || '';

      const courtNum = courtLabel.replace(/[^0-9]/g, '').padStart(2, '0');
      const titleTxt = 'COURT ' + (courtNum || courtLabel);
      const catCode = String(m.category || '').toUpperCase();
      const catColorIdx = getCategoryColorIdx_(catCode);
      const roundTxt = formatRoundLabel_(m);
      const timeTxt = m.time && m.time !== '-' ? ('เริ่มแข่งขัน ' + m.time) : 'พร้อมลงสนาม';

      const buildSetBoxes = function(side) {
        return sc.games.map(function(g, idx) {
          const cls = idx === sc.activeIdx ? 'is-active' : 'is-done';
          return '<span class="lcc-set-box ' + cls + '" title="เกมที่ ' + (idx + 1) + '">' + (side === 'A' ? g.a : g.b) + '</span>';
        }).join('');
      };

      const renderTeamRow = function(t, side) {
        const avHtml = '<span class="lcc-avs"><img src="' + escHtml_(t.av1) + '" alt="">' + (t.av2 ? '<img src="' + escHtml_(t.av2) + '" alt="">' : '') + '</span>';
        return '<div class="lcc-team-row">' +
          '<div class="lcc-team-left">' +
            avHtml +
            '<div class="lcc-team-info">' +
              '<div class="lcc-team-name">' + escHtml_(t.title) + '</div>' +
              (t.players ? '<div class="lcc-team-players">' + escHtml_(t.players) + '</div>' : '') +
            '</div>' +
          '</div>' +
          '<div class="lcc-sets">' + buildSetBoxes(side) + '</div>' +
        '</div>';
      };

      card.innerHTML =
        '<div class="lcc-top">' +
          '<div style="min-width:0;flex:1;">' +
            '<div class="lcc-court-title">' + escHtml_(titleTxt) + '</div>' +
            '<div class="lcc-badge-strip">' +
              '<span class="lcc-q-badge">คิว ' + escHtml_(m.queueOrder || '-') + '</span>' +
              (catCode ? '<span class="lcc-cat-badge lcc-cat-' + catColorIdx + '">' + escHtml_(catCode) + '</span>' : '') +
              '<span class="lcc-round-badge">' + escHtml_(roundTxt) + '</span>' +
            '</div>' +
          '</div>' +
          '<span class="lcc-status-pill' + (isPlaying ? '' : ' is-wait') + '">' + (isPlaying ? '• กำลังแข่งขัน' : '• รอเริ่มแข่ง') + '</span>' +
        '</div>' +
        '<div class="lcc-divider"></div>' +
        '<div class="lcc-teams">' +
          renderTeamRow(tA, 'A') +
          renderTeamRow(tB, 'B') +
        '</div>' +
        '<div class="lcc-divider"></div>' +
        '<div class="lcc-meta-row">' +
          '<span>เกมที่ ' + sc.gameNo + '</span>' +
          '<span>' + escHtml_(timeTxt) + '</span>' +
        '</div>' +
        '<div class="lcc-bottom-bar">' +
          '<div class="lcc-ump-bar" data-pick-ump="' + escHtml_(m.matchId) + '">' +
            '<span class="lcc-ump-left' + (umpName ? '' : ' is-missing') + '">' +
              (umpName ? ('👤 ' + escHtml_(umpName)) : '⚠️ ยังไม่ระบุกรรมการ') +
            '</span>' +
            '<span class="lcc-ump-edit">' + (umpName ? 'เปลี่ยน' : '+ เลือก') + '</span>' +
          '</div>' +
        '</div>';

      const umpBar = card.querySelector('.lcc-ump-bar');
      if (umpBar) {
        umpBar.addEventListener('click', function() {
          window.smOpenUmpirePickerModal(m.matchId, courtLabel);
        });
      }

      const bottomBar = card.querySelector('.lcc-bottom-bar');
      extraBtns.forEach(function(b) {
        b.className = 'lcc-icon-btn';
        bottomBar.appendChild(b);
      });
    });
  }

  function enhanceNextMatchBanner_() {
    installLiveCourtRedesignStyles_();
    if (typeof DB === 'undefined' || !Array.isArray(DB.matches)) return;

    const candidates = Array.from(document.querySelectorAll('div')).filter(function(el) {
      if (el.closest('#smUmpirePickerModal, #smBlockOrderModal, #smDaySettingsModal, #smRulesSettingsModal')) return false;
      if (el.offsetWidth < 360 || el.offsetHeight > 140) return false;
      const t = (el.textContent || '').toUpperCase();
      return t.indexOf('NEXT MATCH') !== -1 && t.indexOf('ลง COURT') !== -1;
    });
    const banners = candidates.filter(function(r) {
      return !candidates.some(function(o) { return o !== r && r.contains(o); });
    });

    banners.forEach(function(banner) {
      banner.classList.remove('rq-row-pro', 'is-ready', 'is-waiting');
      banner.classList.add('rq-next-banner');

      const txt = banner.textContent || '';
      const qHit = txt.match(/คิว\s*(\d+)/);
      const qNum = qHit ? Number(qHit[1]) : 0;
      const m = qNum ? DB.matches.find(function(x) { return Number(x.queueOrder) === qNum && x.status === 'Scheduled'; }) : null;
      if (!m) return;

      const sig = m.matchId + '|' + qNum;
      if (banner.dataset.nmSig === sig) return;
      banner.dataset.nmSig = sig;

      const vsEl = Array.from(banner.querySelectorAll('div, span')).find(function(el) {
        return !el.querySelector('button') && (el.textContent || '').toUpperCase().indexOf('VS') !== -1 && el.children.length <= 3;
      });
      if (vsEl && !vsEl.querySelector('button')) {
        const tA = resolveTeamDisplayForCard_(m.teamAId, m.teamA, m.category, '');
        const tB = resolveTeamDisplayForCard_(m.teamBId, m.teamB, m.category, '');
        const fmtPart = function(t) {
          if (t.hasRealTeamName && t.players) {
            return '<span class="rq-nm-team">' + escHtml_(t.title) + '</span> <span class="rq-nm-nick">(' + escHtml_(t.players) + ')</span>';
          }
          return '<span class="rq-nm-team">' + escHtml_(t.players || t.title) + '</span>';
        };
        vsEl.innerHTML = fmtPart(tA) + '<span class="rq-nm-vs">VS</span>' + fmtPart(tB);
      }
    });
  }

  function enhanceReadyQueueRows_() {
    installLiveCourtRedesignStyles_();
    if (typeof DB === 'undefined' || !Array.isArray(DB.matches)) return;

    const rows = Array.from(document.querySelectorAll('div')).filter(function(el) {
      if (el.closest('#smUmpirePickerModal, #smBlockOrderModal, #smDaySettingsModal, #smRulesSettingsModal, .rq-next-banner')) return false;
      if (el.offsetWidth < 340 || el.offsetHeight > 160) return false;
      const txt = el.textContent || '';
      if (txt.toUpperCase().indexOf('NEXT MATCH') !== -1) return false;
      return txt.indexOf('คิว ') !== -1 && txt.toUpperCase().indexOf('VS') !== -1 &&
        (txt.indexOf('ลง Court') !== -1 || txt.indexOf('รอนักกีฬา') !== -1);
    });

    const leafRows = rows.filter(function(r) {
      return !rows.some(function(other) { return other !== r && r.contains(other); });
    });

    leafRows.forEach(function(row) {
      const txt = row.textContent || '';
      const isWaiting = txt.indexOf('รอนักกีฬา') !== -1 || txt.indexOf('ติด Court') !== -1;
      const qHit = txt.match(/คิว\s*(\d+)/);
      const qNum = qHit ? Number(qHit[1]) : 0;
      const m = qNum ? DB.matches.find(function(x) { return Number(x.queueOrder) === qNum && x.status === 'Scheduled'; }) : null;

      const sig = qNum + '|' + (isWaiting ? 'W' : 'R') + '|' + (m ? m.matchId : '');
      const isRowIntact = row.dataset.rqEnhanced === '1' && !!row.querySelector('.rq-team-box');
      if (isRowIntact && row.dataset.rqSig === sig) return;
      row.dataset.rqEnhanced = '1';
      row.dataset.rqSig = sig;

      row.classList.add('rq-row-pro');
      row.classList.toggle('is-waiting', isWaiting);
      row.classList.toggle('is-ready', !isWaiting);

      // เน้นป้ายคิวและป้ายประเภทในแถวคิวให้เด่นเข้าชุดกับการ์ดสนามสด
      Array.from(row.querySelectorAll('span, div')).forEach(function(el) {
        if (el.children.length > 0 || el.closest('button')) return;
        const t = (el.textContent || '').trim();
        if (/^คิว\s*\d+$/.test(t)) {
          el.classList.add('rq-q-pill-boost');
        } else if (m && t.toUpperCase() === String(m.category || '').toUpperCase()) {
          const ci = getCategoryColorIdx_(m.category);
          el.classList.add('rq-cat-pill-boost', 'lcc-cat-' + ci);
        }
      });

      const courtBtns = Array.from(row.querySelectorAll('button')).filter(function(b) {
        return (b.textContent || '').indexOf('ลง Court') !== -1;
      });
      if (courtBtns.length >= 2 && courtBtns[0].parentElement) {
        courtBtns[0].parentElement.classList.add('rq-btn-group-compact');
      }

      const teamBoxes = Array.from(row.querySelectorAll('div')).filter(function(d) {
        const t = d.textContent || '';
        return d.querySelector('img') && (t.indexOf('ว่าง') !== -1 || t.indexOf('ติด Court') !== -1) && d.offsetWidth < 460;
      });
      const leafBoxes = teamBoxes.filter(function(b) {
        return !teamBoxes.some(function(o) { return o !== b && b.contains(o); });
      });

      leafBoxes.forEach(function(box, idx) {
        box.classList.add('rq-team-box');
        box.classList.remove(
          'rq-team-box-ready', 'rq-team-box-free',
          'rq-team-box-c1', 'rq-team-box-c2', 'rq-team-box-c3',
          'rq-team-box-c4', 'rq-team-box-c5', 'rq-team-box-c6'
        );

        const bTxt = box.textContent || '';
        const courtHit = bTxt.match(/ติด\s*Court\s*(\d+)/i);

        const badgeCandidates = Array.from(box.querySelectorAll('span, div')).filter(function(el) {
          const t = (el.textContent || '').trim();
          return t.length > 0 && t.length <= 24 && (t.indexOf('ว่าง') !== -1 || t.indexOf('ติด Court') !== -1);
        });
        const badgeEl = badgeCandidates.find(function(el) {
          return !badgeCandidates.some(function(o) { return o !== el && el.contains(o); });
        }) || null;

        if (badgeEl) {
          badgeEl.classList.remove(
            'rq-st-pill-hide', 'rq-st-pill-free',
            'rq-st-pill-c1', 'rq-st-pill-c2', 'rq-st-pill-c3',
            'rq-st-pill-c4', 'rq-st-pill-c5', 'rq-st-pill-c6'
          );
        }

        if (!isWaiting) {
          box.classList.add('rq-team-box-ready');
          if (badgeEl) badgeEl.classList.add('rq-st-pill-hide');
        } else if (courtHit) {
          const cKey = ((Math.max(1, Number(courtHit[1])) - 1) % 6) + 1;
          box.classList.add('rq-team-box-c' + cKey);
          if (badgeEl) badgeEl.classList.add('rq-st-pill-base', 'rq-st-pill-c' + cKey);
        } else {
          box.classList.add('rq-team-box-free');
          if (badgeEl) badgeEl.classList.add('rq-st-pill-base', 'rq-st-pill-free');
        }

        const textBlocks = Array.from(box.querySelectorAll('div, span')).filter(function(el) {
          if (el.children.length > 0) return false;
          const t = (el.textContent || '').trim();
          if (!t || t === '●' || t === '•' || t === 'ว่าง' || t.indexOf('ติด Court') !== -1) return false;
          if (badgeEl && (el === badgeEl || badgeEl.contains(el))) return false;
          return true;
        });

        textBlocks.forEach(function(el, ti) {
          el.classList.add(ti === 0 ? 'rq-team-title-fix' : 'rq-team-nick-fix');
          if (el.parentElement && el.parentElement !== box) {
            el.parentElement.classList.add('rq-text-wrap');
          }
        });

        if (m) {
          const teamInfo = idx === 0
            ? resolveTeamDisplayForCard_(m.teamAId, m.teamA, m.category, '')
            : resolveTeamDisplayForCard_(m.teamBId, m.teamB, m.category, '');
          if (textBlocks.length >= 2) {
            if (teamInfo.hasRealTeamName) textBlocks[0].textContent = teamInfo.title;
            if (teamInfo.players) textBlocks[1].textContent = teamInfo.players;
          } else if (textBlocks.length === 1 && teamInfo.players) {
            textBlocks[0].textContent = (teamInfo.hasRealTeamName ? (teamInfo.title + ' · ') : '') + teamInfo.players;
          }
        }
      });
    });
  }

  /* รันแบบ Synchronous ก่อนวาดเฟรม ลดอาการกระพริบสลับเก่า-ใหม่ */
  let lccObserver_ = null;
  let lccRunning_ = false;

  function runCourtUiSync_() {
    if (lccRunning_ || window.BADWEB_PUBLIC_MODE) return;
    lccRunning_ = true;
    if (lccObserver_) lccObserver_.disconnect();
    try {
      enhanceLiveCourtCards_();
      enhanceNextMatchBanner_();
      enhanceReadyQueueRows_();
    } catch (e) {
      console.warn('Court UI enhancement error:', e);
    } finally {
      lccRunning_ = false;
      const ccTarget = document.getElementById('courtControlPage');
      if (lccObserver_ && ccTarget) {
        lccObserver_.observe(ccTarget, { childList: true, subtree: true });
      }
    }
  }

  function hookCourtRenderers_() {
    ['renderAllViews', 'renderScheduleAndOverview'].forEach(function(fnName) {
      if (typeof window[fnName] === 'function' && !window[fnName]._lccHooked) {
        const orig = window[fnName];
        window[fnName] = function() {
          const res = orig.apply(this, arguments);
          runCourtUiSync_();
          return res;
        };
        window[fnName]._lccHooked = true;
      }
    });
  }

  function initLiveCourtEnhancements_() {
    hookCourtRenderers_();
    const ccTarget = document.getElementById('courtControlPage');
    if (!lccObserver_ && ccTarget) {
      lccObserver_ = new MutationObserver(function(mutations) {
        if (lccRunning_ || window.BADWEB_PUBLIC_MODE) return;
        const relevant = mutations.some(function(mut) {
          return mut.addedNodes && mut.addedNodes.length > 0;
        });
        if (!relevant) return;
        runCourtUiSync_();
      });
      lccObserver_.observe(ccTarget, { childList: true, subtree: true });
    }
    runCourtUiSync_();
    setTimeout(function() { hookCourtRenderers_(); runCourtUiSync_(); }, 250);
    setTimeout(runCourtUiSync_, 800);
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', initLiveCourtEnhancements_);
  } else {
    initLiveCourtEnhancements_();
  }
/* ---------- 13. เชื่อมหน้าต่างเลือกกรรมการ (กันซ้อน) เข้ากับหน้าตารางแข่งขัน ---------- */
  function installScheduleUmpireStyles_() {
    if (document.getElementById('smSchedUmpStyles')) return;
    const st = document.createElement('style');
    st.id = 'smSchedUmpStyles';
    st.textContent =
      '.sm-sched-ump-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;padding:6px 10px;border-radius:10px;background:#f8fafc;border:1.5px solid #cbd5e1;cursor:pointer;transition:border-color 0.15s,background 0.15s;}' +
      '.sm-sched-ump-bar:hover{border-color:#1e3a8a;background:#eff6ff;}' +
      '.sm-sched-ump-bar.is-missing{background:#fffbeb;border-color:#f59e0b;}' +
      '.sm-sched-ump-bar.is-missing:hover{background:#fef3c7;}' +
      '.sm-sched-ump-txt{font-size:0.78rem;font-weight:700;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;}' +
      '.sm-sched-ump-bar.is-missing .sm-sched-ump-txt{color:#92400e;}' +
      '.sm-sched-ump-act{font-size:0.74rem;font-weight:800;color:#1d4ed8;white-space:nowrap;flex-shrink:0;}' +
      '.sm-sched-ump-bar.is-readonly{cursor:default;}' +
      '.sm-sched-ump-bar.is-readonly:hover{border-color:#cbd5e1;background:#f8fafc;}';
    document.head.appendChild(st);
  }

  function decorateScheduleUmpirePickers_() {
    installScheduleUmpireStyles_();
    const schedPage = document.getElementById('schedulePage');
    if (!schedPage || typeof DB === 'undefined' || !Array.isArray(DB.matches)) return;
    const isPublic = typeof isPublicMode_ === 'function' ? isPublicMode_() : !!window.BADWEB_PUBLIC_MODE;

    schedPage.querySelectorAll('.match-card-tl').forEach(function(card) {
      const oc = card.getAttribute('onclick') || '';
      const mHit = oc.match(/openMatchPosterModal\('([^']+)'\)/);
      if (!mHit) return;
      const m = findMatchByCode_(mHit[1]);
      if (!m || m.status === 'Finished') return;

      const umpName = m.umpireName || m.assignedUmpireName || '';
      const courtLbl = (m.court && m.court !== '-') ? m.court : '';
      const sig = umpName + '|' + courtLbl + '|' + (isPublic ? 'P' : 'A');

      let bar = card.querySelector('.sm-sched-ump-bar');
      if (bar && bar.dataset.sig === sig) return;

      if (!bar) {
        bar = document.createElement('div');
        bar.className = 'sm-sched-ump-bar';
        card.appendChild(bar);
      }

      bar.dataset.sig = sig;
      bar.classList.toggle('is-missing', !umpName);
      bar.classList.toggle('is-readonly', isPublic);

      if (isPublic) {
        bar.innerHTML =
          '<span class="sm-sched-ump-txt">' +
            (umpName ? ('👤 กรรมการ: ' + escHtml_(umpName)) : '👤 รอกำหนดกรรมการ') +
          '</span>';
        bar.onclick = null;
      } else {
        bar.innerHTML =
          '<span class="sm-sched-ump-txt">' +
            (umpName ? ('👤 กรรมการ: ' + escHtml_(umpName)) : '⚠️ ยังไม่ระบุกรรมการ') +
          '</span>' +
          '<span class="sm-sched-ump-act">' + (umpName ? 'เปลี่ยน' : '+ เลือกกรรมการ') + '</span>';

        bar.onclick = function(e) {
          e.stopPropagation(); // กันไม่ให้คลิกแล้วไปเปิดหน้าโปสเตอร์แมตช์ซ้อน
          if (typeof window.smOpenUmpirePickerModal === 'function') {
            window.smOpenUmpirePickerModal(m.matchId, courtLbl);
          }
        };
      }
    });
  }

  window.addEventListener('DOMContentLoaded', function() {
    setTimeout(decorateScheduleUmpirePickers_, 350);

    const tlWrap = document.getElementById('scheduleTimelineContainer');
    if (tlWrap) {
      new MutationObserver(function() {
        setTimeout(decorateScheduleUmpirePickers_, 40);
      }).observe(tlWrap, { childList: true });
    }

    if (typeof window.renderScheduleAndOverview === 'function' && !window.renderScheduleAndOverview._umpHooked) {
      const origSchedRender = window.renderScheduleAndOverview;
      window.renderScheduleAndOverview = function() {
        const res = origSchedRender.apply(this, arguments);
        setTimeout(decorateScheduleUmpirePickers_, 40);
        return res;
      };
      window.renderScheduleAndOverview._umpHooked = true;
    }
  });
/* ---------- 14. ซ่อนเมนูมอบหมายกรรมการ + Dashboard Progress Bar + Live TV Scoreboard ---------- */
  function installDashboardAndHideMenuStyles_() {
    if (document.getElementById('smDashUpgradeStyles')) return;
    const st = document.createElement('style');
    st.id = 'smDashUpgradeStyles';
    st.textContent =
      /* ซ่อนเมนูและปุ่มลัด "มอบหมายกรรมการ" ทุกจุด */
      '#sidebarMenuContainer [onclick*="umpireAssignPage"],' +
      '#sidebarMenuContainer [data-page="umpireAssignPage"],' +
      'button[onclick*="umpireAssignPage"],' +
      '.sm-hide-umpire-menu{display:none !important;}' +
      /* แถบความคืบหน้าภาพรวมการแข่งขัน (วางเต็มแถวใน bento-grid) */
      '.sm-dash-prog-card{padding:16px 20px !important;}' +
      '.sm-dash-prog-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px;}' +
      '.sm-dash-prog-title{font-size:0.96rem;font-weight:800;color:#0f172a;display:flex;align-items:center;gap:6px;}' +
      '.sm-dash-prog-pct{font-size:1.1rem;font-weight:900;color:#059669;font-variant-numeric:tabular-nums;}' +
      '.sm-dash-prog-track{width:100%;height:14px;border-radius:999px;background:#e2e8f0;overflow:hidden;display:flex;box-shadow:inset 0 1px 3px rgba(15,23,42,0.12);}' +
      '.sm-dash-prog-seg-done{height:100%;background:linear-gradient(90deg,#059669 0%,#10b981 100%);transition:width 0.35s ease;}' +
      '.sm-dash-prog-seg-live{height:100%;background:linear-gradient(90deg,#f59e0b 0%,#facc15 100%);transition:width 0.35s ease;}' +
      '.sm-dash-prog-stats{display:flex;flex-wrap:wrap;gap:14px;margin-top:10px;font-size:0.8rem;font-weight:700;color:#334155;}' +
      '.sm-dash-prog-dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px;vertical-align:middle;}' +
      /* กล่องจอคะแนนสด (Live TV) ในหน้า Dashboard */
      '.sm-dash-live-card{padding:16px 18px !important;}' +
      '#smDashLiveTvMount{margin-top:8px;}';
    document.head.appendChild(st);
  }

  function hideUmpireAssignMenuItem_() {
    const nav = document.getElementById('sidebarMenuContainer');
    if (nav) {
      // คืนค่าเผื่อกล่องหมวดเคยถูกซ่อน
      nav.querySelectorAll('.sm-hide-umpire-menu').forEach(function(el) {
        el.classList.remove('sm-hide-umpire-menu');
        el.style.removeProperty('display');
      });

      // 1. จับตรง ๆ จาก onclick หรือ data-page ของหน้า umpireAssignPage
      nav.querySelectorAll('[onclick*="umpireAssignPage"], [data-page="umpireAssignPage"]').forEach(function(el) {
        el.classList.add('sm-hide-umpire-menu');
        el.style.setProperty('display', 'none', 'important');
      });

      // 2. เผื่อไม่มี attribute ข้างบน ให้จับเฉพาะรายการเดี่ยวที่ข้อความสั้น (ไม่จับกล่องหมวด)
      nav.querySelectorAll('a, button, .nav-item, .menu-item').forEach(function(el) {
        const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt.length <= 30 && txt.indexOf('มอบหมายกรรมการ') !== -1) {
          el.classList.add('sm-hide-umpire-menu');
          el.style.setProperty('display', 'none', 'important');
        }
      });
    }
    document.querySelectorAll('button[onclick*="umpireAssignPage"]').forEach(function(btn) {
      btn.classList.add('sm-hide-umpire-menu');
      btn.style.setProperty('display', 'none', 'important');
    });
  }

  function getOverviewRecentCard_() {
    const tbl = document.getElementById('overviewMatchesTable');
    if (!tbl) return null;
    return tbl.closest('.bento-card');
  }

  function renderDashboardProgressBar_(recentCard) {
    if (!recentCard || !recentCard.parentNode || typeof DB === 'undefined' || !Array.isArray(DB.matches)) return;
    const matches = DB.matches.filter(function(m) {
      return m.teamA !== 'BYE' && m.teamB !== 'BYE';
    });
    const total = matches.length;
    const done = matches.filter(function(m) { return m.status === 'Finished' || m.certified === 'Yes'; }).length;
    const live = matches.filter(function(m) { return m.status === 'Live'; }).length;
    const wait = Math.max(0, total - done - live);

    const pctDone = total > 0 ? Math.round((done / total) * 100) : 0;
    const pctLive = total > 0 ? Math.round((live / total) * 100) : 0;

    let box = document.getElementById('smDashProgressBox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'smDashProgressBox';
      box.className = 'bento-card bento-span-12 sm-dash-prog-card';
    }
    if (recentCard.previousElementSibling !== box) {
      recentCard.parentNode.insertBefore(box, recentCard);
    }

    const sig = total + '|' + done + '|' + live + '|' + wait;
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;

    box.innerHTML =
      '<div class="sm-dash-prog-head">' +
        '<div class="sm-dash-prog-title">📊 ความคืบหน้าการแข่งขันทั้งหมด</div>' +
        '<div class="sm-dash-prog-pct">' + pctDone + '% (' + done + '/' + total + ' คู่)</div>' +
      '</div>' +
      '<div class="sm-dash-prog-track">' +
        '<div class="sm-dash-prog-seg-done" style="width:' + pctDone + '%;"></div>' +
        '<div class="sm-dash-prog-seg-live" style="width:' + pctLive + '%;"></div>' +
      '</div>' +
      '<div class="sm-dash-prog-stats">' +
        '<span><i class="sm-dash-prog-dot" style="background:#10b981;"></i>แข่งจบแล้ว: <b>' + done + '</b> คู่</span>' +
        '<span><i class="sm-dash-prog-dot" style="background:#f59e0b;"></i>กำลังแข่งขัน: <b>' + live + '</b> คู่</span>' +
        '<span><i class="sm-dash-prog-dot" style="background:#94a3b8;"></i>รอแข่งขัน: <b>' + wait + '</b> คู่</span>' +
        '<span>ทั้งหมด: <b>' + total + '</b> คู่</span>' +
      '</div>';
  }

  function ensureDashboardLiveCard_(recentCard) {
    if (!recentCard || !recentCard.parentNode) return null;

    // ซ่อนการ์ดตาราง "แมตช์กำลังแข่งขันและผลการแข่งขันล่าสุด" เดิม
    recentCard.style.setProperty('display', 'none', 'important');

    let card = document.getElementById('smDashLiveScoreBox');
    if (!card) {
      card = document.createElement('div');
      card.id = 'smDashLiveScoreBox';
      card.className = 'bento-card bento-span-12 sm-dash-live-card';
      card.innerHTML =
        '<div class="bento-card-header">' +
          '<div class="bento-card-title"><span class="pulse-dot"></span>📺 จอคะแนนสด (Live Scoreboard TV)</div>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-primary btn-sm" onclick="navigateTo(\'liveScorePage\')">⛶ เปิดจอใหญ่ (Live TV)</button>' +
            '<button type="button" class="btn btn-outline btn-sm" onclick="navigateTo(\'schedulePage\')">📅 ดูตารางทั้งหมด</button>' +
          '</div>' +
        '</div>' +
        '<div id="smDashLiveTvMount"></div>';
    }
    if (recentCard.nextElementSibling !== card) {
      recentCard.parentNode.insertBefore(card, recentCard.nextSibling);
    }
    return card;
  }

  function syncLiveScoreboardContainerLocation_() {
    const liveContainer = document.getElementById('liveScoreboardContainer');
    const livePage = document.getElementById('liveScorePage');
    const ovPage = document.getElementById('overviewPage');
    const dashMount = document.getElementById('smDashLiveTvMount');
    if (!liveContainer || !livePage || !ovPage) return;

    const isLivePageActive = livePage.classList.contains('active');
    const isOverviewActive = ovPage.classList.contains('active');

    if (isLivePageActive) {
      if (liveContainer.parentNode !== livePage) {
        livePage.appendChild(liveContainer);
      }
      if (typeof window.renderLiveScoreboard === 'function') {
        try { window.renderLiveScoreboard(); } catch (e) {}
      }
    } else if (isOverviewActive && dashMount) {
      if (liveContainer.parentNode !== dashMount) {
        dashMount.appendChild(liveContainer);
      }
      if (typeof window.renderLiveScoreboard === 'function') {
        try { window.renderLiveScoreboard(); } catch (e) {}
      }
    }
  }

  function runDashboardUpgrades_() {
    installDashboardAndHideMenuStyles_();
    hideUmpireAssignMenuItem_();
    const recentCard = getOverviewRecentCard_();
    if (recentCard) {
      renderDashboardProgressBar_(recentCard);
      ensureDashboardLiveCard_(recentCard);
    }
    syncLiveScoreboardContainerLocation_();
  }

  window.addEventListener('DOMContentLoaded', function() {
    setTimeout(runDashboardUpgrades_, 200);
    setTimeout(runDashboardUpgrades_, 800);

    // ดักการสลับหน้าเพื่อย้าย #liveScoreboardContainer ระหว่าง Dashboard กับหน้า Live TV
    if (typeof window.navigateTo === 'function' && !window.navigateTo._sm14Hooked) {
      const origNav = window.navigateTo;
      window.navigateTo = function() {
        const res = origNav.apply(this, arguments);
        setTimeout(runDashboardUpgrades_, 30);
        return res;
      };
      window.navigateTo._sm14Hooked = true;
    }

    ['overviewPage', 'liveScorePage'].forEach(function(pid) {
      const el = document.getElementById(pid);
      if (el && !el._sm14ClassObs) {
        el._sm14ClassObs = true;
        new MutationObserver(function() {
          syncLiveScoreboardContainerLocation_();
        }).observe(el, { attributes: true, attributeFilter: ['class'] });
      }
    });

    const sideNav = document.getElementById('sidebarMenuContainer');
    if (sideNav && !sideNav._sm14Obs) {
      sideNav._sm14Obs = true;
      new MutationObserver(function() {
        hideUmpireAssignMenuItem_();
      }).observe(sideNav, { childList: true, subtree: true });
    }

    if (typeof window.renderAllViews === 'function' && !window.renderAllViews._dashHooked) {
      const origRenderAll = window.renderAllViews;
      window.renderAllViews = function() {
        const res = origRenderAll.apply(this, arguments);
        runDashboardUpgrades_();
        return res;
      };
      window.renderAllViews._dashHooked = true;
    }
  });
/* ---------- 15. Signature Settings Page Redesign + Hide Redundant Rules Box ---------- */
  function installSignatureSettingsStyles_() {
    if (document.getElementById('smSigSettingsStyles')) return;
    const st = document.createElement('style');
    st.id = 'smSigSettingsStyles';
    st.textContent =
      /* ซ่อนกล่องตั้งค่ากติกาขวาล่างที่ซ้ำซ้อน */
      '#settingsPage .sm-hide-dup-rules{display:none !important;}' +

      /* Signature Hero Header ของหน้าตั้งค่า */
      '#settingsPage .page-header{background:linear-gradient(135deg,#0b1324 0%,#172554 62%,#0f172a 100%);border:1.5px solid #1e293b;border-radius:18px;padding:18px 22px;margin-bottom:18px;color:#ffffff;position:relative;overflow:hidden;box-shadow:0 12px 28px rgba(2,6,23,0.16);display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;}' +
      '#settingsPage .page-header::before{content:"";position:absolute;inset:0;background:repeating-linear-gradient(90deg,transparent 0,transparent 56px,rgba(255,255,255,0.03) 56px,rgba(255,255,255,0.03) 57px),radial-gradient(circle at 88% 20%,rgba(250,204,21,0.16),transparent 42%),radial-gradient(circle at 12% 90%,rgba(16,185,129,0.16),transparent 40%);pointer-events:none;}' +
      '#settingsPage .page-header > div{position:relative;z-index:1;}' +
      '#settingsPage .page-title{color:#ffffff !important;font-size:1.22rem !important;font-weight:900 !important;letter-spacing:0.2px;}' +
      '#settingsPage .page-desc{color:#cbd5e1 !important;font-size:0.82rem !important;margin-top:4px !important;}' +
      '.sm-sig-pills{display:flex;gap:8px;flex-wrap:wrap;position:relative;z-index:1;}' +
      '.sm-sig-pill{background:rgba(15,23,42,0.72);border:1px solid rgba(250,204,21,0.38);color:#facc15;padding:6px 12px;border-radius:999px;font-size:0.78rem;font-weight:800;backdrop-filter:blur(6px);white-space:nowrap;}' +
      '.sm-sig-pill.is-emerald{border-color:rgba(16,185,129,0.45);color:#34d399;}' +

      /* โครงสร้าง 2 คอลัมน์สมดุล */
      '#settingsPage .bento-settings-grid{display:grid !important;grid-template-columns:minmax(320px,1fr) minmax(420px,1.35fr) !important;gap:18px !important;align-items:start !important;}' +
      '@media(max-width:1024px){#settingsPage .bento-settings-grid{grid-template-columns:1fr !important;}}' +

      /* การ์ดสไตล์ Signature */
      '#settingsPage .bento-card{background:#ffffff !important;border:1.5px solid #e2e8f0 !important;border-radius:18px !important;padding:20px !important;box-shadow:0 8px 24px rgba(15,23,42,0.05) !important;position:relative;overflow:hidden;}' +
      '#settingsPage .bento-card::before{content:"";position:absolute;top:0;left:0;right:0;height:4px;background:linear-gradient(90deg,#0b1324 0%,#10b981 55%,#facc15 100%);}' +
      '#settingsPage .bento-card-header{padding-bottom:12px;margin-bottom:14px !important;border-bottom:1px solid #f1f5f9;}' +
      '#settingsPage .bento-card-title{font-size:1.02rem !important;font-weight:900 !important;color:#0b1324 !important;}' +

      /* ช่องกรอกข้อมูล + ปุ่มบันทึก */
      '#settingsPage .field-label{font-size:0.78rem !important;font-weight:800 !important;color:#334155 !important;margin-bottom:5px !important;display:block;}' +
      '#settingsPage .modern-input,#settingsPage .modern-select{width:100% !important;max-width:none !important;border:1.5px solid #cbd5e1 !important;border-radius:11px !important;padding:9px 12px !important;font-size:0.86rem !important;font-weight:600 !important;color:#0f172a !important;background:#f8fafc !important;transition:border-color 0.15s,box-shadow 0.15s,background 0.15s;}' +
      '#settingsPage .modern-input:focus,#settingsPage .modern-select:focus{outline:none !important;border-color:#0b1324 !important;background:#ffffff !important;box-shadow:0 0 0 3px rgba(16,185,129,0.18) !important;}' +
      '#settingsPage button[onclick*="saveSettingsToSheet"]{background:linear-gradient(135deg,#059669 0%,#10b981 100%) !important;border:none !important;border-radius:12px !important;height:46px !important;font-size:0.92rem !important;font-weight:800 !important;box-shadow:0 6px 16px rgba(16,185,129,0.28) !important;}' +

      /* ฟอร์มเพิ่มรุ่นใหม่แบบมี Label ครบ 3x2 */
      '#settingsPage .cat-composer.sm-sig-composer{display:grid !important;grid-template-columns:repeat(3,minmax(0,1fr)) !important;gap:10px !important;background:#f8fafc;border:1.5px solid #e2e8f0;border-radius:14px;padding:14px;margin-bottom:16px;}' +
      '@media(max-width:680px){#settingsPage .cat-composer.sm-sig-composer{grid-template-columns:repeat(2,minmax(0,1fr)) !important;}}' +
      '.sm-set-field{display:flex;flex-direction:column;gap:4px;min-width:0;}' +
      '.sm-set-field label{font-size:0.72rem;font-weight:800;color:#475569;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
      '.sm-set-add-wrap{grid-column:1 / -1;display:flex;justify-content:flex-end;margin-top:4px;}' +
      '.sm-set-add-wrap button{background:linear-gradient(135deg,#0b1324 0%,#1e3a8a 100%) !important;color:#facc15 !important;border:none !important;border-radius:11px !important;padding:10px 22px !important;font-weight:900 !important;font-size:0.86rem !important;box-shadow:0 6px 14px rgba(15,23,42,0.2) !important;cursor:pointer;}' +

      /* การ์ดแสดงรุ่น (#settingsCatList) */
      '#settingsCatList{display:grid !important;grid-template-columns:repeat(auto-fill,minmax(250px,1fr)) !important;gap:12px !important;}' +
      '#settingsCatList > div{background:#ffffff !important;border:1.5px solid #e2e8f0 !important;border-left:5px solid #0b1324 !important;border-radius:14px !important;padding:14px !important;transition:transform 0.15s,box-shadow 0.15s,border-color 0.15s;}' +
      '#settingsCatList > div:hover{transform:translateY(-2px);box-shadow:0 8px 20px rgba(15,23,42,0.08);border-color:#cbd5e1 !important;}' +
      '#settingsCatList > div:nth-child(4n+1){border-left-color:#2563eb !important;}' +
      '#settingsCatList > div:nth-child(4n+2){border-left-color:#7c3aed !important;}' +
      '#settingsCatList > div:nth-child(4n+3){border-left-color:#059669 !important;}' +
      '#settingsCatList > div:nth-child(4n+4){border-left-color:#db2777 !important;}' +
      '#settingsCatList span{white-space:nowrap !important;}';
    document.head.appendChild(st);
  }

  function enhanceSettingsPageSignature_() {
    installSignatureSettingsStyles_();
    const page = document.getElementById('settingsPage');
    if (!page) return;

    // 1. ซ่อนกล่องตั้งค่ากติกาขวาล่างที่ซ้ำซ้อน
    const ruleSelect = document.getElementById('ruleCatCode');
    if (ruleSelect) {
      let box = ruleSelect.parentElement;
      while (box && box !== page) {
        if (box.style && box.style.borderTop) {
          box.classList.add('sm-hide-dup-rules');
          break;
        }
        box = box.parentElement;
      }
    }

    // 2. ปรับหัวข้อการ์ดขวาให้ตรงกับหน้าที่จริง
    const rightTitle = Array.from(page.querySelectorAll('.bento-card-title')).find(function(el) {
      return (el.textContent || '').indexOf('ประเภทการแข่งขัน') !== -1;
    });
    if (rightTitle && rightTitle.dataset.smRenamed !== '1') {
      rightTitle.textContent = '⚡ ประเภทการแข่งขันและโควต้าเข้ารอบ';
      rightTitle.dataset.smRenamed = '1';
    }

    // 3. เติมป้ายสรุปบน Signature Hero Header
    const header = page.querySelector('.page-header');
    if (header) {
      let pills = document.getElementById('smSettingsHeroPills');
      if (!pills) {
        pills = document.createElement('div');
        pills.id = 'smSettingsHeroPills';
        pills.className = 'sm-sig-pills';
        header.appendChild(pills);
      }
      const courtCount = (document.getElementById('setCourts') && document.getElementById('setCourts').value) ||
  (typeof DB !== 'undefined' && ((DB.settings && DB.settings.courtsCount) || (DB.courts && DB.courts.length))) || 6;
      const catCount = (typeof DB !== 'undefined' && Array.isArray(DB.categories)) ? DB.categories.length : 0;
      pills.innerHTML =
        '<span class="sm-sig-pill">🏟️ ' + escHtml_(courtCount) + ' สนาม</span>' +
        '<span class="sm-sig-pill is-emerald">⚡ ' + escHtml_(catCount) + ' ประเภท</span>';
    }

    // 4. จัดฟอร์มเพิ่มรุ่นใหม่ให้มี Label ครบทุกช่อง (ทำครั้งเดียว)
    const composer = page.querySelector('.cat-composer');
    if (composer && composer.dataset.smEnhanced !== '1') {
      composer.dataset.smEnhanced = '1';
      composer.classList.add('sm-sig-composer');

      const fieldDefs = [
        { id: 'newCatCode', label: 'รหัสรุ่น (เช่น N, P/C)' },
        { id: 'newCatName', label: 'ชื่อแสดงของรุ่น' },
        { id: 'newCatMode', label: 'รูปแบบผู้เล่น' },
        { id: 'newCatMaxTeams', label: 'รับสูงสุด (ทีม, 0=ไม่จำกัด)' },
        { id: 'newCatQualifyPerGroup', label: 'เข้ารอบอัตโนมัติ / กลุ่ม' },
        { id: 'newCatBestExtra', label: 'โควต้าอันดับถัดไปดีสุด (ทีม)' }
      ];

      fieldDefs.forEach(function(def) {
        const input = document.getElementById(def.id);
        if (!input || input.parentElement.classList.contains('sm-set-field')) return;
        const wrap = document.createElement('div');
        wrap.className = 'sm-set-field';
        const lbl = document.createElement('label');
        lbl.setAttribute('for', def.id);
        lbl.textContent = def.label;
        input.parentNode.insertBefore(wrap, input);
        wrap.appendChild(lbl);
        wrap.appendChild(input);
      });

      const addBtn = composer.querySelector('button[onclick*="addCategoryFromSettings"]');
      if (addBtn && !addBtn.parentElement.classList.contains('sm-set-add-wrap')) {
        const btnWrap = document.createElement('div');
        btnWrap.className = 'sm-set-add-wrap';
        addBtn.parentNode.insertBefore(btnWrap, addBtn);
        btnWrap.appendChild(addBtn);
      }
    }
  }

  window.addEventListener('DOMContentLoaded', function() {
    setTimeout(enhanceSettingsPageSignature_, 250);
    setTimeout(enhanceSettingsPageSignature_, 800);

    if (typeof window.renderAllViews === 'function' && !window.renderAllViews._sm15Hooked) {
      const orig = window.renderAllViews;
      window.renderAllViews = function() {
        const res = orig.apply(this, arguments);
        enhanceSettingsPageSignature_();
        return res;
      };
      window.renderAllViews._sm15Hooked = true;
    }
  });
/* ---------- 16. Signature Umpire Console v4 (Status Badges, Pending Strip, 3 Alerts + Pipeline) ---------- */
  const SM_ALERT_LS_KEY = 'bw_court_alerts_v1';
  const SM_ALERT_CH_NAME = 'bw_court_alerts_ch';
  let smAlertChannel_ = null;
  let smLastKnownAlertIds_ = new Set();

  try {
    if (typeof BroadcastChannel !== 'undefined') smAlertChannel_ = new BroadcastChannel(SM_ALERT_CH_NAME);
  } catch (e) {}

  function smLoadLocalAlerts_() {
    try {
      const raw = localStorage.getItem(SM_ALERT_LS_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function smNotifyAlertListeners_(list) {
    try {
      if (typeof window.smRefreshUmpireAlertUi_ === 'function') window.smRefreshUmpireAlertUi_();
    } catch (e) {}
    try {
      if (typeof window.smRenderCourtControlAlerts_ === 'function') window.smRenderCourtControlAlerts_(list);
    } catch (e) {}
  }

  function smSaveLocalAlerts_(list, broadcast) {
    try { localStorage.setItem(SM_ALERT_LS_KEY, JSON.stringify(list || [])); } catch (e) {}
    if (broadcast !== false) {
      try { if (smAlertChannel_) smAlertChannel_.postMessage({ type: 'ALERTS_UPDATED', alerts: list || [] }); } catch (e) {}
    }
    smNotifyAlertListeners_(list || []);
  }

  async function smSyncAlertsToSupabase_(list) {
    try {
      if (typeof getSb_ !== 'function') return;
      const sb = getSb_();
      const tid = (typeof ensureActiveTournamentId_ === 'function') ? await ensureActiveTournamentId_() : '';
      if (!sb || !tid) return;
      await sb.from('app_settings').upsert({
        tournament_id: tid,
        key: 'court_alerts',
        value: list || [],
        updated_at: new Date().toISOString()
      }, { onConflict: 'tournament_id,key' });
    } catch (e) {}
  }

  async function smPullAlertsFromSupabase_() {
    try {
      if (typeof getSb_ !== 'function') return;
      const sb = getSb_();
      const tid = (typeof ensureActiveTournamentId_ === 'function') ? await ensureActiveTournamentId_() : '';
      if (!sb || !tid) return;
      const res = await sb.from('app_settings').select('value').eq('tournament_id', tid).eq('key', 'court_alerts').maybeSingle();
      if (!res || res.error || !res.data || !res.data.value) return;
      const remote = Array.isArray(res.data.value) ? res.data.value : JSON.parse(res.data.value);
      if (!Array.isArray(remote)) return;
      const curRaw = localStorage.getItem(SM_ALERT_LS_KEY) || '[]';
      const nextRaw = JSON.stringify(remote);
      if (curRaw !== nextRaw) smSaveLocalAlerts_(remote, false);
    } catch (e) {}
  }

  if (smAlertChannel_) {
    smAlertChannel_.onmessage = function(ev) {
      if (ev && ev.data && ev.data.type === 'ALERTS_UPDATED' && Array.isArray(ev.data.alerts)) {
        try { localStorage.setItem(SM_ALERT_LS_KEY, JSON.stringify(ev.data.alerts)); } catch (e) {}
        smNotifyAlertListeners_(ev.data.alerts);
      }
    };
  }
  window.addEventListener('storage', function(ev) {
    if (ev && ev.key === SM_ALERT_LS_KEY) smNotifyAlertListeners_(smLoadLocalAlerts_());
  });

  window.smGetCourtAlerts_ = function() {
    return smLoadLocalAlerts_().filter(function(a) { return !a.resolved; });
  };

  window.smResolveCourtAlert_ = function(alertId) {
    const list = smLoadLocalAlerts_().map(function(a) {
      if (String(a.id) === String(alertId)) {
        return Object.assign({}, a, { resolved: true, resolvedAt: new Date().toISOString() });
      }
      return a;
    });
    smSaveLocalAlerts_(list, true);
    smSyncAlertsToSupabase_(list);
    return list;
  };

  window.smSendCourtAlert_ = function(payload) {
    try { if (navigator.vibrate) navigator.vibrate(40); } catch (e) {}
    const list = smLoadLocalAlerts_();
    const nowIso = new Date().toISOString();
    const nowTime = new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false });
    const matchId = String(payload.matchId || '');
    const type = String(payload.type || '');
    const targetTeam = String(payload.targetTeam || '');

    const existing = list.find(function(a) {
      return !a.resolved &&
        String(a.matchId) === matchId &&
        String(a.type) === type &&
        String(a.targetTeam || '') === targetTeam;
    });

    let activeItem = null;
    if (existing) {
      existing.count = (Number(existing.count) || 1) + 1;
      existing.updatedAt = nowIso;
      existing.timeText = nowTime;
      existing.label = payload.label || existing.label;
      activeItem = existing;
    } else {
      activeItem = {
        id: 'AL-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        matchId: matchId,
        court: String(payload.court || '-'),
        category: String(payload.category || ''),
        type: type,
        targetTeam: targetTeam,
        label: String(payload.label || ''),
        count: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        timeText: nowTime,
        resolved: false
      };
      list.unshift(activeItem);
    }

    smSaveLocalAlerts_(list, true);
    smSyncAlertsToSupabase_(list);
    return activeItem;
  };

  function smFlashCommButton_(type) {
    const btn = document.querySelector('#umpirePage .sm-comm-btn[data-comm-type="' + type + '"]');
    if (!btn) return;
    btn.classList.add('is-just-sent');
    const txtEl = btn.querySelector('.sm-comm-txt');
    const orig = txtEl ? txtEl.getAttribute('data-orig') : '';
    if (txtEl) txtEl.textContent = '✓ ส่งแจ้งแล้ว!';
    clearTimeout(btn._smFlashTm);
    btn._smFlashTm = setTimeout(function() {
      btn.classList.remove('is-just-sent');
      if (txtEl && orig) txtEl.textContent = orig;
    }, 1800);
  }

  function smShuttleSvgHtml_() {
    return '<svg class="sm-shuttle-svg" viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<path d="M18 28.5C15.2 28.5 13 26.5 13 24.1V22.4H23V24.1C23 26.5 20.8 28.5 18 28.5Z" fill="#F8FAFC" stroke="#0F172A" stroke-width="1.5"/>' +
      '<path d="M13 22.4H23L22.2 20.2H13.8L13 22.4Z" fill="#FACC15" stroke="#0F172A" stroke-width="1.2"/>' +
      '<path d="M13.8 20.2L8.2 7.6C7.8 6.7 8.5 5.8 9.4 6L13.5 7.2L15.8 20.2H13.8Z" fill="#E2E8F0" stroke="#0F172A" stroke-width="1.2" stroke-linejoin="round"/>' +
      '<path d="M22.2 20.2L27.8 7.6C28.2 6.7 27.5 5.8 26.6 6L22.5 7.2L20.2 20.2H22.2Z" fill="#E2E8F0" stroke="#0F172A" stroke-width="1.2" stroke-linejoin="round"/>' +
      '<path d="M15.8 20.2L13.8 6.5C13.7 5.7 14.4 5 15.2 5.2L18 6.1L20.8 5.2C21.6 5 22.3 5.7 22.2 6.5L20.2 20.2H15.8Z" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.2" stroke-linejoin="round"/>' +
      '<line x1="18" y1="6.1" x2="18" y2="20.2" stroke="#94A3B8" stroke-width="1.1"/>' +
      '<path d="M11.6 14.6H24.4" stroke="#CBD5E1" stroke-width="1.2" stroke-dasharray="2 1.5"/>' +
    '</svg>';
  }

  function installSignatureUmpireStyles_() {
    const old = document.getElementById('smSigUmpireStyles');
    if (old) old.remove();
    const st = document.createElement('style');
    st.id = 'smSigUmpireStyles';
    st.textContent =
      /* Focus Mode ซ่อนแถบหัวเว็บด้านบนเฉพาะตอนอยู่ในโหมดตัดสิน */
      'body.sm-ump-board-focus .topbar, body.sm-ump-board-focus .app-topbar, body.sm-ump-board-focus header.topbar{display:none !important;}' +
      'body.sm-ump-board-focus #umpirePage > .page-header, body.sm-ump-board-focus #umpirePage > .card:first-of-type{display:none !important;}' +
      'body.sm-ump-board-focus #umpirePage{padding-top:6px !important;}' +

      /* แถบปุ่มกลับหน้ารายการแมตช์ */
      '#umpirePage .ul-board-backbar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;padding:6px 12px;background:#0b1324;border:1px solid #1e293b;border-radius:12px;box-shadow:0 4px 12px rgba(2,6,23,0.22);}' +
      '.sm-ump-back-btn{display:inline-flex;align-items:center;gap:6px;padding:6px 13px;border-radius:9px;background:linear-gradient(135deg,#1e3a8a 0%,#0f172a 100%);color:#facc15 !important;border:1px solid rgba(250,204,21,0.45);font-size:0.8rem;font-weight:800;cursor:pointer;transition:transform 0.12s,filter 0.12s;}' +
      '.sm-ump-back-btn:hover{filter:brightness(1.12);transform:translateY(-1px);}' +
      '.sm-ump-fs-mini{padding:6px 11px;border-radius:9px;background:rgba(30,41,59,0.9);color:#e2e8f0;border:1px solid #334155;font-size:0.76rem;font-weight:700;cursor:pointer;}' +

      /* กรอบหลัก Signature Arena */
      '#umpirePage .bwf-arena-wrapper{padding:10px 16px 16px !important;border-radius:18px !important;background:radial-gradient(circle at 50% 0%,#13203d 0%,#070d19 68%) !important;border:1.5px solid #1e293b !important;box-shadow:0 16px 40px rgba(2,6,23,0.4) !important;}' +
      '.sm-ump-inner{max-width:740px;margin:0 auto;display:flex;flex-direction:column;gap:8px;}' +

      /* สกอร์บอร์ดกระชับ */
      '#umpirePage .ump-hero-scorebar{display:grid !important;grid-template-columns:1fr auto 1fr !important;align-items:center !important;gap:12px !important;padding:2px 0 4px !important;margin:0 !important;}' +
      '#umpirePage .ump-hero-side{display:flex !important;flex-direction:column !important;align-items:center !important;gap:2px !important;}' +
      '#umpirePage .ump-hero-num{font-size:3.2rem !important;line-height:0.95 !important;text-shadow:0 4px 14px rgba(0,0,0,0.45);}' +
      '#umpirePage .ump-hero-num.team-a{color:#38bdf8 !important;}' +
      '#umpirePage .ump-hero-num.team-b{color:#facc15 !important;}' +
      '#umpirePage .ump-hero-meta{display:flex !important;align-items:center !important;gap:6px !important;margin-top:2px !important;}' +
      '#umpirePage .ump-team-tag{padding:2px 10px !important;font-size:0.76rem !important;font-weight:800 !important;max-width:170px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
      '#umpirePage .ump-hero-mid{display:flex;flex-direction:column;align-items:center;gap:4px;}' +
      '.sm-mid-pills{display:flex;align-items:center;justify-content:center;gap:5px;flex-wrap:wrap;}' +
      '.sm-mid-pill{background:rgba(15,23,42,0.82);border:1px solid rgba(148,163,184,0.24);padding:2px 8px;border-radius:999px;font-size:0.68rem;font-weight:800;color:#cbd5e1;}' +

      /* แถบปุ่มควบคุมด่วนด้านบน */
      '.sm-ump-quickbar{display:flex;align-items:center;justify-content:center;gap:7px;flex-wrap:wrap;padding:6px 8px;border-radius:12px;background:rgba(15,23,42,0.72);border:1px solid rgba(148,163,184,0.18);}' +
      '.sm-qbtn{display:inline-flex;align-items:center;gap:5px;padding:6px 12px;border-radius:9px;background:#111c33;color:#e2e8f0;border:1px solid #334155;font-size:0.78rem;font-weight:800;cursor:pointer;transition:all 0.14s ease;}' +
      '.sm-qbtn:hover:not(:disabled){background:#1e293b;border-color:#64748b;transform:translateY(-1px);}' +
      '.sm-qbtn:disabled{opacity:0.4;cursor:not-allowed;}' +
      '.sm-qbtn.is-undo{color:#f8fafc;border-color:rgba(148,163,184,0.35);}' +
      '.sm-qbtn.is-serve{color:#34d399;border-color:rgba(16,185,129,0.4);background:rgba(6,78,59,0.35);}' +
      '.sm-qbtn.is-rest{color:#facc15;border-color:rgba(250,204,21,0.42);background:rgba(113,63,18,0.28);}' +

      /* สนามแบดมินตันสัดส่วนสมจริง (2.15 : 1) */
      '#umpirePage .bwf-court-large{position:relative !important;width:100% !important;max-width:740px !important;aspect-ratio:2.15 / 1 !important;height:auto !important;min-height:270px !important;max-height:335px !important;margin:0 auto !important;border-radius:15px !important;overflow:hidden !important;border:2px solid rgba(255,255,255,0.15) !important;box-shadow:0 12px 30px rgba(0,0,0,0.48) !important;}' +

      /* รูปนักกีฬา + ป้ายชื่อ */
      '#umpirePage .court-quadrant{gap:2px !important;}' +
      '#umpirePage .court-avatar-wrap{position:relative;display:inline-flex;align-items:center;justify-content:center;}' +
      '#umpirePage .court-avatar{width:76px !important;height:76px !important;border-radius:50% !important;object-fit:cover !important;border:3px solid rgba(15,23,42,0.92) !important;box-shadow:0 5px 14px rgba(0,0,0,0.5) !important;transition:transform 0.2s,box-shadow 0.2s !important;}' +
      '#umpirePage .court-avatar.is-server{border:3.5px solid #facc15 !important;box-shadow:0 0 0 4px rgba(250,204,21,0.32),0 0 22px rgba(250,204,21,0.9) !important;transform:scale(1.06) !important;animation:smSrvPulse 1.5s infinite ease-in-out !important;}' +
      '#umpirePage .court-avatar.is-receiver{border:3.5px solid #ffffff !important;box-shadow:0 0 14px rgba(255,255,255,0.55) !important;}' +
      '@keyframes smSrvPulse{0%,100%{box-shadow:0 0 0 4px rgba(250,204,21,0.32),0 0 18px rgba(250,204,21,0.75);}50%{box-shadow:0 0 0 8px rgba(250,204,21,0.16),0 0 28px rgba(250,204,21,1);}}' +
      '.sm-srv-tag{position:absolute;top:-4px;right:-16px;background:linear-gradient(135deg,#facc15 0%,#f59e0b 100%);color:#0b1324;font-size:0.64rem;font-weight:900;padding:1.5px 6px;border-radius:999px;white-space:nowrap;box-shadow:0 3px 8px rgba(0,0,0,0.45);border:1.5px solid #0b1324;z-index:5;}' +
      '.sm-sig-nameplate{margin-top:2px;padding:2px 10px 2px 8px;border-radius:7px;background:rgba(11,19,36,0.93);color:#f8fafc;font-size:0.78rem;font-weight:800;letter-spacing:0.2px;border:1px solid rgba(148,163,184,0.35);border-left-width:4px;box-shadow:0 3px 8px rgba(0,0,0,0.42);backdrop-filter:blur(4px);white-space:nowrap;max-width:130px;overflow:hidden;text-overflow:ellipsis;}' +
      '.sm-sig-nameplate.team-a{border-left-color:#38bdf8;}' +
      '.sm-sig-nameplate.team-b{border-left-color:#facc15;}' +
      '.sm-sig-nameplate.is-server{border-color:#facc15;box-shadow:0 0 12px rgba(250,204,21,0.5),0 3px 8px rgba(0,0,0,0.45);color:#fef08a;}' +

      /* ปุ่มกดแต้มหลัก */
      '#umpirePage .ump-primary-score-row{display:grid !important;grid-template-columns:1fr 1fr !important;gap:10px !important;margin:0 !important;}' +
      '#umpirePage .btn-ump-score{min-height:66px !important;padding:8px 14px !important;border-radius:14px !important;border:none !important;transition:transform 0.1s,filter 0.12s !important;}' +
      '#umpirePage .btn-ump-score.team-a{background:linear-gradient(180deg,#0ea5e9 0%,#0284c7 100%) !important;border-bottom:4px solid #0369a1 !important;color:#ffffff !important;box-shadow:0 6px 18px rgba(14,165,233,0.28) !important;}' +
      '#umpirePage .btn-ump-score.team-b{background:linear-gradient(180deg,#f59e0b 0%,#d97706 100%) !important;border-bottom:4px solid #92400e !important;color:#0b1324 !important;box-shadow:0 6px 18px rgba(245,158,11,0.28) !important;}' +
      '#umpirePage .btn-ump-score:active:not(:disabled){transform:translateY(2px) !important;border-bottom-width:2px !important;}' +
      '#umpirePage .btn-ump-score-main{font-size:1.12rem !important;font-weight:900 !important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;}' +
      '#umpirePage .btn-ump-score-sub{font-size:0.8rem !important;font-weight:700 !important;opacity:0.92;margin-top:1px !important;}' +

      /* ปุ่มสลับคู่ */
      '#umpirePage .ump-side-swap-row{display:grid !important;grid-template-columns:1fr 1fr !important;gap:10px !important;margin:0 !important;}' +
      '#umpirePage .btn-ump-side-swap{min-height:36px !important;border-radius:10px !important;background:rgba(15,23,42,0.75) !important;font-size:0.78rem !important;font-weight:800 !important;cursor:pointer;}' +
      '#umpirePage .btn-ump-side-swap.team-a{border:1px solid rgba(56,189,248,0.45) !important;color:#7dd3fc !important;}' +
      '#umpirePage .btn-ump-side-swap.team-b{border:1px solid rgba(250,204,21,0.45) !important;color:#fde047 !important;}' +

      /* 3 ปุ่มสื่อสารหน้างาน + ป้ายสถานะมุมขวาบน + เอฟเฟกต์กดติด */
      '.sm-ump-comm-row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:4px;padding-top:10px;border-top:1px dashed rgba(148,163,184,0.2);}' +
      '.sm-comm-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:8px 12px;border-radius:12px;font-size:0.84rem;font-weight:800;cursor:pointer;transition:transform 0.12s,filter 0.14s,box-shadow 0.2s,background 0.2s;border:1.5px solid transparent;}' +
      '.sm-comm-btn:hover:not(:disabled){transform:translateY(-1px);filter:brightness(1.08);}' +
      '.sm-comm-btn:active:not(:disabled){transform:scale(0.98);}' +
      '.sm-comm-btn.is-recall{background:linear-gradient(135deg,rgba(245,158,11,0.18) 0%,rgba(180,83,9,0.28) 100%);border-color:rgba(251,191,36,0.55);color:#fde68a;}' +
      '.sm-comm-btn.is-shuttle{background:linear-gradient(135deg,rgba(14,165,233,0.18) 0%,rgba(3,105,161,0.28) 100%);border-color:rgba(56,189,248,0.55);color:#e0f2fe;}' +
      '.sm-comm-btn.is-medic{background:linear-gradient(135deg,rgba(239,68,68,0.2) 0%,rgba(153,27,27,0.3) 100%);border-color:rgba(248,113,113,0.6);color:#fecaca;}' +
      '.sm-comm-btn.has-pending{box-shadow:0 0 0 2px rgba(250,204,21,0.45),0 0 18px rgba(250,204,21,0.25);}' +
      '.sm-comm-btn.is-just-sent{background:linear-gradient(135deg,#059669 0%,#047857 100%) !important;border-color:#34d399 !important;color:#ffffff !important;box-shadow:0 0 20px rgba(16,185,129,0.55) !important;}' +
      '.sm-comm-badge{position:absolute;top:-8px;right:-6px;background:#facc15;color:#0b1324;font-size:0.66rem;font-weight:900;padding:2px 7px;border-radius:999px;border:2px solid #070d19;box-shadow:0 3px 8px rgba(0,0,0,0.45);line-height:1.1;}' +
      '.sm-comm-btn.is-medic .sm-comm-badge{background:#ef4444;color:#ffffff;}' +
      '.sm-shuttle-svg{width:22px;height:22px;flex-shrink:0;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.35));}' +

      /* แถบสถานะรอโต๊ะรับเรื่องใต้ 3 ปุ่ม */
      '.sm-ump-pending-strip{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:7px 10px;border-radius:10px;background:rgba(250,204,21,0.1);border:1px solid rgba(250,204,21,0.35);font-size:0.75rem;color:#fef08a;}' +
      '.sm-ump-pending-pill{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;background:rgba(15,23,42,0.85);border:1px solid rgba(250,204,21,0.45);font-weight:800;color:#fde68a;}' +
      '.sm-ump-pending-pill.is-medic{border-color:rgba(248,113,113,0.65);color:#fecaca;}' +

      /* แถบล่างสุด */
      '.sm-ump-footer{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:4px;padding-top:10px;border-top:1px dashed rgba(148,163,184,0.2);}' +
      '#umpirePage .btn-ump-end{background:linear-gradient(135deg,#dc2626 0%,#991b1b 100%) !important;border:1px solid #ef4444 !important;border-radius:12px !important;padding:9px 20px !important;font-size:0.88rem !important;font-weight:900 !important;box-shadow:0 6px 16px rgba(220,38,38,0.32) !important;}' +

      /* Overlay ทับสนาม & Modal เลือกทีม */
      '.ump-court-overlay{position:absolute;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(7,13,25,0.82);backdrop-filter:blur(5px);animation:smOvFade 0.18s ease;}' +
      '@keyframes smOvFade{from{opacity:0;transform:scale(0.97);}to{opacity:1;transform:scale(1);}}' +
      '.ump-ov-card{background:linear-gradient(135deg,#0f172a 0%,#1e293b 100%);border:2px solid #facc15;border-radius:18px;padding:16px 22px;max-width:440px;width:100%;text-align:center;color:#ffffff;box-shadow:0 20px 44px rgba(0,0,0,0.6);}' +
      '.ump-ov-card.is-green{border-color:#10b981;}' +
      '.ump-ov-icon{font-size:1.9rem;line-height:1;margin-bottom:5px;}' +
      '.ump-ov-title{font-size:1.02rem;font-weight:900;color:#facc15;line-height:1.3;}' +
      '.ump-ov-card.is-green .ump-ov-title{color:#34d399;}' +
      '.ump-ov-sub{font-size:0.79rem;color:#cbd5e1;margin-top:4px;}' +
      '.ump-ov-timer{font-size:2.3rem;font-weight:900;color:#ffffff;margin:8px 0 6px;font-variant-numeric:tabular-nums;letter-spacing:1px;}' +
      '.ump-ov-acts{display:flex;align-items:center;justify-content:center;gap:8px;margin-top:10px;flex-wrap:wrap;}' +
      '.ump-ov-btn{padding:8px 16px;border-radius:10px;border:none;font-size:0.82rem;font-weight:800;cursor:pointer;}' +
      '.ump-ov-btn.is-primary{background:#facc15;color:#0b1324;}' +
      '.ump-ov-btn.is-emerald{background:#10b981;color:#ffffff;}' +
      '.ump-ov-btn.is-ghost{background:rgba(255,255,255,0.14);color:#ffffff;border:1px solid rgba(255,255,255,0.25);}' +
      '.sm-recall-backdrop{position:fixed;inset:0;z-index:9999;background:rgba(2,6,23,0.72);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;}' +
      '.sm-recall-box{background:linear-gradient(145deg,#0f172a 0%,#1e293b 100%);border:1.5px solid rgba(250,204,21,0.5);border-radius:18px;padding:18px 20px;width:100%;max-width:400px;color:#f8fafc;box-shadow:0 20px 44px rgba(0,0,0,0.55);}' +
      '.sm-recall-title{font-size:1rem;font-weight:900;color:#facc15;margin-bottom:4px;}' +
      '.sm-recall-sub{font-size:0.8rem;color:#94a3b8;margin-bottom:14px;}' +
      '.sm-recall-list{display:flex;flex-direction:column;gap:8px;}' +
      '.sm-recall-opt{width:100%;text-align:left;padding:11px 14px;border-radius:12px;background:rgba(15,23,42,0.85);border:1.5px solid #334155;color:#f8fafc;font-size:0.88rem;font-weight:800;cursor:pointer;display:flex;align-items:center;justify-content:space-between;transition:border-color 0.14s,background 0.14s;}' +
      '.sm-recall-opt:hover{border-color:#facc15;background:rgba(30,41,59,0.95);}' +
      '.sm-recall-cancel{margin-top:12px;width:100%;padding:8px;border-radius:10px;background:transparent;border:1px solid #475569;color:#cbd5e1;font-size:0.82rem;font-weight:700;cursor:pointer;}';
    document.head.appendChild(st);
  }

  function getRealTeamName_(teamId, rawTeamName, catCode, det) {
    let club = '';
    if (typeof findPlayerRecord_ === 'function') {
      const p = findPlayerRecord_(teamId, rawTeamName, catCode);
      if (p && p.club) club = String(p.club).trim();
    }
    if (!club && det && det.club && String(det.club).trim() !== 'อิสระ') club = String(det.club).trim();
    if (!club || club === 'อิสระ') return '-';
    return club;
  }

  function getUmpireNicks_(teamId, rawTeamName, catCode, det) {
    const p = (typeof findPlayerRecord_ === 'function') ? findPlayerRecord_(teamId, rawTeamName, catCode) : null;
    const shortWord = function(s) {
      const clean = String(s || '').replace(/^(นาย|นางสาว|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.)\s*/i, '').trim();
      return clean ? clean.split(/\s+/)[0] : '';
    };
    const p1 = (p && typeof getPlayerNickname_ === 'function' && getPlayerNickname_(p, 1)) || shortWord(det && det.p1) || shortWord(rawTeamName) || '-';
    const p2 = (p && p.name2)
      ? ((typeof getPlayerNickname_ === 'function' && getPlayerNickname_(p, 2)) || shortWord(det && det.p2))
      : (det && det.p2 ? shortWord(det.p2) : '');
    return { p1: p1, p2: p2, label: p2 ? (p1 + ' / ' + p2) : p1 };
  }

  window.smRefreshUmpireAlertUi_ = function() {
    const row = document.querySelector('#umpirePage .sm-ump-comm-row');
    if (!row) return;
    const matchId = row.getAttribute('data-match-id') || '';
    const pending = window.smGetCourtAlerts_().filter(function(a) { return String(a.matchId) === String(matchId); });

    ['RECALL', 'SHUTTLE', 'MEDIC'].forEach(function(tp) {
      const btn = row.querySelector('.sm-comm-btn[data-comm-type="' + tp + '"]');
      if (!btn) return;
      const items = pending.filter(function(a) { return a.type === tp; });
      const totalCnt = items.reduce(function(acc, it) { return acc + (Number(it.count) || 1); }, 0);
      const oldBadge = btn.querySelector('.sm-comm-badge');
      if (oldBadge) oldBadge.remove();
      if (totalCnt > 0) {
        btn.classList.add('has-pending');
        const b = document.createElement('span');
        b.className = 'sm-comm-badge';
        b.textContent = totalCnt > 1 ? ('×' + totalCnt) : 'รอโต๊ะ';
        btn.appendChild(b);
      } else {
        btn.classList.remove('has-pending');
      }
    });

    const strip = document.getElementById('smUmpPendingStrip');
    if (!strip) return;
    if (!pending.length) {
      strip.style.display = 'none';
      strip.innerHTML = '';
      return;
    }
    strip.style.display = 'flex';
    strip.innerHTML = '<span style="font-weight:800;">⏳ รอโต๊ะรับเรื่อง:</span>' + pending.map(function(a) {
      const cnt = (Number(a.count) || 1) > 1 ? (' ×' + a.count) : '';
      return '<span class="sm-ump-pending-pill' + (a.type === 'MEDIC' ? ' is-medic' : '') + '">' +
        esc(a.label) + cnt + ' <span style="opacity:0.7;font-weight:600;">(' + esc(a.timeText || '') + ')</span></span>';
    }).join('');
  };

  window.smOpenRecallModal_ = function(matchId, court, category, teamALabel, teamBLabel) {
    const old = document.getElementById('smRecallModal');
    if (old) old.remove();
    const wrap = document.createElement('div');
    wrap.id = 'smRecallModal';
    wrap.className = 'sm-recall-backdrop';
    wrap.onclick = function(ev) { if (ev.target === wrap) wrap.remove(); };

    const sendPick = function(targetTeam) {
      const item = window.smSendCourtAlert_({
        matchId: matchId,
        court: court,
        category: category,
        type: 'RECALL',
        targetTeam: targetTeam,
        label: '📣 ประกาศซ้ำ: ' + targetTeam
      });
      wrap.remove();
      smFlashCommButton_('RECALL');
      const cntTxt = item && item.count > 1 ? (' (×' + item.count + ')') : '';
      if (typeof showToast === 'function') showToast('ส่งแจ้งเตือนประกาศซ้ำ "' + targetTeam + '" แล้ว' + cntTxt, 'warning');
    };

    wrap.innerHTML =
      '<div class="sm-recall-box">' +
        '<div class="sm-recall-title">📣 ประกาศซ้ำเรียกนักกีฬา</div>' +
        '<div class="sm-recall-sub">' + esc(court) + ' • แมตช์ ' + esc(matchId) + ' — เลือกทีมที่ต้องการให้โต๊ะประกาศซ้ำ</div>' +
        '<div class="sm-recall-list">' +
          '<button type="button" class="sm-recall-opt" data-pick="A"><span>' + esc(teamALabel) + '</span><span style="color:#38bdf8;font-size:0.74rem;">เลือก →</span></button>' +
          '<button type="button" class="sm-recall-opt" data-pick="B"><span>' + esc(teamBLabel) + '</span><span style="color:#facc15;font-size:0.74rem;">เลือก →</span></button>' +
          '<button type="button" class="sm-recall-opt" data-pick="BOTH"><span>ทั้งสองทีม (' + esc(teamALabel) + ' / ' + esc(teamBLabel) + ')</span><span style="color:#fbbf24;font-size:0.74rem;">เลือก →</span></button>' +
        '</div>' +
        '<button type="button" class="sm-recall-cancel" onclick="document.getElementById(\'smRecallModal\').remove()">ยกเลิก</button>' +
      '</div>';

    wrap.querySelectorAll('.sm-recall-opt').forEach(function(btn) {
      btn.onclick = function() {
        const p = btn.getAttribute('data-pick');
        if (p === 'A') sendPick(teamALabel);
        else if (p === 'B') sendPick(teamBLabel);
        else sendPick('ทั้งสองทีม');
      };
    });
    document.body.appendChild(wrap);
  };

  window.smTriggerQuickCourtAlert_ = function(type, matchId, court, category) {
    const isShuttle = type === 'SHUTTLE';
    const item = window.smSendCourtAlert_({
      matchId: matchId,
      court: court,
      category: category,
      type: type,
      targetTeam: '',
      label: isShuttle ? '🏸 ขอลูกเพิ่ม' : '🩹 แพทย์สนาม'
    });
    smFlashCommButton_(type);
    const cntTxt = item && item.count > 1 ? (' (×' + item.count + ')') : '';
    if (typeof showToast === 'function') {
      showToast((isShuttle ? 'ส่งแจ้งเตือนขอลูกเพิ่ม' : 'ส่งแจ้งเตือนเรียกแพทย์สนาม') + ' (' + court + ') แล้ว' + cntTxt, isShuttle ? 'info' : 'error');
    }
  };

  function patchUmpireConsoleSignature_() {
    installSignatureUmpireStyles_();

    const titleEl = document.querySelector('#umpirePage .page-title');
    if (titleEl && titleEl.textContent.indexOf('BWF') !== -1) {
      titleEl.textContent = '🏸 หน้ากรรมการตัดสิน (Umpire Console)';
    }

    if (typeof window.navigateTo === 'function' && !window.navigateTo._smUmpFocusWrapped) {
      const origNav = window.navigateTo;
      window.navigateTo = function(pageId) {
        if (pageId !== 'umpirePage') document.body.classList.remove('sm-ump-board-focus');
        const res = origNav.apply(this, arguments);
        if (pageId === 'courtControlPage') {
          setTimeout(function() {
            if (typeof window.smRenderCourtControlAlerts_ === 'function') window.smRenderCourtControlAlerts_(smLoadLocalAlerts_());
          }, 120);
        }
        return res;
      };
      window.navigateTo._smUmpFocusWrapped = true;
    }

    window.computeSpecialStatusBanner = function(m, st, rule) {
      if (st.isOver) {
        return {
          theme: 'gold',
          isOver: true,
          icon: '🏆',
          title: 'จบการแข่งขัน — ผู้ชนะ: ' + stripSeedBadge_(m.winnerName || (st.winnerSide === 'A' ? m.teamA : m.teamB)),
          sub: 'ผลรวม ' + st.setsA + ' – ' + st.setsB + ' เกม (' + (m.scoreSummary || '') + ')'
        };
      }
      if (intervalCountdownSec > 0 && activeTimerAlert) return activeTimerAlert;
      if (activeTimerAlert && activeTimerAlert.theme === 'green') return activeTimerAlert;
      return null;
    };

    window.triggerUmpireInterval = function(sec, title) {
      stopUmpireIntervalTimer(false);
      intervalCountdownSec = sec;
      activeTimerAlert = {
        theme: 'gold',
        icon: '⏱️',
        title: title,
        sub: 'นาฬิกาจับเวลาพักตามกติกากำลังทำงาน'
      };
      renderUmpireConsole();
      intervalTimerObj = setInterval(function() {
        intervalCountdownSec--;
        if (intervalCountdownSec <= 0) {
          stopUmpireIntervalTimer(false);
          activeTimerAlert = {
            theme: 'green',
            icon: '🏸',
            title: 'LOVE ALL PLAY! — หมดเวลาพัก',
            sub: 'พร้อมเริ่มการแข่งขันต่อได้ทันที'
          };
          renderUmpireConsole();
        } else {
          const el = document.getElementById('umpireCountdownText');
          if (el) {
            el.innerText = Math.floor(intervalCountdownSec / 60).toString().padStart(2, '0') + ':' +
              (intervalCountdownSec % 60).toString().padStart(2, '0');
          }
        }
      }, 1000);
    };

    window.renderUmpireConsole = function() {
syncCompAliases_();
      const sel = document.getElementById('umpireMatchSelect');
      const area = document.getElementById('umpireConsoleArea');
      if (!sel || !area || !currentUser) return;

      const isUmp = currentUser.role === 'UMPIRE';
      const myIds = (UMPIRE_MY_MATCHES || []).map(function(x) { return String(x.matchId); });
      const visible = (DB.matches || []).filter(function(x) {
        return !isUmp || myIds.indexOf(String(x.matchId)) !== -1;
      });

      if (!visible.length) {
        document.body.classList.remove('sm-ump-board-focus');
        area.innerHTML = '<div class="card" style="text-align:center; padding:28px;">' + (isUmp ? 'ยังไม่มีแมตช์ที่ได้รับมอบหมาย' : 'ยังไม่มีข้อมูลแมตช์แข่งขัน') + '</div>';
        sel.innerHTML = '';
        return;
      }

      const selWrap = sel.closest('.card, .page-header, .filter-toolbar');
      if (umpireViewMode === 'LOBBY') {
        document.body.classList.remove('sm-ump-board-focus');
        if (selWrap && !selWrap.contains(area)) selWrap.style.display = 'none';
        else sel.style.display = 'none';
        renderUmpireLobby_(area, visible);
        return;
      }

      document.body.classList.add('sm-ump-board-focus');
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
      const rule = (typeof getEffectiveUmpireRule_ === 'function') ? getEffectiveUmpireRule_(m) : getCategoryRuleForMatch_(m.category, m.round);
      const tA = getTeamDetailsFromPlayers(m.teamA, m.avatarA1, m.avatarA2, m.category);
      const tB = getTeamDetailsFromPlayers(m.teamB, m.avatarB1, m.avatarB2, m.category);
      const nA = getUmpireNicks_(m.teamAId, m.teamA, m.category, tA);
      const nB = getUmpireNicks_(m.teamBId, m.teamB, m.category, tB);
      const teamNameA = getRealTeamName_(m.teamAId, m.teamA, m.category, tA);
      const teamNameB = getRealTeamName_(m.teamBId, m.teamB, m.category, tB);
      const dbl = isDoubleCategory(m.category);
      const isRight = ((st.serverSide === 'A' ? st.scoreA : st.scoreB) % 2 === 0);
      const canControl = canEditMatchScore_(m);

      const lK = st.visualSwapped ? 'B' : 'A', rK = st.visualSwapped ? 'A' : 'B';
      const lCls = lK === 'A' ? 'team-a' : 'team-b', rCls = rK === 'A' ? 'team-a' : 'team-b';
      const lSc = lK === 'A' ? st.scoreA : st.scoreB, rSc = rK === 'A' ? st.scoreA : st.scoreB;
      const lSets = lK === 'A' ? st.setsA : st.setsB, rSets = rK === 'A' ? st.setsA : st.setsB;
      const lTeamReal = lK === 'A' ? teamNameA : teamNameB;
      const rTeamReal = rK === 'A' ? teamNameA : teamNameB;
      const lNicks = lK === 'A' ? nA.label : nB.label;
      const rNicks = rK === 'A' ? nA.label : nB.label;

      function dots(won, key) {
        const wc = key === 'A' ? 'won-a' : 'won-b';
        const need = Math.ceil(rule.gamesCount / 2);
        let dHtml = '<span class="ump-set-dots" title="เกมที่ชนะ: ' + won + '">';
        for (let i = 1; i <= need; i++) dHtml += '<span class="ump-set-dot ' + (won >= i ? wc : '') + '"></span>';
        return dHtml + '</span>';
      }

      const ban = computeSpecialStatusBanner(m, st, rule);
      let overlayHTML = '';
      if (ban) {
        const isGreen = ban.theme === 'green';
        let timerHtml = '';
        let actsHtml = '';
        if (intervalCountdownSec > 0) {
          const mm = Math.floor(intervalCountdownSec / 60).toString().padStart(2, '0');
          const ss = (intervalCountdownSec % 60).toString().padStart(2, '0');
          timerHtml = '<div id="umpireCountdownText" class="ump-ov-timer">' + mm + ':' + ss + '</div>';
          actsHtml = '<div class="ump-ov-acts"><button type="button" class="ump-ov-btn is-primary" onclick="stopUmpireIntervalTimer(true)">ข้ามเวลาพัก →</button></div>';
        } else if (isGreen) {
          actsHtml = '<div class="ump-ov-acts"><button type="button" class="ump-ov-btn is-emerald" onclick="stopUmpireIntervalTimer(true)">▶ เริ่มแข่งขันต่อ</button></div>';
        } else if (ban.isOver) {
          actsHtml = '<div class="ump-ov-acts">' +
            (canControl ? '<button type="button" class="ump-ov-btn is-primary" onclick="openEndMatchModal()">🛑 ยืนยันจบแมตช์ & เซ็นชื่อ</button>' : '') +
            '<button type="button" class="ump-ov-btn is-ghost" onclick="this.closest(\'.ump-court-overlay\').style.display=\'none\'">ดูสนาม</button>' +
          '</div>';
        }
        overlayHTML =
          '<div class="ump-court-overlay">' +
            '<div class="ump-ov-card' + (isGreen ? ' is-green' : '') + '">' +
              '<div class="ump-ov-icon">' + ban.icon + '</div>' +
              '<div class="ump-ov-title">' + esc(ban.title) + '</div>' +
              '<div class="ump-ov-sub">' + esc(ban.sub) + '</div>' +
              timerHtml +
              actsHtml +
            '</div>' +
          '</div>';
      }

      function sidePlayers(tk) {
        const det = tk === 'A' ? tA : tB;
        const nk = tk === 'A' ? nA : nB;
        const pos = tk === 'A' ? st.posA : st.posB;
        const tc = tk === 'A' ? 'team-a' : 'team-b';
        if (!dbl) {
          const p = { name: nk.p1, avatar: det.av1, teamKey: tk, tc: tc };
          return { right: isRight ? p : null, left: !isRight ? p : null };
        }
        const p1 = { name: nk.p1, avatar: det.av1, teamKey: tk, tc: tc };
        const p2 = { name: nk.p2 || nk.p1, avatar: det.av2 || det.av1, teamKey: tk, tc: tc };
        return { right: pos.R === 1 ? p1 : p2, left: pos.L === 1 ? p1 : p2 };
      }

      const lp = sidePlayers(lK), rp = sidePlayers(rK);
      const srvLeft = st.serverSide === lK;
      const bLY = isRight ? '120' : '10', bRY = isRight ? '10' : '120';
      const lFill = srvLeft ? 'rgba(250,204,21,0.22)' : 'rgba(255,255,255,0.10)';
      const rFill = !srvLeft ? 'rgba(250,204,21,0.22)' : 'rgba(255,255,255,0.10)';
      const lStr = srvLeft ? '#facc15' : 'rgba(255,255,255,0.45)';
      const rStr = !srvLeft ? '#facc15' : 'rgba(255,255,255,0.45)';
      const lCoords = isRight
        ? (srvLeft ? 'x1="125" y1="175" x2="275" y2="65"' : 'x1="275" y1="65" x2="125" y2="175"')
        : (srvLeft ? 'x1="125" y1="65" x2="275" y2="175"' : 'x1="275" y1="175" x2="125" y2="65"');

      function pNode(p, qc, active) {
        if (!p) return '';
        const isSrv = !st.isOver && active && st.serverSide === p.teamKey;
        const isRcv = !st.isOver && active && st.serverSide !== p.teamKey;
        return '<div class="court-quadrant ' + qc + '"><div class="court-avatar-wrap">' +
          '<img class="court-avatar' + (isSrv ? ' is-server' : (isRcv ? ' is-receiver' : '')) + '" src="' + p.avatar + '" alt="' + esc(p.name) + '">' +
          (isSrv ? '<span class="sm-srv-tag">🏸 เสิร์ฟ</span>' : '') +
          '</div>' +
          '<div class="sm-sig-nameplate ' + p.tc + (isSrv ? ' is-server' : '') + '" title="' + esc(p.name) + '">' + esc(p.name) + '</div></div>';
      }

      const hl = (matchUndoHistory[m.matchId] || []).length;
      const safeMid = String(m.matchId || '').replace(/'/g, "\\'");
      const safeCourt = String(m.court || '-').replace(/'/g, "\\'");
      const safeCat = String(m.category || '').replace(/'/g, "\\'");
      const safeTeamA = String(teamNameA !== '-' ? teamNameA : nA.label).replace(/'/g, "\\'");
      const safeTeamB = String(teamNameB !== '-' ? teamNameB : nB.label).replace(/'/g, "\\'");

      area.innerHTML =
        '<div class="bwf-arena-wrapper">' +
        '<button type="button" class="btn-exit-umpire-fs" onclick="toggleUmpireFullscreen()">✕ ออกจากเต็มจอ</button>' +
        '<div class="sm-ump-inner">' +

          '<div class="ump-hero-scorebar">' +
            '<div class="ump-hero-side">' +
              '<div class="ump-hero-num tabular-nums ' + lCls + '">' + lSc + '</div>' +
              '<div class="ump-hero-meta"><span class="ump-team-tag ' + lCls + '" title="' + esc(lTeamReal) + '">' + esc(lTeamReal) + '</span>' + dots(lSets, lK) + '</div>' +
            '</div>' +
            '<div class="ump-hero-mid">' +
              '<div class="sm-mid-pills">' +
                '<span class="sm-mid-pill" style="color:#38bdf8;">' + esc((m.court || '').toUpperCase()) + '</span>' +
                '<span class="sm-mid-pill" style="color:#34d399;">' + esc(getCategoryLabel_(m.category)) + '</span>' +
                '<span class="sm-mid-pill">🏸 <b style="color:#facc15;">' + getShuttleCount_(st) + '</b></span>' +
              '</div>' +
              '<span class="ump-game-pill">' + (st.isOver ? 'จบการแข่งขัน' : 'เกมที่ ' + (st.games.length + 1)) + '</span>' +
            '</div>' +
            '<div class="ump-hero-side">' +
              '<div class="ump-hero-num tabular-nums ' + rCls + '">' + rSc + '</div>' +
              '<div class="ump-hero-meta">' + dots(rSets, rK) + '<span class="ump-team-tag ' + rCls + '" title="' + esc(rTeamReal) + '">' + esc(rTeamReal) + '</span></div>' +
            '</div>' +
          '</div>' +

          '<div class="sm-ump-quickbar">' +
            '<button type="button" class="sm-qbtn is-undo"' + (!canControl || hl === 0 ? ' disabled' : '') + ' onclick="undoLastPoint()">↩️ ย้อนกลับ (' + hl + ')</button>' +
            '<button type="button" class="sm-qbtn"' + (!canControl ? ' disabled' : '') + ' onclick="swapCourtEnds()">⇄ สลับแดน</button>' +
            '<button type="button" class="sm-qbtn is-serve"' + (!canControl ? ' disabled' : '') + ' onclick="manualSwitchServe()">🏸 สลับเสิร์ฟ</button>' +
            '<button type="button" class="sm-qbtn is-rest"' + (!canControl ? ' disabled' : '') + ' onclick="triggerUmpireInterval(60, \'พักครึ่งเกม 60 วินาที\')">⏱️ พัก 60 วิ</button>' +
            (isUmp ? '<button type="button" class="sm-qbtn" onclick="navigateTo(\'umpireMyMatchesPage\')">📋 แมตช์ของฉัน</button>' : '') +
          '</div>' +

          '<div class="bwf-court-large">' +
            '<svg style="width:100%; height:100%; display:block;" viewBox="0 0 400 240" preserveAspectRatio="none">' +
            '<defs>' +
              '<radialGradient id="courtMatGrad" cx="50%" cy="50%" r="65%"><stop offset="0%" stop-color="#0d8a62"/><stop offset="100%" stop-color="#054d38"/></radialGradient>' +
              '<pattern id="netMeshPat" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M 5 0 L 0 0 0 5" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="0.7"/></pattern>' +
              '<marker id="srvArr" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto"><polygon points="0 0, 7 3.5, 0 7" fill="#facc15"/></marker>' +
            '</defs>' +
            '<rect x="0" y="0" width="400" height="240" fill="#043829"/>' +
            '<rect x="10" y="10" width="380" height="220" fill="url(#courtMatGrad)" stroke="#ffffff" stroke-width="2.6"/>' +
            '<rect x="10" y="' + bLY + '" width="135" height="110" fill="' + lFill + '" stroke="' + lStr + '" stroke-width="2"/>' +
            '<rect x="255" y="' + bRY + '" width="135" height="110" fill="' + rFill + '" stroke="' + rStr + '" stroke-width="2"/>' +
            '<line x1="10" y1="26" x2="390" y2="26" stroke="#fff" stroke-width="1.4" opacity="0.88"/>' +
            '<line x1="10" y1="214" x2="390" y2="214" stroke="#fff" stroke-width="1.4" opacity="0.88"/>' +
            '<line x1="32" y1="10" x2="32" y2="230" stroke="#fff" stroke-width="1.4" opacity="0.88"/>' +
            '<line x1="368" y1="10" x2="368" y2="230" stroke="#fff" stroke-width="1.4" opacity="0.88"/>' +
            '<line x1="145" y1="10" x2="145" y2="230" stroke="#fff" stroke-width="2"/>' +
            '<line x1="255" y1="10" x2="255" y2="230" stroke="#fff" stroke-width="2"/>' +
            '<line x1="10" y1="120" x2="145" y2="120" stroke="#fff" stroke-width="2"/>' +
            '<line x1="255" y1="120" x2="390" y2="120" stroke="#fff" stroke-width="2"/>' +
            '<rect x="195" y="6" width="10" height="228" fill="url(#netMeshPat)" stroke="rgba(255,255,255,0.5)" stroke-width="0.8"/>' +
            '<line x1="200" y1="6" x2="200" y2="234" stroke="#ffffff" stroke-width="2.2" opacity="0.92"/>' +
            '<circle cx="200" cy="6" r="4" fill="#e2e8f0" stroke="#0f172a" stroke-width="1.4"/>' +
            '<circle cx="200" cy="234" r="4" fill="#e2e8f0" stroke="#0f172a" stroke-width="1.4"/>' +
            (!st.isOver ? '<line ' + lCoords + ' stroke="#facc15" stroke-width="2.8" stroke-dasharray="6,5" marker-end="url(#srvArr)" opacity="0.95"/>' : '') +
            '</svg>' +
            pNode(lp.left, 'q-lt', !isRight) + pNode(lp.right, 'q-lb', isRight) +
            pNode(rp.right, 'q-rt', isRight) + pNode(rp.left, 'q-rb', !isRight) +
            overlayHTML +
          '</div>' +

          '<div class="ump-primary-score-row">' +
            '<button type="button" class="btn-ump-score ' + lCls + '"' + (!canControl || st.isOver ? ' disabled' : '') + ' onclick="scorePoint(\'' + lK + '\', 1)"><span class="btn-ump-score-main">+1 แต้ม (' + esc(lTeamReal) + ')</span><span class="btn-ump-score-sub">' + esc(lNicks) + '</span></button>' +
            '<button type="button" class="btn-ump-score ' + rCls + '"' + (!canControl || st.isOver ? ' disabled' : '') + ' onclick="scorePoint(\'' + rK + '\', 1)"><span class="btn-ump-score-main">+1 แต้ม (' + esc(rTeamReal) + ')</span><span class="btn-ump-score-sub">' + esc(rNicks) + '</span></button>' +
          '</div>' +

          (dbl
            ? '<div class="ump-side-swap-row">' +
              '<button type="button" class="btn-ump-side-swap ' + lCls + '"' + (!canControl || st.isOver ? ' disabled' : '') + ' onclick="swapDoublesPos(\'' + lK + '\')">🔄 สลับคู่ฝั่งซ้าย (' + esc(lTeamReal) + ')</button>' +
              '<button type="button" class="btn-ump-side-swap ' + rCls + '"' + (!canControl || st.isOver ? ' disabled' : '') + ' onclick="swapDoublesPos(\'' + rK + '\')">🔄 สลับคู่ฝั่งขวา (' + esc(rTeamReal) + ')</button>' +
              '</div>'
            : '') +

          '<div class="sm-ump-comm-row" data-match-id="' + esc(m.matchId) + '">' +
            '<button type="button" class="sm-comm-btn is-recall" data-comm-type="RECALL" onclick="smOpenRecallModal_(\'' + safeMid + '\',\'' + safeCourt + '\',\'' + safeCat + '\',\'' + safeTeamA + '\',\'' + safeTeamB + '\')"><span>📣</span><span class="sm-comm-txt" data-orig="ประกาศซ้ำ">ประกาศซ้ำ</span></button>' +
            '<button type="button" class="sm-comm-btn is-shuttle" data-comm-type="SHUTTLE" onclick="smTriggerQuickCourtAlert_(\'SHUTTLE\',\'' + safeMid + '\',\'' + safeCourt + '\',\'' + safeCat + '\')">' + smShuttleSvgHtml_() + '<span class="sm-comm-txt" data-orig="ขอลูกเพิ่ม">ขอลูกเพิ่ม</span></button>' +
            '<button type="button" class="sm-comm-btn is-medic" data-comm-type="MEDIC" onclick="smTriggerQuickCourtAlert_(\'MEDIC\',\'' + safeMid + '\',\'' + safeCourt + '\',\'' + safeCat + '\')"><span>🩹</span><span class="sm-comm-txt" data-orig="แพทย์สนาม">แพทย์สนาม</span></button>' +
          '</div>' +
          '<div id="smUmpPendingStrip" class="sm-ump-pending-strip" style="display:none;"></div>' +

          '<div class="sm-ump-footer">' +
            '<div class="ump-shuttle-wrap">' +
              '<span class="ump-shuttle-label">จำนวนลูกแบดที่ใช้</span>' +
              '<div class="ump-shuttle-stepper">' +
                '<button type="button" class="ump-st-btn" ' + ((!canControl || getShuttleCount_(st) <= 0) ? 'disabled' : '') + ' onclick="changeShuttleCount(-1)" title="ลดจำนวนลูกแบด">−</button>' +
                '<span class="ump-st-val">🏸 ' + getShuttleCount_(st) + '</span>' +
                '<button type="button" class="ump-st-btn" ' + (!canControl ? 'disabled' : '') + ' onclick="changeShuttleCount(1)" title="เพิ่มจำนวนลูกแบด">+</button>' +
              '</div>' +
            '</div>' +
            '<button type="button" class="btn-ump-end" ' + (!canControl ? ' disabled' : '') + ' onclick="openEndMatchModal()">🛑 จบแมตช์</button>' +
          '</div>' +

        '</div>' +
        '</div>';

      const backBar = document.createElement('div');
      backBar.className = 'ul-board-backbar';
      const allNoMap = buildSortedMatchNoMap_(DB.matches || []).map;
      const curNo = allNoMap[String(m.matchId)] || '';
      const curStKey = getUmpireMatchStatusKey_(m);
      const stBadgeTxt = curStKey === 'CERTIFIED' ? 'รับรองแล้ว' : (curStKey === 'FINISHED' ? 'ตัดสินแล้ว' : (curStKey === 'LIVE' ? 'กำลังตัดสิน' : 'รอตัดสิน'));
      backBar.innerHTML =
        '<div style="display:flex;align-items:center;gap:8px;">' +
          '<button type="button" class="sm-ump-back-btn" onclick="backToUmpireLobby()">← กลับหน้ารายการแมตช์</button>' +
          '<button type="button" class="sm-ump-fs-mini" onclick="toggleUmpireFullscreen()">⛶ เต็มจอ</button>' +
        '</div>' +
        '<div class="ul-board-meta">' +
          (curNo ? '<span class="mc-num-badge">แมตช์ที่ ' + curNo + '</span>' : '') +
          '<span class="mc-cat-badge">' + esc(m.category || '-') + '</span>' +
          '<span class="ul-board-st is-' + curStKey.toLowerCase() + '">' + stBadgeTxt + '</span>' +
          (curStKey === 'CERTIFIED' && !canEditMatchScore_(m) ? '<span class="ul-lock-badge">🔒 แก้ไขได้เฉพาะแอดมิน</span>' : '') +
        '</div>';
      area.insertBefore(backBar, area.firstChild);

      window.smRefreshUmpireAlertUi_();
    };
  }

  /* ---------- 17. Live Court Control Alert Receiver (courtControlPage) ---------- */
  function installCourtAlertReceiverStyles_() {
    const old = document.getElementById('smCourtAlertReceiverStyles');
    if (old) old.remove();
    const st = document.createElement('style');
    st.id = 'smCourtAlertReceiverStyles';
    st.textContent =
      '#smCcAlertBanner{margin:0 0 14px;padding:12px 14px;border-radius:14px;background:linear-gradient(135deg,#1e1b4b 0%,#0f172a 100%);border:2px solid #f59e0b;box-shadow:0 10px 28px rgba(245,158,11,0.2);color:#f8fafc;}' +
      '.sm-cc-al-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;font-size:0.86rem;font-weight:900;color:#facc15;}' +
      '.sm-cc-al-list{display:flex;flex-direction:column;gap:7px;}' +
      '.sm-cc-al-row{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:8px 12px;border-radius:10px;background:rgba(15,23,42,0.85);border:1.5px solid rgba(251,191,36,0.45);}' +
      '.sm-cc-al-row.is-medic{border-color:rgba(248,113,113,0.75);background:rgba(127,29,29,0.38);}' +
      '.sm-cc-al-row.is-shuttle{border-color:rgba(56,189,248,0.55);}' +
      '.sm-cc-al-info{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:0.83rem;font-weight:800;}' +
      '.sm-cc-al-court{padding:2px 8px;border-radius:6px;background:#facc15;color:#0b1324;font-size:0.74rem;font-weight:900;cursor:pointer;}' +
      '.sm-cc-al-cnt{padding:2px 7px;border-radius:999px;background:#ef4444;color:#ffffff;font-size:0.72rem;font-weight:900;}' +
      '.sm-cc-al-time{font-size:0.72rem;color:#94a3b8;font-weight:600;}' +
      '.sm-cc-al-resolve{padding:5px 12px;border-radius:8px;background:linear-gradient(135deg,#10b981 0%,#059669 100%);color:#ffffff;border:none;font-size:0.76rem;font-weight:800;cursor:pointer;white-space:nowrap;}' +
      '.sm-cc-al-resolve:hover{filter:brightness(1.1);}' +
      '.sm-cc-card-has-alert{border-color:#f59e0b !important;box-shadow:0 0 0 2px rgba(245,158,11,0.45),0 10px 26px rgba(245,158,11,0.22) !important;}' +
      '.sm-cc-card-has-medic{border-color:#ef4444 !important;box-shadow:0 0 0 2px rgba(239,68,68,0.55),0 10px 28px rgba(239,68,68,0.28) !important;}' +
      '.sm-cc-card-shake{animation:smCcShake 0.45s ease-in-out 2;}' +
      '@keyframes smCcShake{0%,100%{transform:translateX(0);}25%{transform:translateX(-4px);}50%{transform:translateX(4px);}75%{transform:translateX(-3px);}}' +
      '.sm-cc-inline-alerts{margin-top:8px;padding-top:8px;border-top:1px dashed rgba(251,191,36,0.45);display:flex;flex-direction:column;gap:6px;}' +
      '.sm-cc-inline-item{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 9px;border-radius:9px;background:rgba(245,158,11,0.16);border:1px solid rgba(251,191,36,0.5);font-size:0.76rem;font-weight:800;color:#fef3c7;}' +
      '.sm-cc-inline-item.is-medic{background:rgba(239,68,68,0.22);border-color:rgba(248,113,113,0.7);color:#fee2e2;}' +
      '.sm-cc-inline-item.is-shuttle{background:rgba(14,165,233,0.18);border-color:rgba(56,189,248,0.55);color:#e0f2fe;}';
    document.head.appendChild(st);
  }

  function smExtractCourtNum_(str) {
    const m = String(str || '').match(/(?:COURT|สนาม)\s*0*(\d+)/i);
    return m ? String(parseInt(m[1], 10)) : '';
  }

  window.smScrollToCourtCard_ = function(courtName) {
    const page = document.getElementById('courtControlPage');
    if (!page) return;
    const num = smExtractCourtNum_(courtName);
    const target = page.querySelector('[data-sm-court-num="' + num + '"]') ||
      page.querySelector('[data-sm-court-key="' + String(courtName || '').toUpperCase().replace(/"/g, '') + '"]');
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.classList.remove('sm-cc-card-shake');
      void target.offsetWidth;
      target.classList.add('sm-cc-card-shake');
    }
  };

  window.smRenderCourtControlAlerts_ = function(allList) {
    const page = document.getElementById('courtControlPage');
    if (!page) return;
    const alerts = (Array.isArray(allList) ? allList : smLoadLocalAlerts_()).filter(function(a) { return !a.resolved; });

    // 1) แถบแจ้งเตือนรวมด้านบนสุด
    let banner = document.getElementById('smCcAlertBanner');
    if (!alerts.length) {
      if (banner) banner.remove();
    } else {
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'smCcAlertBanner';
        const anchor = page.querySelector('.page-header') || page.firstElementChild;
        if (anchor && anchor.nextSibling) page.insertBefore(banner, anchor.nextSibling);
        else page.insertBefore(banner, page.firstChild);
      }
      banner.innerHTML =
        '<div class="sm-cc-al-head">' +
          '<span>🔔 แจ้งเตือนจากกรรมการสนาม (' + alerts.length + ' รายการที่ยังไม่แก้ไข)</span>' +
          '<span style="font-size:0.72rem;color:#cbd5e1;font-weight:600;">ค้างอยู่จนกว่าจะกดติ๊กแก้ไขแล้ว</span>' +
        '</div>' +
        '<div class="sm-cc-al-list">' +
          alerts.map(function(a) {
            const cls = a.type === 'MEDIC' ? ' is-medic' : (a.type === 'SHUTTLE' ? ' is-shuttle' : '');
            const cntHtml = (Number(a.count) || 1) > 1 ? '<span class="sm-cc-al-cnt">×' + a.count + '</span>' : '';
            const safeCourt = String(a.court || '').replace(/'/g, "\\'");
            const safeId = String(a.id || '').replace(/'/g, "\\'");
            return '<div class="sm-cc-al-row' + cls + '">' +
              '<div class="sm-cc-al-info">' +
                '<span class="sm-cc-al-court" onclick="smScrollToCourtCard_(\'' + safeCourt + '\')" title="เลื่อนไปที่สนาม">' + esc(a.court) + '</span>' +
                '<span>' + esc(a.label) + '</span>' +
                cntHtml +
                '<span class="sm-cc-al-time">• ' + esc(a.matchId) + ' (' + esc(a.timeText || '') + ')</span>' +
              '</div>' +
              '<button type="button" class="sm-cc-al-resolve" onclick="smResolveCourtAlert_(\'' + safeId + '\')">✓ แก้ไขแล้ว</button>' +
            '</div>';
          }).join('') +
        '</div>';
    }

    // 2) แปะกล่องแจ้งเตือนลงในการ์ดสนาม (.lcc-pro-card + คลาสเดิม)
    const cards = page.querySelectorAll('.lcc-pro-card, .cc-court-card, .court-card, [class*="court-card"]');
    cards.forEach(function(card) {
      card.classList.remove('sm-cc-card-has-alert', 'sm-cc-card-has-medic');
      const oldBox = card.querySelector('.sm-cc-inline-alerts');
      if (oldBox) oldBox.remove();

      const txt = (card.textContent || '').toUpperCase();
      const cardNum = smExtractCourtNum_(card.dataset.lccCourtLabel || txt);
      const cardMatchId = String(card.dataset.lccMatchId || '').trim().toUpperCase();
      const matched = alerts.filter(function(a) {
        const aNum = smExtractCourtNum_(a.court);
        const mKey = String(a.matchId || '').trim().toUpperCase();
        return (cardMatchId && mKey && cardMatchId === mKey) ||
          (cardNum && aNum && cardNum === aNum) ||
          (mKey && txt.indexOf(mKey) !== -1);
      });
      if (!matched.length) return;

      card.setAttribute('data-sm-court-num', cardNum || '');
      card.setAttribute('data-sm-court-key', String(matched[0].court || '').toUpperCase());
      const hasMedic = matched.some(function(a) { return a.type === 'MEDIC'; });
      card.classList.add(hasMedic ? 'sm-cc-card-has-medic' : 'sm-cc-card-has-alert');

      const hasNew = matched.some(function(a) { return !smLastKnownAlertIds_.has(a.id + ':' + a.count); });
      if (hasNew) {
        card.classList.remove('sm-cc-card-shake');
        void card.offsetWidth;
        card.classList.add('sm-cc-card-shake');
      }

      const box = document.createElement('div');
      box.className = 'sm-cc-inline-alerts';
      box.innerHTML = matched.map(function(a) {
        const cls = a.type === 'MEDIC' ? ' is-medic' : (a.type === 'SHUTTLE' ? ' is-shuttle' : '');
        const cntHtml = (Number(a.count) || 1) > 1 ? ' <span class="sm-cc-al-cnt">×' + a.count + '</span>' : '';
        const safeId = String(a.id || '').replace(/'/g, "\\'");
        return '<div class="sm-cc-inline-item' + cls + '">' +
          '<span>' + esc(a.label) + cntHtml + ' <span style="opacity:0.75;font-weight:600;">(' + esc(a.timeText || '') + ')</span></span>' +
          '<button type="button" class="sm-cc-al-resolve" onclick="smResolveCourtAlert_(\'' + safeId + '\')">✓ แก้ไขแล้ว</button>' +
        '</div>';
      }).join('');
      card.appendChild(box);
    });

    smLastKnownAlertIds_ = new Set(alerts.map(function(a) { return a.id + ':' + a.count; }));
  };

  function patchCourtControlAlertReceiver_() {
    installCourtAlertReceiverStyles_();
    ['renderCourtControl', 'renderAllViews', 'renderScheduleAndOverview'].forEach(function(fn) {
      if (typeof window[fn] === 'function' && !window[fn]._smAlertWrapped) {
        const orig = window[fn];
        window[fn] = function() {
          const r = orig.apply(this, arguments);
          setTimeout(function() { window.smRenderCourtControlAlerts_(smLoadLocalAlerts_()); }, 60);
          return r;
        };
        window[fn]._smAlertWrapped = true;
      }
    });
    setTimeout(function() { window.smRenderCourtControlAlerts_(smLoadLocalAlerts_()); }, 350);
    setTimeout(function() { window.smRenderCourtControlAlerts_(smLoadLocalAlerts_()); }, 950);
    smPullAlertsFromSupabase_();
    setInterval(smPullAlertsFromSupabase_, 5000);
  }

  window.addEventListener('DOMContentLoaded', function() {
    setTimeout(patchUmpireConsoleSignature_, 50);
    setTimeout(patchCourtControlAlertReceiver_, 80);
  });
/* ---------- 18. Compact 1-Row Unsticky Topbar (All Pages) ---------- */
  function installCompactTopbarStyles_() {
    const old = document.getElementById('smCompactTopbarStyles');
    if (old) old.remove();
    const st = document.createElement('style');
    st.id = 'smCompactTopbarStyles';
    st.textContent =
      /* 1) ปลดล็อกไม่ให้ตามลงมาเวลาเลื่อน + ยุบความสูงให้เหลือแถวเดียว */
      '.topbar, .app-topbar, header.topbar{' +
        'position:relative !important;' +
        'top:auto !important;' +
        'display:flex !important;' +
        'flex-direction:row !important;' +
        'flex-wrap:nowrap !important;' +
        'align-items:center !important;' +
        'justify-content:space-between !important;' +
        'gap:10px !important;' +
        'min-height:52px !important;' +
        'height:auto !important;' +
        'padding:8px 16px !important;' +
        'background:#ffffff !important;' +
        'border-bottom:1px solid #e2e8f0 !important;' +
        'box-shadow:0 2px 8px rgba(15,23,42,0.04) !important;' +
      '}' +

      /* 2) จัดกลุ่มซ้าย-ขวาให้อยู่บรรทัดเดียวกัน ไม่แตกแถว */
      '.topbar > div, .app-topbar > div, header.topbar > div{' +
        'display:flex !important;' +
        'align-items:center !important;' +
        'gap:8px !important;' +
        'flex-wrap:nowrap !important;' +
        'min-width:0 !important;' +
      '}' +

      /* 3) จัดไอคอนกับชื่อหน้าให้อยู่บรรทัดเดียวกัน */
      '.topbar .topbar-title-wrap, .topbar .page-title-wrap, .app-topbar .topbar-title-wrap{' +
        'display:flex !important;' +
        'align-items:center !important;' +
        'gap:8px !important;' +
        'min-width:0 !important;' +
      '}' +
      '.topbar h1, .topbar h2, .topbar .topbar-title, .app-topbar .topbar-title{' +
        'font-size:0.98rem !important;' +
        'line-height:1.2 !important;' +
        'margin:0 !important;' +
        'white-space:nowrap !important;' +
        'overflow:hidden !important;' +
        'text-overflow:ellipsis !important;' +
      '}' +
      '.topbar .topbar-sub, .topbar .topbar-subtitle, .app-topbar .topbar-sub{' +
        'font-size:0.74rem !important;' +
        'line-height:1.1 !important;' +
        'margin:0 !important;' +
        'white-space:nowrap !important;' +
      '}' +

      /* 4) กระชับปุ่มและป้ายสถานะด้านขวา (Realtime / ซิงค์ / ศูนย์รวมรายการ / หน้าสาธารณะ) */
      '.topbar button, .topbar a, .topbar select, .app-topbar button, .app-topbar a, .app-topbar select{' +
        'height:34px !important;' +
        'min-height:34px !important;' +
        'padding:0 11px !important;' +
        'font-size:0.78rem !important;' +
        'line-height:1 !important;' +
        'white-space:nowrap !important;' +
        'border-radius:9px !important;' +
      '}' +

      /* 5) ซ่อนปุ่ม ☰ เมนู บนจอคอม (แสดงเฉพาะมือถือ/แท็บเล็ต) */
      '@media (min-width: 1025px){' +
        '.topbar .menu-toggle-btn, .topbar #mobileMenuBtn, .topbar button[onclick*="toggleSidebar"], .app-topbar button[onclick*="toggleSidebar"]{' +
          'display:none !important;' +
        '}' +
      '}' +

      /* 6) บนจอมือถือ/แท็บเล็ต ยอมให้ขึ้นแถวใหม่ได้ตามความกว้างจอ */
      '@media (max-width: 1024px){' +
        '.topbar, .app-topbar, header.topbar{' +
          'flex-wrap:wrap !important;' +
          'padding:8px 12px !important;' +
        '}' +
        '.topbar > div, .app-topbar > div, header.topbar > div{' +
          'flex-wrap:wrap !important;' +
        '}' +
      '}';
    document.head.appendChild(st);
  }

  window.addEventListener('DOMContentLoaded', function() {
    setTimeout(installCompactTopbarStyles_, 30);
  });
/* ---------- 19. Compact Signature Certification Page (Queue, Avatars, Filter Tabs, Inline Edit) ---------- */
  let smCertTab_ = 'PENDING'; // 'PENDING' | 'CERTIFIED' | 'LIVE' | 'ALL'
  let smCertCat_ = 'ALL';
  let smCertQuery_ = '';

  function smCertIsCertified_(m) {
    return m.certified === true ||
      String(m.certified || '').toLowerCase() === 'yes' ||
      m.locked === true ||
      String(m.locked || '').toUpperCase() === 'TRUE';
  }

  function smCertWinnerSide_(m) {
    const st = safeParseState_(m.liveJson);
    if (st.winnerSide === 'A' || st.winnerSide === 'B') return st.winnerSide;
    if (m.winnerId && m.teamAId && String(m.winnerId) === String(m.teamAId)) return 'A';
    if (m.winnerId && m.teamBId && String(m.winnerId) === String(m.teamBId)) return 'B';
    const wName = String(m.winnerName || m.winner || '').trim();
    if (wName) {
      if (String(m.teamA || '').trim() === wName) return 'A';
      if (String(m.teamB || '').trim() === wName) return 'B';
    }
    const sc = extractLiveSetScores_(m);
    let wA = 0, wB = 0;
    sc.games.forEach(function(g) { if (g.a > g.b) wA++; else if (g.b > g.a) wB++; });
    if (wA > wB) return 'A';
    if (wB > wA) return 'B';
    return '';
  }

  function findCertPageEl_() {
    const byId = document.getElementById('certificationPage') ||
      document.getElementById('certifyPage') ||
      document.getElementById('resultCertPage');
    if (byId) return byId;
    const pages = document.querySelectorAll('.page, section[id*="cert"], div[id*="cert"], div[id*="Cert"]');
    for (let i = 0; i < pages.length; i++) {
      const t = (pages[i].querySelector('.page-title, h1, h2') || {}).textContent || '';
      if (t.indexOf('รับรองผลการแข่งขัน') !== -1 || t.indexOf('Result Certification') !== -1) {
        return pages[i];
      }
    }
    return null;
  }

  function installSignatureCertStyles_() {
    if (document.getElementById('smSigCertStyles')) return;
    const st = document.createElement('style');
    st.id = 'smSigCertStyles';
    st.textContent =
      '.sm-cert-legacy-hide{display:none !important;}' +
      '#smCertRoot{display:flex;flex-direction:column;gap:10px;margin-top:8px;}' +

      /* แถบกรอง 1 บรรทัด */
      '.sm-cert-toolbar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;background:#0b1324;border:1.5px solid #1e293b;border-radius:14px;padding:10px 12px;box-shadow:0 8px 20px rgba(2,6,23,0.14);}' +
      '.sm-cert-tabs{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}' +
      '.sm-cert-tab{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:9px;background:#111c33;border:1px solid #334155;color:#cbd5e1;font-size:0.8rem;font-weight:800;cursor:pointer;transition:all 0.14s;}' +
      '.sm-cert-tab:hover{background:#1e293b;color:#ffffff;}' +
      '.sm-cert-tab.is-active{background:linear-gradient(135deg,#facc15 0%,#f59e0b 100%);border-color:#fde047;color:#0b1324;box-shadow:0 4px 12px rgba(250,204,21,0.28);}' +
      '.sm-cert-tab-cnt{padding:1px 7px;border-radius:999px;background:rgba(15,23,42,0.55);color:#f8fafc;font-size:0.72rem;font-weight:900;}' +
      '.sm-cert-tab.is-active .sm-cert-tab-cnt{background:#0b1324;color:#facc15;}' +
      '.sm-cert-filters{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}' +
      '.sm-cert-select,.sm-cert-search{height:34px;padding:0 10px;border-radius:9px;background:#111c33;border:1px solid #334155;color:#f8fafc;font-size:0.8rem;font-weight:700;outline:none;}' +
      '.sm-cert-search{width:190px;}' +
      '.sm-cert-search::placeholder{color:#94a3b8;font-weight:600;}' +
      '.sm-cert-select:focus,.sm-cert-search:focus{border-color:#facc15;}' +

      /* รายการแถวเดียวกระชับ */
      '.sm-cert-list{display:flex;flex-direction:column;gap:6px;}' +
      '.sm-cert-row{display:grid;grid-template-columns:108px minmax(0,1fr) 92px minmax(0,1fr) 176px;align-items:center;gap:10px;min-height:58px;padding:7px 12px;border-radius:12px;background:#ffffff;border:1.5px solid #cbd5e1;box-shadow:0 2px 6px rgba(15,23,42,0.04);transition:border-color 0.14s,box-shadow 0.14s;}' +
      '.sm-cert-row:hover{border-color:#94a3b8;box-shadow:0 6px 14px rgba(15,23,42,0.08);}' +
      '.sm-cert-row.is-pending{border-left:5px solid #10b981;background:linear-gradient(90deg,#f0fdf4 0%,#ffffff 18%);}' +
      '.sm-cert-row.is-live{border-left:5px solid #f59e0b;background:linear-gradient(90deg,#fffbeb 0%,#ffffff 18%);}' +
      '.sm-cert-row.is-certified{border-left:5px solid #1e3a8a;background:#f8fafc;}' +

      /* ซ้ายสุด: คิว + รุ่น */
      '.sm-cert-left{display:flex;flex-direction:column;gap:4px;align-items:flex-start;}' +
      '.sm-cert-badges{display:flex;align-items:center;gap:5px;flex-wrap:nowrap;}' +
      '.sm-cert-q{background:#facc15;color:#0b1324;padding:2px 8px;border-radius:6px;font-size:0.78rem;font-weight:900;white-space:nowrap;border:1px solid #eab308;}' +
      '.sm-cert-cat{padding:2px 7px;border-radius:6px;font-size:0.72rem;font-weight:900;white-space:nowrap;}' +
      '.sm-cert-court{font-size:0.68rem;font-weight:700;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:104px;}' +

      /* ฝั่งทีม (รูปซ้อน + ชื่อทีมบน/นักกีฬาล่าง) */
      '.sm-cert-team{display:flex;align-items:center;gap:8px;min-width:0;}' +
      '.sm-cert-team.is-right{flex-direction:row-reverse;text-align:right;}' +
      '.sm-cert-avs{display:inline-flex;align-items:center;flex-shrink:0;}' +
      '.sm-cert-avs img{width:28px;height:28px;border-radius:50%;object-fit:cover;border:2px solid #ffffff;box-shadow:0 1px 4px rgba(15,23,42,0.18);background:#e2e8f0;}' +
      '.sm-cert-avs img+img{margin-left:-9px;}' +
      '.sm-cert-tinfo{min-width:0;flex:1;}' +
      '.sm-cert-tname{font-size:0.84rem;font-weight:900;color:#0f172a;line-height:1.18;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
      '.sm-cert-team.is-winner .sm-cert-tname{color:#047857;}' +
      '.sm-cert-tplayers{font-size:0.72rem;font-weight:600;color:#475569;line-height:1.18;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
      '.sm-cert-win-ico{margin:0 3px;font-size:0.82rem;}' +

      /* สกอร์ตรงกลาง */
      '.sm-cert-score{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:4px 6px;border-radius:9px;background:#0b1324;color:#facc15;border:1px solid #1e293b;font-variant-numeric:tabular-nums;}' +
      '.sm-cert-score.is-muted{background:#f1f5f9;color:#64748b;border-color:#e2e8f0;}' +
      '.sm-cert-set-line{font-size:0.8rem;font-weight:900;line-height:1.15;letter-spacing:0.3px;}' +

      /* ขวาสุด: ปุ่มดำเนินการ */
      '.sm-cert-acts{display:flex;align-items:center;justify-content:flex-end;gap:6px;flex-wrap:nowrap;}' +
      '.sm-cert-btn-ok{display:inline-flex;align-items:center;gap:4px;height:34px;padding:0 12px;border-radius:9px;background:linear-gradient(135deg,#059669 0%,#10b981 100%);color:#ffffff;border:none;font-size:0.78rem;font-weight:900;cursor:pointer;box-shadow:0 4px 10px rgba(16,185,129,0.28);white-space:nowrap;}' +
      '.sm-cert-btn-ok:hover{filter:brightness(1.08);transform:translateY(-1px);}' +
      '.sm-cert-btn-edit{width:34px;height:34px;border-radius:9px;background:#ffffff;border:1.5px solid #cbd5e1;color:#0f172a;font-size:0.85rem;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;}' +
      '.sm-cert-btn-edit:hover{border-color:#1e3a8a;background:#eff6ff;}' +
      '.sm-cert-btn-unlock{height:30px;padding:0 9px;border-radius:8px;background:#fff7ed;border:1px solid #fb923c;color:#c2410c;font-size:0.72rem;font-weight:800;cursor:pointer;white-space:nowrap;}' +
      '.sm-cert-btn-unlock:hover{background:#ffedd5;}' +
      '.sm-cert-pill-cert{display:inline-flex;align-items:center;gap:4px;padding:4px 9px;border-radius:999px;background:#dbeafe;color:#1e3a8a;border:1px solid #93c5fd;font-size:0.72rem;font-weight:900;white-space:nowrap;}' +
      '.sm-cert-pill-live{display:inline-flex;align-items:center;gap:4px;padding:4px 10px;border-radius:999px;background:#fef3c7;color:#b45309;border:1px solid #f59e0b;font-size:0.72rem;font-weight:900;white-space:nowrap;}' +
      '.sm-cert-pill-wait{display:inline-flex;align-items:center;padding:4px 10px;border-radius:999px;background:#f1f5f9;color:#64748b;border:1px solid #cbd5e1;font-size:0.72rem;font-weight:800;white-space:nowrap;}' +
      '.sm-cert-empty{text-align:center;padding:34px 16px;background:#ffffff;border:1.5px dashed #cbd5e1;border-radius:14px;color:#64748b;font-size:0.88rem;font-weight:700;}' +

      /* Modal แก้ไขคะแนน */
      '.sm-ce-backdrop{position:fixed;inset:0;z-index:10030;background:rgba(2,6,23,0.68);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;}' +
      '.sm-ce-box{background:#ffffff;border:1.5px solid #cbd5e1;border-radius:16px;width:100%;max-width:440px;overflow:hidden;box-shadow:0 24px 54px rgba(2,6,23,0.35);}' +
      '.sm-ce-head{background:linear-gradient(135deg,#0b1324 0%,#1e3a8a 100%);color:#ffffff;padding:13px 16px;display:flex;align-items:center;justify-content:space-between;}' +
      '.sm-ce-body{padding:16px;display:flex;flex-direction:column;gap:10px;}' +
      '.sm-ce-row{display:grid;grid-template-columns:64px 1fr 22px 1fr 34px;gap:8px;align-items:center;}' +
      '.sm-ce-inp{height:36px;text-align:center;border:1.5px solid #cbd5e1;border-radius:9px;font-size:0.95rem;font-weight:900;color:#0f172a;}' +
      '.sm-ce-foot{padding:12px 16px;background:#f8fafc;border-top:1px solid #e2e8f0;display:flex;justify-content:flex-end;gap:8px;}' +

      /* Responsive บนจอแคบ */
      '@media(max-width:960px){' +
        '.sm-cert-row{grid-template-columns:1fr;gap:8px;padding:10px 12px;}' +
        '.sm-cert-left{flex-direction:row;align-items:center;justify-content:space-between;width:100%;}' +
        '.sm-cert-team.is-right{flex-direction:row;text-align:left;}' +
        '.sm-cert-score{flex-direction:row;gap:10px;}' +
        '.sm-cert-acts{justify-content:flex-end;border-top:1px dashed #e2e8f0;padding-top:8px;}' +
      '}';
    document.head.appendChild(st);
  }

  window.smCertSetTab_ = function(tab) {
    smCertTab_ = tab;
    renderSignatureCertPage_();
  };

  window.smCertSetCat_ = function(cat) {
    smCertCat_ = cat;
    renderSignatureCertPage_();
  };

  window.smCertSetQuery_ = function(q) {
    smCertQuery_ = String(q || '');
    renderSignatureCertPage_();
  };

  window.smCertApproveMatch_ = async function(matchId) {
    const m = findMatchByCode_(matchId);
    if (!m) return;
    const tA = resolveTeamDisplayForCard_(m.teamAId, m.teamA, m.category, '');
    const tB = resolveTeamDisplayForCard_(m.teamBId, m.teamB, m.category, '');
    const wSide = smCertWinnerSide_(m);
    const wLabel = wSide === 'A' ? tA.title : (wSide === 'B' ? tB.title : (m.winnerName || '-'));
    const ok = window.confirm('ยืนยันรับรองผลการแข่งขัน คิว ' + (m.queueOrder || '-') + '?\nผู้ชนะ: ' + wLabel + '\nคะแนน: ' + (m.scoreSummary || '-'));
    if (!ok) return;
    try {
      await API.certifyMatchResult(matchId, m.rank || '');
      if (typeof renderAllViews === 'function') renderAllViews();
      renderSignatureCertPage_();
      if (typeof showToast === 'function') showToast('รับรองผลคิว ' + (m.queueOrder || '-') + ' เรียบร้อยแล้ว', 'success');
    } catch (err) {
      if (typeof showToast === 'function') showToast('รับรองผลไม่สำเร็จ: ' + (err.message || err), 'error');
    }
  };

  window.smCertUnlockMatch_ = async function(matchId) {
    const m = findMatchByCode_(matchId);
    if (!m) return;
    if (!window.confirm('ต้องการปลดล็อกผลการแข่งขัน คิว ' + (m.queueOrder || '-') + ' เพื่อแก้ไขใช่หรือไม่?')) return;
    try {
      await API.unlockCertifiedMatch(matchId);
      if (typeof renderAllViews === 'function') renderAllViews();
      renderSignatureCertPage_();
      if (typeof showToast === 'function') showToast('ปลดล็อกคิว ' + (m.queueOrder || '-') + ' แล้ว', 'warning');
    } catch (err) {
      if (typeof showToast === 'function') showToast('ปลดล็อกไม่สำเร็จ: ' + (err.message || err), 'error');
    }
  };

  window.smCertOpenEditModal_ = function(matchId) {
    const m = findMatchByCode_(matchId);
    if (!m) return;
    const old = document.getElementById('smCertEditModal');
    if (old) old.remove();

    const tA = resolveTeamDisplayForCard_(m.teamAId, m.teamA, m.category, '');
    const tB = resolveTeamDisplayForCard_(m.teamBId, m.teamB, m.category, '');
    const sc = extractLiveSetScores_(m);
    const games = sc.games.length ? sc.games.map(function(g) { return { a: g.a, b: g.b }; }) : [{ a: 0, b: 0 }];

    const wrap = document.createElement('div');
    wrap.id = 'smCertEditModal';
    wrap.className = 'sm-ce-backdrop';
    wrap.onclick = function(e) { if (e.target === wrap) wrap.remove(); };

    const renderRows = function() {
      const box = wrap.querySelector('#smCeRows');
      if (!box) return;
      box.innerHTML = games.map(function(g, idx) {
        return '<div class="sm-ce-row">' +
          '<span style="font-size:0.8rem;font-weight:800;color:#475569;">เกมที่ ' + (idx + 1) + '</span>' +
          '<input type="number" min="0" max="50" class="sm-ce-inp" data-side="a" data-idx="' + idx + '" value="' + Number(g.a || 0) + '">' +
          '<span style="text-align:center;font-weight:900;color:#94a3b8;">–</span>' +
          '<input type="number" min="0" max="50" class="sm-ce-inp" data-side="b" data-idx="' + idx + '" value="' + Number(g.b || 0) + '">' +
          (games.length > 1
            ? '<button type="button" class="sm-cert-btn-edit" style="color:#dc2626;border-color:#fca5a5;" data-del="' + idx + '">✕</button>'
            : '<span></span>') +
        '</div>';
      }).join('');
      box.querySelectorAll('.sm-ce-inp').forEach(function(inp) {
        inp.addEventListener('input', function() {
          games[Number(inp.dataset.idx)][inp.dataset.side] = Math.max(0, Number(inp.value || 0));
        });
      });
      box.querySelectorAll('[data-del]').forEach(function(btn) {
        btn.addEventListener('click', function() {
          games.splice(Number(btn.dataset.del), 1);
          renderRows();
        });
      });
    };

    wrap.innerHTML =
      '<div class="sm-ce-box">' +
        '<div class="sm-ce-head">' +
          '<div style="font-size:0.94rem;font-weight:900;">✏️ แก้ไขคะแนน — คิว ' + escHtml_(m.queueOrder || '-') + '</div>' +
          '<button type="button" class="sbo-btn" onclick="document.getElementById(\'smCertEditModal\').remove()">✕</button>' +
        '</div>' +
        '<div class="sm-ce-body">' +
          '<div style="display:grid;grid-template-columns:64px 1fr 22px 1fr 34px;gap:8px;text-align:center;font-size:0.78rem;font-weight:900;color:#0f172a;">' +
            '<span></span><span style="color:#0284c7;">' + escHtml_(tA.title) + '</span><span>VS</span><span style="color:#b45309;">' + escHtml_(tB.title) + '</span><span></span>' +
          '</div>' +
          '<div id="smCeRows" style="display:flex;flex-direction:column;gap:8px;"></div>' +
          '<button type="button" id="smCeAddSet" class="btn btn-outline btn-sm" style="align-self:flex-start;">+ เพิ่มเกม</button>' +
        '</div>' +
        '<div class="sm-ce-foot">' +
          '<button type="button" class="btn btn-outline btn-sm" onclick="document.getElementById(\'smCertEditModal\').remove()">ยกเลิก</button>' +
          '<button type="button" id="smCeSaveBtn" class="sm-cert-btn-ok">💾 บันทึกคะแนน</button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(wrap);
    renderRows();

    wrap.querySelector('#smCeAddSet').onclick = function() {
      if (games.length >= 5) return;
      games.push({ a: 0, b: 0 });
      renderRows();
    };

    wrap.querySelector('#smCeSaveBtn').onclick = async function() {
      const btn = wrap.querySelector('#smCeSaveBtn');
      btn.disabled = true;
      btn.textContent = '⏳ กำลังบันทึก...';
      try {
        await API.adminEditMatchScore({ matchId: matchId, games: games });
        wrap.remove();
        if (typeof renderAllViews === 'function') renderAllViews();
        renderSignatureCertPage_();
        if (typeof showToast === 'function') showToast('อัปเดตคะแนนคิว ' + (m.queueOrder || '-') + ' เรียบร้อยแล้ว', 'success');
      } catch (err) {
        if (typeof showToast === 'function') showToast('บันทึกคะแนนไม่สำเร็จ: ' + (err.message || err), 'error');
        btn.disabled = false;
        btn.textContent = '💾 บันทึกคะแนน';
      }
    };
  };

  function renderSignatureCertPage_() {
    installSignatureCertStyles_();
    const page = findCertPageEl_();
    if (!page || typeof DB === 'undefined' || !Array.isArray(DB.matches)) return;

    // ซ่อนตารางเดิมในหน้านี้
    Array.from(page.children).forEach(function(child) {
      if (child.id === 'smCertRoot' || child.classList.contains('page-header')) return;
      if (child.querySelector('table') || child.tagName === 'TABLE' || child.classList.contains('card')) {
        child.classList.add('sm-cert-legacy-hide');
      }
    });

    let root = document.getElementById('smCertRoot');
    if (!root) {
      root = document.createElement('div');
      root.id = 'smCertRoot';
      const header = page.querySelector('.page-header');
      if (header && header.nextSibling) page.insertBefore(root, header.nextSibling);
      else page.appendChild(root);
    }

    const all = DB.matches.filter(function(m) {
      return m.teamA !== 'BYE' && m.teamB !== 'BYE' && String(m.scoreSummary || '').indexOf('BYE') === -1;
    });

    const cntPending = all.filter(function(m) { return m.status === 'Finished' && !smCertIsCertified_(m); }).length;
    const cntCert = all.filter(function(m) { return smCertIsCertified_(m); }).length;
    const cntLive = all.filter(function(m) { return m.status === 'Live'; }).length;
    const cntAll = all.length;

    const q = smCertQuery_.trim().toLowerCase();
    const filtered = all.filter(function(m) {
      const isCert = smCertIsCertified_(m);
      if (smCertTab_ === 'PENDING' && !(m.status === 'Finished' && !isCert)) return false;
      if (smCertTab_ === 'CERTIFIED' && !isCert) return false;
      if (smCertTab_ === 'LIVE' && m.status !== 'Live') return false;
      if (smCertCat_ !== 'ALL' && String(m.category || '').toUpperCase() !== smCertCat_) return false;
      if (q) {
        const tA = resolveTeamDisplayForCard_(m.teamAId, m.teamA, m.category, '');
        const tB = resolveTeamDisplayForCard_(m.teamBId, m.teamB, m.category, '');
        const hay = [
          'คิว ' + (m.queueOrder || ''), m.queueOrder || '', m.court || '', m.category || '',
          tA.title, tA.players, tB.title, tB.players
        ].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    }).sort(function(a, b) {
      const rank = function(m) {
        if (m.status === 'Finished' && !smCertIsCertified_(m)) return 0;
        if (m.status === 'Live') return 1;
        if (m.status === 'Scheduled') return 2;
        return 3;
      };
      return rank(a) - rank(b) || (Number(a.queueOrder) || 9999) - (Number(b.queueOrder) || 9999);
    });

    const isAdminOrRef = !!(typeof currentUser !== 'undefined' && currentUser &&
      (currentUser.role === 'ADMIN' || currentUser.role === 'REFEREE' || currentUser.role === 'MANAGER'));

    const catOpts = '<option value="ALL"' + (smCertCat_ === 'ALL' ? ' selected' : '') + '>ทุกประเภท</option>' +
      (DB.categories || []).map(function(c) {
        const code = String(c.code || '').toUpperCase();
        return '<option value="' + escHtml_(code) + '"' + (smCertCat_ === code ? ' selected' : '') + '>' + escHtml_(code) + '</option>';
      }).join('');

    const rowsHtml = filtered.length
      ? filtered.map(function(m) {
          const isCert = smCertIsCertified_(m);
          const isPending = m.status === 'Finished' && !isCert;
          const isLive = m.status === 'Live';
          const rowCls = isPending ? ' is-pending' : (isLive ? ' is-live' : (isCert ? ' is-certified' : ''));

          const catCode = String(m.category || '').toUpperCase();
          const cIdx = getCategoryColorIdx_(catCode);
          const tA = resolveTeamDisplayForCard_(m.teamAId, m.teamA, m.category, '');
          const tB = resolveTeamDisplayForCard_(m.teamBId, m.teamB, m.category, '');
          const sc = extractLiveSetScores_(m);
          const wSide = (m.status === 'Finished' || isCert) ? smCertWinnerSide_(m) : '';
          const safeMid = String(m.matchId || '').replace(/'/g, "\\'");

          const renderSide = function(t, isRight, isWin) {
            const avs = '<span class="sm-cert-avs"><img src="' + escHtml_(t.av1) + '" alt="">' + (t.av2 ? '<img src="' + escHtml_(t.av2) + '" alt="">' : '') + '</span>';
            const trophy = isWin ? '<span class="sm-cert-win-ico">🏆</span>' : '';
            const nameHtml = isRight ? (trophy + escHtml_(t.title)) : (escHtml_(t.title) + trophy);
            const subHtml = (t.players && t.players !== t.title) ? '<div class="sm-cert-tplayers">' + escHtml_(t.players) + '</div>' : '';
            return '<div class="sm-cert-team' + (isRight ? ' is-right' : '') + (isWin ? ' is-winner' : '') + '">' +
              avs +
              '<div class="sm-cert-tinfo">' +
                '<div class="sm-cert-tname" title="' + escHtml_(t.title) + '">' + nameHtml + '</div>' +
                subHtml +
              '</div>' +
            '</div>';
          };

          const scoreHtml = '<div class="sm-cert-score' + (m.status === 'Scheduled' ? ' is-muted' : '') + '">' +
            sc.games.map(function(g) { return '<span class="sm-cert-set-line">' + g.a + ' - ' + g.b + '</span>'; }).join('') +
          '</div>';

          let actsHtml = '';
          if (isPending) {
            actsHtml =
              '<button type="button" class="sm-cert-btn-ok" onclick="smCertApproveMatch_(\'' + safeMid + '\')">✓ รับรองผล</button>' +
              '<button type="button" class="sm-cert-btn-edit" title="แก้ไขคะแนน" onclick="smCertOpenEditModal_(\'' + safeMid + '\')">✏️</button>';
          } else if (isCert) {
            actsHtml =
              '<span class="sm-cert-pill-cert">🔒 รับรองแล้ว</span>' +
              (isAdminOrRef ? '<button type="button" class="sm-cert-btn-unlock" title="ปลดล็อกเพื่อแก้ไข" onclick="smCertUnlockMatch_(\'' + safeMid + '\')">🔓 ปลดล็อก</button>' : '');
          } else if (isLive) {
            actsHtml = '<span class="sm-cert-pill-live">● กำลังแข่ง</span>';
          } else {
            actsHtml = '<span class="sm-cert-pill-wait">รอแข่งขัน</span>';
          }

          return '<div class="sm-cert-row' + rowCls + '">' +
            '<div class="sm-cert-left">' +
              '<div class="sm-cert-badges">' +
                '<span class="sm-cert-q">คิว ' + escHtml_(m.queueOrder || '-') + '</span>' +
                (catCode ? '<span class="sm-cert-cat lcc-cat-' + cIdx + '">' + escHtml_(catCode) + '</span>' : '') +
              '</div>' +
              '<span class="sm-cert-court">' + escHtml_(m.court && m.court !== '-' ? m.court : formatRoundLabel_(m)) + '</span>' +
            '</div>' +
            renderSide(tA, false, wSide === 'A') +
            scoreHtml +
            renderSide(tB, true, wSide === 'B') +
            '<div class="sm-cert-acts">' + actsHtml + '</div>' +
          '</div>';
        }).join('')
      : '<div class="sm-cert-empty">' +
          (smCertTab_ === 'PENDING'
            ? '✅ ไม่มีแมตช์ค้างรอรับรองผลในขณะนี้'
            : 'ไม่พบรายการแข่งขันตามเงื่อนไขที่เลือก') +
        '</div>';

    const prevFocus = document.activeElement && document.activeElement.id === 'smCertSearchInp';
    const prevSelStart = prevFocus ? document.activeElement.selectionStart : null;

    root.innerHTML =
      '<div class="sm-cert-toolbar">' +
        '<div class="sm-cert-tabs">' +
          '<button type="button" class="sm-cert-tab' + (smCertTab_ === 'PENDING' ? ' is-active' : '') + '" onclick="smCertSetTab_(\'PENDING\')">⏳ รอรับรอง <span class="sm-cert-tab-cnt">' + cntPending + '</span></button>' +
          '<button type="button" class="sm-cert-tab' + (smCertTab_ === 'CERTIFIED' ? ' is-active' : '') + '" onclick="smCertSetTab_(\'CERTIFIED\')">✅ รับรองแล้ว <span class="sm-cert-tab-cnt">' + cntCert + '</span></button>' +
          '<button type="button" class="sm-cert-tab' + (smCertTab_ === 'LIVE' ? ' is-active' : '') + '" onclick="smCertSetTab_(\'LIVE\')">🏸 กำลังแข่ง <span class="sm-cert-tab-cnt">' + cntLive + '</span></button>' +
          '<button type="button" class="sm-cert-tab' + (smCertTab_ === 'ALL' ? ' is-active' : '') + '" onclick="smCertSetTab_(\'ALL\')">ทั้งหมด <span class="sm-cert-tab-cnt">' + cntAll + '</span></button>' +
        '</div>' +
        '<div class="sm-cert-filters">' +
          '<select class="sm-cert-select" onchange="smCertSetCat_(this.value)">' + catOpts + '</select>' +
          '<input id="smCertSearchInp" type="text" class="sm-cert-search" placeholder="🔍 ค้นหาคิว / ชื่อทีม..." value="' + escHtml_(smCertQuery_) + '" oninput="smCertSetQuery_(this.value)">' +
        '</div>' +
      '</div>' +
      '<div class="sm-cert-list">' + rowsHtml + '</div>';

    if (prevFocus) {
      const inp = document.getElementById('smCertSearchInp');
      if (inp) {
        inp.focus();
        if (prevSelStart !== null) inp.setSelectionRange(prevSelStart, prevSelStart);
      }
    }
  }

  window.addEventListener('DOMContentLoaded', function() {
    setTimeout(renderSignatureCertPage_, 260);
    setTimeout(renderSignatureCertPage_, 850);

    if (typeof window.renderAllViews === 'function' && !window.renderAllViews._sm19Hooked) {
      const orig = window.renderAllViews;
      window.renderAllViews = function() {
        const res = orig.apply(this, arguments);
        renderSignatureCertPage_();
        return res;
      };
      window.renderAllViews._sm19Hooked = true;
    }

    if (typeof window.navigateTo === 'function' && !window.navigateTo._sm19Hooked) {
      const origNav = window.navigateTo;
      window.navigateTo = function() {
        const res = origNav.apply(this, arguments);
        setTimeout(renderSignatureCertPage_, 50);
        return res;
      };
      window.navigateTo._sm19Hooked = true;
    }
  });
/* ---------- 20. Signature Podium & Summary Page (No Duplicate Match Table, A4 Ready) ---------- */
  let smPodiumCat_ = 'ALL';

  function findPodiumPageEl_() {
    const byId = document.getElementById('podiumPage') ||
      document.getElementById('reportPage') ||
      document.getElementById('summaryPage') ||
      document.getElementById('rankingPage');
    if (byId) return byId;
    const pages = document.querySelectorAll('.page, section, div[id*="Page"]');
    for (let i = 0; i < pages.length; i++) {
      const t = (pages[i].querySelector('.page-title, h1, h2') || {}).textContent || '';
      if (t.indexOf('สรุปอันดับ') !== -1 || t.indexOf('Podium') !== -1) return pages[i];
    }
    return null;
  }

  function installSignaturePodiumStyles_() {
    if (document.getElementById('smSigPodiumStyles')) return;
    const st = document.createElement('style');
    st.id = 'smSigPodiumStyles';
    st.textContent =
      '.sm-pod-legacy-hide{display:none !important;}' +
      '#smPodiumRoot{display:flex;flex-direction:column;gap:14px;margin-top:10px;}' +

      /* 4 การ์ดสรุปยอดรวม */
      '.sm-pod-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;}' +
      '.sm-pod-kpi{background:linear-gradient(135deg,#0b1324 0%,#13203d 100%);border:1.5px solid #1e293b;border-radius:14px;padding:12px 14px;color:#f8fafc;display:flex;align-items:center;justify-content:space-between;gap:10px;box-shadow:0 6px 16px rgba(2,6,23,0.12);}' +
      '.sm-pod-kpi-lbl{font-size:0.74rem;font-weight:700;color:#94a3b8;}' +
      '.sm-pod-kpi-val{font-size:1.35rem;font-weight:900;color:#facc15;line-height:1.15;margin-top:2px;font-variant-numeric:tabular-nums;}' +
      '.sm-pod-kpi-ico{width:38px;height:38px;border-radius:11px;background:rgba(250,204,21,0.12);border:1px solid rgba(250,204,21,0.3);display:flex;align-items:center;justify-content:center;font-size:1.15rem;flex-shrink:0;}' +

      /* แถบปุ่มกรองรุ่น */
      '.sm-pod-filterbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}' +
      '.sm-pod-pill{padding:6px 13px;border-radius:999px;background:#ffffff;border:1.5px solid #cbd5e1;color:#334155;font-size:0.78rem;font-weight:800;cursor:pointer;transition:all 0.14s;}' +
      '.sm-pod-pill:hover{border-color:#1e3a8a;color:#0f172a;}' +
      '.sm-pod-pill.is-active{background:linear-gradient(135deg,#0b1324 0%,#1e3a8a 100%);border-color:#facc15;color:#facc15;box-shadow:0 4px 12px rgba(15,23,42,0.2);}' +

      /* การ์ดทำเนียบแต่ละรุ่น */
      '.sm-pod-grid{display:flex;flex-direction:column;gap:14px;}' +
      '.sm-pod-card{background:#ffffff;border:1.5px solid #cbd5e1;border-radius:18px;overflow:hidden;box-shadow:0 10px 26px rgba(15,23,42,0.06);break-inside:avoid;page-break-inside:avoid;}' +
      '.sm-pod-head{background:linear-gradient(135deg,#0b1324 0%,#1e3a8a 100%);padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;border-bottom:2px solid #facc15;}' +
      '.sm-pod-head-left{display:flex;align-items:center;gap:9px;}' +
      '.sm-pod-cat-badge{padding:3px 10px;border-radius:8px;font-size:0.8rem;font-weight:900;}' +
      '.sm-pod-cat-name{font-size:0.96rem;font-weight:900;color:#ffffff;}' +
      '.sm-pod-status{padding:3px 10px;border-radius:999px;font-size:0.72rem;font-weight:800;background:rgba(255,255,255,0.12);color:#e2e8f0;border:1px solid rgba(255,255,255,0.2);}' +
      '.sm-pod-status.is-done{background:rgba(16,185,129,0.2);color:#6ee7b7;border-color:rgba(52,211,153,0.45);}' +

      /* แท่น Podium 3 อันดับ */
      '.sm-pod-stage{display:grid;grid-template-columns:1fr 1.15fr 1fr;gap:12px;align-items:end;padding:18px 16px 16px;background:radial-gradient(circle at 50% 0%,#f8fafc 0%,#ffffff 70%);}' +
      '.sm-pod-slot{display:flex;flex-direction:column;align-items:center;text-align:center;padding:14px 12px;border-radius:14px;border:1.5px solid #e2e8f0;background:#ffffff;position:relative;}' +
      '.sm-pod-slot.is-1{background:linear-gradient(180deg,#fffbeb 0%,#ffffff 55%);border:2px solid #f59e0b;box-shadow:0 12px 26px rgba(245,158,11,0.18);padding:18px 14px;order:2;}' +
      '.sm-pod-slot.is-2{background:linear-gradient(180deg,#f8fafc 0%,#ffffff 55%);border-color:#94a3b8;order:1;}' +
      '.sm-pod-slot.is-3{background:linear-gradient(180deg,#fff7ed 0%,#ffffff 55%);border-color:#fdba74;order:3;}' +
      '.sm-pod-slot.is-empty{opacity:0.62;border-style:dashed;background:#f8fafc;box-shadow:none;}' +

      '.sm-pod-medal{display:inline-flex;align-items:center;gap:4px;padding:3px 10px;border-radius:999px;font-size:0.74rem;font-weight:900;margin-bottom:10px;}' +
      '.sm-pod-slot.is-1 .sm-pod-medal{background:#facc15;color:#0b1324;}' +
      '.sm-pod-slot.is-2 .sm-pod-medal{background:#e2e8f0;color:#1e293b;}' +
      '.sm-pod-slot.is-3 .sm-pod-medal{background:#ffedd5;color:#9a3412;}' +

      '.sm-pod-avs{display:inline-flex;align-items:center;justify-content:center;margin-bottom:8px;}' +
      '.sm-pod-avs img{width:40px;height:40px;border-radius:50%;object-fit:cover;border:2.5px solid #ffffff;box-shadow:0 3px 8px rgba(15,23,42,0.18);background:#e2e8f0;}' +
      '.sm-pod-slot.is-1 .sm-pod-avs img{width:48px;height:48px;border-color:#facc15;}' +
      '.sm-pod-avs img+img{margin-left:-12px;}' +

      '.sm-pod-tname{font-size:0.94rem;font-weight:900;color:#0f172a;line-height:1.2;}' +
      '.sm-pod-slot.is-1 .sm-pod-tname{font-size:1.04rem;color:#0b1324;}' +
      '.sm-pod-tplayers{font-size:0.76rem;font-weight:600;color:#475569;margin-top:2px;line-height:1.25;}' +
      '.sm-pod-joint{margin-top:10px;padding-top:10px;border-top:1px dashed #fed7aa;width:100%;display:flex;flex-direction:column;align-items:center;}' +
      '.sm-pod-wait{font-size:0.78rem;font-weight:700;color:#94a3b8;padding:12px 0;}' +

      '@media(max-width:860px){' +
        '.sm-pod-kpis{grid-template-columns:repeat(2,minmax(0,1fr));}' +
        '.sm-pod-stage{grid-template-columns:1fr;gap:10px;}' +
        '.sm-pod-slot.is-1{order:1;}.sm-pod-slot.is-2{order:2;}.sm-pod-slot.is-3{order:3;}' +
      '}' +

      /* จัดหน้าพิมพ์ A4 */
      '@media print{' +
        '.sidebar, .topbar, .app-topbar, header.topbar, .sm-pod-filterbar, .page-header button{display:none !important;}' +
        'body, .main-content, .page{background:#ffffff !important;padding:0 !important;margin:0 !important;}' +
        '.sm-pod-card{box-shadow:none !important;border:1.5px solid #94a3b8 !important;margin-bottom:12px !important;}' +
        '.sm-pod-head{-webkit-print-color-adjust:exact;print-color-adjust:exact;}' +
        '.sm-pod-kpi,.sm-pod-slot{-webkit-print-color-adjust:exact;print-color-adjust:exact;}' +
      '}';
    document.head.appendChild(st);
  }

  function smExtractCategoryPodium_(catCode, catMatches) {
    const pickTeam = function(m, side) {
      if (!m || !side) return null;
      const id = side === 'A' ? m.teamAId : m.teamBId;
      const raw = side === 'A' ? m.teamA : m.teamB;
      if (!raw || raw === 'BYE') return null;
      return resolveTeamDisplayForCard_(id, raw, catCode, '');
    };
    const loserSide = function(w) { return w === 'A' ? 'B' : (w === 'B' ? 'A' : ''); };

    let first = null, second = null, thirds = [];

    // 1) ดึงจากรอบชิงชนะเลิศ (Final)
    const finalM = catMatches.find(function(m) {
      const r = String(m.round || '').toLowerCase();
      return (r.indexOf('final') !== -1 || r.indexOf('ชิงชนะเลิศ') !== -1) &&
        r.indexOf('semi') === -1 && r.indexOf('quarter') === -1 &&
        r.indexOf('รอง') === -1 && r.indexOf('3rd') === -1 && r.indexOf('อันดับ 3') === -1;
    });
    if (finalM && (finalM.status === 'Finished' || smCertIsCertified_(finalM))) {
      const w = smCertWinnerSide_(finalM);
      if (w) {
        first = pickTeam(finalM, w);
        second = pickTeam(finalM, loserSide(w));
      }
    }

    // 2) ดึงอันดับ 3 จากรอบชิงที่ 3 หรือผู้แพ้รอบรองชนะเลิศ
    const thirdM = catMatches.find(function(m) {
      const r = String(m.round || '').toLowerCase();
      return r.indexOf('3rd') !== -1 || r.indexOf('อันดับ 3') !== -1 || r.indexOf('ชิงที่ 3') !== -1;
    });
    if (thirdM && (thirdM.status === 'Finished' || smCertIsCertified_(thirdM))) {
      const w = smCertWinnerSide_(thirdM);
      if (w) {
        const t3 = pickTeam(thirdM, w);
        if (t3) thirds.push(t3);
      }
    } else {
      const semis = catMatches.filter(function(m) {
        const r = String(m.round || '').toLowerCase();
        return r.indexOf('semi') !== -1 || r.indexOf('รองชนะเลิศ') !== -1;
      });
      semis.forEach(function(sm) {
        if (sm.status === 'Finished' || smCertIsCertified_(sm)) {
          const w = smCertWinnerSide_(sm);
          const t = pickTeam(sm, loserSide(w));
          if (t) thirds.push(t);
        }
      });
    }

    return { first: first, second: second, thirds: thirds };
  }

  window.smPodiumSetCat_ = function(cat) {
    smPodiumCat_ = cat;
    renderSignaturePodiumPage_();
  };

  function renderSignaturePodiumPage_() {
    installSignaturePodiumStyles_();
    const page = findPodiumPageEl_();
    if (!page || typeof DB === 'undefined' || !Array.isArray(DB.matches)) return;

    // ซ่อนกล่อง Podium เดิมและตารางรายงานผลด้านล่างทั้งหมด (คง .page-header ที่มีปุ่ม CSV / พิมพ์ A4 ไว้)
    Array.from(page.children).forEach(function(child) {
      if (child.id === 'smPodiumRoot' || child.classList.contains('page-header')) return;
      child.classList.add('sm-pod-legacy-hide');
    });

    let root = document.getElementById('smPodiumRoot');
    if (!root) {
      root = document.createElement('div');
      root.id = 'smPodiumRoot';
      const header = page.querySelector('.page-header');
      if (header && header.nextSibling) page.insertBefore(root, header.nextSibling);
      else page.appendChild(root);
    }

    const allMatches = DB.matches.filter(function(m) {
      return m.teamA !== 'BYE' && m.teamB !== 'BYE' && String(m.scoreSummary || '').indexOf('BYE') === -1;
    });
    const cats = (DB.categories && DB.categories.length)
      ? DB.categories
      : Array.from(new Set(allMatches.map(function(m) { return String(m.category || '').toUpperCase(); }).filter(Boolean)))
          .map(function(code) { return { code: code, name: code }; });

    const doneCnt = allMatches.filter(function(m) { return m.status === 'Finished' || smCertIsCertified_(m); }).length;
    const certCnt = allMatches.filter(function(m) { return smCertIsCertified_(m); }).length;
    const totalShuttles = allMatches.reduce(function(sum, m) {
      const st = safeParseState_(m.liveJson);
      const n = Number(st.shuttles || 0);
      return sum + (m.status === 'Scheduled' ? 0 : (isNaN(n) ? 0 : n));
    }, 0);

    const visibleCats = smPodiumCat_ === 'ALL'
      ? cats
      : cats.filter(function(c) { return String(c.code || '').toUpperCase() === smPodiumCat_; });

    const renderTeamBlock = function(t) {
      return '<div class="sm-pod-avs"><img src="' + escHtml_(t.av1) + '" alt="">' + (t.av2 ? '<img src="' + escHtml_(t.av2) + '" alt="">' : '') + '</div>' +
        '<div class="sm-pod-tname">' + escHtml_(t.title) + '</div>' +
        (t.players && t.players !== t.title ? '<div class="sm-pod-tplayers">' + escHtml_(t.players) + '</div>' : '');
    };

    const cardsHtml = visibleCats.map(function(c) {
      const code = String(c.code || '').toUpperCase();
      const cIdx = getCategoryColorIdx_(code);
      const catMs = allMatches.filter(function(m) { return String(m.category || '').toUpperCase() === code; });
      const pod = smExtractCategoryPodium_(code, catMs);
      const isComplete = !!(pod.first && pod.second);

      const slot1 = '<div class="sm-pod-slot is-1' + (!pod.first ? ' is-empty' : '') + '">' +
        '<span class="sm-pod-medal">🥇 ชนะเลิศ</span>' +
        (pod.first ? renderTeamBlock(pod.first) : '<div class="sm-pod-wait">รอผลรอบชิงชนะเลิศ</div>') +
      '</div>';

      const slot2 = '<div class="sm-pod-slot is-2' + (!pod.second ? ' is-empty' : '') + '">' +
        '<span class="sm-pod-medal">🥈 รองชนะเลิศอันดับ 1</span>' +
        (pod.second ? renderTeamBlock(pod.second) : '<div class="sm-pod-wait">รอผลรอบชิงชนะเลิศ</div>') +
      '</div>';

      const slot3 = '<div class="sm-pod-slot is-3' + (!pod.thirds.length ? ' is-empty' : '') + '">' +
        '<span class="sm-pod-medal">🥉 รองชนะเลิศอันดับ 2' + (pod.thirds.length > 1 ? ' (ร่วม)' : '') + '</span>' +
        (pod.thirds.length
          ? pod.thirds.map(function(t, i) {
              return i === 0 ? renderTeamBlock(t) : '<div class="sm-pod-joint">' + renderTeamBlock(t) + '</div>';
            }).join('')
          : '<div class="sm-pod-wait">รอผลรอบรองชนะเลิศ</div>') +
      '</div>';

      return '<div class="sm-pod-card">' +
        '<div class="sm-pod-head">' +
          '<div class="sm-pod-head-left">' +
            '<span class="sm-pod-cat-badge lcc-cat-' + cIdx + '">' + escHtml_(code) + '</span>' +
            '<span class="sm-pod-cat-name">' + escHtml_(c.name || code) + '</span>' +
          '</div>' +
          '<span class="sm-pod-status' + (isComplete ? ' is-done' : '') + '">' + (isComplete ? '🏆 สรุปผลครบแล้ว' : '⏳ กำลังแข่งขัน') + '</span>' +
        '</div>' +
        '<div class="sm-pod-stage">' + slot2 + slot1 + slot3 + '</div>' +
      '</div>';
    }).join('');

    const filterHtml = '<div class="sm-pod-filterbar">' +
      '<button type="button" class="sm-pod-pill' + (smPodiumCat_ === 'ALL' ? ' is-active' : '') + '" onclick="smPodiumSetCat_(\'ALL\')">🏆 ทุกประเภท (' + cats.length + ')</button>' +
      cats.map(function(c) {
        const code = String(c.code || '').toUpperCase();
        return '<button type="button" class="sm-pod-pill' + (smPodiumCat_ === code ? ' is-active' : '') + '" onclick="smPodiumSetCat_(\'' + escHtml_(code) + '\')">' + escHtml_(code) + '</button>';
      }).join('') +
    '</div>';

    root.innerHTML =
      '<div class="sm-pod-kpis">' +
        '<div class="sm-pod-kpi"><div><div class="sm-pod-kpi-lbl">ประเภทการแข่งขัน</div><div class="sm-pod-kpi-val">' + cats.length + ' รุ่น</div></div><div class="sm-pod-kpi-ico">🏷️</div></div>' +
        '<div class="sm-pod-kpi"><div><div class="sm-pod-kpi-lbl">แข่งจบแล้ว / ทั้งหมด</div><div class="sm-pod-kpi-val">' + doneCnt + ' / ' + allMatches.length + '</div></div><div class="sm-pod-kpi-ico">🏸</div></div>' +
        '<div class="sm-pod-kpi"><div><div class="sm-pod-kpi-lbl">รับรองผลแล้ว</div><div class="sm-pod-kpi-val">' + certCnt + ' คู่</div></div><div class="sm-pod-kpi-ico">✅</div></div>' +
        '<div class="sm-pod-kpi"><div><div class="sm-pod-kpi-lbl">ลูกแบดที่ใช้รวม</div><div class="sm-pod-kpi-val">' + totalShuttles + ' ลูก</div></div><div class="sm-pod-kpi-ico">🪶</div></div>' +
      '</div>' +
      filterHtml +
      '<div class="sm-pod-grid">' + (cardsHtml || '<div class="sm-cert-empty">ยังไม่มีข้อมูลประเภทการแข่งขัน</div>') + '</div>';
  }

  window.addEventListener('DOMContentLoaded', function() {
    setTimeout(renderSignaturePodiumPage_, 280);
    setTimeout(renderSignaturePodiumPage_, 900);

    if (typeof window.renderAllViews === 'function' && !window.renderAllViews._sm20Hooked) {
      const orig = window.renderAllViews;
      window.renderAllViews = function() {
        const res = orig.apply(this, arguments);
        renderSignaturePodiumPage_();
        return res;
      };
      window.renderAllViews._sm20Hooked = true;
    }

   if (typeof window.navigateTo === 'function' && !window.navigateTo._sm20Hooked) {
      const origNav = window.navigateTo;
      window.navigateTo = function() {
        const res = origNav.apply(this, arguments);
        setTimeout(renderSignaturePodiumPage_, 50);
        return res;
      };
      window.navigateTo._sm20Hooked = true;
    }
  });
})();

/* ==========================================================================
   BAD WEB — AUTO SORT PLAYERS + STATUS TIMESTAMPS + CLEAN QUEUE NUMBER
   ========================================================================== */
(function () {
  let teamMetaMap = new Map();
  let lastFetchAt = 0;
  let isApplying = false;

  // 1) เพิ่มสไตล์เลขคิวแบบตัวเลขเด่น (ไม่มี #) และแถบเวลาแบบกะทัดรัด
  if (!document.getElementById('bwPlayerSortMetaStyle')) {
    const st = document.createElement('style');
    st.id = 'bwPlayerSortMetaStyle';
    st.textContent = `
      #playersCardsGrid .bw-qnum-clean {
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        min-width: 30px !important;
        height: 26px !important;
        padding: 0 8px !important;
        border-radius: 8px !important;
        font-family: 'Inter', 'Prompt', sans-serif !important;
        font-size: 0.96rem !important;
        font-weight: 900 !important;
        line-height: 1 !important;
        letter-spacing: -0.02em !important;
        font-variant-numeric: tabular-nums !important;
      }
      .bw-status-time-row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 6px;
        font-size: 0.72rem;
        font-weight: 600;
        color: #64748b;
      }
      .bw-time-chip {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        padding: 2px 7px;
        border-radius: 6px;
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        font-variant-numeric: tabular-nums;
      }
      .bw-time-chip.is-pass { color: #047857; background: #ecfdf5; border-color: #a7f3d0; }
      .bw-time-chip.is-paid { color: #1d4ed8; background: #eff6ff; border-color: #bfdbfe; }
      .bw-time-chip.is-fail { color: #b91c1c; background: #fef2f2; border-color: #fecaca; }
    `;
    document.head.appendChild(st);
  }

  function formatShortThaiDateTime_(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${dd}/${mm} ${hh}:${mi}`;
  }

  async function fetchTeamTimes_(force = false) {
    const now = Date.now();
    if (!force && now - lastFetchAt < 4000 && teamMetaMap.size > 0) return;
    const client = window.sb || window.supabaseClient || (window.supabase && window.SUPABASE_CONFIG
      ? window.supabase.createClient(window.SUPABASE_CONFIG.url, window.SUPABASE_CONFIG.anonKey)
      : null);
    if (!client) return;

    const params = new URLSearchParams(location.search);
    const tid = params.get('t') || localStorage.getItem('BADWEB_ACTIVE_TOURNAMENT_ID') || '';
    try {
      let q = client.from('teams').select('id, team_code, verify_status, payment_status, verified_at, paid_at');
      if (tid) q = q.eq('tournament_id', tid);
      const { data, error } = await q;
      if (error || !Array.isArray(data)) return;
      const next = new Map();
      data.forEach(r => {
        if (r.team_code) next.set(String(r.team_code).trim().toUpperCase(), r);
      });
      teamMetaMap = next;
      lastFetchAt = now;
    } catch (e) {}
  }

  function extractTeamCodeFromCard_(card) {
    const txt = card.textContent || '';
    const m = txt.match(/[A-Za-z0-9/+-]+-\d{2,4}/);
    return m ? m[0].trim().toUpperCase() : '';
  }

 function getCardRank_(card, meta) {
    const selects = card.querySelectorAll('select');
    const txt = selects.length > 0
      ? Array.from(selects).map(s => (s.options[s.selectedIndex]?.textContent || s.value || '')).join(' ')
      : (card.textContent || '').replace(/\s+/g, ' ');

    const vStat = meta ? String(meta.verify_status || '').toUpperCase() : '';
    const pStat = meta ? String(meta.payment_status || '').toUpperCase() : '';

    const isFail = vStat ? (vStat === 'REJECTED') : (txt.includes('ไม่ผ่าน') || txt.includes('ถอนตัว'));
    const isPass = vStat ? (vStat === 'VERIFIED') : (!isFail && txt.includes('ผ่าน'));
    const isPaid = pStat ? (pStat === 'PAID') : txt.includes('ชำระเงินแล้ว');

    if (isPass && isPaid) return 1;
    if (isPass && !isPaid) return 2;
    if (isFail) return 4;
    return 3;
  }

  function applySortAndTimestamps_() {
    const grid = document.getElementById('playersCardsGrid');
    if (!grid || isApplying) return;
    const cards = Array.from(grid.children);
    if (!cards.length) return;

    isApplying = true;
    try {
      const decorated = cards.map((card, idx) => {
        const code = extractTeamCodeFromCard_(card);
        const meta = code ? teamMetaMap.get(code) : null;
        const rank = getCardRank_(card, meta);
        const vTime = meta && meta.verified_at ? new Date(meta.verified_at).getTime() : 0;
        return { card, idx, meta, rank, vTime };
      });

      // เรียงตามกลุ่ม (1->2->3->4) และในกลุ่มเดียวกันเรียงตามเวลาประเมินผ่านก่อนอยู่บนสุด
      decorated.sort((a, b) => {
        if (a.rank !== b.rank) return a.rank - b.rank;
        if (a.vTime !== b.vTime) return a.vTime - b.vTime;
        return a.idx - b.idx;
      });

      // จัดเรียง DOM + รันเลขคิวใหม่แบบไม่มี # + แสดงเวลา
      decorated.forEach((item, newIdx) => {
        const { card, meta, rank } = item;
        grid.appendChild(card);

        // 1) ปรับเลขคิวเป็นตัวเลขเด่น ๆ ไม่มี #
        card.querySelectorAll('span, div').forEach(el => {
          if (el.children.length > 0) return;
          const raw = (el.textContent || '').trim();
          if (/^#?\d+$/.test(raw) && (raw.startsWith('#') || el.classList.contains('bw-qnum-clean'))) {
            el.textContent = String(newIdx + 1);
            el.classList.add('bw-qnum-clean');
          }
        });

        // 2) แสดงเวลาประเมิน และเวลาชำระเงิน (ถ้ามี)
        const oldRow = card.querySelector('.bw-status-time-row');
        if (oldRow) oldRow.remove();

        if (meta && (meta.verified_at || meta.paid_at)) {
          const chips = [];
          if (meta.verified_at) {
            const tStr = formatShortThaiDateTime_(meta.verified_at);
            if (rank === 4) {
              chips.push(`<span class="bw-time-chip is-fail">✕ ไม่ผ่าน ${tStr}</span>`);
            } else {
              chips.push(`<span class="bw-time-chip is-pass">✓ ผ่าน ${tStr}</span>`);
            }
          }
          if (meta.paid_at && meta.payment_status === 'PAID') {
            chips.push(`<span class="bw-time-chip is-paid">💳 ชำระ ${formatShortThaiDateTime_(meta.paid_at)}</span>`);
          }
          if (chips.length) {
            const row = document.createElement('div');
            row.className = 'bw-status-time-row';
            row.innerHTML = chips.join('');
            card.appendChild(row);
          }
        }
      });
    } finally {
      isApplying = false;
    }
  }

  async function refreshAndApply_(force = false) {
    await fetchTeamTimes_(force);
    applySortAndTimestamps_();
  }

  window.addEventListener('DOMContentLoaded', () => {
    const grid = document.getElementById('playersCardsGrid');
    if (grid) {
      new MutationObserver(() => {
        if (!isApplying) refreshAndApply_(false);
      }).observe(grid, { childList: true });
    }
    refreshAndApply_(true);
    setTimeout(() => refreshAndApply_(true), 1000);
  });

  // รีเฟรชเวลาใหม่ทุกครั้งที่แอดมินคลิกเปลี่ยนสถานะในหน้านี้
  document.addEventListener('click', (e) => {
    if (e.target && e.target.closest('#playersCardsGrid button, #playersCardsGrid select')) {
      setTimeout(() => refreshAndApply_(true), 900);
    }
  });
})();

/* ==========================================================================
   BAD WEB — SCHEDULE PAGE COMPACT UPGRADE (TOOLS MENU + SLIM KPI + CARD MORE)
   ========================================================================== */
(function () {
  if (!document.getElementById('bwScheduleCompactUpgradeStyle')) {
    const st = document.createElement('style');
    st.id = 'bwScheduleCompactUpgradeStyle';
    st.textContent = `
      /* 1) บีบแถบ KPI ด้านบนให้บางและประหยัดพื้นที่แนวตั้ง */
      #schedulePage .tl-kpi-strip {
        padding: 4px 8px !important;
        margin-bottom: 10px !important;
      }
      #schedulePage .tl-kpi-item {
        padding: 6px 12px !important;
        display: flex !important;
        flex-direction: row !important;
        align-items: baseline !important;
        gap: 8px !important;
        flex-wrap: wrap !important;
      }
      #schedulePage .tl-kpi-num {
        font-size: 1.18rem !important;
        line-height: 1.1 !important;
      }
      #schedulePage .tl-kpi-label {
        font-size: 0.75rem !important;
      }
      #schedulePage .tl-progress-track {
        width: 100% !important;
        margin-top: 4px !important;
        height: 6px !important;
      }

      /* 2) ปุ่มเมนูรวม "⚙️ เครื่องมือ" ส่วนหัวตารางแข่ง */
      .bw-sched-tools-wrap {
        position: relative;
        display: inline-flex;
        align-items: center;
      }
      .bw-sched-tools-btn {
        display: inline-flex !important;
        align-items: center !important;
        gap: 6px !important;
        min-height: 36px !important;
        padding: 0 13px !important;
        border-radius: 10px !important;
        background: #ffffff !important;
        color: #0f172a !important;
        border: 1.5px solid #cbd5e1 !important;
        font-size: 0.82rem !important;
        font-weight: 800 !important;
        cursor: pointer !important;
      }
      .bw-sched-tools-btn:hover {
        border-color: #1e3a8a !important;
        background: #f8fafc !important;
      }
      .bw-sched-tools-menu {
        display: none;
        position: absolute;
        top: calc(100% + 6px);
        right: 0;
        min-width: 210px;
        background: #ffffff;
        border: 1.5px solid #cbd5e1;
        border-radius: 12px;
        padding: 6px;
        box-shadow: 0 14px 32px rgba(15, 23, 42, 0.16);
        z-index: 200;
        flex-direction: column;
        gap: 4px;
      }
      .bw-sched-tools-menu.open {
        display: flex;
      }
      .bw-sched-tools-menu > button {
        width: 100% !important;
        justify-content: flex-start !important;
        text-align: left !important;
        border: none !important;
        background: transparent !important;
        color: #0f172a !important;
        box-shadow: none !important;
        padding: 8px 10px !important;
        min-height: 34px !important;
        border-radius: 8px !important;
        font-size: 0.8rem !important;
        font-weight: 700 !important;
      }
      .bw-sched-tools-menu > button:hover {
        background: #f1f5f9 !important;
      }

      /* 3) กระชับกล่องเลือกกรรมการในการ์ด และเปิด overflow ให้เมนู ⋮ ลอยพ้นขอบการ์ดได้ */
      #scheduleTimelineContainer .match-card-tl {
        overflow: visible !important;
      }
      #scheduleTimelineContainer .mc-assign-box {
        padding: 5px 8px !important;
        gap: 4px !important;
      }

      /* 4) จัดปุ่มท้ายการ์ดให้อยู่ 1 แถว + ปุ่มเมนู ⋮ */
      #scheduleTimelineContainer .mc-foot-actions-only {
        flex-wrap: nowrap !important;
        gap: 5px !important;
      }
      .bw-mc-more-wrap {
        position: relative;
        display: inline-flex;
        align-items: center;
      }
      .bw-mc-more-btn {
        width: 30px !important;
        height: 28px !important;
        min-height: 28px !important;
        padding: 0 !important;
        border-radius: 8px !important;
        background: #f8fafc !important;
        border: 1.5px solid #cbd5e1 !important;
        color: #334155 !important;
        font-size: 1rem !important;
        font-weight: 900 !important;
        line-height: 1 !important;
        cursor: pointer !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
      }
      .bw-mc-more-btn:hover {
        background: #e2e8f0 !important;
        color: #0f172a !important;
      }
      .bw-mc-more-menu {
        display: none;
        position: absolute;
        bottom: calc(100% + 6px);
        right: 0;
        min-width: 155px;
        background: #ffffff;
        border: 1.5px solid #cbd5e1;
        border-radius: 11px;
        padding: 5px;
        box-shadow: 0 12px 28px rgba(15, 23, 42, 0.18);
        z-index: 220;
        flex-direction: column;
        gap: 4px;
      }
      .bw-mc-more-menu.open {
        display: flex;
      }
      .bw-mc-more-menu > button {
        width: 100% !important;
        height: auto !important;
        min-height: 30px !important;
        padding: 5px 9px !important;
        margin: 0 !important;
        justify-content: flex-start !important;
        text-align: left !important;
        border-radius: 7px !important;
        font-size: 0.76rem !important;
        font-weight: 700 !important;
      }
    `;
    document.head.appendChild(st);
  }

  function closeAllSchedMenus_() {
    document.querySelectorAll('.bw-sched-tools-menu.open, .bw-mc-more-menu.open').forEach(function (m) {
      m.classList.remove('open');
    });
  }

  document.addEventListener('click', function (e) {
    if (!e.target.closest('.bw-sched-tools-wrap, .bw-mc-more-wrap')) {
      closeAllSchedMenus_();
    }
  });

  function compactScheduleHeaderTools_() {
    const header = document.querySelector('#schedulePage .page-header');
    if (!header) return;
    const btnBar = header.querySelector('.sm-nav-bar-styled') || header.children[1];
    if (!btnBar) return;

    let wrap = btnBar.querySelector('.bw-sched-tools-wrap');
    let menu = wrap ? wrap.querySelector('.bw-sched-tools-menu') : null;
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'bw-sched-tools-wrap';
      wrap.innerHTML =
        '<button type="button" class="bw-sched-tools-btn">⚙️ เครื่องมือ ▾</button>' +
        '<div class="bw-sched-tools-menu"></div>';
      menu = wrap.querySelector('.bw-sched-tools-menu');
      wrap.querySelector('.bw-sched-tools-btn').addEventListener('click', function (e) {
        e.stopPropagation();
        const isOpen = menu.classList.contains('open');
        closeAllSchedMenus_();
        if (!isOpen) menu.classList.add('open');
      });
      menu.addEventListener('click', function () {
        menu.classList.remove('open');
      });
      btnBar.appendChild(wrap);
    }

    const secondaryKeywords = ['ตั้งค่าวันแข่ง', 'กติกาการแข่ง', 'จัดลำดับบล็อก', 'พิมพ์ตาราง', 'เพิ่มคู่แข่งขัน'];
    Array.from(btnBar.children).forEach(function (el) {
      if (el.tagName !== 'BUTTON') return;
      const txt = (el.textContent || '').trim();
      if (secondaryKeywords.some(function (k) { return txt.indexOf(k) !== -1; })) {
        menu.appendChild(el);
      }
    });
  }

  function compactScheduleCardFooters_() {
    const container = document.getElementById('scheduleTimelineContainer');
    if (!container) return;

    container.querySelectorAll('.mc-foot-actions-only').forEach(function (foot) {
      if (foot.dataset.bwMorePatched === '1') return;
      const btns = Array.from(foot.querySelectorAll(':scope > button'));
      if (btns.length < 5) return; // การ์ดที่จบแล้วมีแค่ 3 ปุ่ม ไม่ต้องยุบ

      const moveList = btns.filter(function (b) {
        const txt = (b.textContent || '').trim();
        return txt.indexOf('ตกค้าง') !== -1 ||
               txt.indexOf('เลื่อน') !== -1 ||
               txt.indexOf('แก้ไข') !== -1 ||
               txt === 'ลบ';
      });
      if (!moveList.length) return;

      foot.dataset.bwMorePatched = '1';
      const wrap = document.createElement('div');
      wrap.className = 'bw-mc-more-wrap';
      wrap.innerHTML =
        '<button type="button" class="bw-mc-more-btn" title="ตัวเลือกเพิ่มเติม">⋮</button>' +
        '<div class="bw-mc-more-menu"></div>';

      const moreBtn = wrap.querySelector('.bw-mc-more-btn');
      const moreMenu = wrap.querySelector('.bw-mc-more-menu');

      moreBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        const isOpen = moreMenu.classList.contains('open');
        closeAllSchedMenus_();
        if (!isOpen) moreMenu.classList.add('open');
      });

      moreMenu.addEventListener('click', function (e) {
        e.stopPropagation();
        moreMenu.classList.remove('open');
      });

      moveList.forEach(function (b) {
        moreMenu.appendChild(b);
      });
      foot.appendChild(wrap);
    });
  }

  window.addEventListener('DOMContentLoaded', function () {
    setTimeout(compactScheduleHeaderTools_, 350);
    setTimeout(compactScheduleHeaderTools_, 950);
    setTimeout(compactScheduleCardFooters_, 400);

    const tl = document.getElementById('scheduleTimelineContainer');
    if (tl) {
      new MutationObserver(function () {
        compactScheduleCardFooters_();
      }).observe(tl, { childList: true, subtree: true });
    }
  });
})();

/* ==========================================================================
   BAD WEB — SCHEDULE QUICK STATUS FILTER BAR (ALL / LIVE / QUEUE / DEFERRED / DONE)
   ========================================================================== */
(function () {
  let activeStatusFilter = 'ALL';

  if (!document.getElementById('bwSchedQuickFilterStyle')) {
    const st = document.createElement('style');
    st.id = 'bwSchedQuickFilterStyle';
    st.textContent = `
      #bwSchedQuickFilterBar {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        margin: 0 0 10px;
      }
      .bw-qf-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 32px;
        padding: 0 12px;
        border-radius: 999px;
        border: 1.5px solid #cbd5e1;
        background: #ffffff;
        color: #334155;
        font-size: 0.78rem;
        font-weight: 800;
        cursor: pointer;
        transition: all 0.14s ease;
      }
      .bw-qf-pill:hover {
        border-color: #1e3a8a;
        background: #f8fafc;
      }
      .bw-qf-pill.active {
        background: #0f172a;
        color: #facc15;
        border-color: #0f172a;
        box-shadow: 0 4px 10px rgba(15, 23, 42, 0.18);
      }
      .bw-qf-cnt {
        padding: 1px 6px;
        border-radius: 999px;
        background: #f1f5f9;
        color: #475569;
        font-size: 0.7rem;
        font-weight: 900;
      }
      .bw-qf-pill.active .bw-qf-cnt {
        background: rgba(250, 204, 21, 0.2);
        color: #facc15;
      }
      #scheduleTimelineContainer .match-card-tl.bw-qf-hidden {
        display: none !important;
      }
    `;
    document.head.appendChild(st);
  }

  function detectCardStatus_(card) {
    const txt = (card.textContent || '').replace(/\s+/g, ' ');
    if (txt.includes('กำลังแข่งขัน')) return 'LIVE';
    if (txt.includes('ตกค้าง') || txt.includes('เลื่อนแข่ง')) return 'DEFERRED';
    if (txt.includes('จบการแข่งขันแล้ว')) return 'DONE';
    return 'QUEUE';
  }

  function applyQuickFilter_() {
    const tl = document.getElementById('scheduleTimelineContainer');
    if (!tl) return;

    const cards = Array.from(tl.querySelectorAll('.match-card-tl'));
    const counts = { ALL: cards.length, LIVE: 0, QUEUE: 0, DEFERRED: 0, DONE: 0 };

    cards.forEach(function (card) {
      const st = detectCardStatus_(card);
      counts[st]++;
      const show = activeStatusFilter === 'ALL' || st === activeStatusFilter;
      card.classList.toggle('bw-qf-hidden', !show);
    });

    const bar = document.getElementById('bwSchedQuickFilterBar');
    if (bar) {
      bar.querySelectorAll('.bw-qf-pill').forEach(function (btn) {
        const key = btn.getAttribute('data-qf');
        btn.classList.toggle('active', key === activeStatusFilter);
        const cntEl = btn.querySelector('.bw-qf-cnt');
        if (cntEl) cntEl.textContent = String(counts[key] || 0);
      });
    }
  }

  function ensureQuickFilterBar_() {
    const page = document.getElementById('schedulePage');
    const tl = document.getElementById('scheduleTimelineContainer');
    if (!page || !tl) return;

    if (!document.getElementById('bwSchedQuickFilterBar')) {
      const bar = document.createElement('div');
      bar.id = 'bwSchedQuickFilterBar';
      bar.innerHTML =
        '<button type="button" class="bw-qf-pill active" data-qf="ALL">ทั้งหมด <span class="bw-qf-cnt">0</span></button>' +
        '<button type="button" class="bw-qf-pill" data-qf="LIVE">🟢 กำลังแข่ง <span class="bw-qf-cnt">0</span></button>' +
        '<button type="button" class="bw-qf-pill" data-qf="QUEUE">⏳ คิวรอ <span class="bw-qf-cnt">0</span></button>' +
        '<button type="button" class="bw-qf-pill" data-qf="DEFERRED">🔴 ตกค้าง <span class="bw-qf-cnt">0</span></button>' +
        '<button type="button" class="bw-qf-pill" data-qf="DONE">✅ จบแล้ว <span class="bw-qf-cnt">0</span></button>';

      bar.addEventListener('click', function (e) {
        const btn = e.target.closest('.bw-qf-pill');
        if (!btn) return;
        activeStatusFilter = btn.getAttribute('data-qf') || 'ALL';
        applyQuickFilter_();
      });

      tl.parentNode.insertBefore(bar, tl);
    }
    applyQuickFilter_();
  }

  window.addEventListener('DOMContentLoaded', function () {
    setTimeout(ensureQuickFilterBar_, 450);
    setTimeout(ensureQuickFilterBar_, 1100);

    const tl = document.getElementById('scheduleTimelineContainer');
    if (tl) {
      new MutationObserver(function () {
        ensureQuickFilterBar_();
      }).observe(tl, { childList: true, subtree: true });
    }
  });
})();

