# تشغيل على جهاز Windows (بسيط)

## 0) لو ظهر `running scripts is disabled`

ده PowerShell ExecutionPolicy. **متغيّرش السياسة للجهاز** — شغّل مرة واحدة بـ Bypass، واستخدم `npm.cmd` بدل `npm`:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\windows\Run-LensCashHeaderSync.ps1
npm.cmd run cash-consistency
```

أو دبل-كليك / CMD: `windows\Run-LensCashHeaderSync.cmd`

## 1) فحص الاتصال (healthcheck)

1. انسخ `.env.example` إلى `.env` داخل `crm_background_sync`.
2. عبّي محليًا فقط: `CRM_USER_ID` + `CRM_BEARER_TOKEN` (من Local Storage على `lp.51talkjr.com`).
3. دوبل-كليك: `windows\Run-LocalHealthcheck.cmd`
4. ابعت في الشات: نجحت/فشلت + Exit code — **من غير توكن**.

PowerShell (علامات التنصيص مهمة):

```powershell
$env:CRM_USER_ID="4119820"
$env:CRM_BEARER_TOKEN="الصق_التوكن_هنا"
node src\healthcheck.js
```

## 2) تحديث موقع الداشبورد محليًا (refresh-site)

يكتب `crm_live_overlay.js` و `crm_live_status.js` في جذر المشروع (للشريط + الحاسبة).  
**أرقام الفريق (KPIs) تفضل من Master Excel.**

```powershell
cd "...\crm_background_sync"
$env:CRM_USER_ID="4119820"
$env:CRM_BEARER_TOKEN="الصق_التوكن_هنا"
$env:CRM_REFRESH_STUDENT_IDS="63735670"
node src\refresh_site.js
```

أو: `windows\Run-LocalSiteRefresh.cmd`

لا تفعّل `51Talk_Dashboard_Hourly_Update` طالما Master شغال.

## 2b) تحديث الموقع كل ساعة عند :10 (مش كل ساعتين)

المطلوب: كل رأس ساعة + 10 دقائق.  
**غَيّر جدول Master** — متفعّلش مهمة Hourly القديمة جنب Master.

```powershell
cd "...\crm_background_sync"
.\windows\Set-MasterPipelineHourlyAt10.ps1
# أو: .\windows\Set-MasterPipelineHourlyAt10.cmd
```

ده بيخلّي `51Talk_2Hourly_Master_Pipeline` يشتغل كل **60 دقيقة** عند **:10**.  
`51Talk_Dashboard_Hourly_Update` يفضل **Disabled**.

## 2c) يشتغل والجهاز مقفول (شاشة القفل)

الجهاز لازم يفضل **شغال بالكهرباء** (مش طافي). الطفي الكامل = مفيش تحديث.

```powershell
.\windows\Enable-RunWhenLocked.ps1 -AlsoExpandAll -DisableSleep
```

هيسألك عن باسورد ويندوز مرة واحدة (يتخزن في Task Scheduler على الجهاز — متبعتوش في الشات).  
الأفضل: **Win+L** (قفل) مش Sign out، عشان Chrome/Expand-all يحتاج جلسة.

## 2d) الجهاز اتقفل تمام (Shut down) — إزاي نحافظ على التحديث؟

Task Scheduler **مش بيشتغل والجهاز طافي**. الموقع يفضل عارض **آخر نشر ناجح** لحد ما جهاز ينشر تاني.

اختار واحدة:

**أ) الأفضل يوميًا:** نام / اقفل الشاشة بدل Shut down

```powershell
.\windows\Enable-AlwaysOnPublish.ps1
.\windows\Set-MasterPipelineHourlyAt10.ps1
.\windows\Enable-RunWhenLocked.ps1 -AlsoExpandAll -DisableSleep
```

**ب) لو بتطفي الجهاز كتير:** جهاز تاني دائم التشغيل (mini PC) بنفس Master — راجع `windows\ALWAYS_ON_SECONDARY.md` (جهاز واحد بس ينشر على `master`).

**ج) السحابة وحدها:** مش بتقدر تعمل Expand-all من بروفايل Chrome بتاعك؛ في workflow يراقب إن البيانات بقت قديمة فقط.

## 3) Expand-all لكل الجداول الهرمية + نشر الموقع (DL-2)

المسار ده بيوسّع **كل** تاب/بورد هرمي (مش الكاش بس)، بعدين يبني/ينشر الموقع.

1. تأكد إن بروفايل الأتمتة فاتح جلسة LP مرة واحدة: `D:\Lens\automation_chrome_profile`
2. خطة فقط (من غير Chrome):

```powershell
cd "...\crm_background_sync"
npm run expand-plan
```

3. تشغيل حي على جهاز Master:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\windows\Run-ExpandAllMasterPublish.ps1
# أو: windows\Run-ExpandAllMasterPublish.cmd
```

4. تسجيل Task Scheduler (Master كل ساعة :10، Expand-all عند :05، Hourly مقفول):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\windows\Set-MasterPipelineHourlyAt10.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\windows\Register-ExpandAllMasterTask.ps1 -WorkDir "D:\Lens\Dashboard\crm_background_sync"
Start-ScheduledTask -TaskName "51Talk_ExpandAll_Master_Publish"
```

بعد النشر: افتح الموقع وعمل hard refresh، أو `npm.cmd run expand-sim:strict` للتأكد إن الكاش متوافق مع Lens.

## 3b) مطابقة الكاش الحية مع Lens (Expand-all → network/DOM)

المسار الافتراضي: Expand-all ثم JSON من شبكة QuickBI، وبعدها scrape للـ DOM. Export/xlsx اختياري بـ `-TryExport` فقط.

```powershell
cd D:\Lens\Dashboard\crm_background_sync
powershell -NoProfile -ExecutionPolicy Bypass -File .\windows\Run-LensCashHeaderSync.ps1 -Prep
npm.cmd run cash-consistency
```

لازم يطلع `OK`. أي فرق بين مجموع الـ SS ورقم الـ header = النشر مرفوض.
