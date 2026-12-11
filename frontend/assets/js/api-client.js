(function (global) {
  const DEFAULT_API_BASE = 'https://athar-ai-2a4q.onrender.com';
  const API_URL_STORAGE_KEY = 'athar_api_base_url';
  const TOKEN_STORAGE_KEY = 'athar_access_token';
  const USER_STORAGE_KEY = 'athar_user';
  const WORKSPACES_STORAGE_KEY = 'athar_workspaces';
  const ACTIVE_WORKSPACE_STORAGE_KEY = 'athar_active_workspace_id';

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
        page_id: '104829103847100',
        page_name: 'أثر طيب | لا ينقطع (وضع المحاكاة)',
        token_hint: 'MOCK••••PILOT',
        connection_status: 'connected'
      }
    ],
    schedules: [
      {
        id: 'sch1',
        content_title: 'دعاء للفقيد بالمغفرة والرحمة',
        page_name: 'أثر طيب | لا ينقطع',
        recurrence_rule: 'evening_adhkar',
        scheduled_for: new Date(Date.now() + 3600000).toISOString(),
        status: 'pending'
      }
    ],
    logs: [
      {
        id: 'log1',
        published_at: new Date(Date.now() - 7200000).toISOString(),
        page_name: 'أثر طيب | لا ينقطع',
        status: 'success',
        platform_post_id: '104829103847100_98234101'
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

  function backupKeyForWorkspace(workspaceId) {
    return 'athar_accounts_backup_' + String(workspaceId || 'default');
  }

  function saveAccountsBackup(workspaceId, accounts) {
    if (!Array.isArray(accounts)) return;
    const sanitized = accounts.map((acc) => ({
      id: acc.id,
      workspace_id: acc.workspace_id || workspaceId,
      platform: acc.platform || 'facebook',
      page_id: acc.page_id,
      page_name: acc.page_name || 'أثر طيب - لا ينقطع',
      token_hint: acc.token_hint || 'EAA••••',
      is_simulation: isSimulationAccount(acc),
      connection_status: acc.connection_status || 'connected',
      saved_locally_at: new Date().toISOString()
    }));
    localStorage.setItem(backupKeyForWorkspace(workspaceId), JSON.stringify(sanitized));
  }

  function loadAccountsBackup(workspaceId) {
    try {
      const raw = localStorage.getItem(backupKeyForWorkspace(workspaceId));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  global.AtharApi = {
    DEFAULT_API_BASE,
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
    saveAccountsBackup,
    loadAccountsBackup,
    demoState
  };
})(window);
