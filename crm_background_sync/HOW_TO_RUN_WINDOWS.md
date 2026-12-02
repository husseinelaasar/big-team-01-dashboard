# تشغيل على جهاز Windows (بسيط)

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
