(function (global) {
  const DEFAULT_API_BASE = 'https://athar-ai-2a4q.onrender.com';
  const API_URL_STORAGE_KEY = 'athar_api_base_url';
  const TOKEN_STORAGE_KEY = 'athar_access_token';
  const USER_STORAGE_KEY = 'athar_user';
  const WORKSPACES_STORAGE_KEY = 'athar_workspaces';
  const ACTIVE_WORKSPACE_STORAGE_KEY = 'athar_active_workspace_id';

  const REAL_PILOT_PAGE_ID = '1451526404715614';
  const REAL_PILOT_PAGE_NAME = 'أثر طيب - لا ينقطع';
  const LEGACY_DEMO_PAGE_ID = '104829103847100';

  const demoState = {
    workspace: {
      id: 'demo-pilot-ws',
      name: 'أثر طيب | لا ينقطع',
      dedication_note: 'صدقة جارية على روح الفقيد — اللهم اغفر له وارحمه واجعل هذا العمل في ميزان حسناته',
      engine_status: 'running',
      daily_post_limit: 6,
      timezone: 'Asia/Aden'
    },
    items: [
      {
        id: 'c1',
        category: 'quran',
        title: 'فضل الصدقة ومضاعفة الأجر',
        body_text: '﴿مَّثَلُ الَّذِينَ يُنفِقُونَ أَمْوَالَهُمْ فِي سَبِيلِ اللَّهِ كَمَثَلِ حَبَّةٍ أَنبَتَتْ سَبْعَ سَنَابِلَ فِي كُلِّ سُنبُلَةٍ مِّائَةُ حَبَّةٍ ۗ وَاللَّهُ يُضَاعِفُ لِمَن يَشَاءُ ۗ وَاللَّهُ وَاسِعٌ عَلِيمٌ﴾',
        source_reference: 'سورة البقرة - الآية 261',
        hadith_grade: '',
        verification_status: 'verified',
        publish_count: 1
      },
      {
        id: 'c2',
        category: 'hadith',
        title: 'الصدقة الجارية وأثرها بعد الممات',
        body_text: 'عن أبي هريرة رضي الله عنه أن رسول الله ﷺ قال: «إِذَا مَاتَ الإنْسَانُ انْقَطَعَ عنْه عَمَلُهُ إِلَّا مِن ثَلَاثَةٍ: إِلَّا مِن صَدَقَةٍ جَارِيَةٍ، أَوْ عِلْمٍ يُنْتَفَعُ بِهِ، أَوْ وَلَدٍ صَالِحٍ يَدْعُو لَهُ».',
        source_reference: 'صحيح مسلم - رقم 1631',
        hadith_grade: 'صحيح',
        verification_status: 'verified',
        publish_count: 1
      },
      {
        id: 'c3',
        category: 'athkar_dua',
        title: 'دعاء للفقيد بالمغفرة والرحمة',
        body_text: '«اللَّهُمَّ اغْفِرْ لَهُ وَارْحَمْهُ، وَعَافِهِ وَاعْفُ عَنْهُ، وَأَكْرِمْ نُزُلَهُ، وَوَسِّعْ مُدْخَلَهُ، وَاغْسِلْهُ بِالْمَاءِ وَالثَّلْجِ وَالْبَرَدِ».',
        source_reference: 'صحيح مسلم - رقم 963',
        hadith_grade: 'صحيح',
        verification_status: 'verified',
        publish_count: 0
      },
      {
        id: 'c4',
        category: 'sermon_quote',
        title: 'أثر الاستغفار في تفريج الهموم',
        body_text: 'قال الحسن البصري رحمه الله: «أكثروا من الاستغفار في بيوتكم، وعلى موائدكم، وفي طرقكم، وفي أسواقكم، وفي مجالسكم».',
        source_reference: 'مصنف ابن أبي شيبة',
        hadith_grade: '',
        verification_status: 'needs_review',
        publish_count: 0
      }
    ],
    accounts: [
      {
        id: 's1',
        platform: 'facebook',
        page_id: REAL_PILOT_PAGE_ID,
        page_name: REAL_PILOT_PAGE_NAME,
        token_hint: 'بانتظار إدخال الرمز الممدد',
        is_simulation: false,
        connection_status: 'disconnected'
      }
    ],
    schedules: [
      {
        id: 'sch1',
        content_id: 'c3',
        content_title: 'دعاء للفقيد بالمغفرة والرحمة',
        social_account_id: 's1',
        page_id: REAL_PILOT_PAGE_ID,
        page_name: REAL_PILOT_PAGE_NAME,
        platform: 'facebook',
        recurrence_rule: 'evening_adhkar',
        scheduled_for: new Date(Date.now() + 3600000).toISOString(),
        status: 'pending'
      }
    ],
    logs: [
      {
        id: 'log1',
        published_at: new Date(Date.now() - 7200000).toISOString(),
        page_id: REAL_PILOT_PAGE_ID,
        page_name: REAL_PILOT_PAGE_NAME,
        status: 'success',
        platform_post_id: REAL_PILOT_PAGE_ID + '_98234101'
      }
    ]
  };

  function normalizeApiBase(url) {
    return String(url || '').trim().replace(/\s+/g, '').replace(/\/+$/, '');
  }

  function getApiBase() {
    const stored = localStorage.getItem(API_URL_STORAGE_KEY);
    if (stored === null) {
      return DEFAULT_API_BASE;
    }
    return normalizeApiBase(stored);
  }

  function setApiBase(url) {
    const normalized = normalizeApiBase(url);
    localStorage.setItem(API_URL_STORAGE_KEY, normalized);
    return normalized;
  }

  function getToken() {
    const tok = localStorage.getItem(TOKEN_STORAGE_KEY) || sessionStorage.getItem(TOKEN_STORAGE_KEY) || '';
    return tok.trim() || null;
  }

  function setToken(token) {
    const clean = String(token || '').trim();
    if (!clean) {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      return;
    }
    localStorage.setItem(TOKEN_STORAGE_KEY, clean);
    sessionStorage.setItem(TOKEN_STORAGE_KEY, clean);
  }

  function setSession(session) {
    if (!session || !session.access_token) {
      clearSession();
      return;
    }
    setToken(session.access_token);
    if (session.user) {
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(session.user));
    }
    if (Array.isArray(session.workspaces)) {
      localStorage.setItem(WORKSPACES_STORAGE_KEY, JSON.stringify(session.workspaces));
    }
    if (session.active_workspace_id) {
      localStorage.setItem(ACTIVE_WORKSPACE_STORAGE_KEY, String(session.active_workspace_id));
    }
  }

  function getSession() {
    const token = getToken();
    if (!token) return null;
    let user = null;
    let workspaces = [];
    try {
      user = JSON.parse(localStorage.getItem(USER_STORAGE_KEY) || 'null');
    } catch {
      user = null;
    }
    try {
      workspaces = JSON.parse(localStorage.getItem(WORKSPACES_STORAGE_KEY) || '[]');
      if (!Array.isArray(workspaces)) workspaces = [];
    } catch {
      workspaces = [];
    }
    const activeWorkspaceId = localStorage.getItem(ACTIVE_WORKSPACE_STORAGE_KEY) || (workspaces[0] && workspaces[0].id) || '';
    return { token, user, workspaces, activeWorkspaceId };
  }

  function setActiveWorkspaceId(workspaceId) {
    if (workspaceId) {
      localStorage.setItem(ACTIVE_WORKSPACE_STORAGE_KEY, String(workspaceId));
    }
  }

  function clearSession() {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
    localStorage.removeItem(WORKSPACES_STORAGE_KEY);
    localStorage.removeItem(ACTIVE_WORKSPACE_STORAGE_KEY);
  }

  function hasLiveSession() {
    return Boolean(getApiBase() && getToken());
  }

  let onUnauthorizedCallback = null;
  function onUnauthorized(cb) {
    onUnauthorizedCallback = cb;
  }

  async function request(path, options) {
    const base = getApiBase();
    if (!base) {
      throw new Error('NO_API_BASE');
    }
    const cleanPath = path.startsWith('/') ? path : '/' + path;
    const headers = Object.assign({ 'Content-Type': 'application/json' }, (options && options.headers) || {});
    const token = getToken();
    if (token && !headers['Authorization']) {
      headers['Authorization'] = 'Bearer ' + token;
    }

    const resp = await fetch(base + cleanPath, Object.assign({}, options, { headers }));
    const data = await resp.json().catch(() => ({}));

    if (resp.status === 401 && !cleanPath.startsWith('/api/v1/auth/login') && !cleanPath.startsWith('/api/v1/auth/register')) {
      clearSession();
      if (typeof onUnauthorizedCallback === 'function') {
        onUnauthorizedCallback();
      }
      throw new Error(data.detail || data.error || 'انتهت صلاحية الجلسة، يرجى إعادة تسجيل الدخول');
    }

    if (!resp.ok) {
      throw new Error(data.detail || data.error || 'خطأ في الخادم (' + resp.status + ')');
    }
    return data;
  }

  function maskTokenHint(token) {
    const clean = String(token || '').trim();
    if (!clean) return '••••••••';
    if (clean.length <= 6) return clean.slice(0, 2) + '••••';
    return clean.slice(0, 4) + '••••' + clean.slice(-4);
  }

  function isSimulationToken(tokenOrHint) {
    const val = String(tokenOrHint || '').trim().toUpperCase();
    return val.startsWith('MOCK') || val.startsWith('TEST') || val.startsWith('DEMO');
  }

  function isSimulationAccount(acc) {
    if (!acc) return false;
    if (typeof acc.is_simulation === 'boolean') return acc.is_simulation;
    return isSimulationToken(acc.token_hint);
  }

  function sanitizeAccountRecords(accounts, workspaceId) {
    if (!Array.isArray(accounts)) return [];
    const hasRealPilot = accounts.some((a) => String(a.page_id || '') === REAL_PILOT_PAGE_ID);
    const cleaned = [];
    const seen = new Set();

    accounts.forEach((acc) => {
      if (!acc) return;
      let pid = String(acc.page_id || '').trim();
      let pname = String(acc.page_name || '').trim();
      if (pid === LEGACY_DEMO_PAGE_ID) {
        if (hasRealPilot) return;
        pid = REAL_PILOT_PAGE_ID;
        pname = REAL_PILOT_PAGE_NAME;
      }
      if (!pname || pname.indexOf('وضع المحاكاة') !== -1) {
        pname = REAL_PILOT_PAGE_NAME;
      }
      const dedupeKey = (acc.platform || 'facebook') + ':' + pid;
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      cleaned.push({
        id: acc.id,
        workspace_id: acc.workspace_id || workspaceId,
        platform: acc.platform || 'facebook',
        page_id: pid || REAL_PILOT_PAGE_ID,
        page_name: pname,
        token_hint: acc.token_hint || 'EAA••••',
        is_simulation: isSimulationAccount(acc),
        connection_status: acc.connection_status || 'connected',
        saved_locally_at: acc.saved_locally_at || new Date().toISOString()
      });
    });
    return cleaned;
  }

  function backupKeyForWorkspace(workspaceId) {
    return 'athar_accounts_backup_' + String(workspaceId || 'default');
  }

  function schedulesBackupKeyForWorkspace(workspaceId) {
    return 'athar_schedules_backup_' + String(workspaceId || 'default');
  }

  function saveAccountsBackup(workspaceId, accounts) {
    if (!Array.isArray(accounts)) return;
    const sanitized = sanitizeAccountRecords(accounts, workspaceId);
    localStorage.setItem(backupKeyForWorkspace(workspaceId), JSON.stringify(sanitized));
  }

  function loadAccountsBackup(workspaceId) {
    try {
      const raw = localStorage.getItem(backupKeyForWorkspace(workspaceId));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? sanitizeAccountRecords(parsed, workspaceId) : null;
    } catch {
      return null;
    }
  }

  function saveSchedulesBackup(workspaceId, schedules) {
    if (!Array.isArray(schedules)) return;
    const sanitized = schedules.map((s) => ({
      id: s.id,
      workspace_id: s.workspace_id || workspaceId,
      content_id: s.content_id || null,
      content_title: s.content_title || 'اختيار ذكي تلقائي (من الموثق)',
      social_account_id: s.social_account_id,
      page_id: s.page_id === LEGACY_DEMO_PAGE_ID ? REAL_PILOT_PAGE_ID : (s.page_id || REAL_PILOT_PAGE_ID),
      page_name: !s.page_name || s.page_name.indexOf('وضع المحاكاة') !== -1 ? REAL_PILOT_PAGE_NAME : s.page_name,
      platform: s.platform || 'facebook',
      recurrence_rule: s.recurrence_rule || 'once',
      scheduled_for: s.scheduled_for,
      status: s.status || 'pending'
    }));
    localStorage.setItem(schedulesBackupKeyForWorkspace(workspaceId), JSON.stringify(sanitized));
  }

  function loadSchedulesBackup(workspaceId) {
    try {
      const raw = localStorage.getItem(schedulesBackupKeyForWorkspace(workspaceId));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  function formatAdenDateTime(iso, tzName) {
    if (!iso) return '—';
    try {
      return new Intl.DateTimeFormat('ar-EG', {
        timeZone: tzName || 'Asia/Aden',
        dateStyle: 'medium',
        timeStyle: 'short'
      }).format(new Date(iso));
    } catch {
      return String(iso);
    }
  }

  function utcIsoToAdenInput(iso) {
    const d = iso ? new Date(iso) : new Date(Date.now() + 3600000);
    const valid = Number.isNaN(d.getTime()) ? new Date(Date.now() + 3600000) : d;
    // Asia/Aden is fixed UTC+03:00 year-round
    const shifted = new Date(valid.getTime() + 3 * 3600000);
    return shifted.toISOString().slice(0, 16);
  }

  function adenInputToUtcIso(localVal) {
    if (!localVal) return new Date(Date.now() + 3600000).toISOString();
    const parsed = new Date(localVal + ':00+03:00');
    if (Number.isNaN(parsed.getTime())) {
      return new Date(Date.now() + 3600000).toISOString();
    }
    return parsed.toISOString();
  }

  global.AtharApi = {
    DEFAULT_API_BASE,
    REAL_PILOT_PAGE_ID,
    REAL_PILOT_PAGE_NAME,
    LEGACY_DEMO_PAGE_ID,
    normalizeApiBase,
    getApiBase,
    setApiBase,
    getToken,
    setToken,
    setSession,
    getSession,
    setActiveWorkspaceId,
    clearSession,
    hasLiveSession,
    onUnauthorized,
    request,
    maskTokenHint,
    isSimulationToken,
    isSimulationAccount,
    sanitizeAccountRecords,
    saveAccountsBackup,
    loadAccountsBackup,
    saveSchedulesBackup,
    loadSchedulesBackup,
    formatAdenDateTime,
    utcIsoToAdenInput,
    adenInputToUtcIso,
    demoState
  };
})(window);
