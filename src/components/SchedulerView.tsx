import React, { useState } from 'react';
import { Link2, PlugZap, Trash2, CalendarClock, Send } from 'lucide-react';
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
  // Social connection form
  const [platform, setPlatform] = useState<'facebook' | 'instagram'>('facebook');
  const [pageId, setPageId] = useState('');
  const [pageName, setPageName] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [connecting, setConnecting] = useState(false);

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
    setConnecting(true);
    try {
      await apiRequest(`/api/v1/workspaces/${workspaceId}/social-accounts`, token, {
        method: 'POST',
        body: JSON.stringify({
          platform,
          page_id: pageId,
          page_name: pageName,
          access_token: accessToken
        })
      });
      setPageId('');
      setPageName('');
      setAccessToken('');
      onNotify('تم تشفير رمز الوصول على الخادم وربط الصفحة بنجاح');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'فشل ربط الصفحة', true);
    } finally {
      setConnecting(false);
    }
  }

  async function handleTestAccount(accountId: string) {
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/v1/workspaces/${workspaceId}/social-accounts/${accountId}/test`,
        token,
        { method: 'POST' }
      );
      onNotify(res.message);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'فشل اختبار الاتصال', true);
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
      {/* Social Accounts Manager */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 bg-white border border-emerald-950/10 rounded-xl p-6 space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Link2 className="w-4 h-4 text-[#14532d]" />
              <span>ربط صفحة تواصل (Meta Graph API v21.0)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              تُشفر جميع رموز الوصول على الخادم ولا تُحفظ كنص صريح أو في المتصفح.
            </p>
          </div>

          <form onSubmit={handleConnectPage} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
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
                <label className="block text-xs font-medium text-slate-700 mb-1">معرف الصفحة (Page ID)</label>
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
              <label className="block text-xs font-medium text-slate-700 mb-1">اسم الصفحة</label>
              <input
                type="text"
                required
                value={pageName}
                onChange={(e) => setPageName(e.target.value)}
                placeholder="مثال: صفحة أثر طيب الدعوية"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                رمز وصول الصفحة (Page Access Token)
              </label>
              <input
                type="password"
                required
                dir="ltr"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder="EAA... أو MOCK_PAGE_TOKEN للاختبار"
                className="w-full px-3 py-2 text-xs text-left bg-white border border-slate-300 rounded-lg font-mono-nums"
              />
            </div>

            <button
              type="submit"
              disabled={connecting}
              className="w-full py-2 px-4 text-xs font-semibold bg-[#14532d] hover:bg-[#114525] text-white rounded-lg"
            >
              {connecting ? 'جاري التشفير والربط...' : 'تشفير التوكن وربط الصفحة'}
            </button>
          </form>
        </section>

        <section className="lg:col-span-7 bg-white border border-emerald-950/10 rounded-xl p-6">
          <h3 className="text-base font-bold text-slate-900 pb-3 border-b border-slate-100">
            الصفحات المرتبطة بهذه المساحة ({accounts.length})
          </h3>
          {accounts.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              لم يتم ربط أي صفحة بعد. أضف معرف الصفحة والتوكن من النموذج المجاور.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 mt-2">
              {accounts.map((acc) => (
                <div key={acc.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-slate-900">{acc.page_name}</p>
                    <p className="text-xs text-slate-500 font-mono-nums mt-0.5">
                      {acc.platform} · ID: {acc.page_id} · الرمز: {acc.token_hint} ·{' '}
                      <span
                        className={`font-semibold ${
                          acc.connection_status === 'connected' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                        }`}
                      >
                        {acc.connection_status === 'connected' ? 'متصل' : 'منتهي/مفصول'}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleTestAccount(acc.id)}
                      className="px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <PlugZap className="w-3.5 h-3.5" />
                      <span>اختبار الاتصال</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteAccount(acc.id)}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg"
                      title="فصل الصفحة"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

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
