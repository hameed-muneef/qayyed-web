# مرجع التطوير — تطبيق قيّد (Qayyed)

> آخر تحديث: 2026-12-26  
> هذا الملف يوثّق كل ما تم إنجازه من تحسينات معمارية وتصميمية ووظيفية ليكون مرجعاً مباشراً لأي تطوير قادم.

---

## 1. القواعد والمبادئ الثابتة في التطبيق

- **اللغة والاتجاه:** عربي كامل (`RTL`)، كلمات واضحة وبسيطة بلا حشو كلام أو مصطلحات محاسبية معقدة.
- **العمل المحلي أولاً (Offline-First):** كل البيانات محفوظة محلياً على الجهاز؛ الحسابات تتم محلياً بالكامل ولا يُعرض أي رقم إلا من دفتر حقيقي.
- **دقة المبالغ:** جميع المبالغ تُحسب كأعداد صحيحة (`Minor`) وفق عدد خانات كل عملة عبر `src/domain/money.ts` — ممنوع الحساب بـ float.
- **ثبات الدفتر:** لا حذف أو تعديل صامت للقيود؛ التصحيح يتم عبر قيد عكسي (`reversal`).
- **الهوية البصرية الموحدة:** ألوان هادئة متناسقة بلا تشتت بصري، عدم الاعتماد على اللون وحده كإشارة، أرقام `tabular-nums`، وتدرج أعمار الديون الهادئ (`#C4B5FD` → `#8B5CF6` → `#6D28D9` → `#1E3A5F`).

---

## 2. ملخص ما تم إنجازه

### أ. الإدخال الصوتي والذكاء المحلي

1. **ميكروفون عالمي موحّد في كل الشاشات**
   - نقل وتوحيد منطق التسجيل الصوتي في `src/components/GlobalVoiceDock.tsx` وربطه بشريط التطبيق الرئيسي `src/app/AppShell.tsx`.
2. **تحسين فهم اللهجات والتصنيفات الواقعية**
   - تحديث `src/lib/voiceLexicon.ts` و`src/lib/voiceEntry.ts` لفصل الأكل عن المطاعم (`أكل وشرب`، `بقالة`، `ملابس`، `تسوق`...) وفهم صيغ الديون الطبيعية مثل «عند أحمد 20 ألف» و«أحمد دفع 5000».
3. **الذكاء المحلي السريع (`src/lib/voiceSmart.ts`)**
   - دعم الجمل المتعددة (Batch) مثل «صرفت 2000 بنزين و3000 غداء» مع شاشة مراجعة جماعية.
   - دعم التقسيم التلقائي كاش + آجل (`detectSplitProposal`).
   - استخراج تاريخ الاستحقاق المنطوق («بعد أسبوع»، «بعد 10 أيام»).
   - تعلم محلي على الجهاز لاختيارات المستخدم المفضلة في التصنيف وطريقة الدفع (`recordVoiceLearning` / `applyLocalVoiceLearning`).
   - تنبيه المبالغ غير المعتادة (`checkAmountAnomaly`) وقراءة سياق رصيد الشخص قبل تسجيل الدفعة (`inspectPartyLedgerContext`).
4. **بطاقة التأكيد السريعة بضغطة واحدة**
   - إضافة القاعدة الصافية `canQuickConfirmCashVoice` في `src/lib/voiceGuidance.ts` وبطاقة التأكيد السريعة في `src/components/GlobalVoiceDock.tsx` + `src/app/shell.css`.
   - **الجمل الواضحة للمصاريف والدخل** (ثقة عالية، مبلغ وتصنيف واضحان، بلا تحذيرات أو شذوذ): تظهر بطاقة مختصرة بسطر واحد مع زر **حفظ** بضغطة واحدة أو **تعديل** لفتح الاستمارة الكاملة.
   - **الديون، السداد، الجمل الغامضة، أو المبالغ غير المعتادة:** تفتح الاستمارة الكاملة للمراجعة الدقيقة.

### ب. ربط وتثبيت Groq (BYOK)

1. **الموديلات المعتمدة والفعّالة:**
   - تحويل الصوت: `whisper-large-v3-turbo` (`https://api.groq.com/openai/v1/audio/transcriptions`).
   - فهم الجمل الغامضة ومساعد «اسأل»: `llama-3.1-8b-instant` (`https://api.groq.com/openai/v1/chat/completions`).
2. **الأمان والتخزين:**
   - مفتاح المستخدم يُشفّر محلياً على الجهاز بـ Web Crypto AES-256-GCM (`src/lib/voiceEntry.ts`) عبر الإعدادات (`src/features/settings/sections/voice.tsx`) ولا يخرج إلا مباشرة لـ Groq.
3. **الإصلاحات التي تمت لضمان عمله بثبات:**
   - رفع مهلة الاتصال: اختبار المفتاح والفهم إلى `8` ثوانٍ، وتحويل الصوت عبر Whisper إلى `12` ثانية، مع دعم صيغ `webm / m4a / ogg / wav / mp3`.
   - التحويل التلقائي إلى Groq Whisper إذا فشل محرك التعرّف الصوتي في المتصفح وكان لدى المستخدم مفتاح محفوظ (`src/components/useVoiceCapture.ts`).
   - تصفير حالة الحد اليومي (`quotaDay`) تلقائياً في `qy.voice.assist` و`qy.ask.assist` عند حفظ مفتاح جديد أو حذفه.
   - إصلاح `validateAssist` في `src/lib/voiceUnderstand.ts` حتى لا يرفض الرد الصحيح عند عودة مبلغ فارغ أو بصيغة عشرية (`5000.00`).
   - تحسين `PLAN_PROMPT` في `src/lib/askModel.ts` (إلزام `period="ALL_TIME"` مع `CASHBOX` و`OWED_TO_ME` و`OWED_BY_ME` ومطابقة أسماء التصنيفات/الأشخاص من `snapshot`)، وإزالة تكرار كلمة «فهمتها:» في `src/features/ask/index.tsx`.

### ج. الشاشة الرئيسية والمؤشرات وأعمار الديون

- توحيد المؤشرات في عرض مركّز بلا حشو كلام (`src/features/home/index.tsx`, `src/features/home/home.css`).
- تحويل أعمار الديون إلى بطاقة تفاعلية تفتح عرضاً منظماً على هيئة لوحة متابعة، مع اعتماد التدرج اللوني الهادئ المتناسق مع التطبيق بدلاً من الألوان المتنافرة.
- مراجعة قائمة الأسماء لمنع التكرار والالتزام بنصوص قصيرة واضحة.

### د. منظومة التقارير وكشوف الحسابات (A4 Preview + PDF + CSV)

1. **فصل الكشوفات بدقة**
   - فصل كشف المصروفات/الصندوق عن كشف الديون وكشف حساب الشخص في `src/components/report/UnifiedExportSheet.tsx` و`src/components/report/unifiedReportData.ts` لمنع الخلط بين المصروف والديون.
2. **اكتمال التقرير الشامل (`comprehensive`)**
   - إصلاح غياب الديون في التقرير الشامل بإضافة:
     - ملخص الديون حسب الأشخاص (`partySummaries`).
     - توزيع المصروفات حسب البند (`expenseBreakdown`).
     - أعمار الديون (مع إخفاء أقسام الديون تلقائياً إذا كانت العملة بلا ديون).
   - توحيد البيانات بين المعاينة (`ReportPreviewModal.tsx`) وملفات الـ PDF (`unifiedPdf.ts`) وتصدير CSV.
3. **إعادة تصميم التنسيق البصري لكل التقارير والـ PDF**
   - تحديث `ReportPreviewModal.tsx`، `ExecutivePreviewModal.tsx`، `IntelligencePreviewModals.tsx`، `unifiedExport.css`، `unifiedPdf.ts`، `debtsClosurePdf.ts`، و`executivePdf.ts`.
   - عناوين نظيفة بلا صناديق مزدحمة، شريط مستفيد منظم، أرقام KPI منفصلة بوضوح مع `tabular-nums`، جداول بخطوط أفقية خفيفة فقط (بلا شبكة عمودية مزعجة)، وتدرج أعمار ديون موحّد وهادئ.

---

## 3. خريطة الملفات الرئيسية المعدّلة والجديدة

| المجال                          | الملفات                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| الإدخال الصوتي والبطاقة السريعة | `src/components/GlobalVoiceDock.tsx`, `src/components/useVoiceCapture.ts`, `src/components/VoiceStatus.tsx`, `src/app/AppShell.tsx`, `src/app/shell.css`                                                                                                                                                                                                                                                                      |
| القاموس والذكاء الصوتي وGroq    | `src/lib/voiceEntry.ts`, `src/lib/voiceLexicon.ts`, `src/lib/voiceSmart.ts`, `src/lib/voiceGuidance.ts`, `src/lib/voiceUnderstand.ts`, `src/features/home/voiceRoute.ts`                                                                                                                                                                                                                                                      |
| مساعد «اسأل»                    | `src/lib/askModel.ts`, `src/features/ask/index.tsx`, `src/features/ask/ask.css`                                                                                                                                                                                                                                                                                                                                               |
| التقارير والـ PDF               | `src/components/report/unifiedReportData.ts`, `src/components/report/UnifiedExportSheet.tsx`, `src/components/report/ReportPreviewModal.tsx`, `src/components/report/ExecutivePreviewModal.tsx`, `src/components/report/IntelligencePreviewModals.tsx`, `src/components/report/unifiedExport.css`, `src/components/report/unifiedPdf.ts`, `src/components/report/debtsClosurePdf.ts`, `src/components/report/executivePdf.ts` |
| الشاشات والنماذج                | `src/features/home/index.tsx`, `src/features/home/home.css`, `src/features/cashbook/CashEntryModal.tsx`, `src/features/cashbook/index.tsx`, `src/features/cashbook/extras.ts`, `src/features/debts/index.tsx`, `src/features/budgets/index.tsx`                                                                                                                                                                               |
| الاختبارات                      | `src/lib/voiceGuidance.test.ts`, `src/lib/voiceSmart.test.ts`, `src/lib/voiceRealLife.test.ts`, `src/lib/voiceUnderstand.test.ts`, `src/lib/advancedFeatures.test.ts`, `src/components/report/unifiedReportData.test.ts`, `tests/e2e/voice-kind.spec.ts`, `tests/e2e/reports.spec.ts`, `tests/e2e/home-aging.spec.ts`, `tests/e2e/home.spec.ts`                                                                               |

---

## 4. حالة التحقق الحالية

آخر تحقق ناجح قبل حفظ هذا المرجع:

- `npm run typecheck` ✅
- `npm run lint` ✅ (0 أخطاء)
- `npm run format:check` ✅
- `npm run test:unit` ✅ (70 ملف اختبار / 639 اختبار ناجح)
- `npm run build` ✅

أمر التحقق المعتمد قبل أي تسليم قادم:

```bash
npm run typecheck && npm run lint && npm run format:check && npm run test:unit && npm run build
```

---

## 5. أفكار مقترحة للفترات القادمة

1. **خيار «حفظ فوري مع تراجع 5 ثوانٍ» في الإعدادات:** للمصاريف اليومية الواضحة لمن يفضّل التسجيل بدون حتى ضغطة «حفظ».
2. **تحسين دقة التصنيف عبر Groq:** تمرير قائمة التصنيفات المخصصة للمستخدم عند غموض البند في الجمل الحرة.
3. **مشاركة كشف حساب الشخص مباشرة:** توليد صورة/PDF مختصر وإرساله عبر واتساب من شاشة الشخص بضغطة واحدة.
4. **مزامنة ونسخ احتياطي سحابي اختياري:** حفظ مشفّر بين الأجهزة عند الحاجة مع بقاء العمل الأوفلاين هو الأساس.
5. **اختبارات E2E إضافية:** تغطية تدفق البطاقة السريعة (حفظ مباشر + تعديل) والتقرير الشامل بالديون في Playwright.
