/* ============================================================================
   BAD WEB — app-core.js (Supabase Edition • ไฟล์หน้าเว็บ 3/4)
   Core State, Supabase Auth/Session, Realtime Sync, 5-Group Menu, Dashboard,
   Settings, Categories/Rules, Players/CSV, Users, Protests & Audit Logs
   ============================================================================ */

const SESSION_STORAGE_KEY = 'BADWEB_SESSION_V2';
const OFFLINE_SCORE_QUEUE_KEY_V2 = 'BWF_OFFLINE_SCORE_QUEUE_V2';

const RULE_PRESETS_V1 = {
  '1x30': { gamesCount: 1, winPoints: 30, deuce: false, maxPoints: 30, switchPoint: 15 },
  '3x15': { gamesCount: 3, winPoints: 15, deuce: true,  maxPoints: 21, switchPoint: 8  },
  '3x21': { gamesCount: 3, winPoints: 21, deuce: true,  maxPoints: 30, switchPoint: 11 }
};

const MENU_GROUPS = [
  {
    key: 'grp_overview',
    title: '1. ภาพรวมการแข่งขัน',
    items: [
      { id: 'overviewPage', icon: '📊', label: 'ภาพรวม Dashboard', roles: ['ADMIN', 'ORGANIZER', 'REFEREE', 'PLAYER', 'VIEWER'] },
      { id: 'tournamentPage', icon: '🏆', label: 'ข้อมูลทัวร์นาเมนต์', roles: ['ADMIN', 'ORGANIZER', 'REFEREE', 'PLAYER', 'VIEWER'] }
    ]
  },
  {
    key: 'grp_prep',
    title: '2. เตรียมการแข่งขัน',
    items: [
      { id: 'settingsPage', icon: '⚙️', label: 'ตั้งค่ารายการ & กติกา', roles: ['ADMIN', 'ORGANIZER'] },
      { id: 'playersPage', icon: '👥', label: 'รายชื่อนักกีฬา / ทีม', roles: ['ADMIN', 'ORGANIZER', 'REFEREE', 'PLAYER'] },
      { id: 'importCsvPage', icon: '📥', label: 'นำเข้าข้อมูล CSV', roles: ['ADMIN', 'ORGANIZER', 'REFEREE'] },
      { id: 'usersPage', icon: '🔐', label: 'ผู้ใช้และสิทธิ์', roles: ['ADMIN'] }
    ]
  },
  {
    key: 'grp_manage',
    title: '3. จัดการแข่งขัน',
    items: [
      { id: 'drawPage', icon: '🎲', label: 'จับสลาก & จัดกลุ่ม', roles: ['ADMIN', 'ORGANIZER', 'REFEREE'] },
      { id: 'bracketPage', icon: '🗂️', label: 'สายการแข่งขัน Bracket', roles: ['ADMIN', 'ORGANIZER', 'REFEREE', 'PLAYER', 'VIEWER'] },
      { id: 'schedulePage', icon: '📅', label: 'ตารางแข่งขัน', roles: ['ADMIN', 'ORGANIZER', 'REFEREE', 'PLAYER', 'VIEWER'] },
      { id: 'courtControlPage', icon: '🏟️', label: 'ควบคุมสนามสด', roles: ['ADMIN', 'ORGANIZER', 'REFEREE', 'PLAYER', 'VIEWER'] },
      { id: 'standingsPage', icon: '📈', label: 'ตารางคะแนนกลุ่ม', roles: ['ADMIN', 'ORGANIZER', 'REFEREE', 'PLAYER', 'VIEWER'] }
    ]
  },
  {
    key: 'grp_control',
    title: '4. ควบคุมการแข่งขัน',
    items: [
      { id: 'liveScorePage', icon: '📺', label: 'จอคะแนนสด (Live TV)', roles: ['ADMIN', 'ORGANIZER', 'REFEREE', 'UMPIRE', 'VIEWER'] },
      { id: 'umpireAssignPage', icon: '⚖️', label: 'มอบหมายกรรมการ', roles: ['ADMIN', 'ORGANIZER', 'REFEREE'] },
      { id: 'umpireMyMatchesPage', icon: '📋', label: 'แมตช์ของฉัน', roles: ['UMPIRE'] },
      { id: 'umpirePage', icon: '🎯', label: 'หน้ากรรมการตัดสิน', roles: ['ADMIN', 'ORGANIZER', 'REFEREE', 'UMPIRE'] },
      { id: 'certifyPage', icon: '🏅', label: 'รับรองผลการแข่งขัน', roles: ['ADMIN', 'ORGANIZER', 'REFEREE'] },
      { id: 'protestsPage', icon: '⚠️', label: 'ระบบประท้วง', roles: ['ADMIN', 'ORGANIZER', 'REFEREE', 'UMPIRE', 'PLAYER'] }
    ]
  },
  {
    key: 'grp_summary',
    title: '5. สรุปผลการแข่งขัน',
    items: [
      { id: 'resultsPage', icon: '🥇', label: 'สรุปอันดับ & รายงาน', roles: ['ADMIN', 'ORGANIZER', 'REFEREE', 'PLAYER', 'VIEWER'] },
      { id: 'statsPage', icon: '📉', label: 'สถิติการแข่งขัน', roles: ['ADMIN', 'ORGANIZER', 'REFEREE', 'PLAYER', 'VIEWER'] },
      { id: 'logsPage', icon: '📝', label: 'ประวัติ & Audit Logs', roles: ['ADMIN', 'ORGANIZER', 'REFEREE'] }
    ]
  }
];

let DB = {
  activeTournamentId: '',
  activeTournament: null,
  users: [],
  players: [],
  teams: [],
  courts: [],
  matches: [],
  protests: [],
  categories: [],
  settings: {},
  appSettings: {},
  tournaments: [],
  auditLogs: [],
  serverTime: '',
  _catById: {},
  _catByCode: {},
  _teamById: {},
  _courtById: {},
  _courtByLabel: {},
  _profileById: {}
};

let currentUser = null;
let currentPageId = 'overviewPage';
let activeUmpireMatchId = '';
let liveScoreBgColor = '#0b1120';
let lastGeneratedDrawMatches = [];
let activeBracketHalf = 'A';
let syncInterval = null;
let realtimeChannel = null;
let realtimeDebounceTimer = null;
let pendingWrites = 0;
let lastScoreActionTime = 0;
let saveDebounceTimer = null;
let isSavingNow = false;

let matchUndoHistory = {};
let activeTimerAlert = null;
let intervalCountdownSec = 0;
let intervalTimerObj = null;

let UMPIRES_CACHE = [];
let UMPIRE_MY_MATCHES = [];
let ACTIVE_UMPIRE_MATCH = null;

let currentPlayersCat = 'ALL';
let currentStandingsCat = 'ALL';
let currentScheduleViewMode = 'TIME';
let activeLogTab = 'AUDIT';
let auditLogsCache = [];
let umpireLogsCache = [];
let currentPlayersKpiFilter_ = 'ALL';

function getSb_() {
  if (window.sb) return window.sb;
  throw new Error('ไม่พบการเชื่อมต่อ Supabase กรุณาตรวจไฟล์ supabase-config.js');
}

function nowTimeStr_() {
  return new Date().toLocaleTimeString('th-TH', { hour12: false });
}

function mapVerifyDbToUi_(val, teamStatus) {
  if (String(teamStatus || '').toLowerCase() === 'withdrawn') return 'ถอนตัว';
  const v = String(val || 'PENDING').toUpperCase();
  if (v === 'VERIFIED') return 'ผ่าน';
  if (v === 'REJECTED') return 'ไม่ผ่าน';
  return 'รอตรวจสอบ';
}

function mapVerifyUiToDb_(val) {
  const s = String(val || '').trim();
  if (s === 'ผ่าน') return { verify_status: 'VERIFIED', status: 'Approved' };
  if (s === 'ไม่ผ่าน') return { verify_status: 'REJECTED', status: 'Rejected' };
  if (s === 'ถอนตัว') return { verify_status: 'REJECTED', status: 'Withdrawn' };
  return { verify_status: 'PENDING', status: 'Approved' };
}

function mapPayDbToUi_(val) {
  const v = String(val || 'UNPAID').toUpperCase();
  if (v === 'PAID') return 'ชำระเงินแล้ว';
  if (v === 'PENDING_VERIFY') return 'รอตรวจสอบสลิป';
  if (v === 'REJECTED') return 'ไม่ผ่านการชำระ';
  return 'ยังไม่ชำระ';
}

function mapPayUiToDb_(val) {
  const s = String(val || '').trim();
  if (s === 'ชำระเงินแล้ว') return 'PAID';
  if (s === 'รอตรวจสอบสลิป') return 'PENDING_VERIFY';
  if (s === 'ไม่ผ่านการชำระ') return 'REJECTED';
  return 'UNPAID';
}

function formatDateTimeTh_(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('th-TH', {
    year: '2-digit', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  });
}

function buildSyntheticEmail_(username) {
  const clean = String(username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  return (clean || ('user' + Date.now())) + '@badweb.local';
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveUmpireDisplayName_(umpireId, fallbackName) {
  const rawFallback = String(fallbackName || '').trim();
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (rawFallback && !uuidRe.test(rawFallback)) return rawFallback;
  const key = String(umpireId || '').trim();
  if (!key) return '';
  const prof = (DB && DB._profileById && (DB._profileById[key] || DB._profileById[key.toLowerCase()])) || null;
  if (prof) return prof.display_name || prof.username || prof.umpire_code || '';
  const cached = (UMPIRES_CACHE || []).find(function(u) { return String(u.umpireId || u.id || '').toLowerCase() === key.toLowerCase(); });
  return cached ? (cached.fullName || cached.name || '') : '';
}

function showToast(message, type) {
  const box = document.getElementById('toastContainer');
  if (!box) return;
  const t = type || 'info';
  const icons = { success: '✅', error: '⛔', warning: '⚠️', info: 'ℹ️' };
  const div = document.createElement('div');
  div.className = 'toast-item toast-' + t;
  div.innerHTML = '<span>' + (icons[t] || 'ℹ️') + '</span><span>' + esc(message) + '</span>';
  box.appendChild(div);
  setTimeout(function() {
    div.style.opacity = '0';
    div.style.transition = 'opacity 0.25s ease';
    setTimeout(function() { if (div.parentNode) div.parentNode.removeChild(div); }, 260);
  }, t === 'error' ? 5000 : 3200);
}

function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.style.display = 'flex';
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (el) {
    el.classList.remove('show');
    el.style.display = 'none';
  }
}

function getUmpireSession() {
  try { return JSON.parse(sessionStorage.getItem(SESSION_STORAGE_KEY) || 'null'); }
  catch (e) { return null; }
}

function setUmpireSession(ses) {
  try { sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(ses)); } catch (e) {}
}

function clearSession_() {
  try { sessionStorage.removeItem(SESSION_STORAGE_KEY); } catch (e) {}
}

function getToken_() {
  const ses = getUmpireSession();
  return (ses && ses.token) ? ses.token : '';
}

function isManagerRole_(role) {
  if (window.BADWEB_PUBLIC_MODE) return false;
  const r = String(role || (currentUser && currentUser.role) || '').toUpperCase();
  return ['ADMIN', 'ORGANIZER', 'REFEREE'].indexOf(r) !== -1;
}

function stripSeedBadge_(text) {
  return String(text || '').replace(/^\[\d+\]\s*/g, '').replace(/\s*\(Seed\s*\d+\)/gi, '').trim();
}

function getThaiMatchStatusLabel_(status) {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'live' || s === 'กำลังแข่งขัน') return 'กำลังแข่งขัน';
  if (s === 'finished' || s === 'certified' || s === 'เสร็จสิ้น' || s === 'จบการแข่งขัน') return 'เสร็จสิ้น';
  return 'รอแข่งขัน';
}

function getThaiMatchStatusClass_(status) {
  const label = getThaiMatchStatusLabel_(status);
  if (label === 'กำลังแข่งขัน') return 'mc-status-live';
  if (label === 'เสร็จสิ้น') return 'mc-status-done';
  return 'mc-status-wait';
}

function getCategoryList() {
  if (Array.isArray(DB.categories) && DB.categories.length) {
    return DB.categories.filter(function(c) { return c && c.active !== false; });
  }
  return [];
}

function getCategoryLabel_(code) {
  const c = String(code || '').trim().toUpperCase();
  const found = getCategoryList().find(function(x) { return String(x.code || '').toUpperCase() === c; });
  return (found && found.name) ? found.name : c;
}

function isDoubleCategory(code) {
  const c = String(code || '').trim().toUpperCase();
  const found = getCategoryList().find(function(x) { return String(x.code || '').toUpperCase() === c; });
  if (found && found.mode) return String(found.mode).toUpperCase() === 'DOUBLE';
  return ['MD', 'WD', 'XD'].indexOf(c) !== -1;
}

function getCategoryRuleForMatch_(catCode, roundText, matchRuleJson) {
  if (matchRuleJson) {
    try {
      const snap = (typeof matchRuleJson === 'object') ? matchRuleJson : JSON.parse(matchRuleJson);
      if (snap && Number(snap.winPoints) > 0) {
        return {
          gamesCount: Math.max(1, Number(snap.gamesCount) || 3),
          winPoints: Math.max(1, Number(snap.winPoints) || 21),
          deuce: snap.deuce !== false,
          maxPoints: Math.max(1, Number(snap.maxPoints) || 30),
          switchPoint: Math.max(0, Number(snap.switchPoint != null ? snap.switchPoint : 11))
        };
      }
    } catch (e) {}
  }

  const rd = String(roundText || '').toLowerCase();
  const isKo = rd.indexOf('ชิง') !== -1 || rd.indexOf('รอง') !== -1 ||
    rd.indexOf('8 ทีม') !== -1 || rd.indexOf('16 ทีม') !== -1 ||
    rd.indexOf('32 ทีม') !== -1 || rd.indexOf('quarter') !== -1 ||
    rd.indexOf('semi') !== -1 || rd.indexOf('final') !== -1 ||
    rd.indexOf('แพ้คัดออก') !== -1 || rd.indexOf('knockout') !== -1 ||
    rd.indexOf('ko') !== -1;

  if (typeof SM_STATE !== 'undefined' && SM_STATE && SM_STATE.config) {
    const chosen = isKo ? SM_STATE.config.knockoutRule : SM_STATE.config.groupRule;
    if (chosen && Number(chosen.winPoints) > 0) {
      return {
        gamesCount: Math.max(1, Number(chosen.gamesCount) || (isKo ? 3 : 1)),
        winPoints: Math.max(1, Number(chosen.winPoints) || (isKo ? 21 : 30)),
        deuce: isKo ? (chosen.deuce !== false) : (chosen.deuce === true),
        maxPoints: Math.max(1, Number(chosen.maxPoints) || 30),
        switchPoint: Math.max(0, Number(chosen.switchPoint != null ? chosen.switchPoint : (isKo ? 11 : 15)))
      };
    }
  }

  const c = String(catCode || '').trim().toUpperCase();
  const found = getCategoryList().find(function(x) { return String(x.code || '').toUpperCase() === c; });
  if (found) {
    const raw = (isKo && found.finalRulesJson) ? found.finalRulesJson : found.rulesJson;
    try {
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (parsed && Number(parsed.winPoints) > 0) {
        return {
          gamesCount: Math.max(1, Number(parsed.gamesCount) || 3),
          winPoints: Math.max(1, Number(parsed.winPoints) || 21),
          deuce: parsed.deuce !== false,
          maxPoints: Math.max(1, Number(parsed.maxPoints) || 30),
          switchPoint: Math.max(0, Number(parsed.switchPoint != null ? parsed.switchPoint : 11))
        };
      }
    } catch (e) {}
  }
  return Object.assign({}, RULE_PRESETS_V1['3x21']);
}

function getConfiguredCourtsList_(currentCourt) {
  const s = DB.settings || {};
  let courts = [];
  if (Array.isArray(DB.courts) && DB.courts.length) {
    courts = DB.courts
      .slice()
      .sort(function(a, b) { return (a.court_no || 0) - (b.court_no || 0); })
      .map(function(c) { return c.label || c.name || ('Court ' + c.court_no); });
  }
  if (!courts.length && s.courtNamesJson) {
    try {
      const arr = typeof s.courtNamesJson === 'string' ? JSON.parse(s.courtNamesJson) : s.courtNamesJson;
      if (Array.isArray(arr) && arr.length) {
        courts = arr.map(function(x) { return String(x || '').trim(); }).filter(Boolean);
      }
    } catch (e) {}
  }
  if (!courts.length) {
    const count = Math.max(1, Math.min(30, parseInt(s.courtsCount, 10) || 6));
    for (let i = 1; i <= count; i++) courts.push('Court ' + i);
  }
  const cur = String(currentCourt || '').trim();
  if (cur && cur !== 'ชนะบาย (BYE)' && courts.indexOf(cur) === -1) courts.unshift(cur);
  return courts;
}

function getTeamDetailsFromPlayers(teamName, fb1, fb2, catCode) {
  const clean = stripSeedBadge_(teamName);
  const cat = String(catCode || '').trim().toUpperCase();
  const matched = (DB.players || []).find(function(p) {
    if (cat && String(p.category || '').trim().toUpperCase() !== cat) return false;
    const full = p.name2 ? (p.name1 + ' / ' + p.name2) : p.name1;
    return String(full).trim() === clean || String(p.name1 || '').trim() === clean || String(p.teamName || '').trim() === clean;
  });
  if (matched) {
    return {
      id: matched.id,
      teamId: matched.teamId || matched.id || '',
      p1: matched.name1 || clean,
      p2: matched.name2 || '',
      club: matched.club || '',
      av1: matched.avatar1 || fb1 || ('https://api.dicebear.com/7.x/avataaars/svg?seed=' + encodeURIComponent(matched.name1 || 'p1')),
      av2: matched.avatar2 || fb2 || ('https://api.dicebear.com/7.x/avataaars/svg?seed=' + encodeURIComponent(matched.name2 || 'p2'))
    };
  }
  const parts = clean.split('/').map(function(s) { return s.trim(); });
  return {
    id: '',
    teamId: '',
    p1: parts[0] || clean,
    p2: parts[1] || '',
    club: '',
    av1: fb1 || ('https://api.dicebear.com/7.x/avataaars/svg?seed=' + encodeURIComponent(parts[0] || 'p1')),
    av2: fb2 || ('https://api.dicebear.com/7.x/avataaars/svg?seed=' + encodeURIComponent(parts[1] || 'p2'))
  };
}

function safeParseState(jsonStr) {
  try {
    const o = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : (jsonStr ? Object.assign({}, jsonStr) : {});
    if (!o.posA) o.posA = { R: 1, L: 2 };
    if (!o.posB) o.posB = { R: 1, L: 2 };
    if (!Array.isArray(o.games)) o.games = Array.isArray(o.sets) ? o.sets : [];
    if (o.shuttles === undefined) o.shuttles = 1;
    if (o.visualSwapped === undefined) o.visualSwapped = false;
    o.scoreA = Number(o.scoreA || 0);
    o.scoreB = Number(o.scoreB || 0);
    o.setsA = Number(o.setsA || 0);
    o.setsB = Number(o.setsB || 0);
    o.serverSide = o.serverSide === 'B' ? 'B' : 'A';
    return o;
  } catch (e) {
    return { scoreA: 0, scoreB: 0, setsA: 0, setsB: 0, serverSide: 'A', posA: { R: 1, L: 2 }, posB: { R: 1, L: 2 }, visualSwapped: false, games: [], shuttles: 1, isOver: false, winnerSide: '' };
  }
}

function calcAgeFromDob(dobStr) {
  if (!dobStr) return null;
  const d = new Date(dobStr);
  if (isNaN(d.getTime())) return null;
  let ref = new Date((DB.settings && DB.settings.tournamentDate) || '');
  if (isNaN(ref.getTime())) ref = new Date();
  let age = ref.getFullYear() - d.getFullYear();
  const m = ref.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && ref.getDate() < d.getDate())) age--;
  return age >= 0 ? age : null;
}

function calcAgeFromDob_(dobStr) {
  const a = calcAgeFromDob(dobStr);
  return a !== null ? (a + ' ปี') : '-';
}

function formatThaiDateShort(dobStr) {
  if (!dobStr) return '';
  const d = new Date(dobStr);
  if (isNaN(d.getTime())) return esc(dobStr);
  const months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  return d.getDate() + ' ' + months[d.getMonth()] + ' ' + (d.getFullYear() + 543);
}

function previewModalAge(num) {
  const dobEl = document.getElementById('pDob' + num);
  const age = dobEl ? calcAgeFromDob(dobEl.value) : null;
  const inp = document.getElementById('pAgePreviewInput' + num);
  if (inp) inp.value = age !== null ? (age + ' ปี') : '';
  if (num === 1) {
    const hid = document.getElementById('pAge');
    if (hid) hid.value = age !== null ? (age + ' ปี') : '';
  }
}

function previewUploadAvatar(input, targetId, previewId) {
  const f = input.files && input.files[0];
  if (!f) return;
  const rd = new FileReader();
  rd.onload = function(e) {
    const img = new Image();
    img.onload = function() {
      const sz = 220;
      const cv = document.createElement('canvas');
      cv.width = sz; cv.height = sz;
      const m = Math.min(img.width, img.height);
      cv.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, sz, sz);
      const url = cv.toDataURL('image/jpeg', 0.82);
      const tgt = document.getElementById(targetId);
      if (tgt) tgt.value = url;
      if (previewId && document.getElementById(previewId)) {
        document.getElementById(previewId).src = url;
      }
    };
    img.src = e.target.result;
  };
  rd.readAsDataURL(f);
}

function renderAllViews() {
  renderOverviewDashboard();
  renderTournamentInfo();
  syncCategoryUI();
  renderSettingsCategories();
  renderPlayersTable();
  renderUsersTable();
  renderProtests();
  renderAuditLogsTable();

  const compFns = [
    'renderScheduleAndOverview',
    'renderStandings',
    'renderBracketAndLogs',
    'renderLiveScoreboard',
    'renderCertifyAndPodium',
    'renderResultsReportTable',
    'renderStatsAnalytics',
    'renderUmpireConsole',
    'renderAssignTable',
    'updateDrawPreviewInfo'
  ];
  compFns.forEach(function(fnName) {
    if (typeof window[fnName] === 'function') {
      try { window[fnName](); } catch (err) { console.warn(fnName + ' warn:', err); }
    }
  });
}

function formatUmpirePairLabel(umpireId, pairCount, fallbackName) {
  const countText = Number(pairCount || 0) + ' คู่';
  const name = resolveUmpireDisplayName_(umpireId, fallbackName);
  return name ? (name + ': ' + countText) : countText;
}