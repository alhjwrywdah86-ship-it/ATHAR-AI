(function () {
  const CATEGORY_LABELS = {
    quran: 'القرآن الكريم',
    hadith: 'الحديث الشريف',
    athkar_dua: 'الأذكار والأدعية',
    sermon_quote: 'المواعظ والحكم',
    general: 'منشورات عامة'
  };

  const STATUS_LABELS = {
    verified: 'موثق',
    needs_review: 'يحتاج مراجعة',
    rejected: 'غير معتمد'
  };

  let activeTab = 'dashboard';
  let activeWorkspaceId = window.AtharApi.demoState.workspace.id;
  let workspaces = [window.AtharApi.demoState.workspace];

  const viewport = document.getElementById('viewport');
  const wsSelect = document.getElementById('workspace-select');
  const toastBox = document.getElementById('toast-box');

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function showToast(msg, isError) {
    toastBox.textContent = msg;
    toastBox.className = isError ? 'toast error' : 'toast';
    setTimeout(() => {
      toastBox.classList.add('hidden');
    }, 4000);
  }

  function populateWorkspaces() {
    wsSelect.replaceChildren();
    workspaces.forEach((ws) => {
      const opt = el('option', '', ws.name);
      opt.value = ws.id;
      wsSelect.appendChild(opt);
    });
    wsSelect.value = activeWorkspaceId;
  }

  async function fetchOrDemo(path, fallback) {
    if (!window.AtharApi.hasLiveSession()) return fallback;
    try {
      return await window.AtharApi.request(path);
    } catch {
      return fallback;
    }
  }

  async function renderDashboard() {
    const demo = window.AtharApi.demoState;
    const data = await fetchOrDemo('/api/v1/workspaces/' + activeWorkspaceId + '/dashboard', {
      workspace: demo.workspace,
      kpis: {
        total_library: demo.items.length,
        verified_count: demo.items.filter((i) => i.verification_status === 'verified').length,
        scheduled_count: demo.schedules.filter((s) => s.status === 'pending').length,
        published_count: demo.logs.filter((l) => l.status === 'success').length,
        connected_pages: demo.accounts.length,
        published_today: 1,
        daily_post_limit: demo.workspace.daily_post_limit
      }
    });

    const wrap = el('div', 'form-stack');
    const hero = el('section', 'card');
    hero.appendChild(el('div', 'meta-text', 'مساحة الصدقة الجارية · ' + data.workspace.timezone));
    hero.appendChild(el('h2', '', data.workspace.name));
    hero.appendChild(el('p', 'meta-text', data.workspace.dedication_note));

    const controls = el('div', 'btn-row');
    ['start', 'pause', 'stop', 'retry_failed'].forEach((act) => {
      const labels = {
        start: 'تشغيل النشر',
        pause: 'إيقاف مؤقت',
        stop: 'إيقاف',
        retry_failed: 'إعادة محاولة الفاشلة'
      };
      const btn = el('button', act === 'start' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm', labels[act]);
      btn.addEventListener('click', async () => {
        if (window.AtharApi.hasLiveSession()) {
          const res = await window.AtharApi.request('/api/v1/workspaces/' + activeWorkspaceId + '/engine/' + act, { method: 'POST' });
          showToast(res.message);
        } else {
          demo.workspace.engine_status = act === 'start' ? 'running' : act === 'pause' ? 'paused' : act === 'stop' ? 'stopped' : demo.workspace.engine_status;
          showToast('تم تحديث حالة المحرك في وضع العرض المحلي');
        }
        renderActiveTab();
      });
      controls.appendChild(btn);
    });
    hero.appendChild(controls);
    wrap.appendChild(hero);

    const kpiGrid = el('section', 'kpi-grid');
    [
      ['إجمالي المكتبة', data.kpis.total_library],
      ['المنشورات المجدولة', data.kpis.scheduled_count],
      ['المنشورات المنشورة', data.kpis.published_count],
      ['الصفحات المرتبطة', data.kpis.connected_pages]
    ].forEach(([label, val]) => {
      const box = el('div', 'card');
      box.appendChild(el('div', 'meta-text', label));
      box.appendChild(el('div', 'kpi-value', val));
      kpiGrid.appendChild(box);
    });
    wrap.appendChild(kpiGrid);
    viewport.replaceChildren(wrap);
  }

  async function renderLibrary() {
    const demo = window.AtharApi.demoState;
    const res = await fetchOrDemo('/api/v1/workspaces/' + activeWorkspaceId + '/content', { items: demo.items });
    const wrap = el('div', 'form-stack');

    const formCard = el('form', 'card form-stack');
    formCard.appendChild(el('h3', '', 'إضافة نص إيماني جديد للمكتبة'));
    const titleInput = el('input', 'input');
    titleInput.placeholder = 'العنوان';
    titleInput.required = true;
    const refInput = el('input', 'input');
    refInput.placeholder = 'المرجع (مثال: سورة البقرة - الآية 286 أو صحيح مسلم - 1631)';
    const bodyInput = el('textarea', 'textarea');
    bodyInput.placeholder = 'النص الكامل...';
    bodyInput.required = true;
    const submitBtn = el('button', 'btn btn-primary', 'حفظ وفحص شرعي');
    submitBtn.type = 'submit';

    formCard.append(titleInput, refInput, bodyInput, submitBtn);
    formCard.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (window.AtharApi.hasLiveSession()) {
        await window.AtharApi.request('/api/v1/workspaces/' + activeWorkspaceId + '/content', {
          method: 'POST',
          body: JSON.stringify({
            category: 'general',
            title: titleInput.value,
            body_text: bodyInput.value,
            source_reference: refInput.value
          })
        });
      } else {
        demo.items.unshift({
          id: 'c-' + Date.now(),
          category: 'general',
          title: titleInput.value,
          body_text: bodyInput.value,
          source_reference: refInput.value,
          verification_status: refInput.value ? 'verified' : 'needs_review',
          publish_count: 0
        });
      }
      showToast('تمت إضافة النص وتدقيقه');
      renderLibrary();
    });
    wrap.appendChild(formCard);

    res.items.forEach((item) => {
      const card = el('article', 'card form-stack');
      card.appendChild(
        el(
          'div',
          'meta-text',
          (CATEGORY_LABELS[item.category] || item.category) +
            ' · ' +
            (STATUS_LABELS[item.verification_status] || item.verification_status) +
            (item.source_reference ? ' · ' + item.source_reference : '')
        )
      );
      card.appendChild(el('h4', '', item.title));
      card.appendChild(el('p', 'naskh', item.body_text));
      wrap.appendChild(card);
    });

    viewport.replaceChildren(wrap);
  }

  async function renderVerifier() {
    const demo = window.AtharApi.demoState;
    const res = await fetchOrDemo('/api/v1/workspaces/' + activeWorkspaceId + '/content', { items: demo.items });
    const pending = res.items.filter((i) => i.verification_status === 'needs_review');

    const card = el('section', 'card form-stack');
    card.appendChild(el('h3', '', 'طابور المراجعة الشرعية (ATHAR VERIFY)'));
    if (pending.length === 0) {
      card.appendChild(el('p', 'meta-text', 'لا توجد عناصر بانتظار المراجعة حالياً.'));
    } else {
      pending.forEach((item) => {
        const row = el('div', 'card form-stack');
        row.appendChild(el('strong', '', item.title));
        row.appendChild(el('p', 'naskh', item.body_text));
        const actions = el('div', 'btn-row');
        const approveBtn = el('button', 'btn btn-primary btn-sm', 'اعتماد للنشر');
        const rejectBtn = el('button', 'btn btn-danger btn-sm', 'رفض');

        approveBtn.addEventListener('click', async () => {
          if (window.AtharApi.hasLiveSession()) {
            await window.AtharApi.request('/api/v1/workspaces/' + activeWorkspaceId + '/verify/' + item.id + '/decision', {
              method: 'POST',
              body: JSON.stringify({ status: 'verified', reviewer_notes: 'اعتماد بشري' })
            });
          } else {
            item.verification_status = 'verified';
          }
          showToast('تم اعتماد النص للنشر الآلي');
          renderVerifier();
        });

        rejectBtn.addEventListener('click', async () => {
          if (window.AtharApi.hasLiveSession()) {
            await window.AtharApi.request('/api/v1/workspaces/' + activeWorkspaceId + '/verify/' + item.id + '/decision', {
              method: 'POST',
              body: JSON.stringify({ status: 'rejected', reviewer_notes: 'رفض بشري' })
            });
          } else {
            item.verification_status = 'rejected';
          }
          showToast('تم رفض النص وحظره');
          renderVerifier();
        });

        actions.append(approveBtn, rejectBtn);
        row.appendChild(actions);
        card.appendChild(row);
      });
    }
    viewport.replaceChildren(card);
  }

  async function renderCards() {
    const demo = window.AtharApi.demoState;
    const res = await fetchOrDemo('/api/v1/workspaces/' + activeWorkspaceId + '/content', { items: demo.items });
    const verified = res.items.filter((i) => i.verification_status === 'verified');
    const grid = el('div', 'split-grid');

    const ctrl = el('div', 'card form-stack');
    ctrl.appendChild(el('h3', '', 'مصمم البطاقات الدعوية'));
    const selectItem = el('select', 'select');
    verified.forEach((v) => {
      const opt = el('option', '', v.title);
      opt.value = v.id;
      selectItem.appendChild(opt);
    });

    const selectTemplate = el('select', 'select');
    [
      ['emerald_classic', 'الزمردي الكلاسيكي'],
      ['royal_gold', 'الذهبي الملكي'],
      ['night_serenity', 'سكينة الليل'],
      ['minimal_parchment', 'الرقّ الهادئ']
    ].forEach(([val, lbl]) => {
      const opt = el('option', '', lbl);
      opt.value = val;
      selectTemplate.appendChild(opt);
    });

    const footerInput = el('input', 'input');
    footerInput.value = 'صدقة جارية — أثر طيب | لا ينقطع';

    const dlBtn = el('button', 'btn btn-primary', 'تنزيل PNG');
    ctrl.append(selectItem, selectTemplate, footerInput, dlBtn);

    const previewCard = el('div', 'card');
    const canvas = el('canvas', 'card-preview');
    previewCard.appendChild(canvas);

    function redraw() {
      const item = verified.find((x) => x.id === selectItem.value) || verified[0];
      if (!item) return;
      window.AtharCardDesigner.render(canvas, {
        template: selectTemplate.value,
        aspectRatio: '1:1',
        categoryLabel: CATEGORY_LABELS[item.category] || item.category,
        bodyText: item.body_text,
        sourceReference: item.source_reference,
        footerText: footerInput.value
      });
    }

    selectItem.addEventListener('change', redraw);
    selectTemplate.addEventListener('change', redraw);
    footerInput.addEventListener('input', redraw);
    dlBtn.addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = 'athar-card.png';
      a.click();
    });

    grid.append(ctrl, previewCard);
    viewport.replaceChildren(grid);
    redraw();
  }

  async function renderScheduler() {
    const demo = window.AtharApi.demoState;
    const accRes = await fetchOrDemo('/api/v1/workspaces/' + activeWorkspaceId + '/social-accounts', { accounts: demo.accounts });
    const schedRes = await fetchOrDemo('/api/v1/workspaces/' + activeWorkspaceId + '/schedules', { schedules: demo.schedules });

    const wrap = el('div', 'form-stack');
    const accCard = el('section', 'card form-stack');
    accCard.appendChild(el('h3', '', 'الصفحات المرتبطة'));
    accRes.accounts.forEach((a) => {
      accCard.appendChild(el('div', 'meta-text', a.page_name + ' (' + a.platform + ') · ' + a.token_hint));
    });
    wrap.appendChild(accCard);

    const schedCard = el('section', 'card form-stack');
    schedCard.appendChild(el('h3', '', 'طابور النشر الآلي'));
    const tbl = el('table', 'table');
    const thead = el('thead');
    const hrow = el('tr');
    ['المحتوى', 'الصفحة', 'التكرار', 'الحالة'].forEach((h) => hrow.appendChild(el('th', '', h)));
    thead.appendChild(hrow);
    tbl.appendChild(thead);

    const tbody = el('tbody');
    schedRes.schedules.forEach((s) => {
      const tr = el('tr');
      tr.append(
        el('td', '', s.content_title || 'تلقائي'),
        el('td', '', s.page_name || '—'),
        el('td', '', s.recurrence_rule),
        el('td', '', s.status)
      );
      tbody.appendChild(tr);
    });
    tbl.appendChild(tbody);
    schedCard.appendChild(tbl);
    wrap.appendChild(schedCard);
    viewport.replaceChildren(wrap);
  }

  async function renderAnalytics() {
    const demo = window.AtharApi.demoState;
    const res = await fetchOrDemo('/api/v1/workspaces/' + activeWorkspaceId + '/analytics', { logs: demo.logs });
    const card = el('section', 'card form-stack');
    card.appendChild(el('h3', '', 'سجل عمليات النشر'));
    const tbl = el('table', 'table');
    const tbody = el('tbody');
    res.logs.forEach((l) => {
      const tr = el('tr');
      tr.append(
        el('td', '', l.published_at),
        el('td', '', l.page_name || '—'),
        el('td', '', l.status),
        el('td', '', l.platform_post_id || l.error_message || '—')
      );
      tbody.appendChild(tr);
    });
    tbl.appendChild(tbody);
    card.appendChild(tbl);
    viewport.replaceChildren(card);
  }

  function renderGuide() {
    const card = el('section', 'card form-stack');
    card.appendChild(el('h2', '', 'دليل الاستخدام السريع — منصة أثر'));
    card.appendChild(el('p', 'meta-text', '1. أدخل رابط الخادم في القائمة الجانبية واضغط حفظ الاتصال للربط مع خادم FastAPI.'));
    card.appendChild(el('p', 'meta-text', '2. أضف النصوص الشرعية وراجع المعلّق منها عبر المدقق الشرعي ATHAR VERIFY.'));
    card.appendChild(el('p', 'meta-text', '3. صمم البطاقات الدعوية واربط صفحة فيسبوك عبر Meta Page Access Token المشفر على الخادم.'));
    viewport.replaceChildren(card);
  }

  function renderActiveTab() {
    if (activeTab === 'dashboard') return renderDashboard();
    if (activeTab === 'library') return renderLibrary();
    if (activeTab === 'verifier') return renderVerifier();
    if (activeTab === 'cards') return renderCards();
    if (activeTab === 'scheduler') return renderScheduler();
    if (activeTab === 'analytics') return renderAnalytics();
    return renderGuide();
  }

  document.getElementById('nav-list').addEventListener('click', (e) => {
    const btn = e.target.closest('.nav-btn');
    if (!btn) return;
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    activeTab = btn.dataset.tab;
    renderActiveTab();
  });

  const apiInput = document.getElementById('api-base-input');
  apiInput.value = window.AtharApi.getApiBase();
  document.getElementById('save-api-btn').addEventListener('click', () => {
    window.AtharApi.setApiBase(apiInput.value.trim());
    showToast('تم حفظ رابط الخادم');
  });

  const authModal = document.getElementById('auth-modal');
  document.getElementById('open-auth-btn').addEventListener('click', () => authModal.classList.remove('hidden'));
  document.getElementById('close-auth-btn').addEventListener('click', () => authModal.classList.add('hidden'));

  async function handleAuth(isRegister) {
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    const fullName = document.getElementById('auth-name').value.trim() || 'مشرف أثر';
    try {
      const endpoint = isRegister ? '/api/v1/auth/register' : '/api/v1/auth/login';
      const body = isRegister ? { full_name: fullName, email, password } : { email, password };
      const res = await window.AtharApi.request(endpoint, { method: 'POST', body: JSON.stringify(body) });
      window.AtharApi.setToken(res.access_token);
      workspaces = res.workspaces || workspaces;
      if (workspaces[0]) activeWorkspaceId = workspaces[0].id;
      populateWorkspaces();
      document.getElementById('connection-mode-label').textContent = 'متصل بالخادم';
      authModal.classList.add('hidden');
      showToast('تم تسجيل الدخول بنجاح');
      renderActiveTab();
    } catch (err) {
      showToast(err.message === 'NO_API_BASE' ? 'يرجى ضبط رابط الخادم أولاً' : err.message, true);
    }
  }

  document.getElementById('auth-form').addEventListener('submit', (e) => {
    e.preventDefault();
    handleAuth(false);
  });
  document.getElementById('register-submit-btn').addEventListener('click', () => handleAuth(true));

  wsSelect.addEventListener('change', () => {
    activeWorkspaceId = wsSelect.value;
    renderActiveTab();
  });

  populateWorkspaces();
  renderActiveTab();
})();
