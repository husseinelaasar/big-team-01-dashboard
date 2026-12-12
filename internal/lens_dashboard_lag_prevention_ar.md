# خطة منع تكرار: داشبورد قديم وLens محدّث

تاريخ التشخيص: 2026-12-12 (توقيت القاهرة Africa/Cairo). بدون فرض أرقام كاش.

## 1) السبب الجذري بالضبط

ثلاث طبقات اجتمعت:

1. **فشل نشر git إلى `origin/master`:** بيئة Master كانت على فرع ميزة متباعد عن `master` (`cursor/dap-bm-contrast-table-6e48`). `Publish-LiveCrmHeadline.ps1` يعمل `git push origin HEAD:master`. بعد دمج PRs على master ظهر رفض non-fast-forward. النتيجة: القرص يتحدّث (`live_crm_data.js`) وPages تتجمّد على آخر ختم ناجح.
2. **Chrome لا يقرأ Lens حالياً:** تبويب `CASH & ACHIEVEMENT` لا يُضغط، وDOM يعيد CSS فقط → `lens_cash_header_sync` يخرج 1. المسار يقع على self-heal من Area xlsx (آخر ملف صباح اليوم).
3. **الـwatchdog كان يقارن الكاش فقط من القرص المحلي:** طالما `pagesCash === lensCash` المخزّن محلياً يعتبر الوضع OK حتى لو `generatedAt` على Pages متأخر ساعة. كذلك `:8765` اليوم يخدمه process Cursor وليس `serve.js`، فيعرض نسخة أقدم من القرص.

## 2) ماذا يكشف التأخر تلقائياً ومتى؟

| فحص | متى | علامة التأخر |
|---|---|---|
| `lens_pages_stale_watchdog.js` بعد كل FastCashSync | كل ~15 دقيقة مع المهمة | عمر `generatedAt` على **Pages الحقيقي** > 20 دقيقة، أو كاش Pages ≠ Lens، أو ختم القرص أحدث من Pages (نشر فاشل) |
| `scratch/stale_alert.json` | عند عمر Pages أو القرص > 30 دقيقة أو فجوة كاش/نشر | ملف يقرأه حسين؛ `autoSend=false` — اقتراح قناة Cursor/DingTalk يدوي فقط |
| مقارنة يدوية سريعة | عند الشك | قرص `live_crm_data.js` vs `http://127.0.0.1:8765/live_crm_data.js` vs GitHub Pages — الثلاثة لازم نفس `generatedAt` والكاش |

## 3) ماذا يعالجه تلقائياً؟

1. FastCashSync يقرأ Lens → عند فشل Chrome: Area self-heal (بدون فرض رقم؛ يطابق مجموع SS مع آخر header معروف).
2. النشر: push مباشر إن أمكن؛ وإلا **fallback worktree على طرف `origin/master`** ثم push ملفات العنوان فقط.
3. تأكيد Pages عبر `Confirm-PagesMatchesLocal.ps1` حتى يتطابق الختم (حتى 10 دقائق انتظار).
4. لا إرسال DingTalk من مسار النشر.

## 4) تغيير كود مقترح (PR صغير — بدون دمج)

فرع: `cursor/publish-fallback-master-d4e6`

- `Publish-LiveCrmHeadline.ps1`: عند تباعد الفرع أو فشل push → نشر من temp worktree على `origin/master`.
- `lens_pages_stale_watchdog.js`: جلب Pages الحي + كتابة `scratch/stale_alert.json` عند >30 دقيقة / فجوة نشر.
- تحديث `lens-cash-self-heal-playbook.md` لوصف السلوك.

## حالة الإصلاح اليدوي اليوم (مرجع)

- قبل: Pages `generatedAt=2026-12-12 12:53:45`، كاش 59602، Ach 32.7%.
- بعد نشر من worktree على master: Pages `generatedAt=2026-12-12 14:02:42`، نفس الكاش 59602 / 32.7% (من Area؛ Chrome لم يقرأ Lens الحي).
- `:8765` بقي على الختم القديم لأن المنفذ بيد Cursor وليس `serve.js` — يحتاج إعادة تشغيل `START_DASHBOARD_SERVER.bat` بعد تحرير المنفذ.
