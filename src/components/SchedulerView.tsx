import React, { useState } from 'react';
import { Link2, PlugZap, Trash2, CalendarClock, Send, Eye, EyeOff, Pencil, RefreshCw } from 'lucide-react';
import { apiRequest } from '../api';
import {
  CardDesign,
  ContentItem,
  RECURRENCE_LABELS,
  RecurrenceRule,
  ScheduleItem,
  SocialAccount
} from '../types';

interface SchedulerViewProps {
  workspaceId: string;
  token: string;
  accounts: SocialAccount[];
  schedules: ScheduleItem[];
  items: ContentItem[];
  cards: CardDesign[];
  attachedCardId: string | null;
  onClearAttachedCard: () => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

interface TestPostResponse {
  ok: boolean;
  status_code: number;
  mode: string;
  post_id: string;
  message: string;
}

function formatDateTimeAr(iso: string): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function isAccountSimulation(acc: SocialAccount): boolean {
  if (typeof acc.is_simulation === 'boolean') return acc.is_simulation;
  const hint = String(acc.token_hint || '').trim().toUpperCase();
  return hint.startsWith('MOCK') || hint.startsWith('TEST') || hint.startsWith('DEMO');
}

export const SchedulerView: React.FC<SchedulerViewProps> = ({
  workspaceId,
  token,
  accounts,
  schedules,
  items,
  cards,
  attachedCardId,
  onClearAttachedCard,
  onRefresh,
  onNotify
}) => {
  // Social connection / edit form
  const [platform, setPlatform] = useState<'facebook' | 'instagram'>('facebook');
  const [pageId, setPageId] = useState('');
  const [pageName, setPageName] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);

  // Direct live test post panel
  const [testAccountId, setTestAccountId] = useState<string>(accounts[0]?.id || '__draft__');
  const [testMessage, setTestMessage] = useState<string>(
    'أثر طيب - لا ينقطع: رسالة اختبار النشر الآلي عبر منصة أثر'
  );
  const [testingPost, setTestingPost] = useState(false);
  const [testResult, setTestResult] = useState<TestPostResponse | null>(null);

  // Schedule creation form
  const verifiedItems = items.filter((i) => i.verification_status === 'verified');
  const [selectedContentId, setSelectedContentId] = useState<string>('');
  const [selectedAccountId, setSelectedAccountId] = useState<string>(accounts[0]?.id || '');
  const [selectedCardId, setSelectedCardId] = useState<string>(attachedCardId || '');
  const [recurrence, setRecurrence] = useState<RecurrenceRule>('daily');
  const [scheduledFor, setScheduledFor] = useState<string>(() => {
    const d = new Date(Date.now() + 3600 * 1000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [scheduling, setScheduling] = useState(false);

  async function handleConnectPage(e: React.FormEvent) {
    e.preventDefault();
    const cleanPageId = pageId.trim();
    const cleanPageName = pageName.trim() || 'أثر طيب - لا ينقطع';
    const cleanToken = accessToken.trim();
    if (!cleanPageId || cleanToken.length < 8) {
      onNotify('يرجى إدخال معرّف الصفحة الرقمي ورمز الوصول الممدد', true);
      return;
    }

    setConnecting(true);
    try {
      const res = await apiRequest<{ account?: SocialAccount }>(
        `/api/v1/workspaces/${workspaceId}/social-accounts`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            platform,
            page_id: cleanPageId,
            page_name: cleanPageName,
            access_token: cleanToken
          })
        }
      );
      setPageId('');
      setPageName('');
      setAccessToken('');
      setEditingAccountId(null);
      if (res.account?.id) {
        setTestAccountId(res.account.id);
        setSelectedAccountId(res.account.id);
      }
      onNotify(`تم حفظ الرمز بنجاح (${res.account?.token_hint || 'EAA••••'}) وربط الصفحة`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'فشل ربط الصفحة', true);
    } finally {
      setConnecting(false);
    }
  }

  function handleStartEdit(acc: SocialAccount) {
    setEditingAccountId(acc.id);
    setPlatform(acc.platform);
    setPageId(acc.page_id);
    setPageName(acc.page_name || 'أثر طيب - لا ينقطع');
    setAccessToken('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleToggleMode(acc: SocialAccount) {
    const isSim = isAccountSimulation(acc);
    if (isSim) {
      handleStartEdit(acc);
      onNotify('أدخل رمز الوصول الممدد الحقيقي (EAA...) ثم اضغط «ربط وحفظ الصفحة»');
      return;
    }
    try {
      await apiRequest(`/api/v1/workspaces/${workspaceId}/social-accounts`, token, {
        method: 'POST',
        body: JSON.stringify({
          platform: acc.platform,
          page_id: acc.page_id,
          page_name: acc.page_name || 'أثر طيب - لا ينقطع',
          access_token: 'MOCK_META_PAGE_TOKEN_ATHAR'
        })
      });
      onNotify('تم تبديل الصفحة إلى وضع المحاكاة الآمن (MOCK)');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تبديل وضع الصفحة', true);
    }
  }

  async function handleDirectTestPost(overrideAccountId?: string) {
    const targetId = overrideAccountId || testAccountId;
    const useDraft = targetId === '__draft__' || !targetId;
    const targetAcc = !useDraft ? accounts.find((a) => a.id === targetId) : undefined;
    const cleanMsg = testMessage.trim() || 'أثر طيب - لا ينقطع: رسالة اختبار النشر الآلي عبر منصة أثر';

    if (useDraft && (!pageId.trim() || !accessToken.trim())) {
      setTestResult({
        ok: false,
        status_code: 400,
        mode: 'validation',
        post_id: '',
        message: 'يرجى اختيار صفحة محفوظة أو إدخال معرّف الصفحة ورمز الوصول في النموذج أولاً.'
      });
      return;
    }

    setTestingPost(true);
    try {
      const payload: Record<string, string> = {
        message: cleanMsg,
        platform: targetAcc ? targetAcc.platform : platform
      };
      if (targetAcc) {
        payload.account_id = targetAcc.id;
        payload.page_id = targetAcc.page_id;
      } else {
        payload.page_id = pageId.trim();
        payload.access_token = accessToken.trim();
      }

      const res = await apiRequest<TestPostResponse>(
        `/api/v1/workspaces/${workspaceId}/social-accounts/test-post`,
        token,
        {
          method: 'POST',
          body: JSON.stringify(payload)
        }
      );
      setTestResult({
        ok: Boolean(res.ok),
        status_code: res.status_code || (res.ok ? 200 : 400),
        mode: res.mode || 'live_meta',
        post_id: res.post_id || '',
        message: res.message || (res.ok ? 'تم إرسال المنشور التجريبي بنجاح' : 'فشل الاختبار')
      });
      onNotify(res.message || 'تم تنفيذ المنشور التجريبي', !res.ok);
      await onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تنفيذ المنشور التجريبي';
      setTestResult({
        ok: false,
        status_code: 400,
        mode: 'error',
        post_id: '',
        message: msg
      });
      onNotify(msg, true);
    } finally {
      setTestingPost(false);
    }
  }

  async function handleDeleteAccount(accountId: string) {
    try {
      await apiRequest(`/api/v1/workspaces/${workspaceId}/social-accounts/${accountId}`, token, {
        method: 'DELETE'
      });
      onNotify('تم فصل الصفحة وحذف رمزها المشفر');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حذف الحساب', true);
    }
  }

  async function handleCreateSchedule(publishNow: boolean) {
    const targetAccountId = selectedAccountId || accounts[0]?.id;
    if (!targetAccountId) {
      onNotify('يرجى ربط صفحة فيسبوك أو إنستغرام أولاً', true);
      return;
    }
    setScheduling(true);
    try {
      const res = await apiRequest<{ execution?: { success: boolean; message: string } }>(
        `/api/v1/workspaces/${workspaceId}/schedules`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            content_id: selectedContentId || null,
            social_account_id: targetAccountId,
            card_design_id: selectedCardId || attachedCardId || null,
            scheduled_for: new Date(scheduledFor).toISOString(),
            recurrence_rule: recurrence,
            publish_now: publishNow
          })
        }
      );
      if (attachedCardId) onClearAttachedCard();
      setSelectedCardId('');
      if (publishNow && res.execution) {
        onNotify(res.execution.message, !res.execution.success);
      } else {
        onNotify('تمت جدولة المنشور في محرك أثر الآلي');
      }
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'فشل إنشاء الجدولة', true);
    } finally {
      setScheduling(false);
    }
  }

  async function handlePublishNow(scheduleId: string) {
    try {
      const res = await apiRequest<{ success: boolean; message: string }>(
        `/api/v1/workspaces/${workspaceId}/schedules/${scheduleId}/publish-now`,
        token,
        { method: 'POST' }
      );
      onNotify(res.message, !res.success);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'فشل النشر الفوري', true);
    }
  }

  async function handleDeleteSchedule(scheduleId: string) {
    try {
      await apiRequest(`/api/v1/workspaces/${workspaceId}/schedules/${scheduleId}`, token, {
        method: 'DELETE'
      });
      onNotify('تم إلغاء مهمة الجدولة');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر الإلغاء', true);
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Grid: Connect Real Page Form + Direct Live Test Post */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-white border border-emerald-950/10 rounded-xl p-6 space-y-4">
          <div className="pb-3 border-b border-slate-100 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[#14532d]" />
                <span>
                  {editingAccountId
                    ? 'تعديل بيانات الصفحة والرمز'
                    : 'ربط وحفظ صفحة فيسبوك (Meta Graph API v21.0)'}
                </span>
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                تُشفر جميع رموز الوصول على الخادم ولا يُعرض الرمز كاملاً بعد الحفظ.
              </p>
            </div>
            {editingAccountId && (
              <button
                type="button"
                onClick={() => {
                  setEditingAccountId(null);
                  setPageId('');
                  setPageName('');
                  setAccessToken('');
                }}
                className="px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg shrink-0"
              >
                إلغاء التعديل
              </button>
            )}
          </div>

          <form onSubmit={handleConnectPage} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">المنصة</label>
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value as 'facebook' | 'instagram')}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="facebook">Facebook Page</option>
                  <option value="instagram">Instagram Business</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  معرّف الصفحة الرقمي (Page ID)
                </label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={pageId}
                  onChange={(e) => setPageId(e.target.value)}
                  placeholder="104829103847100"
                  className="w-full px-3 py-2 text-xs text-left bg-white border border-slate-300 rounded-lg font-mono-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                اسم الصفحة (اختياري — الافتراضي: أثر طيب - لا ينقطع)
              </label>
              <input
                type="text"
                value={pageName}
                onChange={(e) => setPageName(e.target.value)}
                placeholder="أثر طيب - لا ينقطع"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                رمز الوصول الممدد (Extended Page Access Token)
              </label>
              <div className="flex items-stretch gap-2">
                <input
                  type={showToken ? 'text' : 'password'}
                  required
                  dir="ltr"
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                  placeholder="EAA... (أو رمز ممدد لصفحة فيسبوك)"
                  className="flex-1 px-3 py-2 text-xs text-left bg-white border border-slate-300 rounded-lg font-mono-nums"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((prev) => !prev)}
                  className="px-3 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg flex items-center gap-1 shrink-0"
                >
                  {showToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{showToken ? 'إخفاء' : 'إظهار'}</span>
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={connecting}
              className="w-full py-2.5 px-4 text-xs font-semibold bg-[#14532d] hover:bg-[#114525] text-white rounded-lg"
            >
              {connecting ? 'جاري التشفير والحفظ...' : 'ربط وحفظ الصفحة'}
            </button>
          </form>
        </section>

        {/* Direct Test Post Panel */}
        <section className="lg:col-span-6 bg-white border border-emerald-950/10 rounded-xl p-6 space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <PlugZap className="w-4 h-4 text-[#b45309]" />
              <span>اختبار منشور تجريبي مباشر</span>
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              يرسل طلباً فورياً لاختبار النشر المباشر لصفحة «أثر طيب - لا ينقطع» وعرض نتيجة الخادم.
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">الصفحة المستهدفة للاختبار</label>
              <select
                value={testAccountId}
                onChange={(e) => setTestAccountId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.page_name || 'أثر طيب - لا ينقطع'} ({acc.page_id} ·{' '}
                    {isAccountSimulation(acc) ? 'محاكاة' : 'حقيقي'})
                  </option>
                ))}
                <option value="__draft__">استخدام المعرّف والرمز المدخلين في النموذج</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">نص المنشور التجريبي</label>
              <textarea
                rows={3}
                value={testMessage}
                onChange={(e) => setTestMessage(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <button
              type="button"
              disabled={testingPost}
              onClick={() => handleDirectTestPost()}
              className="w-full py-2.5 px-4 text-xs font-semibold bg-[#b45309] hover:bg-[#92400e] text-white rounded-lg"
            >
              {testingPost ? 'جاري إرسال الاختبار المباشر...' : 'اختبار منشور تجريبي مباشر'}
            </button>

            {testResult && (
              <div
                className={`p-3.5 rounded-lg border text-xs space-y-1 ${
                  testResult.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                <div className="font-bold">
                  حالة الطلب: {testResult.ok ? 'نجاح' : 'خطأ'} (رمز الاستجابة: {testResult.status_code}) ·{' '}
                  {testResult.mode === 'simulation' ? 'وضع المحاكاة' : 'نشر فعلي عبر Meta Graph API'}
                </div>
                <div>رسالة الخادم: {testResult.message}</div>
                {testResult.post_id && (
                  <div className="font-mono-nums">معرّف المنشور (post_id): {testResult.post_id}</div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Connected Pages List */}
      <section className="bg-white border border-emerald-950/10 rounded-xl p-6">
        <h3 className="text-base font-bold text-slate-900 pb-3 border-b border-slate-100">
          الصفحات المرتبطة ({accounts.length})
        </h3>
        {accounts.length === 0 ? (
          <p className="text-sm text-slate-500 py-8 text-center">
            لم يتم ربط أي صفحة بعد. أضف معرّف الصفحة والتوكن من النموذج أعلاه.
          </p>
        ) : (
          <div className="space-y-3 mt-3">
            {accounts.map((acc) => {
              const isSim = isAccountSimulation(acc);
              return (
                <div
                  key={acc.id}
                  className="p-4 border border-emerald-950/10 rounded-xl bg-slate-50/60 flex flex-col gap-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-slate-900">{acc.page_name || 'أثر طيب - لا ينقطع'}</p>
                      <p className="text-xs text-slate-500 font-mono-nums mt-0.5">
                        {acc.platform} · Page ID: {acc.page_id} · تم حفظ الرمز بنجاح ({acc.token_hint})
                      </p>
                    </div>
                    <span className={`text-xs font-bold ${isSim ? 'text-[#B45309]' : 'text-[#16A34A]'}`}>
                      {isSim ? 'وضع المحاكاة (MOCK)' : 'مرتبط حقيقي · جاهز للنشر'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={testingPost}
                      onClick={() => handleDirectTestPost(acc.id)}
                      className="px-3 py-1.5 text-xs font-semibold bg-[#14532d] hover:bg-[#114525] text-white rounded-lg flex items-center gap-1 whitespace-nowrap"
                    >
                      <PlugZap className="w-3.5 h-3.5" />
                      <span>اختبار منشور تجريبي مباشر</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartEdit(acc)}
                      className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 rounded-lg flex items-center gap-1 whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>تعديل الرمز/المعرّف</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleMode(acc)}
                      className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 rounded-lg flex items-center gap-1 whitespace-nowrap"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{isSim ? 'تبديل إلى حقيقي' : 'تبديل وضع المحاكاة/الحقيقي'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteAccount(acc.id)}
                      className="px-3 py-1.5 text-xs font-medium bg-red-600 hover:bg-red-700 text-white rounded-lg flex items-center gap-1 whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Create Schedule */}
      <section className="bg-white border border-emerald-950/10 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[#14532d]" />
              <span>إنشاء مهمة نشر آلية (ATHAR ENGINE)</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              يختار المحرك المحتوى الموثق فقط ويتجنب تكرار آخر المنشورات عند تفعيل الاختيار التلقائي.
            </p>
          </div>
          {(selectedCardId || attachedCardId) && (
            <button
              type="button"
              onClick={() => {
                setSelectedCardId('');
                onClearAttachedCard();
              }}
              className="text-xs text-[#b45309] font-semibold hover:underline"
            >
              بطاقة مرفقة جاهزة (إزالة الإرفاق)
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">الصفحة المستهدفة</label>
            <select
              value={selectedAccountId || accounts[0]?.id || ''}
              onChange={(e) => setSelectedAccountId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.page_name} ({acc.platform})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">المحتوى الموثق</label>
            <select
              value={selectedContentId}
              onChange={(e) => setSelectedContentId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="">اختيار ذكي تلقائي (الأقل نشراً والأقدم)</option>
              {verifiedItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">نمط التكرار</label>
            <select
              value={recurrence}
              onChange={(e) => setRecurrence(e.target.value as RecurrenceRule)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              {Object.entries(RECURRENCE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">وقت النشر الأول</label>
            <input
              type="datetime-local"
              dir="ltr"
              value={scheduledFor}
              onChange={(e) => setScheduledFor(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-mono-nums"
            />
          </div>
        </div>

        {cards.length > 0 && (
          <div className="max-w-md">
            <label className="block text-xs font-medium text-slate-700 mb-1">إرفاق بطاقة مصممة (اختياري)</label>
            <select
              value={selectedCardId || attachedCardId || ''}
              onChange={(e) => setSelectedCardId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="">نشر نصي فقط بدون صورة</option>
              {cards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.content_title || 'بطاقة'} · {c.template_name} ({c.aspect_ratio})
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={scheduling}
            onClick={() => handleCreateSchedule(false)}
            className="px-4 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-900 rounded-lg whitespace-nowrap shrink-0"
          >
            إضافة إلى طابور الجدولة
          </button>
          <button
            type="button"
            disabled={scheduling}
            onClick={() => handleCreateSchedule(true)}
            className="px-4 py-2 text-xs font-semibold bg-[#14532d] hover:bg-[#114525] text-white rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>نشر فوري الآن</span>
          </button>
        </div>
      </section>

      {/* Schedule Queue Table */}
      <section className="bg-white border border-emerald-950/10 rounded-xl p-6">
        <h3 className="text-base font-bold text-slate-900 pb-3 border-b border-slate-100">
          طابور المهام المجدولة ({schedules.length})
        </h3>
        {schedules.length === 0 ? (
          <p className="text-sm text-slate-500 py-8 text-center">لا توجد مهام مجدولة حالياً.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="text-slate-500 border-b border-slate-100">
                  <th className="py-2.5 font-medium">المحتوى</th>
                  <th className="py-2.5 font-medium">الصفحة</th>
                  <th className="py-2.5 font-medium">التكرار</th>
                  <th className="py-2.5 font-medium">الموعد</th>
                  <th className="py-2.5 font-medium">الحالة</th>
                  <th className="py-2.5 font-medium text-left">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {schedules.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-3 font-medium text-slate-900">
                      {s.content_title || 'اختيار ذكي تلقائي'}
                    </td>
                    <td className="py-3 text-slate-600">{s.page_name || '—'}</td>
                    <td className="py-3 text-slate-600">{RECURRENCE_LABELS[s.recurrence_rule]}</td>
                    <td className="py-3 text-slate-600 tabular-nums">{formatDateTimeAr(s.scheduled_for)}</td>
                    <td className="py-3">
                      <span
                        className={`font-semibold ${
                          s.status === 'published'
                            ? 'text-[#16A34A]'
                            : s.status === 'failed'
                              ? 'text-[#DC2626]'
                              : 'text-[#B45309]'
                        }`}
                      >
                        {s.status === 'published'
                          ? 'منشور'
                          : s.status === 'failed'
                            ? 'فشل'
                            : s.status === 'pending'
                              ? 'قيد الانتظار'
                              : s.status}
                      </span>
                    </td>
                    <td className="py-3 text-left">
                      <div className="inline-flex items-center gap-2">
                        {s.status !== 'published' && (
                          <button
                            type="button"
                            onClick={() => handlePublishNow(s.id)}
                            className="text-[#14532d] font-semibold hover:underline"
                          >
                            تنفيذ الآن
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteSchedule(s.id)}
                          className="text-slate-400 hover:text-red-600"
                        >
                          حذف
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
