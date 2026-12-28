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

/* ================= GLOBAL STATE ================= */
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

/* ================= SUPABASE CLIENT & STATUS MAPPERS ================= */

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

/* ================= CORE UTILITIES ================= */

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
  const found = getCategoryList().find(function(x) { return String(x.code || '').trim().toUpperCase() === c; });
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

/* ================= BOOTSTRAP & SUPABASE AUTHENTICATION ================= */

window.onload = async function() {
  if (window.BADWEB_PUBLIC_MODE) {
    await startPublicSession_();
    return;
  }
  const lp = document.getElementById('loginConnStatus');
  try {
    const sb = getSb_();
    const { data: { session }, error } = await sb.auth.getSession();
    if (error) throw error;

    if (session && session.user) {
      const prof = await fetchOwnProfile_(session.user);
      if (prof && String(prof.status || 'Active').toLowerCase() !== 'active') {
        await sb.auth.signOut();
        clearSession_();
        if (lp) { lp.className = 'conn-pill err'; lp.innerText = '⛔ บัญชีนี้ถูกระงับการใช้งาน'; }
        return;
      }
      const sesObj = buildSessionObj_(session, prof);
      setUmpireSession(sesObj);
      await startUserSession(sesObj);
    } else {
      clearSession_();
      await pingLoginStatus_();
    }
  } catch (err) {
    console.error('Bootstrap error:', err);
    if (lp) { lp.className = 'conn-pill err'; lp.innerText = '⚠️ เชื่อมต่อ Supabase ไม่สำเร็จ: ' + (err.message || err); }
  }
};

async function startPublicSession_() {
  const params = new URLSearchParams(location.search);
  const qId = (params.get('t') || '').trim();
  let savedId = '';
  try { savedId = (localStorage.getItem('BADWEB_ACTIVE_TOURNAMENT_ID') || '').trim(); } catch (e) {}
  DB.activeTournamentId = qId || savedId || '';

  currentUser = {
    id: 'public-viewer',
    email: '',
    name: 'ผู้ชมสาธารณะ',
    username: 'public',
    role: 'VIEWER',
    umpireId: '',
    court: '',
    status: 'Active',
    avatar: ''
  };

  const shell = document.getElementById('appShell');
  if (shell) shell.style.display = 'block';

  applyRoleLayout();
  await syncFromSupabase(true);
  buildSidebarMenu();
  setupRealtimeSubscription_();

  if (syncInterval) clearInterval(syncInterval);
  syncInterval = setInterval(function() {
    if (!navigator.onLine || document.hidden) return;
    syncDeltaFromSupabase();
  }, 15000);
}

async function fetchOwnProfile_(authUser) {
  const sb = getSb_();
  const { data, error } = await sb
    .from('profiles')
    .select('id, display_name, username, role, court, status, avatar_url, created_at')
    .eq('id', authUser.id)
    .maybeSingle();
  if (error) console.warn('fetchOwnProfile warn:', error);
  return data || {
    id: authUser.id,
    display_name: (authUser.user_metadata && authUser.user_metadata.display_name) || authUser.email,
    username: (authUser.user_metadata && authUser.user_metadata.username) || authUser.email,
    role: 'PLAYER',
    court: '',
    status: 'Active',
    avatar_url: ''
  };
}

function buildSessionObj_(authSession, profile) {
  const u = authSession.user;
  const p = profile || {};
  const uname = p.username || u.email || u.id;
  return {
    token: authSession.access_token,
    userId: u.id,
    id: u.id,
    email: u.email || '',
    username: uname,
    fullName: p.display_name || uname,
    name: p.display_name || uname,
    role: String(p.role || 'PLAYER').toUpperCase(),
    umpireId: u.id,
    court: p.court || '',
    status: p.status || 'Active',
    avatar: p.avatar_url || ('https://api.dicebear.com/7.x/avataaars/svg?seed=' + encodeURIComponent(uname))
  };
}

async function pingLoginStatus_() {
  const lp = document.getElementById('loginConnStatus');
  try {
    const sb = getSb_();
    const { data, error } = await sb
      .from('tournaments')
      .select('id, name, status')
      .order('created_at', { ascending: false })
      .limit(1);
    if (error) throw error;
    if (data && data.length) {
      DB.settings.tournamentName = data[0].name;
    }
    if (lp) {
      lp.className = 'conn-pill ready';
      lp.innerText = '🟢 เชื่อมต่อ Supabase สำเร็จ พร้อมเข้าสู่ระบบ';
    }
  } catch (err) {
    console.warn('pingLoginStatus:', err);
    if (lp) {
      lp.className = 'conn-pill err';
      lp.innerText = '⚠️ ตรวจ supabase-config.js (URL / Publishable Key)';
    }
  }
}

function switchAuthTab(tab) {
  document.getElementById('tabLoginBtn').classList.toggle('active', tab === 'login');
  document.getElementById('tabRegBtn').classList.toggle('active', tab === 'register');
  document.getElementById('authLoginForm').style.display = tab === 'login' ? 'block' : 'none';
  document.getElementById('authRegForm').style.display = tab === 'register' ? 'block' : 'none';
}

async function handleLogin() {
  const rawInput = (document.getElementById('loginUser').value || '').trim();
  const p = (document.getElementById('loginPass').value || '').trim();
  if (!rawInput || !p) { showToast('กรุณากรอกอีเมล/ชื่อผู้ใช้ และรหัสผ่าน', 'warning'); return; }

  const btn = document.getElementById('btnLoginSubmit');
  if (btn) { btn.disabled = true; btn.innerText = '⏳ กำลังตรวจสอบสิทธิ์...'; }

  try {
    const sb = getSb_();
    const cleanId = String(rawInput || '').trim().toLowerCase();
const email = cleanId.indexOf('@') !== -1
  ? cleanId
  : (cleanId.indexOf('.') === -1 && typeof buildSyntheticEmail_ === 'function'
      ? (cleanId + '@users.badweb.local')
      : buildSyntheticEmail_(cleanId));
    const { data, error } = await sb.auth.signInWithPassword({ email: email, password: p });
    if (error) throw error;
    if (!data || !data.session) throw new Error('ไม่พบเซสชันเข้าสู่ระบบ');

    const prof = await fetchOwnProfile_(data.user);
    if (prof && String(prof.status || 'Active').toLowerCase() !== 'active') {
      await sb.auth.signOut();
      throw new Error('บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ');
    }

    const sesObj = buildSessionObj_(data.session, prof);
    setUmpireSession(sesObj);
    document.getElementById('loginPass').value = '';
    await startUserSession(sesObj);
    showToast('ยินดีต้อนรับ ' + (sesObj.fullName || sesObj.username), 'success');
  } catch (err) {
    showToast('เข้าสู่ระบบไม่สำเร็จ: ' + ((err && err.message) || err), 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.innerText = '🔐 เข้าสู่ระบบ'; }
  }
}

async function handleRegisterPlayer() {
  const name = (document.getElementById('regName').value || '').trim();
  const club = (document.getElementById('regClub').value || '').trim() || 'อิสระ';
  const username = (document.getElementById('regUser').value || '').trim();
  const password = (document.getElementById('regPass').value || '').trim();
  const avatar = document.getElementById('regAvatarData').value;

  if (!name || !username || !password) {
    showToast('กรุณากรอกชื่อ-นามสกุล, Username และรหัสผ่านให้ครบ', 'warning');
    return;
  }
  if (password.length < 6) {
    showToast('รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร (ตามมาตรฐาน Supabase Auth)', 'warning');
    return;
  }

  const btn = document.getElementById('btnRegSubmit');
  if (btn) { btn.disabled = true; btn.innerText = '⏳ กำลังสมัครสมาชิก...'; }

  try {
    const sb = getSb_();
    const email = username.indexOf('@') !== -1 ? username : buildSyntheticEmail_(username);
    const { data, error } = await sb.auth.signUp({
      email: email,
      password: password,
      options: {
        data: { display_name: name, username: username, club: club }
      }
    });
    if (error) throw error;

    if (data && data.session && data.user) {
      if (avatar && avatar.indexOf('dicebear') === -1) {
        await sb.from('profiles').update({ avatar_url: avatar, display_name: name }).eq('id', data.user.id);
      }
      const prof = await fetchOwnProfile_(data.user);
      const sesObj = buildSessionObj_(data.session, prof);
      setUmpireSession(sesObj);
      await startUserSession(sesObj);
      showToast('สมัครสมาชิกเรียบร้อย ยินดีต้อนรับเข้าสู่ระบบ', 'success');
    } else {
      showToast('สมัครสมาชิกสำเร็จ กรุณายืนยันอีเมลหรือเข้าสู่ระบบ', 'success');
      switchAuthTab('login');
    }
  } catch (err) {
    showToast('สมัครสมาชิกไม่สำเร็จ: ' + ((err && err.message) || err), 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.innerText = '✅ สมัครสมาชิกและเข้าสู่ระบบ'; }
  }
}

async function startUserSession(session) {
  currentUser = {
    id: session.userId || session.id,
    email: session.email || '',
    name: session.fullName || session.name || session.username,
    username: session.username,
    role: String(session.role || 'PLAYER').toUpperCase(),
    umpireId: session.umpireId || session.userId || session.id,
    court: session.court || '',
    status: session.status || 'Active',
    avatar: session.avatar || ('https://api.dicebear.com/7.x/avataaars/svg?seed=' + encodeURIComponent(session.username))
  };

  document.getElementById('loginGateway').style.display = 'none';
  document.getElementById('appShell').style.display = 'block';
  document.getElementById('sideUserName').innerText = currentUser.name;
  document.getElementById('sideUserCourt').innerText = currentUser.court || currentUser.role;
  document.getElementById('sideUserAvatar').src = currentUser.avatar;

  const rb = document.getElementById('sideUserRole');
  rb.innerText = currentUser.role;
  rb.className = 'badge badge-' + currentUser.role.toLowerCase();

  document.getElementById('accName').value = currentUser.name;
  document.getElementById('accAvatarData').value = currentUser.avatar;

  buildSidebarMenu();
  applyRoleLayout();
  await syncFromSupabase(true);
  setupRealtimeSubscription_();

  if (syncInterval) clearInterval(syncInterval);
  syncInterval = setInterval(function() {
    if (!currentUser || !navigator.onLine) return;
    if (currentUser.role === 'UMPIRE' && currentPageId === 'umpireMyMatchesPage') {
      if (typeof loadUmpireAssignedMatches === 'function') loadUmpireAssignedMatches();
    } else {
      syncDeltaFromSupabase();
    }
  }, 30000);
}

async function logout() {
  try {
    const sb = getSb_();
    if (realtimeChannel) {
      await sb.removeChannel(realtimeChannel);
      realtimeChannel = null;
    }
    await sb.auth.signOut();
  } catch (e) {}
  clearSession_();
  currentUser = null;
  UMPIRE_MY_MATCHES = [];
  ACTIVE_UMPIRE_MATCH = null;
  if (syncInterval) { clearInterval(syncInterval); syncInterval = null; }
  document.body.classList.remove('umpire-only-mode', 'sidebar-open');
  document.getElementById('appShell').style.display = 'none';
  document.getElementById('loginGateway').style.display = 'flex';
  showToast('ออกจากระบบเรียบร้อยแล้ว', 'info');
}

function logoutUmpireSession() {
  logout();
}

function applyRoleLayout() {
  if (!currentUser) return;
  const role = currentUser.role;
  const isUmp = role === 'UMPIRE';
  const isAdmin = role === 'ADMIN';
  const isMgr = isManagerRole_(role);

  document.body.classList.toggle('umpire-only-mode', isUmp);
  const toggleBtn = document.getElementById('btnSidebarToggle');
  if (toggleBtn) toggleBtn.style.display = isUmp ? 'none' : '';

  document.querySelectorAll('[data-role="admin-only"]').forEach(function(el) {
    el.style.display = isAdmin ? '' : 'none';
  });
  document.querySelectorAll('[data-role="manager-only"]').forEach(function(el) {
    el.style.display = isMgr ? '' : 'none';
  });

  if (isUmp) {
    navigateTo('umpireMyMatchesPage');
    if (typeof loadUmpireAssignedMatches === 'function') loadUmpireAssignedMatches();
  } else {
    navigateTo('overviewPage');
  }
}

const PUBLIC_MENU_ITEMS_ = [
  { id: 'overviewPage',  icon: '📊', label: 'ภาพรวมรายการ',    cfgKey: null },
  { id: 'playersPage',   icon: '👥', label: 'รายชื่อนักกีฬา',   cfgKey: 'show_applicants' },
  { id: 'bracketPage',   icon: '🗂️', label: 'สายการแข่งขัน',    cfgKey: 'show_bracket' },
  { id: 'schedulePage',  icon: '📅', label: 'ตารางแข่งขัน',     cfgKey: 'show_schedule' },
  { id: 'standingsPage', icon: '📈', label: 'ตารางคะแนนกลุ่ม',  cfgKey: 'show_groups' },
  { id: 'liveScorePage', icon: '📺', label: 'จอคะแนนสด',        cfgKey: 'show_live' },
  { id: 'resultsPage',   icon: '🥇', label: 'สรุปผล',           cfgKey: 'show_results' }
];

function isPublicPageAllowed_(pageId) {
  if (pageId === 'overviewPage') return true;
  const item = PUBLIC_MENU_ITEMS_.find(function(x) { return x.id === pageId; });
  if (!item) return false;
  if (!item.cfgKey) return true;
  const cfg = DB.activeTournament && DB.activeTournament.public_config;
  if (!cfg || typeof cfg !== 'object' || !(item.cfgKey in cfg)) return true;
  return cfg[item.cfgKey] !== false;
}

function guardUmpirePage(pageId) {
  if (window.BADWEB_PUBLIC_MODE) {
    if (isPublicPageAllowed_(pageId)) return pageId;
    showToast('หัวข้อนี้ยังไม่เปิดให้ดูบนหน้าสาธารณะ', 'warning');
    return 'overviewPage';
  }
  if (!currentUser) return 'overviewPage';
  if (currentUser.role === 'UMPIRE') {
    const allowed = ['umpireMyMatchesPage', 'umpirePage', 'liveScorePage', 'protestsPage', 'accountPage'];
    return allowed.indexOf(pageId) !== -1 ? pageId : 'umpireMyMatchesPage';
  }
  if (pageId === 'usersPage' && currentUser.role !== 'ADMIN') return 'overviewPage';
  if (['settingsPage', 'importCsvPage', 'drawPage', 'umpireAssignPage', 'certifyPage', 'logsPage'].indexOf(pageId) !== -1 && !isManagerRole_(currentUser.role)) {
    return 'overviewPage';
  }
  return pageId;
}

function buildSidebarMenu() {
  const container = document.getElementById('sidebarMenuContainer');
  if (!container || !currentUser) return;
  container.innerHTML = '';

  if (window.BADWEB_PUBLIC_MODE) {
    const t = DB.activeTournament || {};
    const regOpen = t.reg_open !== false;
    const regHref = './register.html?t=' + encodeURIComponent(DB.activeTournamentId || '');

    const applyEl = document.createElement('a');
    applyEl.className = 'nav-item pub-apply-btn' + (regOpen ? '' : ' is-closed');
    applyEl.href = regOpen ? regHref : 'javascript:void(0)';
    applyEl.innerHTML = '<span>✍️</span><span>' + (regOpen ? 'สมัครแข่งขัน' : 'ปิดรับสมัครแล้ว') + '</span>';

    PUBLIC_MENU_ITEMS_.forEach(function(item, idx) {
      if (!isPublicPageAllowed_(item.id)) return;
      const btn = document.createElement('div');
      btn.className = 'nav-item' + (item.id === currentPageId ? ' active' : '');
      btn.id = 'nav_' + item.id;
      btn.innerHTML = '<span>' + item.icon + '</span><span>' + esc(item.label) + '</span>';
      btn.onclick = function() {
        navigateTo(item.id);
        if (window.innerWidth <= 992) document.body.classList.remove('sidebar-open');
      };
      container.appendChild(btn);
      if (idx === 0) container.appendChild(applyEl);
    });
    return;
  }

  MENU_GROUPS.forEach(function(group) {
    const visibleItems = group.items.filter(function(item) {
      return item.roles.indexOf(currentUser.role) !== -1;
    });
    if (!visibleItems.length) return;

    const grpEl = document.createElement('div');
    grpEl.className = 'nav-group';
    grpEl.id = group.key;

    const head = document.createElement('div');
    head.className = 'nav-group-header';
    head.innerHTML = '<span>' + esc(group.title) + '</span><span>▾</span>';
    head.onclick = function() { grpEl.classList.toggle('collapsed'); };
    grpEl.appendChild(head);

    const itemsWrap = document.createElement('div');
    itemsWrap.className = 'nav-group-items';

    visibleItems.forEach(function(item) {
      const btn = document.createElement('div');
      btn.className = 'nav-item' + (item.id === currentPageId ? ' active' : '');
      btn.id = 'nav_' + item.id;
      btn.innerHTML = '<span>' + item.icon + '</span><span>' + esc(item.label) + '</span>';
      btn.onclick = function() {
        navigateTo(item.id);
        if (window.innerWidth <= 992) document.body.classList.remove('sidebar-open');
      };
      itemsWrap.appendChild(btn);
    });

    grpEl.appendChild(itemsWrap);
    container.appendChild(grpEl);
  });
}

function toggleSidebar() {
  if (window.innerWidth <= 992) document.body.classList.toggle('sidebar-open');
  else document.body.classList.toggle('sidebar-collapsed');
}

function navigateTo(pageId) {
  const safeId = guardUmpirePage(pageId);
  currentPageId = safeId;

  document.querySelectorAll('.page-section').forEach(function(s) { s.classList.remove('active'); });
  const target = document.getElementById(safeId);
  if (target) target.classList.add('active');

  document.querySelectorAll('.nav-item').forEach(function(n) { n.classList.remove('active'); });
  const nav = document.getElementById('nav_' + safeId);
  if (nav) {
    nav.classList.add('active');
    const titleEl = document.getElementById('topbarTitle');
    if (titleEl) titleEl.innerText = nav.innerText.trim();
  }

  renderAllViews();

  if (safeId === 'settingsPage') loadCategoriesFromServer(false);
  if (safeId === 'umpireAssignPage' && typeof refreshAssignBoard === 'function') refreshAssignBoard();
  if (safeId === 'umpireMyMatchesPage' && typeof loadUmpireAssignedMatches === 'function') loadUmpireAssignedMatches();
  if (safeId === 'logsPage') loadAuditLogsFromServer();
  if (safeId === 'courtControlPage' && typeof renderCourtControlPage === 'function') renderCourtControlPage();
}

/* ================= SUPABASE DATA SYNC & REALTIME ================= */

function updateSyncBadge_(text, cls) {
  const b = document.getElementById('syncStatusBadge');
  if (!b) return;
  b.classList.remove('syncing', 'offline');
  if (cls) b.classList.add(cls);
  b.innerText = text;
}

function handleServerError(err) {
  console.error(err);
  const msg = (err && err.message) ? err.message : String(err || 'เกิดข้อผิดพลาด');
  updateSyncBadge_(navigator.onLine ? '⚠️ ซิงค์ล่าช้า' : '📴 ออฟไลน์', navigator.onLine ? 'syncing' : 'offline');
  showToast(msg, 'error');
}

function hasPendingOfflineWrites_() {
  try {
    const q = JSON.parse(localStorage.getItem(OFFLINE_SCORE_QUEUE_KEY_V2) || '[]');
    return q.length > 0;
  } catch (e) { return false; }
}

async function ensureActiveTournamentId_() {
  if (DB.activeTournamentId) return DB.activeTournamentId;
  const sb = getSb_();
  const { data: existing } = await sb
    .from('tournaments')
    .select('id')
    .order('created_at', { ascending: false })
    .limit(1);
  if (existing && existing.length) {
    DB.activeTournamentId = existing[0].id;
    return DB.activeTournamentId;
  }
  const code = 'BAD-' + new Date().getFullYear();
  const { data: created, error } = await sb
    .from('tournaments')
    .insert([{
      code: code,
      name: 'BAD WEB Tournament',
      venue: '',
      courts_count: 6,
      status: 'OPEN'
    }])
    .select()
    .single();
  if (error) throw error;
  DB.activeTournamentId = created.id;
  await syncCourtsTableCount_(created.id, 6, []);
  return created.id;
}

async function syncCourtsTableCount_(tournamentId, targetCount, customNames) {
  const sb = getSb_();
  const { data: curCourts } = await sb
    .from('courts')
    .select('*')
    .eq('tournament_id', tournamentId)
    .order('court_no', { ascending: true });

  const existing = curCourts || [];
  const labelKey = (existing[0] && existing[0].name !== undefined && existing[0].label === undefined) ? 'name' : 'label';

  for (let i = 1; i <= targetCount; i++) {
    const label = (customNames && customNames[i - 1]) ? customNames[i - 1] : ('Court ' + i);
    const found = existing.find(function(c) { return Number(c.court_no) === i; });
    if (found) {
      if ((found[labelKey] || '') !== label) {
        const upd = {};
        upd[labelKey] = label;
        await sb.from('courts').update(upd).eq('id', found.id);
      }
    } else {
      const ins = { tournament_id: tournamentId, court_no: i, status: 'IDLE' };
      ins[labelKey] = label;
      const { error } = await sb.from('courts').insert([ins]);
      if (error && labelKey === 'label') {
        delete ins.label;
        ins.name = label;
        await sb.from('courts').insert([ins]);
      }
    }
  }
}

function normalizeCategoriesFromDb_(rows) {
  DB._catById = {};
  DB._catByCode = {};
  return (rows || []).map(function(r) {
    const code = String(r.code || '').trim().toUpperCase();
    const rawRules = r.rule_json || r.rules_json || r.final_rule_json || {};
    const rulesObj = (typeof rawRules === 'string') ? (function() { try { return JSON.parse(rawRules); } catch (e) { return {}; } })() : (rawRules || {});
    const finalObj = (typeof r.final_rule_json === 'string') ? (function() { try { return JSON.parse(r.final_rule_json); } catch (e) { return {}; } })() : (r.final_rule_json || rulesObj);
    const obj = {
      id: r.id,
      tournamentId: r.tournament_id,
      code: code,
      name: r.name || code,
      mode: String(r.mode || 'DOUBLE').toUpperCase(),
      active: r.active !== false,
      format: r.format || 'SMART_DYNAMIC_BRACKET',
      groupCount: Number(r.group_count || 2),
      qualifyPerGroup: Number(r.qualify_per_group || rulesObj.qualifyPerGroup || 2),
      bestExtraCount: Number(rulesObj.bestExtraCount || 0),
      maxTeams: Number(rulesObj.maxTeams || 0),
      byePolicy: r.bye_policy || 'AUTO',
      rulesJson: JSON.stringify(rulesObj),
      finalRulesJson: JSON.stringify(finalObj),
      _hasRuleJsonCol: r.rule_json !== undefined
    };
    DB._catById[obj.id] = obj;
    DB._catByCode[obj.code] = obj;
    return obj;
  });
}

function normalizePlayersFromDb_(teamRows, playerRows) {
  DB._teamById = {};
  const playersByTeam = {};
  (playerRows || []).forEach(function(pl) {
    if (!playersByTeam[pl.team_id]) playersByTeam[pl.team_id] = [];
    playersByTeam[pl.team_id].push(pl);
  });

  return (teamRows || []).map(function(t) {
    const plist = (playersByTeam[t.id] || []).sort(function(a, b) { return (a.player_no || 1) - (b.player_no || 1); });
    const p1 = plist[0] || {};
    const p2 = plist[1] || {};
    const cat = DB._catById[t.category_id] || {};
    const name1 = p1.full_name || t.team_name || '';
    const name2 = p2.full_name || '';
    const obj = {
      id: t.id,
      teamId: t.team_code || t.id,
      teamUuid: t.id,
      categoryId: t.category_id,
      category: cat.code || '',
      teamName: t.team_name || (name2 ? (name1 + ' / ' + name2) : name1),
      club: t.club_name || 'อิสระ',
      groupCode: t.group_code || '',
      verifyStatus: mapVerifyDbToUi_(t.verify_status, t.status),
      payStatus: mapPayDbToUi_(t.payment_status),
      slipPath: window.BADWEB_PUBLIC_MODE ? '' : (t.slip_path || ''),
      status: t.status || 'Approved',
      note: window.BADWEB_PUBLIC_MODE ? '' : (t.admin_note || ''),
      adminNote: window.BADWEB_PUBLIC_MODE ? '' : (t.admin_note || ''),
      name1: name1,
      nick1: p1.nickname || '',
      dob1: p1.birth_date || '',
      avatar1: p1.avatar_url || ('https://api.dicebear.com/7.x/avataaars/svg?seed=' + encodeURIComponent(name1 || 'p1')),
      name2: name2,
      nick2: p2.nickname || '',
      dob2: p2.birth_date || '',
      avatar2: p2.avatar_url || (name2 ? ('https://api.dicebear.com/7.x/avataaars/svg?seed=' + encodeURIComponent(name2)) : ''),
      age: calcAgeFromDob_(p1.birth_date)
    };
    DB._teamById[t.id] = obj;
    return obj;
  });
}

function normalizeMatchesFromDb_(matchRows) {
  return (matchRows || []).map(function(m) {
    const cat = DB._catById[m.category_id] || {};
    const tA = DB._teamById[m.team_a_id] || null;
    const tB = DB._teamById[m.team_b_id] || null;
    const tWin = DB._teamById[m.winner_team_id] || null;
    const courtObj = DB._courtById[m.court_id] || null;
    const umpObj = DB._profileById[m.umpire_id] || null;
    const stateObj = safeParseState(m.score_json);

    return {
      id: m.id,
      uuid: m.id,
      matchId: m.match_code || m.id,
      tournamentId: m.tournament_id,
      categoryId: m.category_id,
      category: cat.code || '',
      stage: m.stage || 'GROUP',
      groupCode: m.group_code || '',
      round: m.round_name || (m.stage === 'GROUP' ? ('รอบแบ่งกลุ่ม ' + (m.group_code || '')) : 'รอบน็อกเอาต์'),
      roundOrder: m.round_order || 0,
      bracketSlot: m.bracket_slot || 0,
      courtId: m.court_id || '',
      court: courtObj ? (courtObj.label || courtObj.name || ('Court ' + courtObj.court_no)) : '',
      date: m.match_date || '',
      time: m.scheduled_time ? String(m.scheduled_time).slice(0, 5) : '',
      duration: m.scheduled_duration || 30,
      queueOrder: m.queue_order || 0,
      holdReason: m.hold_reason || '',
      teamAId: m.team_a_id || '',
      teamBId: m.team_b_id || '',
      teamA: tA ? tA.teamName : (m.team_a_label || 'รอคู่แข่งขัน'),
      teamB: tB ? tB.teamName : (m.team_b_label || 'รอคู่แข่งขัน'),
      avatarA1: tA ? tA.avatar1 : '',
      avatarA2: tA ? tA.avatar2 : '',
      avatarB1: tB ? tB.avatar1 : '',
      avatarB2: tB ? tB.avatar2 : '',
      winnerId: m.winner_team_id || '',
      winner: tWin ? tWin.teamName : '',
      status: m.status || 'Scheduled',
      scoreSummary: m.score_summary || '0-0',
      scoreStateJson: JSON.stringify(stateObj),
      scoreJson: stateObj,
      umpireId: m.umpire_id || '',
      umpireName: umpObj ? (umpObj.display_name || umpObj.username) : '',
      certified: m.certified ? 'Yes' : 'No',
      locked: !!m.locked,
      rankLabel: m.rank_label || '',
      nextMatchId: m.next_match_id || '',
      nextSlot: m.next_slot || '',
      clientSeq: Number(m.client_seq || 0),
      revision: Number(m.revision || 0),
      updatedAt: m.updated_at || ''
    };
  });
}

function normalizeProtestsFromDb_(rows) {
  return (rows || []).map(function(p) {
    const m = (DB.matches || []).find(function(x) { return x.uuid === p.match_id; });
    const sub = DB._profileById[p.submitted_by] || null;
    const dec = DB._profileById[p.decided_by] || null;
    return {
      id: p.id,
      matchUuid: p.match_id,
      matchId: m ? m.matchId : p.match_id,
      court: m ? (m.court || '-') : '-',
      submittedBy: sub ? (sub.display_name || sub.username) : (p.submitted_by || '-'),
      submittedById: p.submitted_by || '',
      reason: p.reason || '',
      evidenceUrl: p.evidence_url || '',
      decision: p.decision || '',
      status: p.status || 'Pending',
      decidedBy: dec ? (dec.display_name || dec.username) : '',
      decidedAt: p.decided_at ? formatDateTimeTh_(p.decided_at) : '',
      timestamp: formatDateTimeTh_(p.created_at)
    };
  });
}

async function syncFromSupabase(showInd) {
  if (!currentUser) return;
  if (pendingWrites > 0 || isSavingNow || hasPendingOfflineWrites_() || (Date.now() - lastScoreActionTime < 2500)) return;
  if (showInd) updateSyncBadge_('⏳ กำลังโหลดข้อมูลจาก Supabase...', 'syncing');

  try {
    const sb = getSb_();
    const isStaff = isManagerRole_();

    const { data: tours, error: tErr } = await sb
      .from('tournaments')
      .select('*')
      .order('created_at', { ascending: false });
    if (tErr) throw tErr;

    DB.tournaments = tours || [];
    const activeTour = DB.tournaments.find(function(t) { return t.id === DB.activeTournamentId; })
      || DB.tournaments.find(function(t) { return t.status === 'LIVE' || t.status === 'OPEN'; })
      || DB.tournaments[0]
      || null;

    if (activeTour) {
      DB.activeTournament = activeTour;
      if (window.BADWEB_PUBLIC_MODE) {
        try { localStorage.setItem('BADWEB_ACTIVE_TOURNAMENT_ID', activeTour.id); } catch (e) {}
      }
      DB.activeTournamentId = activeTour.id;
      DB.settings = {
        tournamentId: activeTour.id,
        code: activeTour.code || '',
        tournamentName: activeTour.name || 'BAD WEB Tournament',
        venue: activeTour.venue || '',
        courtsCount: activeTour.courts_count || 6,
        tournamentDate: activeTour.start_date || '',
        courtNamesJson: Array.isArray(activeTour.court_names_json)
          ? JSON.stringify(activeTour.court_names_json)
          : (activeTour.court_names_json || '[]'),
        status: activeTour.status || 'OPEN'
      };
    } else {
      DB.activeTournament = null;
      DB.activeTournamentId = '';
      DB.settings = { tournamentName: 'BAD WEB Tournament', venue: '', courtsCount: 6, tournamentDate: '' };
    }

    const tid = DB.activeTournamentId;
    const reqs = [
      tid ? sb.from('categories').select('*').eq('tournament_id', tid).order('code', { ascending: true }) : Promise.resolve({ data: [] }),
      tid ? sb.from('courts').select('*').eq('tournament_id', tid).order('court_no', { ascending: true }) : Promise.resolve({ data: [] }),
      tid ? (isStaff
        ? sb.from('teams').select('*').eq('tournament_id', tid).order('created_at', { ascending: true })
        : sb.from('public_teams').select('*').eq('tournament_id', tid)) : Promise.resolve({ data: [] }),
      isStaff
        ? sb.from('players').select('*').order('player_no', { ascending: true })
        : sb.from('public_players').select('*').order('player_no', { ascending: true }),
      tid ? sb.from('matches').select('*').eq('tournament_id', tid).order('queue_order', { ascending: true }) : Promise.resolve({ data: [] }),
      tid ? sb.from('protests').select('*').eq('tournament_id', tid).order('created_at', { ascending: false }) : Promise.resolve({ data: [] }),
      isStaff
        ? sb.from('profiles').select('id, display_name, username, role, court, status, avatar_url, created_at').order('created_at', { ascending: true })
        : Promise.resolve({ data: [] }),
      tid
        ? sb.from('app_settings').select('key, value').eq('tournament_id', tid)
        : Promise.resolve({ data: [] })
    ];

    const [catRes, courtRes, teamRes, plRes, matchRes, protRes, profRes, appSetRes] = await Promise.all(reqs);

    DB._profileById = {};
    DB.users = (profRes.data || []).map(function(u) {
      DB._profileById[u.id] = u;
      return {
        id: u.id,
        name: u.display_name || u.username || u.id,
        username: u.username || '-',
        role: String(u.role || 'PLAYER').toUpperCase(),
        umpireId: u.id,
        court: u.court || '',
        status: u.status || 'Active',
        avatar: u.avatar_url || ('https://api.dicebear.com/7.x/avataaars/svg?seed=' + encodeURIComponent(u.username || u.id)),
        lastLoginAt: u.created_at ? formatDateTimeTh_(u.created_at) : '-'
      };
    });
    UMPIRES_CACHE = DB.users.filter(function(u) { return u.role === 'UMPIRE' && u.status === 'Active'; });

    DB.courts = courtRes.data || [];
    DB._courtById = {};
    DB._courtByLabel = {};
    DB.courts.forEach(function(c) {
      const lbl = c.label || c.name || ('Court ' + c.court_no);
      DB._courtById[c.id] = c;
      DB._courtByLabel[lbl] = c;
    });

    DB.categories = normalizeCategoriesFromDb_(catRes.data || []);
    DB.players = normalizePlayersFromDb_(teamRes.data || [], plRes.data || []);
    DB.teams = DB.players;
    DB.matches = normalizeMatchesFromDb_(matchRes.data || []);
    DB.protests = normalizeProtestsFromDb_(protRes.data || []);

    DB.appSettings = {};
    (appSetRes.data || []).forEach(function(row) {
      DB.appSettings[row.key] = row.value;
    });

    DB.serverTime = nowTimeStr_();
    updateSyncBadge_('🟢 Supabase Realtime • ' + DB.serverTime, '');
    renderAllViews();

    if (window.BADWEB_PUBLIC_MODE) {
      buildSidebarMenu();
      const sName = document.getElementById('sideTourName');
      const sVenue = document.getElementById('sideTourVenue');
      const sContact = document.getElementById('sideContactText');
      const heroApply = document.getElementById('heroApplyLink');
      const posterBox = document.getElementById('pubPosterBox');
      if (sName) sName.innerText = DB.settings.tournamentName || 'BAD WEB';
      if (sVenue) sVenue.innerText = DB.settings.venue || 'หน้าสาธารณะ (อ่านอย่างเดียว)';
      if (sContact) sContact.innerText = 'ติดต่อผู้จัด: ' + ((DB.activeTournament && DB.activeTournament.contact_info) || '-');
      if (heroApply && DB.activeTournament) {
        const open = DB.activeTournament.reg_open !== false;
        heroApply.href = open ? ('./register.html?t=' + encodeURIComponent(DB.activeTournamentId)) : 'javascript:void(0)';
        heroApply.innerText = open ? '✍️ สมัครแข่งขันทันที' : '🔒 ปิดรับสมัครแล้ว';
        heroApply.style.opacity = open ? '1' : '0.55';
        heroApply.style.pointerEvents = open ? '' : 'none';
      }
      if (posterBox && DB.activeTournament && DB.activeTournament.poster_url) {
        posterBox.innerHTML = '<img src="' + esc(DB.activeTournament.poster_url) + '" alt="poster" style="width:100%;height:100%;object-fit:cover;display:block;">';
      }
    }
  } catch (err) {
    handleServerError(err);
  }
}

async function syncDeltaFromSupabase() {
  if (!currentUser || !DB.activeTournamentId || !navigator.onLine) return;
  if (pendingWrites > 0 || isSavingNow || hasPendingOfflineWrites_() || (Date.now() - lastScoreActionTime < 2500)) return;

  try {
    const sb = getSb_();
    const tid = DB.activeTournamentId;
    const [courtRes, matchRes, protRes] = await Promise.all([
      sb.from('courts').select('*').eq('tournament_id', tid).order('court_no', { ascending: true }),
      sb.from('matches').select('*').eq('tournament_id', tid).order('queue_order', { ascending: true }),
      sb.from('protests').select('*').eq('tournament_id', tid).order('created_at', { ascending: false })
    ]);

    if (courtRes.data) {
      DB.courts = courtRes.data;
      DB._courtById = {};
      DB._courtByLabel = {};
      DB.courts.forEach(function(c) {
        const lbl = c.label || c.name || ('Court ' + c.court_no);
        DB._courtById[c.id] = c;
        DB._courtByLabel[lbl] = c;
      });
    }
    if (matchRes.data) DB.matches = normalizeMatchesFromDb_(matchRes.data);
    if (protRes.data) DB.protests = normalizeProtestsFromDb_(protRes.data);

    DB.serverTime = nowTimeStr_();
    updateSyncBadge_('🟢 Realtime สด • ' + DB.serverTime, '');
    renderOverviewDashboard();
    if (currentPageId === 'liveScorePage' && typeof renderLiveScoreboard === 'function') renderLiveScoreboard();
    if (currentPageId === 'schedulePage' && typeof renderScheduleAndOverview === 'function') renderScheduleAndOverview();
    if (currentPageId === 'courtControlPage' && typeof renderCourtControlPage === 'function') renderCourtControlPage(true);
    if (currentPageId === 'bracketPage' && typeof renderBracketAndLogs === 'function') renderBracketAndLogs();
    if (currentPageId === 'standingsPage' && typeof renderStandings === 'function') renderStandings();
    if (currentPageId === 'umpirePage' && typeof renderUmpireConsole === 'function') renderUmpireConsole();
  } catch (err) {
    console.warn('syncDeltaFromSupabase:', err);
  }
}

function setupRealtimeSubscription_() {
  try {
    const sb = getSb_();
    if (realtimeChannel) {
      sb.removeChannel(realtimeChannel);
      realtimeChannel = null;
    }
    realtimeChannel = sb.channel('badweb-realtime-main')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'matches' }, function() {
        scheduleRealtimeRefresh_();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'courts' }, function() {
        scheduleRealtimeRefresh_();
      })
      .subscribe(function(status) {
        if (status === 'SUBSCRIBED') {
          updateSyncBadge_('🟢 Supabase Realtime • ' + nowTimeStr_(), '');
        }
      });
  } catch (err) {
    console.warn('Realtime init warn:', err);
  }
}

function scheduleRealtimeRefresh_() {
  if (realtimeDebounceTimer) clearTimeout(realtimeDebounceTimer);
  realtimeDebounceTimer = setTimeout(function() {
    syncDeltaFromSupabase();
  }, 350);
}

function syncFromGoogleSheets(showInd) { return syncFromSupabase(showInd); }
function syncDeltaFromGoogleSheets() { return syncDeltaFromSupabase(); }

function forceSyncNow() {
  pendingWrites = 0;
  lastScoreActionTime = 0;
  if (typeof flushOfflineScoreQueue === 'function') flushOfflineScoreQueue();
  syncFromSupabase(true);
  showToast('กำลังซิงค์ข้อมูลล่าสุดจาก Supabase...', 'info');
}
/* ================= MASTER RENDER DISPATCHER ================= */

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

function buildTeamRosterBlock_(teamName, det, isDouble, alignRight) {
  const clean = stripSeedBadge_(teamName || '-');
  const isPlaceholder = !clean || clean === 'BYE' || clean.indexOf('รอผู้ชนะ') !== -1 || clean.indexOf('ผู้แพ้') !== -1 || clean.indexOf('รอคู่แข่งขัน') !== -1;
  const clubLabel = (det && det.club && det.club !== 'อิสระ') ? det.club : (isPlaceholder ? clean : 'อิสระ');

  const names = [];
  if (det && det.p1) names.push(det.p1);
  if (isDouble && det && det.p2) names.push(det.p2);
  if (!names.length && !isPlaceholder) {
    clean.split('/').forEach(function(n) {
      const t = n.trim();
      if (t) names.push(t);
    });
  }
  if (isDouble && names.length === 1 && !isPlaceholder) {
    names.push('รอคู่');
  }

  const avatarsHtml = isPlaceholder
    ? ''
    : '<span class="tm-av">' +
        '<img src="' + esc(det.av1) + '" alt="">' +
        (isDouble && det.av2 ? '<img src="' + esc(det.av2) + '" alt="">' : '') +
      '</span>';

  const playersHtml = isPlaceholder
    ? '<span class="tm-names">' + esc(clean) + '</span>'
    : '<span class="tm-names">' +
        'ผู้เล่น 1: <b>' + esc(names[0] || '-') + '</b>' +
        (isDouble ? ' • ผู้เล่น 2: <b>' + esc(names[1] || '-') + '</b>' : '') +
      '</span>';

  return '<div class="tm" style="' + (alignRight ? 'justify-content:flex-end; text-align:right;' : '') + '">' +
    avatarsHtml +
    '<div class="tm-text">' +
      '<span class="tm-club">' + esc(clubLabel) + '</span>' +
      playersHtml +
    '</div>' +
  '</div>';
}

function renderOverviewDashboard() {
  const s = DB.settings || {};
  const players = DB.players || [];
  const matches = DB.matches || [];
  const protests = DB.protests || [];
  const cats = getCategoryList();

  const tName = s.tournamentName || 'BAD WEB Tournament';
  const venue = s.venue || '-';
  const tDate = s.tournamentDate ? formatThaiDateShort(s.tournamentDate) : 'ยังไม่ระบุวันแข่ง';
  const courts = getConfiguredCourtsList_();

  const setText = function(id, val) { const el = document.getElementById(id); if (el) el.innerText = val; };

  setText('topbarTournamentName', tName);
  setText('ovTName', tName);
  setText('ovTMeta', '📍 ' + venue + '  •  📅 ' + tDate + '  •  🏟️ ' + courts.length + ' สนาม');

  const readyPlayers = players.filter(function(p) {
    return (p.verifyStatus || 'รอตรวจสอบ') === 'ผ่าน' && (p.payStatus || 'ยังไม่ชำระ') === 'ชำระเงินแล้ว';
  }).length;
  const finCount = matches.filter(function(m) { return m.status === 'Finished'; }).length;
  const liveCount = matches.filter(function(m) { return m.status === 'Live'; }).length;
  const schedCount = matches.filter(function(m) { return m.status !== 'Finished' && m.status !== 'Live'; }).length;
  const certCount = matches.filter(function(m) { return String(m.certified || '').toLowerCase() === 'yes'; }).length;
  const pendProt = protests.filter(function(p) { return p.status === 'Pending'; }).length;
  const pct = matches.length ? Math.round((finCount / matches.length) * 100) : 0;

  setText('statCategories', cats.length + ' รุ่น');
  setText('statCourtsActive', courts.length + ' สนาม');
  setText('statScheduled', schedCount + ' คู่');
  setText('statPendingProtests', pendProt + ' เรื่อง');
  setText('ovProgressBadge', pct + '%');
  const pb = document.getElementById('ovProgressBar');
  if (pb) pb.style.width = pct + '%';

  setText('statPlayers', players.length);
  setText('statPlayersSub', 'พร้อมจับสลาก (ผ่าน+ชำระแล้ว) ' + readyPlayers + ' ทีม');
  setText('statMatches', matches.length);
  setText('statFinishedSub', 'แข่งขันเสร็จแล้ว ' + finCount + ' คู่');
  setText('statLive', liveCount);
  setText('statCertified', certCount);

  const ovTable = document.getElementById('overviewMatchesTable');
  if (ovTable) {
    const sorted = matches.slice().sort(function(a, b) {
      const rank = function(m) { return m.status === 'Live' ? 0 : (m.status === 'Finished' ? 1 : 2); };
      return rank(a) - rank(b);
    }).slice(0, 12);

    if (!sorted.length) {
      ovTable.innerHTML = '<tbody><tr><td style="text-align:center; padding:24px; color:#64748b;">ยังไม่มีโปรแกรมการแข่งขันในระบบ</td></tr></tbody>';
    } else {
      let rows = '<thead><tr><th>รหัส</th><th>สนาม / เวลา</th><th>ประเภท</th><th>ฝ่าย A (ทีม • รูป • ผู้เล่น 1, 2)</th><th>ฝ่าย B (ทีม • รูป • ผู้เล่น 1, 2)</th><th>คะแนน</th><th>สถานะ</th></tr></thead><tbody>';
      sorted.forEach(function(m) {
        const lbl = getThaiMatchStatusLabel_(m.status);
        const bCls = lbl === 'กำลังแข่งขัน' ? 'badge-player' : (lbl === 'เสร็จสิ้น' ? 'badge-admin' : 'badge-referee');
        const isD = isDoubleCategory(m.category);
        const detA = getTeamDetailsFromPlayers(m.teamA, m.avatarA1, m.avatarA2, m.category);
        const detB = getTeamDetailsFromPlayers(m.teamB, m.avatarB1, m.avatarB2, m.category);

        rows += '<tr style="cursor:pointer;" onclick="if(typeof openMatchPosterModal===\'function\') openMatchPosterModal(\'' + esc(m.matchId) + '\')">' +
          '<td><b>' + esc(m.matchId) + '</b></td>' +
          '<td>' + esc(m.court || '-') + ' <span style="color:#64748b;">(' + esc(m.time || '-') + ')</span></td>' +
          '<td><span class="badge badge-navy">' + esc(m.category) + '</span></td>' +
          '<td>' + buildTeamRosterBlock_(m.teamA, detA, isD, false) + '</td>' +
          '<td>' + buildTeamRosterBlock_(m.teamB, detB, isD, false) + '</td>' +
          '<td class="tabular-nums"><b>' + esc(m.scoreSummary || '0-0') + '</b></td>' +
          '<td><span class="badge ' + bCls + '">' + esc(lbl) + '</span></td></tr>';
      });
      ovTable.innerHTML = rows + '</tbody>';
    }
  }
}

function renderTournamentInfo() {
  const s = DB.settings || {};
  const setText = function(id, v) { const el = document.getElementById(id); if (el) el.innerText = v; };
  const setVal = function(id, v) {
    const el = document.getElementById(id);
    if (el && document.activeElement !== el) el.value = v;
  };

  setText('dispTName', s.tournamentName || 'BAD WEB Tournament');
  setText('dispVenue', '📍 สถานที่: ' + (s.venue || '-'));
  setText('dispCourts', getConfiguredCourtsList_().length + ' สนาม');
  setText('dispTDate', s.tournamentDate ? formatThaiDateShort(s.tournamentDate) : 'ยังไม่ระบุ');
  setText('dispCatCount', getCategoryList().length + ' ประเภท');

  setVal('setTName', s.tournamentName || '');
  setVal('setVenue', s.venue || '');
  setVal('setCourts', s.courtsCount || 6);
  setVal('setTDate', s.tournamentDate || '');
  if (s.courtNamesJson) {
    try {
      const arr = typeof s.courtNamesJson === 'string' ? JSON.parse(s.courtNamesJson) : s.courtNamesJson;
      if (Array.isArray(arr)) setVal('setCourtNames', arr.join(', '));
    } catch (e) {}
  }
}

/* ================= SETTINGS, CATEGORIES & RULES (SUPABASE) ================= */

async function saveSettingsToSheet() {
  const tName = (document.getElementById('setTName').value || '').trim() || 'BAD WEB Tournament';
  const venue = (document.getElementById('setVenue').value || '').trim();
  const courtsNum = Math.max(1, Math.min(30, parseInt(document.getElementById('setCourts').value, 10) || 6));
  const tDate = (document.getElementById('setTDate').value || '').trim() || null;
  const rawNames = (document.getElementById('setCourtNames').value || '').trim();
  const customCourts = rawNames
    ? rawNames.split(',').map(function(x) { return x.trim(); }).filter(Boolean)
    : [];

  pendingWrites++;
  try {
    const sb = getSb_();
    const tid = await ensureActiveTournamentId_();
    const updPayload = {
      name: tName,
      venue: venue,
      courts_count: courtsNum,
      court_names_json: customCourts
    };
    if (tDate) updPayload.start_date = tDate;

    const { error } = await sb.from('tournaments').update(updPayload).eq('id', tid);
    if (error) {
      delete updPayload.start_date;
      const { error: err2 } = await sb.from('tournaments').update(updPayload).eq('id', tid);
      if (err2) throw err2;
    }
    await syncCourtsTableCount_(tid, courtsNum, customCourts);
    pendingWrites = Math.max(0, pendingWrites - 1);
    await syncFromSupabase(false);
    showToast('บันทึกการตั้งค่ารายการแข่งขันเรียบร้อยแล้ว', 'success');
  } catch (err) {
    pendingWrites = Math.max(0, pendingWrites - 1);
    handleServerError(err);
  }
}

async function loadCategoriesFromServer(redrawPlayers) {
  if (!DB.activeTournamentId || pendingWrites > 0) return;
  try {
    const sb = getSb_();
    const { data, error } = await sb
      .from('categories')
      .select('*')
      .eq('tournament_id', DB.activeTournamentId)
      .order('code', { ascending: true });
    if (error) throw error;
    DB.categories = normalizeCategoriesFromDb_(data || []);
    syncCategoryUI();
    renderSettingsCategories();
    if (redrawPlayers) renderPlayersTable();
  } catch (err) {
    console.warn('loadCategoriesFromServer:', err);
  }
}

function getCatQualifyConfig_(catCodeOrObj) {
  let c = null;
  if (catCodeOrObj && typeof catCodeOrObj === 'object') {
    c = catCodeOrObj;
  } else {
    const code = String(catCodeOrObj || '').trim().toUpperCase();
    c = getCategoryList().find(function(x) {
      return String(x.code || '').trim().toUpperCase() === code;
    }) || null;
  }

  let rules = {};
  if (c && c.rulesJson) {
    try {
      rules = typeof c.rulesJson === 'string' ? JSON.parse(c.rulesJson) : c.rulesJson;
    } catch (e) { rules = {}; }
  }

  let qPerGroup = parseInt(rules.qualifyPerGroup !== undefined ? rules.qualifyPerGroup : (c && c.qualifyPerGroup), 10);
  if (isNaN(qPerGroup) || qPerGroup < 1) qPerGroup = 2;
  if (qPerGroup > 8) qPerGroup = 8;

  let bestExtra = parseInt(rules.bestExtraCount !== undefined ? rules.bestExtraCount : (c && c.bestExtraCount), 10);
  if (isNaN(bestExtra) || bestExtra < 0) bestExtra = 0;
  if (bestExtra > 16) bestExtra = 16;

  let groupCount = 0;
  if (c && c.code && typeof gdParseLockJson_ === 'function') {
    const lockObj = gdParseLockJson_(c.code);
    if (lockObj && lockObj.locked === true && lockObj.groups && typeof lockObj.groups === 'object') {
      groupCount = Object.keys(lockObj.groups).length;
    }
  }
  if (!groupCount && c && Number(c.groupCount || 0) > 0) {
    groupCount = Number(c.groupCount || 0);
  }

  const autoTotal = groupCount > 0 ? (groupCount * qPerGroup) : 0;
  const totalQualifiers = groupCount > 0 ? (autoTotal + bestExtra) : 0;
  let bracketSize = 0;
  if (totalQualifiers > 0) {
    bracketSize = 2;
    while (bracketSize < totalQualifiers && bracketSize < 32) bracketSize *= 2;
  }

  return {
    qualifyPerGroup: qPerGroup,
    bestExtraCount: bestExtra,
    extraRank: qPerGroup + 1,
    thirdPlaceMatch: false,
    groupCount: groupCount,
    autoTotal: autoTotal,
    totalQualifiers: totalQualifiers,
    bracketSize: bracketSize,
    byeCount: bracketSize > totalQualifiers ? (bracketSize - totalQualifiers) : 0
  };
}

function updateEditCatQualifyPreview_() {
  const box = document.getElementById('editCatQualifyPreview');
  if (!box) return;
  const code = (document.getElementById('editCatCode') || {}).value || '';
  const qPer = Math.max(1, parseInt((document.getElementById('editCatQualifyPerGroup') || {}).value, 10) || 2);
  const extra = Math.max(0, parseInt((document.getElementById('editCatBestExtra') || {}).value, 10) || 0);
  const maxT = Math.max(0, parseInt((document.getElementById('editCatMaxTeams') || {}).value, 10) || 0);

  let lockedGroups = 0;
  if (code && typeof gdParseLockJson_ === 'function') {
    const lockObj = gdParseLockJson_(code);
    if (lockObj && lockObj.locked === true && lockObj.groups) {
      lockedGroups = Object.keys(lockObj.groups).length;
    }
  }
  const extraRank = qPer + 1;
  const ruleSummary = 'เข้ารอบอัตโนมัติ <b>กลุ่มละ ' + qPer + ' ทีม</b>' +
    (extra > 0 ? (' + <b>อันดับ ' + extraRank + ' ดีสุด ' + extra + ' ทีม</b>') : ' (ไม่ใช้โควต้าอันดับถัดไปดีสุด)');

  if (lockedGroups > 0) {
    const totalQ = (lockedGroups * qPer) + extra;
    let bSize = 2;
    while (bSize < totalQ && bSize < 32) bSize *= 2;
    const byes = Math.max(0, bSize - totalQ);
    const overNote = totalQ > 32 ? ' <b style="color:#dc2626;">(เกิน 32 ทีม!)</b>' : '';
    box.innerHTML =
      ruleSummary + '<br>' +
      'กลุ่มที่จับฉลากแล้ว <b>' + lockedGroups + ' กลุ่ม</b> → เข้ารอบรวม <b>' + totalQ + ' ทีม</b>' + overNote +
      ' → <b>สาย KO ' + bSize + ' ทีม</b> ' + (byes > 0 ? '(มี ' + byes + ' BYE)' : '(เต็มสาย ไม่มี BYE)');
  } else {
    const estNote = maxT > 0 ? (' (ตั้งเป้ารับสูงสุด ' + maxT + ' ทีม — คำนวณสาย KO อัตโนมัติหลังจับฉลากกลุ่มจริง)') : ' (คำนวณสาย KO อัตโนมัติหลังจับฉลากกลุ่มจริง)';
    box.innerHTML = ruleSummary + '<br><span style="color:#475569;">ยังไม่ได้ยืนยันจับฉลากกลุ่ม' + estNote + '</span>';
  }
}

function renderSettingsCategories() {
  const wrap = document.getElementById('settingsCatList');
  const badge = document.getElementById('catTotalBadge');
  const list = getCategoryList();
  if (badge) badge.innerText = list.length + ' ประเภท';
  if (!wrap) return;

  if (!list.length) {
    wrap.innerHTML = '<div style="color:#64748b; padding:10px;">ยังไม่มีประเภทการแข่งขัน — เพิ่มรุ่นแรกด้านบนได้เลย</div>';
    return;
  }

  wrap.innerHTML = list.map(function(c) {
    const count = (DB.players || []).filter(function(p) { return String(p.category).toUpperCase() === c.code; }).length;
    const confirmedCount = (DB.players || []).filter(function(p) {
      return String(p.category).toUpperCase() === c.code &&
        p.verifyStatus === 'ผ่าน' &&
        p.payStatus === 'ชำระเงินแล้ว';
    }).length;
    const isD = c.mode === 'DOUBLE';
    let ruleLabel = '3x21';
    let maxTeams = Number(c.maxTeams || 0);
    try {
      const r = JSON.parse(c.rulesJson || '{}');
      if (r.gamesCount && r.winPoints) ruleLabel = r.gamesCount + 'x' + r.winPoints;
      if (!maxTeams && r.maxTeams !== undefined) maxTeams = Number(r.maxTeams || 0);
    } catch (e) {}
    const qCfg = getCatQualifyConfig_(c);
    const qBadgeText = 'เข้ารอบกลุ่มละ ' + qCfg.qualifyPerGroup +
      (qCfg.bestExtraCount > 0 ? (' + ที่ ' + qCfg.extraRank + ' ดีสุด ' + qCfg.bestExtraCount) : '');

    const isFull = maxTeams > 0 && confirmedCount >= maxTeams;
    const quotaText = maxTeams > 0
      ? ('ยืนยันแล้ว ' + confirmedCount + ' / ' + maxTeams + ' ทีม' +
          (isFull ? ' <span style="color:#dc2626; font-weight:700;">(เต็มแล้ว)</span>' : ' (เหลือ ' + (maxTeams - confirmedCount) + ')') +
          ' • สมัครทั้งหมด ' + count)
      : ('ยืนยันแล้ว ' + confirmedCount + ' ทีม (ไม่จำกัด) • สมัครทั้งหมด ' + count);
    return '<div class="cat-tile">' +
      '<div style="min-width:0; flex:1;">' +
        '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
          '<span class="cat-code-pill">' + esc(c.code) + '</span>' +
          '<span class="mode-badge ' + (isD ? 'is-double' : 'is-single') + '">' + (isD ? 'คู่ (2 คน)' : 'เดี่ยว (1 คน)') + '</span>' +
          '<span class="badge badge-viewer">' + esc(ruleLabel) + '</span>' +
          '<span style="font-size:0.7rem; font-weight:700; color:#1d4ed8; background:#eff6ff; border:1px solid #bfdbfe; padding:2px 7px; border-radius:999px;">🎯 ' + esc(qBadgeText) + '</span>' +
        '</div>' +
        '<div style="margin-top:5px; font-weight:700; color:#0f172a;">' + esc(c.name || c.code) + '</div>' +
        '<div style="font-size:0.75rem; color:#64748b;">' + quotaText + '</div>' +
      '</div>' +
      '<div style="display:flex; flex-direction:column; gap:5px;">' +
        '<button type="button" class="btn-soft-edit" onclick="editCategoryByCode(\'' + esc(c.code) + '\')">แก้ไข</button>' +
        '<button type="button" class="btn-soft-danger" onclick="removeCategoryFromSettings(\'' + esc(c.code) + '\', ' + count + ')">ลบ</button>' +
      '</div></div>';
  }).join('');

  const sig = list.map(function(c) { return c.code + ':' + c.name + ':' + c.mode + ':' + (c.rulesJson || ''); }).join('|');
  if (window.__catSigV2 !== sig) {
    window.__catSigV2 = sig;
    syncRuleCatDropdown_();
  }
  if (typeof renderPlayersCatPills_ === 'function') renderPlayersCatPills_();
}

function syncCategoryUI() {
  const cats = getCategoryList();
  const buildOpts = function(includeAll, allLabel) {
    const head = includeAll ? ('<option value="ALL">' + esc(allLabel || 'ทุกประเภท') + '</option>') : '';
    return head + cats.map(function(c) {
      return '<option value="' + esc(c.code) + '">' + esc(c.code) + ' — ' + esc(c.name || c.code) + '</option>';
    }).join('');
  };

  const singleIds = ['pCat', 'drawCategorySelect', 'bracketCatFilter', 'mCat'];
  singleIds.forEach(function(id) {
    const el = document.getElementById(id);
    if (!el) return;
    const prev = el.value;
    const html = buildOpts(false);
    if (el.innerHTML !== html) el.innerHTML = html;
    if (prev && cats.some(function(c) { return c.code === prev; })) el.value = prev;
    else if (cats.length && !el.value) el.value = cats[0].code;
  });

  const filterIds = [
    { id: 'scheduleCatFilter', label: 'ทุกประเภท' },
    { id: 'repCatFilter', label: 'ทุกประเภท' },
    { id: 'assignFilterCategory', label: 'ทุกประเภท/รุ่น' }
  ];
  filterIds.forEach(function(item) {
    const el = document.getElementById(item.id);
    if (!el) return;
    const prev = el.value || 'ALL';
    const html = buildOpts(true, item.label);
    if (el.innerHTML !== html) el.innerHTML = html;
    const ok = prev === 'ALL' || cats.some(function(c) { return c.code === prev; });
    el.value = ok ? prev : 'ALL';
  });

  renderPlayersCatPills_();
}

function ensurePlayersCatPillStyles_() {
  if (document.getElementById('plCatPillsModernCss')) return;
  const st = document.createElement('style');
  st.id = 'plCatPillsModernCss';
  st.textContent =
    '#plCatPills{display:flex;flex-wrap:wrap;gap:8px;align-items:center;}' +
    '#plCatPills .pl-cat-pill{display:inline-flex;align-items:center;gap:6px;padding:7px 16px;border-radius:999px;border:1.5px solid #e2e8f0;background:#ffffff;color:#334155;font-size:0.84rem;font-weight:800;cursor:pointer;box-shadow:0 2px 5px rgba(15,23,42,0.04);transition:all .16s ease;}' +
    '#plCatPills .pl-cat-pill:hover{border-color:#93c5fd;color:#1d4ed8;background:#eff6ff;transform:translateY(-1px);box-shadow:0 4px 10px rgba(37,99,235,0.12);}' +
    '#plCatPills .pl-cat-pill.active{border-color:transparent;background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%);color:#ffffff;box-shadow:0 6px 14px rgba(30,58,138,0.28);transform:translateY(-1px);}';
  document.head.appendChild(st);
}

function renderPlayersCatPills_() {
  ensurePlayersCatPillStyles_();
  const wrap = document.getElementById('plCatPills');
  if (!wrap) return;
  const cats = getCategoryList();
  if (!cats || !cats.length) {
    wrap.innerHTML = '';
    return;
  }

  const cur = String(currentPlayersCat || 'ALL').trim().toUpperCase();
  wrap.innerHTML = cats.map(function(c) {
    const code = String(c.code || '').trim().toUpperCase();
    const isAct = (cur === code);
    return '<button type="button" class="pl-cat-pill' + (isAct ? ' active' : '') + '" onclick="setPlayersCatFilter(\'' + esc(code) + '\', this)">🏆 ' + esc(code) + '</button>';
  }).join('');
}

async function upsertCategorySupabase_(rowObj, rulesObj) {
  const sb = getSb_();
  const tid = await ensureActiveTournamentId_();
  const existing = DB._catByCode[rowObj.code];
  const payload = {
    tournament_id: tid,
    code: rowObj.code,
    name: rowObj.name || rowObj.code,
    mode: rowObj.mode || 'DOUBLE',
    active: true,
    format: rowObj.format || 'SMART_DYNAMIC_BRACKET',
    group_count: Number(rowObj.groupCount || 2),
    qualify_per_group: Number(rowObj.qualifyPerGroup || 2),
    final_rule_json: rulesObj || {}
  };

  if (existing && existing.id) {
    const { error } = await sb.from('categories').update(payload).eq('id', existing.id);
    if (error) throw error;
  } else {
    const { error } = await sb.from('categories').insert([payload]);
    if (error) throw error;
  }
}

async function addCategoryFromSettings() {
  const code = (document.getElementById('newCatCode').value || '').trim().toUpperCase();
  const name = (document.getElementById('newCatName').value || '').trim() || code;
  const mode = document.getElementById('newCatMode').value;
  const maxTeamsRaw = parseInt((document.getElementById('newCatMaxTeams') || {}).value, 10);
  const maxTeams = isNaN(maxTeamsRaw) || maxTeamsRaw < 0 ? 0 : maxTeamsRaw;
  const qPerRaw = parseInt((document.getElementById('newCatQualifyPerGroup') || {}).value, 10);
  const qualifyPerGroup = isNaN(qPerRaw) || qPerRaw < 1 ? 2 : Math.min(8, qPerRaw);
  const extraRaw = parseInt((document.getElementById('newCatBestExtra') || {}).value, 10);
  const bestExtraCount = isNaN(extraRaw) || extraRaw < 0 ? 0 : Math.min(16, extraRaw);
  if (!code) { showToast('กรุณากรอกรหัสประเภท เช่น BG, NB, MS', 'warning'); return; }

  const initRules = {
    gamesCount: 3,
    winPoints: 21,
    deuce: true,
    maxPoints: 30,
    switchPoint: 11,
    maxTeams: maxTeams,
    qualifyPerGroup: qualifyPerGroup,
    bestExtraCount: bestExtraCount,
    thirdPlaceMatch: false
  };

  pendingWrites++;
  try {
    await upsertCategorySupabase_({
      code: code, name: name, mode: mode,
      format: 'SMART_DYNAMIC_BRACKET', groupCount: 2, qualifyPerGroup: qualifyPerGroup
    }, initRules);

    document.getElementById('newCatCode').value = '';
    document.getElementById('newCatName').value = '';
    const maxEl = document.getElementById('newCatMaxTeams');
    if (maxEl) maxEl.value = '16';
    const qEl = document.getElementById('newCatQualifyPerGroup');
    if (qEl) qEl.value = '2';
    const exEl = document.getElementById('newCatBestExtra');
    if (exEl) exEl.value = '0';

    pendingWrites = Math.max(0, pendingWrites - 1);
    await loadCategoriesFromServer(false);
    showToast('เพิ่มประเภท ' + code + ' เรียบร้อยแล้ว', 'success');
  } catch (err) {
    pendingWrites = Math.max(0, pendingWrites - 1);
    handleServerError(err);
  }
}

function editCategoryByCode(code) {
  const found = getCategoryList().find(function(c) { return c.code === code; });
  if (!found) return;
  document.getElementById('editCatCode').value = found.code;
  document.getElementById('editCatName').value = found.name || found.code;
  document.getElementById('editCatMode').value = found.mode === 'SINGLE' ? 'SINGLE' : 'DOUBLE';
  const maxEl = document.getElementById('editCatMaxTeams');
  if (maxEl) {
    let maxTeamsVal = Number(found.maxTeams || 0);
    if (!maxTeamsVal && found.rulesJson) {
      try {
        const parsedR = typeof found.rulesJson === 'string' ? JSON.parse(found.rulesJson) : found.rulesJson;
        if (parsedR && parsedR.maxTeams !== undefined) maxTeamsVal = Number(parsedR.maxTeams || 0);
      } catch (e) {}
    }
    maxEl.value = isNaN(maxTeamsVal) || maxTeamsVal < 0 ? 0 : maxTeamsVal;
  }
  const qCfg = getCatQualifyConfig_(found);
  const qEl = document.getElementById('editCatQualifyPerGroup');
  if (qEl) qEl.value = String(qCfg.qualifyPerGroup);
  const exEl = document.getElementById('editCatBestExtra');
  if (exEl) exEl.value = String(qCfg.bestExtraCount);
  updateEditCatQualifyPreview_();
  openModal('editCategoryModal');
}

async function submitEditCategoryModal() {
  const code = document.getElementById('editCatCode').value;
  const name = (document.getElementById('editCatName').value || '').trim() || code;
  const mode = document.getElementById('editCatMode').value;
  const maxEl = document.getElementById('editCatMaxTeams');
  let maxTeams = 0;
  if (maxEl) {
    const maxTeamsRaw = parseInt(maxEl.value, 10);
    maxTeams = isNaN(maxTeamsRaw) || maxTeamsRaw < 0 ? 0 : maxTeamsRaw;
  }
  const qPerRaw = parseInt((document.getElementById('editCatQualifyPerGroup') || {}).value, 10);
  const qualifyPerGroup = isNaN(qPerRaw) || qPerRaw < 1 ? 2 : Math.min(8, qPerRaw);
  const extraRaw = parseInt((document.getElementById('editCatBestExtra') || {}).value, 10);
  const bestExtraCount = isNaN(extraRaw) || extraRaw < 0 ? 0 : Math.min(16, extraRaw);

  const existing = getCategoryList().find(function(c) { return c.code === code; }) || {};
  let mergedRules = {};
  if (existing.rulesJson) {
    try {
      mergedRules = typeof existing.rulesJson === 'string' ? JSON.parse(existing.rulesJson) : Object.assign({}, existing.rulesJson);
    } catch (e) { mergedRules = {}; }
  }
  mergedRules.maxTeams = maxTeams;
  mergedRules.qualifyPerGroup = qualifyPerGroup;
  mergedRules.bestExtraCount = bestExtraCount;
  mergedRules.thirdPlaceMatch = false;

  closeModal('editCategoryModal');
  pendingWrites++;
  try {
    await upsertCategorySupabase_({
      code: code,
      name: name,
      mode: mode,
      format: existing.format || 'SMART_DYNAMIC_BRACKET',
      groupCount: existing.groupCount || 2,
      qualifyPerGroup: qualifyPerGroup
    }, mergedRules);
    pendingWrites = Math.max(0, pendingWrites - 1);
    await loadCategoriesFromServer(true);
    if (typeof loadRuleFormForCat === 'function') loadRuleFormForCat();
    if (typeof renderStandings === 'function') renderStandings();
    if (typeof renderBracketAndLogs === 'function') renderBracketAndLogs();
    showToast('อัปเดตประเภท ' + code + ' เรียบร้อยแล้ว', 'success');
  } catch (err) {
    pendingWrites = Math.max(0, pendingWrites - 1);
    handleServerError(err);
  }
}

async function removeCategoryFromSettings(code, usedCount) {
  if (usedCount > 0) {
    showToast('ไม่สามารถลบประเภท ' + code + ' ได้ เนื่องจากยังมีนักกีฬาลงทะเบียนอยู่ ' + usedCount + ' ทีม', 'error');
    return;
  }
  if (!confirm('ยืนยันลบประเภทการแข่งขัน ' + code + ' ?')) return;

  const existing = DB._catByCode[code];
  if (!existing || !existing.id) return;

  pendingWrites++;
  try {
    const sb = getSb_();
    const { error } = await sb.from('categories').delete().eq('id', existing.id);
    if (error) throw error;
    if (currentPlayersCat === code) currentPlayersCat = 'ALL';
    if (currentStandingsCat === code) currentStandingsCat = 'ALL';
    pendingWrites = Math.max(0, pendingWrites - 1);
    await syncFromSupabase(false);
    showToast('ลบประเภท ' + code + ' เรียบร้อยแล้ว', 'success');
  } catch (err) {
    pendingWrites = Math.max(0, pendingWrites - 1);
    handleServerError(err);
  }
}

function syncRuleCatDropdown_() {
  const sel = document.getElementById('ruleCatCode');
  if (!sel) return;
  const cats = getCategoryList();
  const prev = sel.value;
  sel.innerHTML = cats.map(function(c) {
    return '<option value="' + esc(c.code) + '">' + esc(c.code) + ' — ' + esc(c.name || c.code) + '</option>';
  }).join('');
  if (prev && cats.some(function(c) { return c.code === prev; })) sel.value = prev;
  loadRuleFormForCat();
}

function loadRuleFormForCat() {
  const sel = document.getElementById('ruleCatCode');
  if (!sel || !sel.value) return;
  const cat = getCategoryList().find(function(c) { return c.code === sel.value; });
  let rules = RULE_PRESETS_V1['3x21'];
  if (cat && cat.rulesJson) {
    try {
      const parsed = typeof cat.rulesJson === 'string' ? JSON.parse(cat.rulesJson) : cat.rulesJson;
      if (parsed && parsed.winPoints) rules = parsed;
    } catch (e) {}
  }
  const qCfg = getCatQualifyConfig_(cat || sel.value);
  document.getElementById('ruleFormat').value = (cat && cat.format) || 'SMART_DYNAMIC_BRACKET';
  document.getElementById('ruleGroupCount').value = (cat && cat.groupCount) || 2;
  document.getElementById('ruleQualifyPerGroup').value = qCfg.qualifyPerGroup;
  document.getElementById('ruleGamesCount').value = rules.gamesCount || 3;
  document.getElementById('ruleWinPoints').value = rules.winPoints || 21;
  document.getElementById('ruleDeuce').value = String(rules.deuce !== false);
  document.getElementById('ruleMaxPoints').value = rules.maxPoints || 30;
  document.getElementById('ruleSwitchPoint').value = rules.switchPoint != null ? rules.switchPoint : 11;

  const thirdEl = document.getElementById('ruleThirdPlace');
  if (thirdEl) {
    thirdEl.value = 'false';
    thirdEl.disabled = true;
    thirdEl.title = 'ระบบกำหนดให้รอบรองชนะเลิศรับรางวัลอันดับ 3 ร่วม (ไม่มีคู่ชิงอันดับ 3)';
  }

  const ruleMaxEl = document.getElementById('ruleMaxTeams');
  if (ruleMaxEl) {
    let maxTeamsVal = Number((cat && cat.maxTeams) || 0);
    if (!maxTeamsVal && cat && cat.rulesJson) {
      try {
        const parsedR = typeof cat.rulesJson === 'string' ? JSON.parse(cat.rulesJson) : cat.rulesJson;
        if (parsedR && parsedR.maxTeams !== undefined) maxTeamsVal = Number(parsedR.maxTeams || 0);
      } catch (e) {}
    }
    ruleMaxEl.value = isNaN(maxTeamsVal) || maxTeamsVal < 0 ? 0 : maxTeamsVal;
  }
}

function applyRulePreset(presetKey) {
  const r = RULE_PRESETS_V1[presetKey];
  if (!r) return;
  document.getElementById('ruleGamesCount').value = r.gamesCount;
  document.getElementById('ruleWinPoints').value = r.winPoints;
  document.getElementById('ruleDeuce').value = String(r.deuce);
  document.getElementById('ruleMaxPoints').value = r.maxPoints;
  document.getElementById('ruleSwitchPoint').value = r.switchPoint;
}

async function saveMatchRuleForCat() {
  const code = document.getElementById('ruleCatCode').value;
  if (!code) return;
  const cat = getCategoryList().find(function(c) { return c.code === code; }) || { code: code, name: code, mode: 'DOUBLE' };
  const ruleMaxRaw = parseInt((document.getElementById('ruleMaxTeams') || {}).value, 10);
  const maxTeams = isNaN(ruleMaxRaw) || ruleMaxRaw < 0 ? 0 : ruleMaxRaw;
  const qPerRaw = parseInt((document.getElementById('ruleQualifyPerGroup') || {}).value, 10);
  const qualifyPerGroup = isNaN(qPerRaw) || qPerRaw < 1 ? 2 : Math.min(8, qPerRaw);

  let prevRules = {};
  if (cat.rulesJson) {
    try {
      prevRules = typeof cat.rulesJson === 'string' ? JSON.parse(cat.rulesJson) : Object.assign({}, cat.rulesJson);
    } catch (e) { prevRules = {}; }
  }
  const qCfg = getCatQualifyConfig_(cat);
  const rules = Object.assign({}, prevRules, {
    gamesCount: Math.max(1, parseInt(document.getElementById('ruleGamesCount').value, 10) || 3),
    winPoints: Math.max(1, parseInt(document.getElementById('ruleWinPoints').value, 10) || 21),
    deuce: document.getElementById('ruleDeuce').value === 'true',
    maxPoints: Math.max(1, parseInt(document.getElementById('ruleMaxPoints').value, 10) || 30),
    switchPoint: Math.max(0, parseInt(document.getElementById('ruleSwitchPoint').value, 10) || 0),
    maxTeams: maxTeams,
    qualifyPerGroup: qualifyPerGroup,
    bestExtraCount: qCfg.bestExtraCount,
    thirdPlaceMatch: false
  });

  pendingWrites++;
  try {
    await upsertCategorySupabase_({
      code: cat.code,
      name: cat.name || cat.code,
      mode: cat.mode || 'DOUBLE',
      format: document.getElementById('ruleFormat').value,
      groupCount: parseInt(document.getElementById('ruleGroupCount').value, 10) || 2,
      qualifyPerGroup: qualifyPerGroup
    }, rules);
    pendingWrites = Math.max(0, pendingWrites - 1);
    await loadCategoriesFromServer(false);
    if (typeof renderStandings === 'function') renderStandings();
    if (typeof renderBracketAndLogs === 'function') renderBracketAndLogs();
    showToast('บันทึกกติกาประจำรุ่น ' + code + ' เรียบร้อยแล้ว', 'success');
  } catch (err) {
    pendingWrites = Math.max(0, pendingWrites - 1);
    handleServerError(err);
  }
}

/* ================= PLAYERS & CSV IMPORT (SUPABASE) ================= */

function setPlayersCatFilter(cat, btnEl) {
  const nextCat = cat ? String(cat).trim().toUpperCase() : 'ALL';
  if (nextCat !== String(currentPlayersCat || 'ALL').trim().toUpperCase()) {
    const stEl = document.getElementById('plStatusFilter');
    const clEl = document.getElementById('plClubFilter');
    if (stEl) stEl.value = 'ALL';
    if (clEl) clEl.value = 'ALL';
  }
  currentPlayersCat = nextCat;
  document.querySelectorAll('#plCatPills .pill-btn').forEach(function(b) { b.classList.remove('active'); });
  if (btnEl) btnEl.classList.add('active');
  renderPlayersTable();
}

function getPlayersCatStats_(catCode, excludePlayerId) {
  const code = String(catCode || '').trim().toUpperCase();
  const cat = getCategoryList().find(function(x) {
    return String(x.code || '').trim().toUpperCase() === code;
  });
  let maxTeams = Number((cat && cat.maxTeams) || 0);
  if (!maxTeams && cat && cat.rulesJson) {
    try {
      const r = typeof cat.rulesJson === 'string' ? JSON.parse(cat.rulesJson) : cat.rulesJson;
      if (r && r.maxTeams !== undefined) maxTeams = Number(r.maxTeams || 0);
    } catch (e) {}
  }
  if (isNaN(maxTeams) || maxTeams < 0) maxTeams = 0;

  const excl = String(excludePlayerId || '');
  const rows = (DB.players || []).filter(function(p) {
    return (!excl || String(p.id) !== excl) &&
      String(p.category || '').trim().toUpperCase() === code;
  });
  let confirmed = 0, pending = 0, failed = 0;
  rows.forEach(function(p) {
    const vs = p.verifyStatus || 'รอตรวจสอบ';
    const ps = p.payStatus || 'ยังไม่ชำระ';
    if (vs === 'ไม่ผ่าน' || vs === 'ถอนตัว') failed++;
    else if (vs === 'ผ่าน' && ps === 'ชำระเงินแล้ว') confirmed++;
    else pending++;
  });
  const total = rows.length;
  const remain = maxTeams > 0 ? Math.max(0, maxTeams - confirmed) : null;
  const isFull = maxTeams > 0 && confirmed >= maxTeams;
  return {
    code: code,
    cat: cat || null,
    maxTeams: maxTeams,
    total: total,
    confirmed: confirmed,
    pending: pending,
    failed: failed,
    remain: remain,
    isFull: isFull
  };
}

function syncPlayersViewMode_(showOverview, activeCatObj) {
  const ovWrap = document.getElementById('playersOverviewWrap');
  const detailBar = document.getElementById('playersDetailBar');
  const gridWrap = document.getElementById('playersCardsGrid');
  const kpiRow = document.querySelector('#playersPage .pl-kpi-row');
  const catPills = document.getElementById('plCatPills');
  const toolbarEl = (catPills && catPills.parentElement && catPills.parentElement.id !== 'playersPage')
    ? catPills.parentElement
    : null;

  if (detailBar && toolbarEl && toolbarEl.parentNode && !toolbarEl.contains(detailBar) && detailBar.nextElementSibling !== toolbarEl) {
    toolbarEl.parentNode.insertBefore(detailBar, toolbarEl);
  }

  if (ovWrap) ovWrap.style.display = showOverview ? '' : 'none';
  if (detailBar) detailBar.style.display = showOverview ? 'none' : '';
  if (toolbarEl) toolbarEl.style.display = showOverview ? 'none' : '';
  if (kpiRow) kpiRow.style.display = showOverview ? 'none' : '';
  if (gridWrap) gridWrap.style.display = showOverview ? 'none' : '';

  const addBtn = document.querySelector('#playersPage .page-header button[onclick^="openPlayerModal"]');
  if (addBtn) {
    addBtn.textContent = (!showOverview && activeCatObj)
      ? ('+ สมัครแข่งขัน ' + activeCatObj.code)
      : '+ สมัครแข่งขัน';
  }

  if (!showOverview && activeCatObj && detailBar) {
    const st = getPlayersCatStats_(activeCatObj.code);
    const modeText = activeCatObj.mode === 'DOUBLE' ? 'คู่ (2 คน)' : 'เดี่ยว (1 คน)';
    const quotaHtml = st.maxTeams > 0
      ? ('<span class="pl-quota-pill' + (st.isFull ? ' is-full' : '') + '">' +
          (st.isFull ? 'เต็มแล้ว • ' : '') +
          'ยืนยันแล้ว ' + st.confirmed + ' / ' + st.maxTeams + ' ทีม' +
          (st.isFull ? '' : ' (เหลือ ' + st.remain + ')') +
          '</span>')
      : ('<span class="pl-quota-pill is-unlim">ยืนยันแล้ว ' + st.confirmed + ' ทีม (ไม่จำกัด)</span>');
    detailBar.className = 'pl-detail-bar' + (st.isFull ? ' is-full' : (st.maxTeams === 0 ? ' is-unlim' : ''));
    detailBar.innerHTML =
      '<div class="pl-detail-left">' +
        '<button type="button" class="btn btn-outline pl-back-btn" onclick="setPlayersCatFilter(\'ALL\')">← กลับหน้าประเภท</button>' +
        '<div>' +
          '<div class="pl-detail-title">ประเภท ' + esc(activeCatObj.code) +
            (activeCatObj.name && activeCatObj.name !== activeCatObj.code ? ' — ' + esc(activeCatObj.name) : '') +
          '</div>' +
          '<div class="pl-detail-sub">' + modeText + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="pl-detail-right">' + quotaHtml + '</div>';
    if (typeof renderPlayersCatPills_ === 'function') renderPlayersCatPills_();
  }
}

function updateDetailCatKpis_(catCode) {
  if (String(currentPlayersCat || 'ALL').trim().toUpperCase() !== String(catCode || '').trim().toUpperCase()) return;
  const st = getPlayersCatStats_(catCode);
  const elTotal = document.getElementById('plKpiTotal');
  const elPass = document.getElementById('plKpiPass');
  const elPaid = document.getElementById('plKpiPaid');
  const elPend = document.getElementById('plKpiPending');
  if (elTotal) elTotal.innerText = st.total;
  if (elPass) elPass.innerText = st.maxTeams > 0 ? (st.confirmed + '/' + st.maxTeams) : st.confirmed;
  if (elPaid) elPaid.innerText = st.pending;
  if (elPend) elPend.innerText = st.failed;
}

function renderPlayersOverview_() {
  const ovWrap = document.getElementById('playersOverviewWrap');
  if (!ovWrap) return;
  const all = DB.players || [];
  const list = getCategoryList();

  let sumConfirmed = 0, sumPending = 0, sumFailed = 0;
  all.forEach(function(p) {
    const vs = p.verifyStatus || 'รอตรวจสอบ';
    const ps = p.payStatus || 'ยังไม่ชำระ';
    if (vs === 'ไม่ผ่าน' || vs === 'ถอนตัว') sumFailed++;
    else if (vs === 'ผ่าน' && ps === 'ชำระเงินแล้ว') sumConfirmed++;
    else sumPending++;
  });
  const sumTotal = all.length;

  const r = 42;
  const circ = 2 * Math.PI * r;
  const lenC = sumTotal > 0 ? (sumConfirmed / sumTotal) * circ : 0;
  const lenP = sumTotal > 0 ? (sumPending / sumTotal) * circ : 0;
  const lenF = sumTotal > 0 ? (sumFailed / sumTotal) * circ : 0;
  const segC = lenC > 0 ? '<circle cx="54" cy="54" r="' + r + '" fill="none" stroke="#059669" stroke-width="13" stroke-dasharray="' + lenC.toFixed(2) + ' ' + circ.toFixed(2) + '" stroke-dashoffset="0"/>' : '';
  const segP = lenP > 0 ? '<circle cx="54" cy="54" r="' + r + '" fill="none" stroke="#f59e0b" stroke-width="13" stroke-dasharray="' + lenP.toFixed(2) + ' ' + circ.toFixed(2) + '" stroke-dashoffset="' + (-lenC).toFixed(2) + '"/>' : '';
  const segF = lenF > 0 ? '<circle cx="54" cy="54" r="' + r + '" fill="none" stroke="#dc2626" stroke-width="13" stroke-dasharray="' + lenF.toFixed(2) + ' ' + circ.toFixed(2) + '" stroke-dashoffset="' + (-(lenC + lenP)).toFixed(2) + '"/>' : '';

  const summaryHtml =
    '<div class="pl-ov-summary">' +
      '<div class="pl-ov-donut-box">' +
        '<svg class="pl-ov-donut" width="108" height="108" viewBox="0 0 108 108">' +
          '<circle cx="54" cy="54" r="' + r + '" fill="none" stroke="#e2e8f0" stroke-width="13"/>' +
          '<g transform="rotate(-90 54 54)">' + segC + segP + segF + '</g>' +
          '<text x="54" y="51" text-anchor="middle" font-size="21" font-weight="800" fill="#0f172a">' + sumTotal + '</text>' +
          '<text x="54" y="67" text-anchor="middle" font-size="11" font-weight="600" fill="#64748b">ทีม</text>' +
        '</svg>' +
        '<div class="pl-ov-legend">' +
          '<div class="pl-ov-leg-row"><span class="pl-ov-dot" style="background:#059669;"></span><span>ยืนยันแล้ว</span><b>' + sumConfirmed + '</b></div>' +
          '<div class="pl-ov-leg-row"><span class="pl-ov-dot" style="background:#f59e0b;"></span><span>รอตรวจ/โอน</span><b>' + sumPending + '</b></div>' +
          '<div class="pl-ov-leg-row"><span class="pl-ov-dot" style="background:#dc2626;"></span><span>ไม่ผ่าน/ถอน</span><b>' + sumFailed + '</b></div>' +
        '</div>' +
      '</div>' +
      '<div class="pl-ov-kpis">' +
        '<div class="pl-ov-kpi is-total"><div class="pl-ov-kpi-lbl">ทั้งหมด</div><div class="pl-ov-kpi-num">' + sumTotal + '</div></div>' +
        '<div class="pl-ov-kpi is-confirmed"><div class="pl-ov-kpi-lbl">ยืนยันแล้ว</div><div class="pl-ov-kpi-num">' + sumConfirmed + '</div></div>' +
        '<div class="pl-ov-kpi is-pending"><div class="pl-ov-kpi-lbl">รอตรวจ/โอน</div><div class="pl-ov-kpi-num">' + sumPending + '</div></div>' +
        '<div class="pl-ov-kpi is-failed"><div class="pl-ov-kpi-lbl">ไม่ผ่าน/ถอน</div><div class="pl-ov-kpi-num">' + sumFailed + '</div></div>' +
      '</div>' +
    '</div>';

  let cardsHtml = '';
  if (!list.length) {
    cardsHtml = '<div class="card" style="text-align:center; padding:36px 20px; color:#64748b;">ยังไม่มีประเภทการแข่งขัน — กรุณาเพิ่มประเภทที่หน้าตั้งค่า</div>';
  } else {
    cardsHtml = '<div class="pl-cat-grid">' + list.map(function(c) {
      const st = getPlayersCatStats_(c.code);
      const modeLabel = c.mode === 'DOUBLE' ? 'คู่ (2 คน)' : 'เดี่ยว (1 คน)';
      const cardCls = st.isFull ? ' is-full' : (st.maxTeams === 0 ? ' is-unlimited' : '');
      const badgeCls = st.isFull ? ' is-full' : (st.maxTeams === 0 ? ' is-unlim' : '');
      const badgeText = st.maxTeams > 0
        ? (st.isFull ? 'เต็มแล้ว' : 'เหลืออีก ' + st.remain + ' ทีม')
        : 'ไม่จำกัด';
      const pct = st.maxTeams > 0 ? Math.min(100, Math.round((st.confirmed / st.maxTeams) * 100)) : 0;
      const barCls = st.isFull ? ' is-full' : (pct >= 80 ? ' is-warn' : '');
      const barHtml = st.maxTeams > 0
        ? '<div class="pl-cat-progress-track"><div class="pl-cat-progress-bar' + barCls + '" style="width:' + pct + '%;"></div></div>'
        : '';
      const remainTxt = st.maxTeams > 0 ? st.remain : '∞';
      const remainCls = st.isFull ? ' is-full' : (st.maxTeams === 0 ? ' is-unlim' : '');
      const footerText = st.maxTeams > 0
        ? ('ยืนยันแล้ว ' + st.confirmed + ' / ' + st.maxTeams + ' ทีม • สมัคร ' + st.total + ' ทีม')
        : ('ยืนยันแล้ว ' + st.confirmed + ' ทีม (ไม่จำกัด) • สมัคร ' + st.total + ' ทีม');
      return '<div class="pl-cat-card' + cardCls + '" onclick="setPlayersCatFilter(\'' + esc(c.code) + '\')">' +
        '<div class="pl-cat-head">' +
          '<div style="min-width:0;">' +
            '<div class="pl-cat-title">ประเภท ' + esc(c.code) + '</div>' +
            '<div class="pl-cat-sub">' + esc(c.name && c.name !== c.code ? c.name + ' • ' : '') + modeLabel + '</div>' +
          '</div>' +
          '<span class="pl-cat-badge' + badgeCls + '">' + esc(badgeText) + '</span>' +
        '</div>' +
        '<div class="pl-cat-stats">' +
          '<div class="pl-cat-stat" title="สมัครทั้งหมดในประเภทนี้"><div class="num c-total">' + st.total + '</div><div class="lbl">สมัคร</div></div>' +
          '<div class="pl-cat-stat" title="ผ่านตรวจสอบและชำระเงินแล้ว"><div class="num c-confirmed">' + st.confirmed + '</div><div class="lbl">ยืนยัน</div></div>' +
          '<div class="pl-cat-stat" title="รอตรวจสอบ หรือผ่านแล้วรอชำระเงิน"><div class="num c-pending">' + st.pending + '</div><div class="lbl">รอ/โอน</div></div>' +
          '<div class="pl-cat-stat" title="ไม่ผ่าน หรือถอนตัว"><div class="num c-failed">' + st.failed + '</div><div class="lbl">ไม่/ถอน</div></div>' +
          '<div class="pl-cat-stat" title="โควตาที่เหลือรับยืนยัน"><div class="num c-remain' + remainCls + '">' + remainTxt + '</div><div class="lbl">เหลือ</div></div>' +
        '</div>' +
        barHtml +
        '<div class="pl-cat-foot"><span>' + esc(footerText) + '</span><span class="pl-cat-go">ดูรายชื่อ →</span></div>' +
      '</div>';
    }).join('') + '</div>';
  }

  ovWrap.innerHTML = summaryHtml + cardsHtml;
}
function ensurePlayersDetailStyles_() {
  let st = document.getElementById('plDetailModernCssV2');
  if (st) return;
  const old = document.getElementById('plDetailModernCss');
  if (old) old.remove();
  st = document.createElement('style');
  st.id = 'plDetailModernCssV2';
  st.textContent =
    '.pl-tm-card{cursor:pointer;transition:transform .15s ease,box-shadow .15s ease,border-color .15s ease;}' +
    '.pl-tm-card:hover{transform:translateY(-2px);box-shadow:0 10px 24px rgba(15,23,42,0.08);border-color:#93c5fd;}' +
    '.pl-tm-prow{display:flex;align-items:center;gap:10px;padding:6px 0;min-width:0;}' +
    '.pl-tm-prow+.pl-tm-prow{border-top:1px solid #f1f5f9;}' +
    '.pl-tm-av{width:38px !important;height:38px !important;border-radius:50%;object-fit:cover;flex-shrink:0;border:1.5px solid #e2e8f0;background:#f8fafc;}' +
    '.pl-tm-pinfo{flex:1;min-width:0;display:flex;align-items:baseline;gap:6px;flex-wrap:wrap;}' +
    '.pl-tm-pname{font-size:0.86rem;font-weight:700;color:#0f172a;}' +
    '.pl-tm-pnick{font-size:0.78rem;color:#64748b;}' +
    '.pl-tm-age{flex-shrink:0;font-size:0.74rem;font-weight:700;color:#475569;background:#f1f5f9;padding:2px 8px;border-radius:999px;}' +
    '.pl-tm-admin-note{margin:8px 0 4px;padding:6px 10px;border-radius:8px;background:#fffbeb;border:1px solid #fde68a;color:#92400e;font-size:0.74rem;line-height:1.35;display:flex;align-items:flex-start;gap:6px;}' +
    '.pl-kpi-clickable{cursor:pointer !important;transition:transform .14s ease,box-shadow .14s ease;}' +
    '.pl-kpi-clickable:hover{transform:translateY(-2px);box-shadow:0 6px 16px rgba(15,23,42,0.08);}' +
    '.pl-kpi-clickable.is-kpi-active{box-shadow:0 0 0 2.5px #2563eb,0 8px 18px rgba(37,99,235,0.16) !important;transform:translateY(-1px);}' +
    '#plDetailModalOverlay{position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,0.58);backdrop-filter:blur(3px);display:none;align-items:center;justify-content:center;padding:16px;}' +
    '#plDetailModalOverlay.is-open{display:flex;}' +
    '.pl-dm-box{width:100%;max-width:520px;background:#ffffff;border-radius:20px;box-shadow:0 24px 60px rgba(15,23,42,0.28);overflow:hidden;animation:plDmPop .18s ease;}' +
    '@keyframes plDmPop{from{opacity:0;transform:scale(.96);}to{opacity:1;transform:scale(1);}}' +
    '.pl-dm-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:16px 20px;background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%);color:#ffffff;}' +
    '.pl-dm-title{font-size:1.08rem;font-weight:800;line-height:1.25;}' +
    '.pl-dm-sub{font-size:0.76rem;color:#cbd5e1;margin-top:3px;}' +
    '.pl-dm-close{border:none;background:rgba(255,255,255,0.16);color:#ffffff;width:32px;height:32px;border-radius:999px;font-size:1rem;cursor:pointer;flex-shrink:0;}' +
    '.pl-dm-close:hover{background:rgba(255,255,255,0.28);}' +
    '.pl-dm-body{padding:18px 20px;max-height:74vh;overflow-y:auto;}' +
    '.pl-dm-photos{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-bottom:14px;}' +
    '.pl-dm-photos.is-single{grid-template-columns:minmax(0,220px);justify-content:center;}' +
    '.pl-dm-pcard{background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:10px;text-align:center;}' +
    '.pl-dm-pcard img{width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:12px;background:#e2e8f0;margin-bottom:8px;border:1px solid #e2e8f0;}' +
    '.pl-dm-pname{font-size:0.86rem;font-weight:800;color:#0f172a;line-height:1.25;}' +
    '.pl-dm-pnick{font-size:0.75rem;color:#64748b;margin-top:2px;}' +
    '.pl-dm-badges{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;}' +
    '.pl-dm-badge{padding:4px 10px;border-radius:999px;font-size:0.74rem;font-weight:800;}' +
    '.pl-dm-foot{display:flex;justify-content:flex-end;gap:8px;padding:12px 20px;border-top:1px solid #e2e8f0;background:#f8fafc;}';
  document.head.appendChild(st);
}

function bindPlayersKpiClicks_() {
  const map = [
    { id: 'plKpiTotal', key: 'ALL' },
    { id: 'plKpiPass', key: 'READY' },
    { id: 'plKpiPaid', key: 'PENDING_ALL' },
    { id: 'plKpiPending', key: 'FAIL_ALL' }
  ];
  map.forEach(function(item) {
    const el = document.getElementById(item.id);
    if (!el || !el.parentElement) return;
    const card = el.parentElement;
    card.classList.add('pl-kpi-clickable');
    card.classList.toggle('is-kpi-active', currentPlayersKpiFilter_ === item.key);
    if (!card.dataset.kpiBound) {
      card.dataset.kpiBound = '1';
      card.addEventListener('click', function() {
        currentPlayersKpiFilter_ = (currentPlayersKpiFilter_ === item.key && item.key !== 'ALL') ? 'ALL' : item.key;
        const sel = document.getElementById('plStatusFilter');
        if (sel) sel.value = 'ALL';
        renderPlayersTable();
      });
    }
  });
  const sel = document.getElementById('plStatusFilter');
  if (sel && !sel.dataset.kpiSyncBound) {
    sel.dataset.kpiSyncBound = '1';
    sel.addEventListener('change', function() {
      currentPlayersKpiFilter_ = 'ALL';
    });
  }
}

function openPlayerDetailModal_(playerId) {
  ensurePlayersDetailStyles_();
  const p = (DB.players || []).find(function(x) { return String(x.id) === String(playerId); });
  if (!p) return;

  let overlay = document.getElementById('plDetailModalOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'plDetailModalOverlay';
    overlay.addEventListener('click', function(e) {
      if (e.target === overlay) closePlayerDetailModal_();
    });
    document.body.appendChild(overlay);
  }

  const canManage = isManagerRole_();
  const isD = isDoubleCategory(p.category);
  const age1 = calcAgeFromDob(p.dob1);
  const age2 = isD ? calcAgeFromDob(p.dob2) : null;
  const av1 = p.avatar1 || ('https://api.dicebear.com/7.x/avataaars/svg?seed=' + encodeURIComponent(p.name1 || 'p1'));
  const av2 = p.avatar2 || ('https://api.dicebear.com/7.x/avataaars/svg?seed=' + encodeURIComponent(p.name2 || 'p2'));
  const vs = p.verifyStatus || 'รอตรวจสอบ';
  const ps = p.payStatus || 'ยังไม่ชำระ';
  const noteTxt = String(p.note || p.notes || p.remark || p.adminNote || '').trim();

  const vBg = vs === 'ผ่าน' ? '#dcfce7;color:#15803d;' : ((vs === 'ไม่ผ่าน' || vs === 'ถอนตัว') ? '#fee2e2;color:#b91c1c;' : '#fef3c7;color:#b45309;');
  const pBg = ps === 'ชำระเงินแล้ว' ? '#dbeafe;color:#1d4ed8;' : '#f1f5f9;color:#475569;';

  const buildPhotoCard_ = function(name, nick, age, av) {
    return '<div class="pl-dm-pcard">' +
      '<img src="' + esc(av) + '" alt="">' +
      '<div class="pl-dm-pname">' + esc(name || '-') + '</div>' +
      '<div class="pl-dm-pnick">' +
        (nick ? '(' + esc(nick) + ')' : '') +
        (age !== null && age !== undefined ? ((nick ? ' • ' : '') + age + ' ปี') : '') +
      '</div>' +
    '</div>';
  };

  const sumAgeTxt = (isD && age1 !== null && age2 !== null) ? (' • อายุรวม ' + (age1 + age2) + ' ปี') : '';
  const adminNoteHtml = noteTxt
    ? '<div class="pl-tm-admin-note"><span>💬</span><div><b>หมายเหตุจากแอดมิน:</b> ' + esc(noteTxt) + '</div></div>'
    : '';

  overlay.innerHTML =
    '<div class="pl-dm-box">' +
      '<div class="pl-dm-head">' +
        '<div>' +
          '<div class="pl-dm-title">' + esc(p.club || 'ไม่ระบุทีม') + '</div>' +
          '<div class="pl-dm-sub">ประเภท ' + esc(p.category || '-') + ' • รหัส ' + esc(p.teamId || p.id) + sumAgeTxt + '</div>' +
        '</div>' +
        '<button type="button" class="pl-dm-close" onclick="closePlayerDetailModal_()">✕</button>' +
      '</div>' +
      '<div class="pl-dm-body">' +
        '<div class="pl-dm-badges">' +
          '<span class="pl-dm-badge" style="background:' + vBg + '">ประเมิน: ' + esc(vs) + '</span>' +
          '<span class="pl-dm-badge" style="background:' + pBg + '">การเงิน: ' + esc(ps) + '</span>' +
          (p.groupCode ? '<span class="pl-dm-badge" style="background:#f3e8ff;color:#7e22ce;">กลุ่ม ' + esc(p.groupCode) + '</span>' : '') +
        '</div>' +
        '<div class="pl-dm-photos' + (isD ? '' : ' is-single') + '">' +
          buildPhotoCard_(p.name1, p.nick1, age1, av1) +
          (isD ? buildPhotoCard_(p.name2, p.nick2, age2, av2) : '') +
        '</div>' +
        adminNoteHtml +
      '</div>' +
      '<div class="pl-dm-foot">' +
        (p.slipPath ? '<button type="button" class="btn btn-success btn-sm" onclick="closePlayerDetailModal_(); openSlipModal_(\'' + esc(p.id) + '\')">🧾 ดูสลิปโอนเงิน</button>' : '') +
        (canManage ? '<button type="button" class="btn btn-primary btn-sm" onclick="closePlayerDetailModal_(); openPlayerModal(\'' + esc(p.id) + '\')">✏️ แก้ไขข้อมูล</button>' : '') +
        '<button type="button" class="btn btn-outline btn-sm" onclick="closePlayerDetailModal_()">ปิดหน้าต่าง</button>' +
      '</div>' +
    '</div>';
  overlay.classList.add('is-open');
}

function closePlayerDetailModal_() {
  const overlay = document.getElementById('plDetailModalOverlay');
  if (overlay) overlay.classList.remove('is-open');
}

function renderPlayersTable() {
  ensurePlayersDetailStyles_();
  const wrap = document.getElementById('playersCardsGrid');
  if (!wrap) return;

  const all = DB.players || [];
  const canManage = isManagerRole_();
  if (!currentPlayersCat) currentPlayersCat = 'ALL';
  const validCats = getCategoryList();
  const curNorm = String(currentPlayersCat).trim().toUpperCase();
  const activeCatObj = (curNorm !== 'ALL')
    ? validCats.find(function(c) { return String(c.code || '').trim().toUpperCase() === curNorm; })
    : null;
  if (curNorm !== 'ALL' && !activeCatObj) currentPlayersCat = 'ALL';
  const showOverview = (String(currentPlayersCat).trim().toUpperCase() === 'ALL');
  syncPlayersViewMode_(showOverview, activeCatObj);
  if (showOverview) {
    currentPlayersKpiFilter_ = 'ALL';
    renderPlayersOverview_();
    return;
  }
  const activeCode = activeCatObj.code;

  const catRows = all.filter(function(p) {
    return String(p.category || '').trim().toUpperCase() === String(activeCode).trim().toUpperCase();
  });
  const clubSel = document.getElementById('plClubFilter');
  const clubList = document.getElementById('clubHistoryList');
  const catClubs = [];
  catRows.forEach(function(p) {
    const c = String(p.club || '').trim();
    if (c && catClubs.indexOf(c) === -1) catClubs.push(c);
  });
  catClubs.sort();
  if (clubSel) {
    const prevClub = clubSel.value || 'ALL';
    clubSel.innerHTML = '<option value="ALL">ทุกทีม / สโมสร</option>' +
      catClubs.map(function(c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('');
    clubSel.value = catClubs.indexOf(prevClub) !== -1 ? prevClub : 'ALL';
  }
  if (clubList) {
    const allClubs = [];
    all.forEach(function(p) {
      const c = String(p.club || '').trim();
      if (c && allClubs.indexOf(c) === -1) allClubs.push(c);
    });
    allClubs.sort();
    clubList.innerHTML = allClubs.map(function(c) { return '<option value="' + esc(c) + '">'; }).join('');
  }

  updateDetailCatKpis_(activeCode);
  bindPlayersKpiClicks_();

  const q = ((document.getElementById('plSearchInput') || {}).value || '').trim().toLowerCase();
  const clubF = (clubSel && clubSel.value) || 'ALL';
  const statusF = ((document.getElementById('plStatusFilter') || {}).value) || 'ALL';

  const filtered = catRows.filter(function(p) {
    if (clubF !== 'ALL' && String(p.club || '').trim() !== clubF) return false;
    const vs = p.verifyStatus || 'รอตรวจสอบ';
    const ps = p.payStatus || 'ยังไม่ชำระ';

    if (currentPlayersKpiFilter_ === 'READY' && !(vs === 'ผ่าน' && ps === 'ชำระเงินแล้ว')) return false;
    if (currentPlayersKpiFilter_ === 'PENDING_ALL' && ((vs === 'ไม่ผ่าน' || vs === 'ถอนตัว') || (vs === 'ผ่าน' && ps === 'ชำระเงินแล้ว'))) return false;
    if (currentPlayersKpiFilter_ === 'FAIL_ALL' && !(vs === 'ไม่ผ่าน' || vs === 'ถอนตัว')) return false;

    if (statusF === 'READY' && !(vs === 'ผ่าน' && ps === 'ชำระเงินแล้ว')) return false;
    if (statusF === 'PENDING' && vs !== 'รอตรวจสอบ') return false;
    if (statusF === 'UNPAID' && ps !== 'ยังไม่ชำระ') return false;
    if (statusF === 'FAIL' && vs !== 'ไม่ผ่าน') return false;
    if (q) {
      const hay = [p.id, p.teamId, p.name1, p.name2, p.nick1, p.nick2, p.club, p.category].join(' ').toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });

  if (!filtered.length) {
    wrap.innerHTML = '<div class="card" style="text-align:center; padding:32px; color:#64748b; grid-column:1/-1;">ไม่พบรายชื่อนักกีฬาตามเงื่อนไขที่เลือก</div>';
    return;
  }

  const buildPlayerRow_ = function(name, nick, age, av) {
    const ageHtml = (age !== null && age !== undefined)
      ? '<span class="pl-tm-age">' + age + ' ปี</span>'
      : '';
    return '<div class="pl-tm-prow">' +
      '<img class="pl-tm-av" src="' + esc(av) + '" alt="">' +
      '<div class="pl-tm-pinfo">' +
        '<span class="pl-tm-pname">' + esc(name || '-') + '</span>' +
        (nick ? '<span class="pl-tm-pnick">' + esc(nick) + '</span>' : '') +
      '</div>' +
      ageHtml +
    '</div>';
  };

  wrap.innerHTML = filtered.map(function(p, idx) {
    const vs = p.verifyStatus || 'รอตรวจสอบ';
    const ps = p.payStatus || 'ยังไม่ชำระ';
    const vStateCls = vs === 'ผ่าน' ? 'is-pass' : ((vs === 'ไม่ผ่าน' || vs === 'ถอนตัว') ? 'is-fail' : 'is-pend');
    const pStateCls = ps === 'ชำระเงินแล้ว' ? 'is-paid' : (ps === 'รอตรวจสอบสลิป' ? 'is-pend' : 'is-unpaid');

    const isD = isDoubleCategory(p.category);
    const age1 = calcAgeFromDob(p.dob1);
    const age2 = isD ? calcAgeFromDob(p.dob2) : null;
    const sumAgeHtml = (isD && age1 !== null && age2 !== null)
      ? '<span class="pl-tm-meta-dot">•</span><span>รวม ' + (age1 + age2) + ' ปี</span>'
      : '';

    const av1 = p.avatar1 || ('https://api.dicebear.com/7.x/avataaars/svg?seed=' + encodeURIComponent(p.name1 || 'p1'));
    const av2 = p.avatar2 || ('https://api.dicebear.com/7.x/avataaars/svg?seed=' + encodeURIComponent(p.name2 || 'p2'));
    const playersHtml = buildPlayerRow_(p.name1, p.nick1, age1, av1) +
      (isD ? buildPlayerRow_(p.name2, p.nick2, age2, av2) : '');

    const numStr = '#' + (idx + 1 < 10 ? '0' + (idx + 1) : (idx + 1));
    const displayCode = p.teamId || p.id;

    const statusHtml = canManage
      ? ('<select class="pl-tm-select ' + vStateCls + '" onclick="event.stopPropagation()" onchange="updatePlayerVerifyStatus(\'' + esc(p.id) + '\', this.value)">' +
          '<option value="รอตรวจสอบ"' + (vs === 'รอตรวจสอบ' ? ' selected' : '') + '>รอตรวจสอบ</option>' +
          '<option value="ผ่าน"' + (vs === 'ผ่าน' ? ' selected' : '') + '>ผ่าน</option>' +
          '<option value="ไม่ผ่าน"' + (vs === 'ไม่ผ่าน' ? ' selected' : '') + '>ไม่ผ่าน</option>' +
          '<option value="ถอนตัว"' + (vs === 'ถอนตัว' ? ' selected' : '') + '>ถอนตัว</option>' +
        '</select>' +
        '<select class="pl-tm-select ' + pStateCls + '" onclick="event.stopPropagation()" onchange="updatePlayerPayStatus(\'' + esc(p.id) + '\', this.value)">' +
          '<option value="ยังไม่ชำระ"' + (ps === 'ยังไม่ชำระ' ? ' selected' : '') + '>ยังไม่ชำระ</option>' +
          '<option value="รอตรวจสอบสลิป"' + (ps === 'รอตรวจสอบสลิป' ? ' selected' : '') + '>🟡 รอตรวจสอบสลิป</option>' +
          '<option value="ชำระเงินแล้ว"' + (ps === 'ชำระเงินแล้ว' ? ' selected' : '') + '>ชำระเงินแล้ว</option>' +
          '<option value="ไม่ผ่านการชำระ"' + (ps === 'ไม่ผ่านการชำระ' ? ' selected' : '') + '>ไม่ผ่านการชำระ</option>' +
        '</select>')
      : ('<span class="pl-tm-pill ' + vStateCls + '">' + esc(vs) + '</span>' +
         '<span class="pl-tm-pill ' + pStateCls + '">' + esc(ps) + '</span>');

    const groupHtml = p.groupCode
      ? '<span class="pl-tm-group has-group">กลุ่ม ' + esc(p.groupCode) + '</span>'
      : '<span class="pl-tm-group">ยังไม่จัดกลุ่ม</span>';

    const slipBtnHtml = p.slipPath
      ? '<button type="button" class="pl-btn-ghost" style="color:#059669;border-color:#a7f3d0;background:#ecfdf5;" onclick="openSlipModal_(\'' + esc(p.id) + '\')">🧾 ดูสลิป</button>'
      : '';

    const actionsHtml = canManage
      ? ('<div class="pl-tm-actions" onclick="event.stopPropagation()">' +
          slipBtnHtml +
          '<button type="button" class="pl-btn-ghost" onclick="openPlayerModal(\'' + esc(p.id) + '\')">✏️ แก้ไข</button>' +
          '<button type="button" class="pl-btn-del" title="ลบทีมนี้" onclick="deletePlayer(\'' + esc(p.id) + '\')">🗑️</button>' +
        '</div>')
      : '';

    return '<div class="pl-tm-card" onclick="openPlayerDetailModal_(\'' + esc(p.id) + '\')">' +
      '<div class="pl-tm-head">' +
        '<div class="pl-tm-title-wrap">' +
          '<div class="pl-tm-title-row">' +
            '<span class="pl-tm-no">' + numStr + '</span>' +
            '<span class="pl-tm-name" title="' + esc(p.club || 'ไม่ระบุทีม') + '">' + esc(p.club || 'ไม่ระบุทีม') + '</span>' +
          '</div>' +
          '<div class="pl-tm-meta">' +
            '<span>' + esc(displayCode) + '</span>' +
            sumAgeHtml +
          '</div>' +
        '</div>' +
        '<div class="pl-tm-statuses">' + statusHtml + '</div>' +
      '</div>' +
      '<div class="pl-tm-players">' + playersHtml + '</div>' +
      (String(p.adminNote || p.note || '').trim()
        ? '<div class="pl-tm-admin-note"><span>💬</span><div><b>หมายเหตุแอดมิน:</b> ' + esc(String(p.adminNote || p.note || '').trim()) + '</div></div>'
        : '') +
      '<div class="pl-tm-foot">' + groupHtml + actionsHtml + '</div>' +
    '</div>';
  }).join('');
}

async function updatePlayerVerifyStatus(playerId, newVal) {
  const p = (DB.players || []).find(function(x) { return x.id === playerId; });
  if (!p) return;
  const wasConfirmed = (p.verifyStatus === 'ผ่าน' && p.payStatus === 'ชำระเงินแล้ว');
  const willConfirm = (newVal === 'ผ่าน' && p.payStatus === 'ชำระเงินแล้ว');
  const q = (!wasConfirmed && willConfirm) ? getPlayersCatStats_(p.category, p.id) : null;
  if (q && q.isFull) {
    showToast('ประเภท ' + q.code + ' เต็มแล้ว (' + q.confirmed + ' / ' + q.maxTeams + ' ทีมที่ผ่านและชำระเงิน)', 'error');
    renderPlayersTable();
    return;
  }
  let nextNote = p.adminNote || p.note || '';
  if (newVal === 'ไม่ผ่าน') {
    const inp = prompt('ระบุหมายเหตุแจ้งนักกีฬา (กรณีไม่ผ่านการประเมิน — เว้นว่างได้):', nextNote);
    if (inp !== null) nextNote = inp.trim();
  }
  const oldVal = p.verifyStatus;
  const oldNote = p.adminNote || p.note || '';
  p.verifyStatus = newVal;
  p.adminNote = nextNote;
  p.note = nextNote;
  renderPlayersTable();
  if (typeof renderSettingsCategories === 'function') renderSettingsCategories();
  pendingWrites++;

  try {
    const sb = getSb_();
    const mapped = mapVerifyUiToDb_(newVal);
    const updObj = {
      verify_status: mapped.verify_status,
      status: mapped.status,
      updated_at: new Date().toISOString()
    };
    if (newVal === 'ไม่ผ่าน' || nextNote !== oldNote) updObj.admin_note = nextNote;
    const { error } = await sb.from('teams').update(updObj).eq('id', playerId);
    if (error) throw error;
    pendingWrites = Math.max(0, pendingWrites - 1);
    const msg = (q && q.maxTeams > 0 && q.confirmed + 1 >= q.maxTeams)
      ? ('อัปเดตสถานะแล้ว • ประเภท ' + q.code + ' ครบ ' + (q.confirmed + 1) + '/' + q.maxTeams + ' ทีม (เต็มแล้ว)')
      : 'อัปเดตสถานะตรวจสอบแล้ว';
    showToast(msg, 'success');
  } catch (err) {
    pendingWrites = Math.max(0, pendingWrites - 1);
    p.verifyStatus = oldVal;
    renderPlayersTable();
    if (typeof renderSettingsCategories === 'function') renderSettingsCategories();
    handleServerError(err);
  }
}

async function updatePlayerPayStatus(playerId, newVal) {
  const p = (DB.players || []).find(function(x) { return x.id === playerId; });
  if (!p) return;
  const wasConfirmed = (p.verifyStatus === 'ผ่าน' && p.payStatus === 'ชำระเงินแล้ว');
  const willConfirm = (p.verifyStatus === 'ผ่าน' && newVal === 'ชำระเงินแล้ว');
  const q = (!wasConfirmed && willConfirm) ? getPlayersCatStats_(p.category, p.id) : null;
  if (q && q.isFull) {
    showToast('ประเภท ' + q.code + ' เต็มแล้ว (' + q.confirmed + ' / ' + q.maxTeams + ' ทีมที่ผ่านและชำระเงิน)', 'error');
    renderPlayersTable();
    return;
  }
  const oldVal = p.payStatus;
  p.payStatus = newVal;
  renderPlayersTable();
  if (typeof renderSettingsCategories === 'function') renderSettingsCategories();
  pendingWrites++;

  try {
    const sb = getSb_();
    const { error } = await sb.from('teams').update({
      payment_status: mapPayUiToDb_(newVal),
      updated_at: new Date().toISOString()
    }).eq('id', playerId);
    if (error) throw error;
    pendingWrites = Math.max(0, pendingWrites - 1);
    const msg = (q && q.maxTeams > 0 && q.confirmed + 1 >= q.maxTeams)
      ? ('อัปเดตสถานะแล้ว • ประเภท ' + q.code + ' ครบ ' + (q.confirmed + 1) + '/' + q.maxTeams + ' ทีม (เต็มแล้ว)')
      : 'อัปเดตสถานะชำระเงินแล้ว';
    showToast(msg, 'success');
  } catch (err) {
    pendingWrites = Math.max(0, pendingWrites - 1);
    p.payStatus = oldVal;
    renderPlayersTable();
    if (typeof renderSettingsCategories === 'function') renderSettingsCategories();
    handleServerError(err);
  }
}

function ensurePlayerAdminNoteField_() {
  if (document.getElementById('pAdminNote')) return;
  const pAgeEl = document.getElementById('pAge');
  if (!pAgeEl || !pAgeEl.parentNode) return;
  const wrap = document.createElement('div');
  wrap.className = 'form-group';
  wrap.id = 'pAdminNoteWrap';
  wrap.innerHTML =
    '<label for="pAdminNote">💬 หมายเหตุจากแอดมิน (แจ้งนักกีฬา เช่น เหตุผลที่ไม่ผ่านการประเมิน)</label>' +
    '<textarea id="pAdminNote" class="form-control" rows="2" placeholder="ระบุหมายเหตุให้นักกีฬาเห็น (เว้นว่างได้)"></textarea>';
  pAgeEl.parentNode.insertBefore(wrap, pAgeEl);
}

function openPlayerModal(id, presetCat) {
  syncCategoryUI();
  ensurePlayerAdminNoteField_();
  const catEl = document.getElementById('pCat');
  if (id) {
    const p = (DB.players || []).find(function(x) { return x.id === id; });
    if (!p) return;
    document.getElementById('playerModalTitle').innerText = '✏️ แก้ไขข้อมูลนักกีฬา (' + (p.teamId || p.id) + ')';
    document.getElementById('editPlayerId').value = p.id;
    if (catEl) catEl.value = p.category;
    document.getElementById('pClub').value = p.club || '';
    document.getElementById('pName1').value = p.name1 || '';
    document.getElementById('pNick1').value = p.nick1 || '';
    document.getElementById('pDob1').value = p.dob1 || '';
    document.getElementById('pAv1').value = p.avatar1 || 'https://api.dicebear.com/7.x/avataaars/svg?seed=p1';
    document.getElementById('previewPAv1').src = document.getElementById('pAv1').value;
    document.getElementById('pName2').value = p.name2 || '';
    document.getElementById('pNick2').value = p.nick2 || '';
    document.getElementById('pDob2').value = p.dob2 || '';
    document.getElementById('pAv2').value = p.avatar2 || 'https://api.dicebear.com/7.x/avataaars/svg?seed=p2';
    document.getElementById('previewPAv2').src = document.getElementById('pAv2').value;
    document.getElementById('pAge').value = p.age || '';
    const nEl = document.getElementById('pAdminNote'); if (nEl) nEl.value = p.adminNote || p.note || '';
  } else {
    document.getElementById('playerModalTitle').innerText = '📝 ลงทะเบียนนักกีฬา / คู่แข่งขัน';
    document.getElementById('editPlayerId').value = '';
    const cats = getCategoryList();
    const targetCat = String(presetCat || (currentPlayersCat !== 'ALL' ? currentPlayersCat : '')).trim().toUpperCase();
    if (catEl && cats.length) {
      const matched = targetCat ? cats.find(function(c) { return String(c.code || '').trim().toUpperCase() === targetCat; }) : null;
      catEl.value = matched ? matched.code : cats[0].code;
    }
    ['pClub', 'pName1', 'pNick1', 'pDob1', 'pName2', 'pNick2', 'pDob2', 'pAge'].forEach(function(k) {
      document.getElementById(k).value = '';
    });
    document.getElementById('pAv1').value = 'https://api.dicebear.com/7.x/avataaars/svg?seed=p1';
    document.getElementById('previewPAv1').src = 'https://api.dicebear.com/7.x/avataaars/svg?seed=p1';
    document.getElementById('pAv2').value = 'https://api.dicebear.com/7.x/avataaars/svg?seed=p2';
    document.getElementById('previewPAv2').src = 'https://api.dicebear.com/7.x/avataaars/svg?seed=p2';
    const nEl = document.getElementById('pAdminNote'); if (nEl) nEl.value = '';
  }
  previewModalAge(1);
  previewModalAge(2);
  toggleDoublesInput();
  openModal('playerModal');
}

function toggleDoublesInput() {
  const sel = document.getElementById('pCat');
  const box = document.getElementById('doublesFields');
  if (!sel || !box) return;
  const isD = isDoubleCategory(sel.value);
  box.style.display = isD ? '' : 'none';
  if (!isD) {
    document.getElementById('pName2').value = '';
    document.getElementById('pNick2').value = '';
    document.getElementById('pDob2').value = '';
  }
}

async function submitPlayerForm() {
  const catCode = document.getElementById('pCat').value;
  const catObj = DB._catByCode[catCode];
  if (!catObj || !catObj.id) {
    showToast('กรุณาสร้างประเภทการแข่งขันในหน้าตั้งค่าก่อนลงทะเบียน', 'warning');
    return;
  }
  const isD = isDoubleCategory(catCode);
  const editId = document.getElementById('editPlayerId').value;
  const p = {
    id: editId,
    category: catCode,
    name1: (document.getElementById('pName1').value || '').trim(),
    avatar1: document.getElementById('pAv1').value,
    name2: isD ? (document.getElementById('pName2').value || '').trim() : '',
    avatar2: isD ? document.getElementById('pAv2').value : '',
    club: (document.getElementById('pClub').value || '').trim() || 'อิสระ',
    nick1: (document.getElementById('pNick1').value || '').trim(),
    dob1: document.getElementById('pDob1').value || null,
    nick2: isD ? (document.getElementById('pNick2').value || '').trim() : '',
    dob2: isD ? (document.getElementById('pDob2').value || null) : null,
    adminNote: ((document.getElementById('pAdminNote') || {}).value || '').trim()
  };

  const requiredFields = [
    { val: p.club, id: 'pClub' },
    { val: p.name1, id: 'pName1' },
    { val: p.nick1, id: 'pNick1' },
    { val: p.dob1, id: 'pDob1' }
  ];
  if (isD) {
    requiredFields.push(
      { val: p.name2, id: 'pName2' },
      { val: p.nick2, id: 'pNick2' },
      { val: p.dob2, id: 'pDob2' }
    );
  }

  let firstInvalid = null;
  requiredFields.forEach(function(f) {
    const el = document.getElementById(f.id);
    if (!String(f.val || '').trim()) {
      if (el) {
        el.classList.add('is-invalid');
        if (!firstInvalid) firstInvalid = el;
      }
    } else if (el) {
      el.classList.remove('is-invalid');
    }
    if (el && !el.dataset.boundInvalidClear) {
      el.dataset.boundInvalidClear = '1';
      el.addEventListener('input', function() { el.classList.remove('is-invalid'); });
      el.addEventListener('change', function() { el.classList.remove('is-invalid'); });
    }
  });

  if (firstInvalid || requiredFields.some(function(f) { return !String(f.val || '').trim(); })) {
    if (firstInvalid) firstInvalid.focus();
    showToast('กรุณากรอกข้อมูลให้ครบทุกช่องที่ไฮไลต์สีแดง', 'error');
    return;
  }

  closeModal('playerModal');
  pendingWrites++;

  try {
    const sb = getSb_();
    const tid = await ensureActiveTournamentId_();
    const teamName = isD ? (p.name1 + ' / ' + p.name2) : p.name1;
    let teamUuid = editId;

    if (teamUuid) {
      const { error } = await sb.from('teams').update({
        category_id: catObj.id,
        team_name: teamName,
        club_name: p.club,
        admin_note: p.adminNote,
        updated_at: new Date().toISOString()
      }).eq('id', teamUuid);
      if (error) throw error;
    } else {
      const seq = (DB.players || []).filter(function(x) { return x.category === catCode; }).length + 1;
      const teamCode = catCode + '-' + String(seq).padStart(3, '0');
      const { data: createdTeam, error } = await sb.from('teams').insert([{
        tournament_id: tid,
        category_id: catObj.id,
        team_code: teamCode,
        team_name: teamName,
        club_name: p.club,
        admin_note: p.adminNote,
        verify_status: 'PENDING',
        payment_status: 'UNPAID',
        status: 'Approved',
        created_by: currentUser ? currentUser.id : null
      }]).select().single();
      if (error) throw error;
      teamUuid = createdTeam.id;
    }

    const playerRows = [{
      team_id: teamUuid,
      player_no: 1,
      full_name: p.name1,
      nickname: p.nick1,
      birth_date: p.dob1,
      avatar_url: p.avatar1 || ''
    }];
    if (isD && p.name2) {
      playerRows.push({
        team_id: teamUuid,
        player_no: 2,
        full_name: p.name2,
        nickname: p.nick2,
        birth_date: p.dob2,
        avatar_url: p.avatar2 || ''
      });
    } else if (editId) {
      await sb.from('players').delete().eq('team_id', teamUuid).eq('player_no', 2);
    }

    const { error: plErr } = await sb
      .from('players')
      .upsert(playerRows, { onConflict: 'team_id,player_no' });
    if (plErr) throw plErr;

    pendingWrites = Math.max(0, pendingWrites - 1);
    await syncFromSupabase(false);
    showToast('บันทึกข้อมูลนักกีฬาเรียบร้อยแล้ว', 'success');
  } catch (err) {
    pendingWrites = Math.max(0, pendingWrites - 1);
    handleServerError(err);
  }
}

async function deletePlayer(id) {
  const hasMatch = (DB.matches || []).some(function(m) {
    return m.teamAId === id || m.teamBId === id;
  });
  if (hasMatch) {
    showToast('ไม่สามารถลบทีมนี้ได้ เนื่องจากมีแมตช์การแข่งขันผูกอยู่แล้ว', 'error');
    return;
  }
  if (!confirm('ยืนยันลบรายชื่อนักกีฬานี้?')) return;

  pendingWrites++;
  try {
    const sb = getSb_();
    const { error } = await sb.from('teams').delete().eq('id', id);
    if (error) throw error;
    pendingWrites = Math.max(0, pendingWrites - 1);
    await syncFromSupabase(false);
    showToast('ลบรายชื่อนักกีฬาเรียบร้อยแล้ว', 'success');
  } catch (err) {
    pendingWrites = Math.max(0, pendingWrites - 1);
    handleServerError(err);
  }
}

function loadCsvFileToTextarea(input) {
  const f = input.files && input.files[0];
  if (!f) return;
  const rd = new FileReader();
  rd.onload = function(e) {
    document.getElementById('csvInputArea').value = e.target.result || '';
    showToast('โหลดไฟล์ CSV เรียบร้อย กดปุ่มนำเข้าเพื่อบันทึก', 'info');
  };
  rd.readAsText(f, 'UTF-8');
}

async function processCsvImport() {
  const raw = (document.getElementById('csvInputArea').value || '').trim();
  if (!raw) { showToast('กรุณาวางข้อมูล CSV ก่อนนำเข้า', 'warning'); return; }

  const lines = raw.split(/\r?\n/).filter(function(l) { return l.trim() !== ''; });
  const list = [];
  lines.forEach(function(ln, i) {
    const c = ln.split(',').map(function(s) { return s.trim(); });
    if (i === 0 && (c[0].toLowerCase() === 'category' || c[0] === 'ประเภท')) return;
    list.push({
      category: (c[0] || '').toUpperCase(),
      name1: c[1] || '',
      name2: c[2] || '',
      club: c[3] || 'อิสระ'
    });
  });
  if (!list.length) { showToast('ไม่พบรายการที่ถูกต้องใน CSV', 'warning'); return; }

  const btn = document.getElementById('btnRunCsvImport');
  if (btn) { btn.disabled = true; btn.innerText = '⏳ กำลังนำเข้าข้อมูล...'; }
  pendingWrites++;

  const report = { total: list.length, imported: 0, skipped: 0, errors: [] };
  try {
    const sb = getSb_();
    const tid = await ensureActiveTournamentId_();
    const existingKeys = new Set((DB.players || []).map(function(p) {
      return (p.category + '|' + p.name1 + '|' + p.name2).toLowerCase();
    }));

    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const catObj = DB._catByCode[item.category];
      if (!catObj) {
        report.skipped++;
        report.errors.push('แถว ' + (i + 1) + ': ไม่พบรหัสประเภท ' + item.category);
        continue;
      }
      if (!item.name1) {
        report.skipped++;
        report.errors.push('แถว ' + (i + 1) + ': ไม่มีชื่อนักกีฬาคนที่ 1');
        continue;
      }
      const dupKey = (item.category + '|' + item.name1 + '|' + item.name2).toLowerCase();
      if (existingKeys.has(dupKey)) {
        report.skipped++;
        report.errors.push('แถว ' + (i + 1) + ': ชื่อซ้ำ (' + item.name1 + ')');
        continue;
      }
      const isD = catObj.mode === 'DOUBLE';
      const teamName = (isD && item.name2) ? (item.name1 + ' / ' + item.name2) : item.name1;
      const teamCode = item.category + '-' + String(Date.now()).slice(-4) + (i + 1);

      const { data: createdTeam, error: tErr } = await sb.from('teams').insert([{
        tournament_id: tid,
        category_id: catObj.id,
        team_code: teamCode,
        team_name: teamName,
        club_name: item.club || 'อิสระ',
        verify_status: 'PENDING',
        payment_status: 'UNPAID',
        status: 'Approved',
        created_by: currentUser ? currentUser.id : null
      }]).select().single();

      if (tErr) {
        report.skipped++;
        report.errors.push('แถว ' + (i + 1) + ': ' + tErr.message);
        continue;
      }

      const plRows = [{ team_id: createdTeam.id, player_no: 1, full_name: item.name1, nickname: '', avatar_url: '' }];
      if (isD && item.name2) {
        plRows.push({ team_id: createdTeam.id, player_no: 2, full_name: item.name2, nickname: '', avatar_url: '' });
      }
      await sb.from('players').insert(plRows);
      existingKeys.add(dupKey);
      report.imported++;
    }

    pendingWrites = Math.max(0, pendingWrites - 1);
    await syncFromSupabase(false);
    renderCsvImportReport_(report);
  } catch (err) {
    pendingWrites = Math.max(0, pendingWrites - 1);
    handleServerError(err);
  } finally {
    if (btn) { btn.disabled = false; btn.innerText = '📥 นำเข้าข้อมูลและตรวจสอบชื่อซ้ำ'; }
  }
}

function renderCsvImportReport_(report) {
  const box = document.getElementById('csvImportReportBox');
  if (!box || !report) return;
  const errList = (report.errors || []).map(function(e) { return '<li>' + esc(e) + '</li>'; }).join('');
  box.innerHTML =
    '<div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:14px; padding:14px;">' +
      '<div style="font-weight:800; color:#0b1120; margin-bottom:6px;">📊 สรุปผลการนำเข้า CSV</div>' +
      '<div style="display:flex; gap:12px; flex-wrap:wrap; font-size:0.86rem; margin-bottom:8px;">' +
        '<span>ทั้งหมด: <b>' + report.total + '</b></span>' +
        '<span style="color:#059669;">นำเข้าสำเร็จ: <b>' + report.imported + '</b></span>' +
        '<span style="color:#dc2626;">ข้าม/ผิดพลาด: <b>' + report.skipped + '</b></span>' +
      '</div>' +
      (errList ? '<ul style="font-size:0.8rem; color:#b91c1c; padding-left:18px;">' + errList + '</ul>' : '<div style="font-size:0.82rem; color:#059669;">นำเข้าครบทุกรายการโดยไม่มีข้อผิดพลาด</div>') +
    '</div>';
  showToast('นำเข้า CSV สำเร็จ ' + report.imported + ' รายการ (ข้าม ' + report.skipped + ')', report.skipped ? 'warning' : 'success');
}

/* ================= USERS & ACCOUNT (SUPABASE PROFILES & AUTH) ================= */

function renderUsersTable() {
  const tbody = document.getElementById('usersTableBody');
  if (!tbody) return;
  const list = DB.users || [];
  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; color:#64748b; padding:20px;">ไม่มีข้อมูลผู้ใช้งาน</td></tr>';
    return;
  }
  tbody.innerHTML = list.map(function(u) {
    const av = u.avatar || ('https://api.dicebear.com/7.x/avataaars/svg?seed=' + encodeURIComponent(u.username || 'u'));
    const roleLow = String(u.role || 'player').toLowerCase();
    const isAct = String(u.status || 'Active').toLowerCase() === 'active';
    return '<tr>' +
      '<td style="display:flex; align-items:center; gap:10px;"><img class="avatar-sm" src="' + av + '"><b>' + esc(u.name) + '</b></td>' +
      '<td><code>' + esc(u.username) + '</code></td>' +
      '<td><span class="badge badge-' + roleLow + '">' + esc(u.role) + '</span></td>' +
      '<td>' + esc(u.court || '-') + '</td>' +
      '<td style="color:' + (isAct ? '#059669' : '#dc2626') + '; font-weight:700;">● ' + esc(u.status || 'Active') + '</td>' +
      '<td style="font-size:0.78rem; color:#64748b;">' + esc(u.lastLoginAt || '-') + '</td>' +
      '<td>' +
        '<button type="button" class="btn btn-outline btn-sm" onclick="openUserModal(\'' + esc(u.id) + '\')">✏️ แก้ไขสิทธิ์</button> ' +
        '<button type="button" class="btn btn-danger btn-sm" onclick="deleteUser(\'' + esc(u.id) + '\')">🚫 ระงับ</button>' +
      '</td></tr>';
  }).join('');
}

function openUserModal(id) {
  if (id) {
    const u = (DB.users || []).find(function(x) { return x.id === id; });
    if (!u) return;
    document.getElementById('userModalTitle').innerText = '✏️ แก้ไขผู้ใช้งาน (' + u.username + ')';
    document.getElementById('editUserId').value = u.id;
    document.getElementById('editUserName').value = u.name || '';
    document.getElementById('editUserUsername').value = u.username || '';
    document.getElementById('editUserPass').value = '';
    document.getElementById('editUserRole').value = u.role || 'UMPIRE';
    document.getElementById('editUserUmpireId').value = u.id;
    document.getElementById('editUserCourt').value = u.court || '';
    document.getElementById('editUserStatus').value = u.status || 'Active';
    openModal('userModal');
  } else {
    showToast('บน Supabase ให้กรรมการ/ผู้ใช้สมัครที่หน้าแรก (หรือเพิ่มใน Authentication → Users) แล้วแอดมินมากด "แก้ไขสิทธิ์" ที่ตารางนี้ครับ', 'info');
  }
}

async function submitUserForm() {
  const uid = document.getElementById('editUserId').value;
  if (!uid) {
    showToast('กรุณาเลือกผู้ใช้งานที่มีอยู่เพื่อแก้ไขสิทธิ์', 'warning');
    return;
  }
  const payload = {
    display_name: (document.getElementById('editUserName').value || '').trim(),
    username: (document.getElementById('editUserUsername').value || '').trim() || null,
    role: document.getElementById('editUserRole').value,
    court: (document.getElementById('editUserCourt').value || '').trim(),
    status: document.getElementById('editUserStatus').value
  };
  if (!payload.display_name) { showToast('กรุณากรอกชื่อ-นามสกุล', 'warning'); return; }

  closeModal('userModal');
  pendingWrites++;
  try {
    const sb = getSb_();
    const { error } = await sb.from('profiles').update(payload).eq('id', uid);
    if (error) throw error;
    pendingWrites = Math.max(0, pendingWrites - 1);
    await syncFromSupabase(false);
    showToast('อัปเดตสิทธิ์ผู้ใช้งานเรียบร้อยแล้ว', 'success');
  } catch (err) {
    pendingWrites = Math.max(0, pendingWrites - 1);
    handleServerError(err);
  }
}

async function deleteUser(id) {
  if (currentUser && id === currentUser.id) {
    showToast('ไม่สามารถระงับบัญชีของตัวเองได้', 'warning');
    return;
  }
  if (!confirm('ยืนยันระงับการใช้งาน (Inactive) ผู้ใช้รายนี้?')) return;
  pendingWrites++;
  try {
    const sb = getSb_();
    const { error } = await sb.from('profiles').update({ status: 'Inactive' }).eq('id', id);
    if (error) throw error;
    pendingWrites = Math.max(0, pendingWrites - 1);
    await syncFromSupabase(false);
    showToast('ระงับบัญชีผู้ใช้งานเรียบร้อยแล้ว', 'success');
  } catch (err) {
    pendingWrites = Math.max(0, pendingWrites - 1);
    handleServerError(err);
  }
}

async function updateOwnAccount() {
  if (!currentUser) return;
  const newName = (document.getElementById('accName').value || '').trim() || currentUser.name;
  const newPass = (document.getElementById('accPass').value || '').trim();
  const newAvatar = document.getElementById('accAvatarData').value || currentUser.avatar;

  if (newPass && newPass.length < 6) {
    showToast('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร', 'warning');
    return;
  }

  pendingWrites++;
  try {
    const sb = getSb_();
    const { error: pErr } = await sb.from('profiles').update({
      display_name: newName,
      avatar_url: newAvatar
    }).eq('id', currentUser.id);
    if (pErr) throw pErr;

    if (newPass) {
      const { error: aErr } = await sb.auth.updateUser({ password: newPass });
      if (aErr) throw aErr;
    }

    currentUser.name = newName;
    currentUser.avatar = newAvatar;
    document.getElementById('sideUserName').innerText = newName;
    document.getElementById('sideUserAvatar').src = newAvatar;
    document.getElementById('accPass').value = '';
    pendingWrites = Math.max(0, pendingWrites - 1);
    showToast('อัปเดตข้อมูลบัญชีส่วนตัวเรียบร้อยแล้ว', 'success');
  } catch (err) {
    pendingWrites = Math.max(0, pendingWrites - 1);
    handleServerError(err);
  }
}

/* ================= PROTESTS (SUPABASE) ================= */

function renderProtests() {
  const ct = document.getElementById('protestsListContainer');
  if (!ct) return;
  const list = DB.protests || [];
  if (!list.length) {
    ct.innerHTML = '<div class="card" style="text-align:center; padding:28px; color:#64748b;">ยังไม่มีบันทึกการประท้วงในรายการนี้</div>';
    return;
  }

  const canResolve = isManagerRole_();
  ct.innerHTML = list.map(function(p) {
    const canEdit = canResolve || (currentUser && p.submittedById === currentUser.id && p.status === 'Pending');
    const stMap = {
      Approved: { txt: '✅ อนุมัติคำร้อง', cls: 'badge-player' },
      Rejected: { txt: '❌ ไม่อนุมัติ', cls: 'badge-danger' },
      Resolved: { txt: '⚖️ วินิจฉัยแล้ว', cls: 'badge-admin' },
      Pending: { txt: '⏳ รอพิจารณา', cls: 'badge-referee' }
    };
    const stObj = stMap[p.status] || stMap.Pending;
    const evLink = p.evidenceUrl
      ? '<div style="margin:6px 0; font-size:0.82rem;">📎 หลักฐาน: <a href="' + esc(p.evidenceUrl) + '" target="_blank" rel="noopener" style="color:#1d4ed8; font-weight:700;">เปิดดูหลักฐานประกอบ</a></div>'
      : '';
    const decMeta = p.decidedBy
      ? '<div style="font-size:0.75rem; color:#64748b; margin-top:4px;">ผู้วินิจฉัย: <b>' + esc(p.decidedBy) + '</b> • ' + esc(p.decidedAt || '') + '</div>'
      : '';

    return '<div class="card">' +
      '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">' +
        '<span style="color:#1e3a8a; font-weight:800; font-size:0.84rem;">แมตช์ ' + esc(p.matchId) + ' • ' + esc(p.timestamp) + '</span>' +
        '<span class="badge ' + stObj.cls + '">' + stObj.txt + '</span>' +
      '</div>' +
      '<h4 style="color:#0b1120;">' + esc(p.submittedBy) + ' (' + esc(p.court) + ')</h4>' +
      '<p style="margin:8px 0; font-size:0.9rem;"><b>เหตุผลการประท้วง:</b> ' + esc(p.reason) + '</p>' +
      evLink +
      '<div style="background:#f8fafc; border:1px solid #e2e8f0; padding:10px 14px; border-radius:11px; font-size:0.86rem; margin:10px 0;">' +
        '<b>คำวินิจฉัย:</b> ' + esc(p.decision || '-') + decMeta +
      '</div>' +
      '<div style="display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap;">' +
        (canEdit ? '<button type="button" class="btn btn-outline btn-sm" onclick="openProtestModal(\'' + esc(p.id) + '\')">✏️ แก้ไข</button>' : '') +
        (canResolve ? '<button type="button" class="btn btn-primary btn-sm" onclick="openResolveProtestModal(\'' + esc(p.id) + '\')">⚖️ บันทึกคำวินิจฉัย</button>' : '') +
        (canResolve ? '<button type="button" class="btn btn-danger btn-sm" onclick="deleteProtest(\'' + esc(p.id) + '\')">🗑️ ลบ</button>' : '') +
      '</div></div>';
  }).join('');
}

function openProtestModal(id) {
  const mSel = document.getElementById('protMatchId');
  mSel.innerHTML = (DB.matches || []).map(function(m) {
    return '<option value="' + esc(m.uuid) + '">' + esc(m.matchId) + ' (' + esc(m.court || '-') + ' - ' + esc(stripSeedBadge_(m.teamA)) + ' vs ' + esc(stripSeedBadge_(m.teamB)) + ')</option>';
  }).join('');
  if (id) {
    const p = (DB.protests || []).find(function(x) { return x.id === id; });
    if (!p) return;
    document.getElementById('protestModalTitle').innerText = '✏️ แก้ไขการประท้วง';
    document.getElementById('editProtestId').value = p.id;
    mSel.value = p.matchUuid;
    document.getElementById('protSubmitter').value = p.submittedBy || '';
    document.getElementById('protReason').value = p.reason || '';
    document.getElementById('protEvidenceUrl').value = p.evidenceUrl || '';
  } else {
    document.getElementById('protestModalTitle').innerText = '⚠️ ยื่นบันทึกการประท้วง';
    document.getElementById('editProtestId').value = '';
    document.getElementById('protSubmitter').value = currentUser ? (currentUser.name + ' (' + currentUser.role + ')') : '';
    document.getElementById('protReason').value = '';
    document.getElementById('protEvidenceUrl').value = '';
  }
  openModal('protestModal');
}

async function submitProtestForm() {
  const matchUuid = document.getElementById('protMatchId').value;
  const reason = (document.getElementById('protReason').value || '').trim();
  const evidenceUrl = (document.getElementById('protEvidenceUrl').value || '').trim();
  const editId = document.getElementById('editProtestId').value;
  if (!matchUuid) { showToast('กรุณาเลือกแมตช์ก่อนยื่นประท้วง', 'warning'); return; }
  if (!reason) { showToast('กรุณาระบุเหตุผลการประท้วง', 'warning'); return; }

  closeModal('protestModal');
  pendingWrites++;
  try {
    const sb = getSb_();
    const tid = await ensureActiveTournamentId_();
    if (editId) {
      const { error } = await sb.from('protests').update({
        match_id: matchUuid,
        reason: reason,
        evidence_url: evidenceUrl
      }).eq('id', editId);
      if (error) throw error;
    } else {
      const { error } = await sb.from('protests').insert([{
        tournament_id: tid,
        match_id: matchUuid,
        submitted_by: currentUser ? currentUser.id : null,
        reason: reason,
        evidence_url: evidenceUrl,
        status: 'Pending'
      }]);
      if (error) throw error;
    }
    pendingWrites = Math.max(0, pendingWrites - 1);
    await syncFromSupabase(false);
    showToast('บันทึกคำร้องประท้วงเรียบร้อยแล้ว', 'success');
  } catch (err) {
    pendingWrites = Math.max(0, pendingWrites - 1);
    handleServerError(err);
  }
}

function openResolveProtestModal(id) {
  const p = (DB.protests || []).find(function(x) { return x.id === id; });
  if (!p) return;
  document.getElementById('resolveProtId').value = p.id;
  document.getElementById('resolveProtStatus').value = (['Approved', 'Rejected', 'Resolved'].indexOf(p.status) !== -1) ? p.status : 'Approved';
  document.getElementById('resolveProtDecision').value = p.status === 'Pending' ? '' : (p.decision || '');
  openModal('resolveProtestModal');
}

async function submitResolveProtest() {
  const id = document.getElementById('resolveProtId').value;
  const st = document.getElementById('resolveProtStatus').value;
  const dec = (document.getElementById('resolveProtDecision').value || '').trim();
  if (!dec) { showToast('กรุณากรอกรายละเอียดคำวินิจฉัย', 'warning'); return; }

  closeModal('resolveProtestModal');
  pendingWrites++;
  try {
    const sb = getSb_();
    const { error } = await sb.from('protests').update({
      decision: dec,
      status: st,
      decided_by: currentUser ? currentUser.id : null,
      decided_at: new Date().toISOString()
    }).eq('id', id);
    if (error) throw error;
    pendingWrites = Math.max(0, pendingWrites - 1);
    await syncFromSupabase(false);
    showToast('บันทึกคำวินิจฉัยเรียบร้อยแล้ว', 'success');
  } catch (err) {
    pendingWrites = Math.max(0, pendingWrites - 1);
    handleServerError(err);
  }
}

async function deleteProtest(id) {
  if (!confirm('ยืนยันลบรายการประท้วงนี้?')) return;
  pendingWrites++;
  try {
    const sb = getSb_();
    const { error } = await sb.from('protests').delete().eq('id', id);
    if (error) throw error;
    pendingWrites = Math.max(0, pendingWrites - 1);
    await syncFromSupabase(false);
    showToast('ลบรายการประท้วงแล้ว', 'success');
  } catch (err) {
    pendingWrites = Math.max(0, pendingWrites - 1);
    handleServerError(err);
  }
}

/* ================= AUDIT LOGS (SUPABASE) ================= */

function switchLogTab(tab) {
  activeLogTab = tab;
  document.getElementById('tabAuditBtn').classList.toggle('active', tab === 'AUDIT');
  document.getElementById('tabUmpireLogBtn').classList.toggle('active', tab === 'UMPIRE');
  loadAuditLogsFromServer();
}

async function loadAuditLogsFromServer() {
  if (!isManagerRole_()) return;
  try {
    const sb = getSb_();
    const { data, error } = await sb
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(250);
    if (error) throw error;

    auditLogsCache = (data || []).map(function(r) {
      const actor = DB._profileById[r.actor_id] || null;
      return {
        timestamp: formatDateTimeTh_(r.created_at),
        actorUsername: actor ? (actor.display_name || actor.username) : (r.actor_id ? String(r.actor_id).slice(0, 8) : 'SYSTEM'),
        actorRole: r.actor_role || '-',
        action: r.action || '',
        entityType: r.entity_type || '',
        entityId: r.entity_id || '',
        matchId: r.entity_type === 'matches' ? (r.entity_id || '') : '',
        note: r.action + ' ' + r.entity_type,
        beforeJson: r.before_json ? JSON.stringify(r.before_json) : '',
        afterJson: r.after_json ? JSON.stringify(r.after_json) : ''
      };
    });

    umpireLogsCache = auditLogsCache
      .filter(function(r) { return r.entityType === 'matches'; })
      .map(function(r) {
        let scoreSnap = '-';
        try {
          const aft = JSON.parse(r.afterJson || '{}');
          scoreSnap = aft.score_summary || '-';
        } catch (e) {}
        return {
          timestamp: r.timestamp,
          action: r.action,
          matchId: r.entityId,
          actor: r.actorUsername,
          scoreSnapshot: scoreSnap,
          note: r.actorRole
        };
      });

    renderAuditLogsTable();
  } catch (err) {
    handleServerError(err);
  }
}

function renderAuditLogsTable() {
  const box = document.getElementById('logsContainer');
  if (!box) return;
  const entF = ((document.getElementById('auditEntityFilter') || {}).value) || 'ALL';
  const kw = ((document.getElementById('auditSearchInput') || {}).value || '').trim().toLowerCase();

  if (activeLogTab === 'UMPIRE') {
    const list = (umpireLogsCache || []).filter(function(r) {
      if (!kw) return true;
      return [r.timestamp, r.action, r.matchId, r.actor, r.scoreSnapshot, r.note].join(' ').toLowerCase().indexOf(kw) !== -1;
    });
    if (!list.length) {
      box.innerHTML = '<div style="text-align:center; padding:24px; color:#64748b;">ยังไม่มีประวัติการบันทึกของกรรมการ</div>';
      return;
    }
    box.innerHTML = '<table><thead><tr><th>เวลา</th><th>เหตุการณ์</th><th>MatchID</th><th>กรรมการ / ผู้ทำ</th><th>คะแนนขณะนั้น</th><th>บทบาท</th></tr></thead><tbody>' +
      list.map(function(r) {
        return '<tr><td style="white-space:nowrap; font-size:0.8rem;">' + esc(r.timestamp) + '</td>' +
          '<td><span class="badge badge-umpire">' + esc(r.action) + '</span></td>' +
          '<td><b>' + esc(r.matchId || '-') + '</b></td>' +
          '<td>' + esc(r.actor || '-') + '</td>' +
          '<td class="tabular-nums"><b>' + esc(r.scoreSnapshot || '-') + '</b></td>' +
          '<td style="font-size:0.82rem; color:#475569;">' + esc(r.note || '-') + '</td></tr>';
      }).join('') + '</tbody></table>';
    return;
  }

  const entMap = {
    Players: ['players', 'teams'],
    Matches: ['matches'],
    Categories: ['categories'],
    Users: ['profiles'],
    MatchAssignments: ['matches'],
    Protests: ['protests']
  };

  const list = (auditLogsCache || []).filter(function(r) {
    if (entF !== 'ALL') {
      const allowed = entMap[entF] || [entF.toLowerCase()];
      if (allowed.indexOf(String(r.entityType || '').toLowerCase()) === -1) return false;
    }
    if (kw) {
      const hay = [r.timestamp, r.actorUsername, r.actorRole, r.action, r.entityType, r.entityId, r.matchId, r.note].join(' ').toLowerCase();
      if (hay.indexOf(kw) === -1) return false;
    }
    return true;
  });

  if (!list.length) {
    box.innerHTML = '<div style="text-align:center; padding:24px; color:#64748b;">ไม่พบรายการ Audit Logs</div>';
    return;
  }

  box.innerHTML = '<table><thead><tr><th>วัน-เวลา</th><th>ผู้ดำเนินการ</th><th>เหตุการณ์</th><th>หมวด / รหัส</th><th>MatchID</th><th>รายละเอียด / ค่าที่เปลี่ยน</th></tr></thead><tbody>' +
    list.map(function(r) {
      const diffHtml = (r.beforeJson || r.afterJson)
        ? '<details style="font-size:0.75rem; color:#475569; margin-top:4px;"><summary style="cursor:pointer; color:#1e3a8a; font-weight:700;">ดูค่าเดิม/ค่าใหม่</summary>' +
          (r.beforeJson ? '<div><b>เดิม:</b> <code>' + esc(r.beforeJson) + '</code></div>' : '') +
          (r.afterJson ? '<div><b>ใหม่:</b> <code>' + esc(r.afterJson) + '</code></div>' : '') +
          '</details>'
        : '';
      return '<tr>' +
        '<td style="white-space:nowrap; font-size:0.8rem;">' + esc(r.timestamp) + '</td>' +
        '<td><b>' + esc(r.actorUsername) + '</b> <span class="badge badge-viewer">' + esc(r.actorRole) + '</span></td>' +
        '<td><span class="badge badge-navy">' + esc(r.action) + '</span></td>' +
        '<td>' + esc(r.entityType) + ' / <b>' + esc(r.entityId) + '</b></td>' +
        '<td>' + esc(r.matchId || '-') + '</td>' +
        '<td>' + esc(r.note || '-') + diffHtml + '</td></tr>';
    }).join('') + '</tbody></table>';
}

/* ================= SLIP VIEWER & APPROVAL MODAL ================= */

async function openSlipModal_(playerId) {
  if (window.BADWEB_PUBLIC_MODE) return;
  const p = (DB.players || []).find(function(x) { return String(x.id) === String(playerId); });
  if (!p || !p.slipPath) {
    showToast('ทีมนี้ยังไม่ได้แนบสลิปโอนเงิน', 'warning');
    return;
  }

  let overlay = document.getElementById('plSlipModalOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'plSlipModalOverlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(15,23,42,0.68);backdrop-filter:blur(3px);display:none;align-items:center;justify-content:center;padding:16px;';
    overlay.addEventListener('click', function(e) {
      if (e.target === overlay) closeSlipModal_();
    });
    document.body.appendChild(overlay);
  }

  const canManage = isManagerRole_();
  overlay.innerHTML =
    '<div style="width:100%;max-width:460px;background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 24px 60px rgba(15,23,42,0.35);">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;padding:14px 18px;background:#0f172a;color:#fff;">' +
        '<div>' +
          '<div style="font-weight:800;font-size:1rem;">🧾 สลิปโอนเงิน • ' + esc(p.teamId || p.id) + '</div>' +
          '<div style="font-size:0.78rem;color:#cbd5e1;">' + esc(p.teamName || p.club) + ' (' + esc(p.payStatus) + ')</div>' +
        '</div>' +
        '<button type="button" onclick="closeSlipModal_()" style="border:none;background:rgba(255,255,255,0.16);color:#fff;width:30px;height:30px;border-radius:50%;cursor:pointer;">✕</button>' +
      '</div>' +
      '<div id="plSlipImgWrap" style="padding:16px;text-align:center;background:#f8fafc;min-height:220px;display:flex;align-items:center;justify-content:center;">' +
        '<span style="color:#64748b;font-size:0.88rem;">⏳ กำลังโหลดรูปสลิป...</span>' +
      '</div>' +
      '<div style="padding:12px 16px;border-top:1px solid #e2e8f0;display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;background:#fff;">' +
        (canManage && p.payStatus !== 'ชำระเงินแล้ว'
          ? '<button type="button" class="btn btn-success btn-sm" onclick="approveSlipPayment_(\'' + esc(p.id) + '\', \'ชำระเงินแล้ว\')">✅ ยืนยันชำระเงินแล้ว</button>' +
            '<button type="button" class="btn btn-danger btn-sm" onclick="approveSlipPayment_(\'' + esc(p.id) + '\', \'ไม่ผ่านการชำระ\')">❌ สลิปไม่ถูกต้อง</button>'
          : '') +
        '<button type="button" class="btn btn-outline btn-sm" onclick="closeSlipModal_()">ปิด</button>' +
      '</div>' +
    '</div>';
  overlay.style.display = 'flex';

  try {
    const sb = getSb_();
    const { data, error } = await sb.storage.from('SLIPS').createSignedUrl(p.slipPath, 300);
    if (error) throw error;
    const wrap = document.getElementById('plSlipImgWrap');
    if (wrap) {
      wrap.innerHTML =
        '<a href="' + esc(data.signedUrl) + '" target="_blank" rel="noopener" title="คลิกเพื่อเปิดรูปขนาดเต็ม">' +
          '<img src="' + esc(data.signedUrl) + '" alt="สลิปโอนเงิน" style="max-width:100%;max-height:60vh;border-radius:10px;border:1px solid #cbd5e1;object-fit:contain;">' +
        '</a>';
    }
  } catch (err) {
    const wrap = document.getElementById('plSlipImgWrap');
    if (wrap) wrap.innerHTML = '<div style="color:#dc2626;font-size:0.86rem;">โหลดรูปสลิปไม่สำเร็จ: ' + esc(err.message || err) + '</div>';
  }
}

function closeSlipModal_() {
  const overlay = document.getElementById('plSlipModalOverlay');
  if (overlay) overlay.style.display = 'none';
}

async function approveSlipPayment_(playerId, nextPayStatus) {
  closeSlipModal_();
  await updatePlayerPayStatus(playerId, nextPayStatus);
}
function formatUmpirePairLabel(umpireId, pairCount) {
  const countText = `${Number(pairCount || 0)} คู่`;
  if (!umpireId) return countText;
  const key = String(umpireId).trim().toLowerCase();
  const p = DB && DB._profileById ? DB._profileById[key] : null;
  const name = p ? (p.display_name || p.username || p.umpire_code || '') : '';
  return name ? `${name}: ${countText}` : countText;
}