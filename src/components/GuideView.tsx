import React from 'react';
import { BookOpen, ShieldAlert, KeyRound, CloudUpload } from 'lucide-react';

export const GuideView: React.FC = () => {
  return (
    <div className="space-y-6 max-w-4xl">
      <section className="bg-white border border-emerald-950/10 rounded-xl p-6 space-y-3">
        <div className="flex items-center gap-2 text-[#14532d]">
          <BookOpen className="w-5 h-5" />
          <h2 className="text-xl font-bold text-slate-900">دليل الاستخدام والنشر — منصة أثر (ATHAR AI)</h2>
        </div>
        <p className="text-sm text-slate-600 leading-relaxed">
          صُممت منصة أثر لتكون وقفاً رقمياً وصدقةً جاريةً مستمرة بإذن الله، بدءاً من المساحة التجريبية الافتراضية{' '}
          <strong>«أثر طيب | لا ينقطع»</strong> مع إمكانية إنشاء مساحات متعددة ومعزولة لأي مشروع دعوي أو صدقة عن فقيد.
        </p>
      </section>

      <section className="bg-white border border-emerald-950/10 rounded-xl p-6 space-y-4">
        <h3 className="text-base font-bold text-slate-900 pb-2 border-b border-slate-100">
          01. تهيئة مساحة الصدقة الجارية
        </h3>
        <ol className="list-decimal list-inside space-y-2 text-sm text-slate-700 leading-relaxed">
          <li>من الشريط العلوي يمكنك التبديل بين المساحات أو الضغط على «مساحة جديدة» لإضافة صفحة صدقة مستقلة.</li>
          <li>أدخل اسم المساحة وعبارة الإهداء (تظهر في تذييل البطاقات الدعوية ونهاية المنشورات) والحد اليومي للنشر.</li>
          <li>كل مساحة معزولة تماماً في قاعدة البيانات من حيث المكتبة والصفحات وسجلات النشر.</li>
        </ol>
      </section>

      <section className="bg-white border border-emerald-950/10 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
          <ShieldAlert className="w-4 h-4 text-[#b45309]" />
          <h3 className="text-base font-bold text-slate-900">02. كيف يحمي المدقق الشرعي (ATHAR VERIFY) صحة النصوص؟</h3>
        </div>
        <p className="text-sm text-slate-700 leading-relaxed">
          تطبق المنصة <strong>سياسة صفر اختلاق وتأليف</strong>: لا ينشئ الذكاء الاصطناعي آيات أو أحاديث من الذاكرة، بل يفحص كل نص مضاف ويصنفه إلى:
        </p>
        <ul className="space-y-2 text-sm text-slate-700">
          <li>
            <strong className="text-[#16A34A]">موثق (verified):</strong> آية مذيلة بالسورة ورقم الآية أو حديث بتخريج صحيح/حسن. يدخل محرك النشر فوراً.
          </li>
          <li>
            <strong className="text-[#B45309]">يحتاج مراجعة (needs_review):</strong> نص ينقصه المرجع أو موعظة تحتاج إقرار المشرف من تبويب «المدقق الشرعي».
          </li>
          <li>
            <strong className="text-[#DC2626]">غير معتمد (rejected):</strong> حديث موضوع أو نص محرف؛ يُحظر نهائياً من الجدولة والنشر.
          </li>
        </ul>
      </section>

      <section className="bg-white border border-emerald-950/10 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
          <KeyRound className="w-4 h-4 text-[#14532d]" />
          <h3 className="text-base font-bold text-slate-900">03. استخراج رمز وصول صفحة فيسبوك (Meta Page Access Token)</h3>
        </div>
        <ol className="list-decimal list-inside space-y-2 text-sm text-slate-700 leading-relaxed">
          <li>ادخل إلى لوحة مطوري ميتا (<span className="font-mono-nums">developers.facebook.com</span>) وأنشئ تطبيقاً من نوع Business.</li>
          <li>أضف صلاحيات <span className="font-mono-nums">pages_manage_posts</span> و <span className="font-mono-nums">pages_read_engagement</span>.</li>
          <li>من Graph API Explorer اختر الصفحة المطلوبة وانسخ رمز الوصول الدائم (Long-Lived Page Access Token) ومعرف الصفحة.</li>
          <li>الصق المعرف والرمز في تبويب «الصفحات والجدولة»؛ يقوم الخادم بتشفير الرمز فوراً ولا يعرضه مرة أخرى.</li>
          <li>للتجربة الفورية بدون صفحة حقيقية، استخدم رمزاً يبدأ بـ <span className="font-mono-nums">MOCK_</span> لتفعيل وضع المحاكاة الآمنة.</li>
        </ol>
      </section>

      <section className="bg-white border border-emerald-950/10 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
          <CloudUpload className="w-4 h-4 text-[#14532d]" />
          <h3 className="text-base font-bold text-slate-900">04. النشر السحابي المجاني (GitHub Pages + Render / Railway / Koyeb)</h3>
        </div>
        <ul className="space-y-2 text-sm text-slate-700 leading-relaxed">
          <li>
            <strong>الواجهة الساكنة (<span className="font-mono-nums">frontend/</span>):</strong> ارفع مجلد <span className="font-mono-nums">frontend</span> إلى GitHub Pages واضبط رابط الخادم من إعدادات الواجهة.
          </li>
          <li>
            <strong>خادم بايثون (<span className="font-mono-nums">backend/</span>):</strong> انشره على Render أو Railway أو Koyeb باستخدام الأمر{' '}
            <span className="font-mono-nums">uvicorn app.main:app --host 0.0.0.0 --port $PORT</span> مع ربط قاعدة بيانات PostgreSQL المجانية عبر ملف <span className="font-mono-nums">docs/database-schema.sql</span>.
          </li>
          <li>
            <strong>متغيرات البيئة المهمة:</strong> <span className="font-mono-nums">DATABASE_URL</span>، <span className="font-mono-nums">JWT_SECRET_KEY</span>، <span className="font-mono-nums">TOKEN_ENCRYPTION_KEY</span>، <span className="font-mono-nums">AI_PROVIDER</span>.
          </li>
        </ul>
      </section>
    </div>
  );
};
