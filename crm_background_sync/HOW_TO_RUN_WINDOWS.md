# تشغيل الفحص على جهاز Windows (بسيط)

1. انسخ المجلد `crm_background_sync` إلى جهازك (أو اسحب أحدث فرع من GitHub).
2. داخل المجلد انسخ `.env.example` إلى `.env`.
3. افتح `.env` وعدّل فقط:
   - `CRM_USER_ID=4119820`
   - `CRM_BEARER_TOKEN=` والصق توكن Local Storage (مفتاح `token`)
4. احفظ الملف.
5. دوبل-كليك على: `windows\Run-LocalHealthcheck.cmd`
6. لو نجح هتشوف في الآخر `DONE OK` وملف `state\heartbeat.json` فيه `"ok": true`.
7. ابعت في الشات بس: نجحت أو فشلت + رقم Exit code — **من غير توكن**.
