(function (global) {
  const API_URL_STORAGE_KEY = 'athar_api_base_url';

  // In-memory JWT token only (never persisted to localStorage)
  let memoryToken = null;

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

  function getApiBase() {
    return (localStorage.getItem(API_URL_STORAGE_KEY) || '').replace(/\/+$/, '');
  }

  function setApiBase(url) {
    if (!url) {
      localStorage.removeItem(API_URL_STORAGE_KEY);
    } else {
      localStorage.setItem(API_URL_STORAGE_KEY, url.replace(/\/+$/, ''));
    }
  }

  function setToken(token) {
    memoryToken = token;
  }

  function hasLiveSession() {
    return Boolean(getApiBase() && memoryToken);
  }

  async function request(path, options) {
    const base = getApiBase();
    if (!base) {
      throw new Error('NO_API_BASE');
    }
    const headers = Object.assign({ 'Content-Type': 'application/json' }, (options && options.headers) || {});
    if (memoryToken) {
      headers['Authorization'] = 'Bearer ' + memoryToken;
    }
    const resp = await fetch(base + path, Object.assign({}, options, { headers }));
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data.detail || data.error || 'خطأ في الخادم');
    }
    return data;
  }

  global.AtharApi = {
    getApiBase,
    setApiBase,
    setToken,
    hasLiveSession,
    request,
    demoState
  };
})(window);
