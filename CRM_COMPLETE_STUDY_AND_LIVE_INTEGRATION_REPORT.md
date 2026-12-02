# 📊 التقرير الهندسي والتشغيلي الشامل: دراسة موقع الـ CRM بالكامل والربط اللحظي التلقائي مع لوحة Big Team 01
**تاريخ التقرير:** 1 ديسمبر 2026 | **المشرف العام:** Hussein El A'sar (`EGSS-hussienmo` — CRM User ID: `4119820`)  
**نطاق القطاع:** `MEKSA-EGSS01大组` (5 فرق صغيرة: `ME-EGSS01` / `ME-EGSS05` / `ME-EGSS10` / `ME-EGSS13` / `ME-EGSS30` — 19 سيلز سبيشياليست)  
**الهدف المُنجَز:** دراسة شاملة لهندسة أنظمة `51Talk CRM / LP / SCRM / QuickBI` من نقطة البداية (**Workbench → Students → Data Center**) وبناء ربط حي وتلقائي بالكامل (**Zero Hardcoding**) يغذي الداشبورد لحظياً على `http://localhost:8080/`.

---

## 1. الخلاصة التنفيذية والربط الكامل (Executive Overview)

تم فحص ودراسة كامل البنية التحتية لمنظومة الـ CRM الخاصة بـ 51Talk عبر 3 بوابات مترابطة:
1. **البوابة الأمامية الحديثة (LP Portal — Vue/SPA):** `https://lp.51talkjr.com/`  
   - **Workbench** (`/#/workbench`)
   - **Students & Student 360° Profile** (`/#/students`, `/#/user-profile?uid={studentId}`)
   - **Data Center (8 QuickBI Dashboards)** (`/#/data-center/business/{board}`)
2. **منصة SCRM Workbench & API Gateway:** `https://igateway.51talkjr.com/scrm-workbench/...` و `https://scrm-workbench.51talkjr.com/`
3. **نظام الـ CRM الإداري الكلاسيكي (PHP Backend):** `https://crm.51talkjr.com/admin/...` (نفس بيئة `crm.51talk.com/admin/main.php`)

### أرقام القطاع الحيّة المُستخرجة لحظياً وقت التحقق (1 ديسمبر 2026 — اليوم 1 من 31):
- **إجمالي الكاش (MTD Cash Revenue):** `$12,700` من تارجت `$173,541` (**`7.32%`** مقابل بنشمارك اليوم الأول **`3.2%`** — متقدم بـ `+4.1%`)
- **العقود المغلقة (MTD Closed Contracts):** `12` عقد (`9` Normal Renewals + `3` Upgrades — التارجت `204` عقد | متوسط العقد `$1,058`)
- **نتائج الأمس (30 نوفمبر):** `$17,610` (`17` عقد) | **الـ Run Rate المطلوب:** `$5,188/يوم`
- **ترتيب الفرق الـ 5 تنازلياً حسب نسبة تحقيق التارجت (`Cash / Target * 100`):**
  1. `ME-EGSS01` (Ashraqatal): **$5,560** / $38,457 (**14.5%** — 4 عقود)
  2. `ME-EGSS05` (Ibrahim Abd El Shakour): **$3,720** / $60,249 (**6.2%** — 4 عقود)
  3. `ME-EGSS13` (Mohamedha): **$1,740** / $31,515 (**5.5%** — 2 عقد)
  4. `ME-EGSS30` (Hussein El A'sar): **$880** / $21,037 (**4.2%** — 1 عقد)
  5. `ME-EGSS10` (Abdelrhman Shehata): **$800** / $22,283 (**3.6%** — 1 عقد)
- **المؤشرات التشغيلية الحيّة المتزامنة:**
  - **مكالمات اليوم (BI Call Center):** `607` مكالمة | `192` مكالمة فعّالة (**31.6%**) | `1,348` دقيقة تحدث عبر `17` سيلز نشط بالاتصال (`19/19` On Duty)
  - **الصفقات المعلقة (`deal_order_new.php`):** `18` أوردر معلق بقيمة إجمالية **`$23,326`** جاهزة للإغلاق الفوري
  - **قاعدة الطلاب الحيّة (SCRM 13 Pools):** `7,113` طالب إجمالي (`5,673` Effective | `315` Upgrade-insidepool | `1,634` Expiring | `117` NO Fixed Schedule)
  - **الالتزام بـ WhatsApp Hosting:** `17` Bound (`89.5%`) | `8` Hosted (`42.1%`)
  - **استرداد الدفعات الفاشلة (`PaymentFailure_winback_SS`):** `221` طالب بـ `8` أسباب فشل (أبرزها انتهاء صلاحية رابط الدفع ورفض تقسيط Tamara/Tabby)
  - **متابعة أرصدة الـ Deposit (`Deposit`):** `28` أوردر بقيمة `$38,270.90` | المدفوع `$28,441.34` (`74.3%`) | **المتبقي للتحصيل `$9,829.56`**
  - **خطط تقسيط S1 (`installment_repay`):** `14` خطة بقيمة `$13,210` | نسبة تحصيل المستحق الشهري **`77.6%`**

---

## 2. دراسة تفصيلية للبوابة (1): Workbench (`lp.51talkjr.com/#/workbench` & `crm.51talkjr.com`)

### أ. نظام المصادقة الموحد (SSO / Token Architecture)
عند تسجيل الدخول إلى `https://lp.51talkjr.com/` بحساب `EGSS-hussienmo` (User ID: `4119820`):
- تُخزَّن جلسة JWT Token في المتصفح (`localStorage.token` أو Cookie) مع مشاركة الجلسة عبر `igateway.51talkjr.com` و `crm.51talkjr.com` (`PHPSESSID` + SSO cookies).
- في نظامنا التلقائي (`crm_live_sync.js`) يتم فحص صلاحية التوكن والكوكيز تلقائياً، وفي حال انتهاء الصلاحية يتم إعادة تسجيل الدخول عبر Headless Chrome (`study_dc_test_profile`) بشكل ذاتي (**Self-Healing Auth**) دون تدخل بشري.

### ب. مصادر البيانات الحيّة داخل Workbench & CRM Backend
| الموديول داخل الموقع | الرابط / الـ Endpoint الفعلي | البيانات المستخرجة وآلية عملها |
|---|---|---|
| **تقرير مبيعات المجموعات والمناديب (MTD / Today / Yesterday)** | `crm.51talkjr.com/admin/scStatistics/sc_group_follow_order` | المصدر الرسمي الأول للكاش والعقود:<br>- عمود `Renewal performance(USD)` → **Cash Revenue**<br>- عمود `Number of buyers (month)` → **Closed Contracts**<br>- عمود `Renewal order quantity (month)`، `Ref signups/paid/cash`، `Per capita`. يتم استدعاؤه بـ 3 فلاتر تاريخ آلياً: **MTD (`YYYY-MM-01..Today`)**، **اليوم (`Today..Today`)**، **الأمس (`Yesterday..Yesterday`)**. |
| **سجل الطلبات المغلقة التفصيلي** | `crm.51talkjr.com/admin/scStatistics/new_order_list_new.php` | يعرض كل صفقة مغلقة برقم الطلب (`orderId`)، ID الطالب، اسم الباقة (ومنه نكتشف تلقائياً هل هو **Upgrade** أم **Normal Renewal** لحساب التوزيع الدقيق `9 Normal + 3 Upgrade = 12`)، المبلغ بالدولار، وقت الدفع الدقيق لحساب `Last Deal Days`، والـ Timeline اليومي. |
| **سجل الصفقات المعلقة (Unprocessed Deals)** | `crm.51talkjr.com/admin/scStatistics/deal_order_new.php` | صفقات أنشئت لطلاب ولم تُدفع بعد (Pending Payment). استخراجه لحظياً يكشف Pipeline بقيمة **`$23,326` (`18` صفقة)** مع اسم الطالب والـ SS والمبلغ وطريقة الدفع لسرعة المتابعة والإغلاق. |
| **جدول الحضور والشيفتات (Duty Roster)** | `crm.51talkjr.com/admin/Scheduled/schedule` | يحدد من في شيفت صباحي/مسائي اليوم ومن في إجازة (يُدمج مع نشاط المكالمات الفعلي لإظهار حالة `19/19 Active Duty` في الداشبورد). |
| **قائمة مهام الـ SOP الفورية في SCRM Workbench** | `POST /igateway/scrm-workbench/sop/query_toto_list` | تعرض المهام المفتوحة فوراً على السيلز (`SOP Todo Queue`) وتُربط بتاريخ التنفيذ والـ Deadline واسم الطالب. |
| **متابعة الصفقات والأداء التفصيلي** | `crm.51talkjr.com/admin/scStatistics/follow_order` | تحليل المتابعات والربط مع الطلبات المغلقة وتقارير الأداء. |

---

## 3. دراسة تفصيلية للبوابة (2): Students & SCRM Pools (`/#/students` & Student 360°)

### أ. القنوات البرمجية لقسم Students (SCRM Workbench APIs)
يعمل قسم الطلاب عبر بوابة `https://igateway.51talkjr.com/scrm-workbench/` باستخدام Endpoints عالية السرعة:
1. **`GET /student/query_group_list` & `POST /student/query_group_count`**: يرجع **13 حوض طلابي حيّ (Live Student Pools)** بأرقامهم المحدثة لحظياً، وكانت أعدادهم وقت الفحص كالتالي:
   - `TOTAL` (`1000001`): **7,113** طالب
   - `Effective students` (`2094367407882427`): **5,673**
   - `Absent students lists` (`2040762827034935`): **3,154**
   - `Expiring-insidepool` (`2011608182182010`): **1,634**
   - `New allocation--this month` (`2099164064252221`): **374**
   - `Period-insidepool` (`2011608182177914`): **332**
   - `Upgrade-insidepool` (`2011608182182011`): **315**
   - `M1 students` (`2011608182177911`): **287**
   - `NO fixed schedule lists` (`2065049654919296`): **117**
   - `The Private Pool` (`2059856582279308`): **88**
   - `Expired pool` (`2086024207417409`): **38**
   - `M0 new students` (`2011608182182000`): **0** | `Class consumption` (`2052286660485315`): **0**

2. **`POST /student/query_stu_list`**: يرجع قائمة الطلاب الكاملة لكل حوض مع الحقول الحيوية التالية لكل طالب:
   - `user_id` (لفتح ملف **Student 360°** مباشرة عبر `https://lp.51talkjr.com/#/user-profile?uid={uid}`)
   - `real_name`, `current_ss_account` (أو ID السيلز مثل `4122006` الذي يتم ترجمته آلياً في الداشبورد إلى `amrsafwat (4122006)`)
   - `unused_class_hours` (الرصيد المتبقي من الحصص)
   - `bind_num` (عدد المعلمين المثبتين Fixed Teachers)
   - `this_month_classes` / `last_month_classes` (مقارنة الاستهلاك الشهري)
   - `last_call_time` / `last_connect_time` (تاريخ آخر اتصال وآخر رد فعلي للكشف عن **Uncovered Leads**)
   - `lifecycle` و `expire_time` (تاريخ الانتهاء وموعد الخروج من الصلاحية).

3. **صفحة الطالب الكاملة Student 360° (`/#/user-profile?uid=...`):**
   تحتوي على 10 تبويبات متكاملة لخدمة الطالب: الملف الشخصي ومستوى المنهج، الحصص المتبقية والمستهلكة، المعلمين المثبتين، سجل المكالمات والتسجيلات الصوتية (`AI Transcripts`)، سجل الأوردرات والمدفوعات، حالة الـ WhatsApp Hosting، ومهام الـ SOP وتاريخ الملاحظات.

### ب. قواعد تحليل الطلاب المعتمدة من ملفات الماستر + البيانات الحيّة
- **قاعدة ترقية M2 (`Student_detail` & `Student_Detail19` / `POOL_Detail16`):**
  - حساب قاعدة M2 الإجمالية (`432` طالب في Cohort الحالي) وعدد الترقيات المحققة (`39` ترقية = `9.0%`) مع حساب الهدف الـ 20% في الداشبورد (`ceil(432 * 0.20) = 87` — المتبقي `48`) وأيضاً هدف الـ 18% وفق قاعدة Workspace (`ceil(432 * 0.18) = 78`).
- **استهلاك الحصص (`Student_Detail32` — هدف 82%):** رصد الطلاب ذوي الاستهلاك الصفري `c0` والـ `1-3` حصص والـ `12+` حصة.
- **تثبيت المعلمين (`Student_Detail38` + `SA-SSdata` M0–M4+):** متابعة الـ M0 (`276` طالب — `71%` تثبيت)، M1 (`356` — `91.3%`)، M2 (`423` — `89.6%`)، M3 (`436` — `89.7%`)، M4+ (`3,046` — `79%`).
- **الطلاب غير المغطين بالمكالمات (`Uncovered Leads`):** مطابقة كل سجل لم يتم الاتصال/الرد عليه لتوزيعهم حسب الفريق والمندوب.

---

## 4. دراسة تفصيلية للبوابة (3): Data Center & All 8 QuickBI Dashboards (`https://lp.51talkjr.com/#/data-center/business/call`)

### أ. الهندسة الداخلية للـ Data Center (QuickBI Architecture)
اكتشفنا أن جميع لوحات `/#/data-center/business/*` لا تعمل داخل النظام نفسه مباشرة، بل تعتمد على **Alibaba QuickBI Embedded** بالخطوتين التاليتين:
1. يطلب الـ Frontend تذكرة وصول مؤقتة (`accessTicket`) عبر:
   `GET https://igateway.51talkjr.com/talk_midplatform_auth_center/backend/quickbi/ticket?appkey=midp&tenant_id=1&product_id=5&position=SS&crm_user_id=4119820&works_id={UUID}`
2. يُفتح لوح QuickBI على `https://bi.aliyuncs.com/token3rd/dashboard/view/pc.htm?pageId={UUID}&accessTicket={ticket}&qbi_version_param=1` وتصدر كل ودجت (KPI / Table / Chart) استعلامات JSON مباشرة إلى:
   `POST https://bi.aliyuncs.com/api/v2/olap/query`
   يرد السيرفر بهياكل `columns`, `rows`, `values` مطابقة تماماً للأرقام المعروضة على الشاشة (بإمكانية مطابقة أسماء الأعمدة Caption-Matching مما يجعل استخراجنا محصّناً ضد تغير ترتيب الودجت).

### ب. جدول اللوحات الـ 8 المدروسة والمربوطة بالكامل
| # | اسم اللوحة والرابط | `works_id` (QuickBI UUID) | أهم الودجت والأعمدة المستخرجة | القيم الحيّة المرصودة |
|---|---|---|---|---|
| **1** | **Call Center & AI Transcripts** (`/#/data-center/business/call`) | `a7e8bc05-cd34-47cf-92ba-cb2278eb8572` | - إجمالي المكالمات، الفعّالة (>3 دقائق)، نسبة الفعالية، إجمالي الدقائق، وقت أول/آخر مكالمة لكل SS.<br>- تبويب `Details` لسجل المكالمات التفصيلي وحالة التفريغ النصي (`AI Transcript Status`) والقناة (`Channel`). | `607` مكالمة، `192` فعّالة (**31.6%**)، `1,348` دقيقة، `17` سيلز نشط بالاتصال اليوم. |
| **2** | **WhatsApp Hosting Compliance** (`/#/data-center/business/hosting`) | `fc0d20b8-1856-4bcb-9da3-f7a5dcd6e6fe` | تبويب `EGSS`: عدد الموظفين On Duty، عدد المربوطين بالنظام `Bound`، عدد المستضافين فعلياً `Hosted`، ونسبة الالتزام على مستوى القطاع والفريق والمندوب. | `19` On Duty، `17` Bound (**89.5%**)، `8` Hosted (**42.1%**). أعلى التزام: `ME-EGSS30` (**100%**). |
| **3** | **Referrals & Rewards (`zhuanjieshao`)** (`/#/data-center/business/zhuanjieshao`) | `39a19b2c-b092-4043-b3c5-24fab6b2f8a1` | متابعة عينة المحيلين (`0~30` يوم): عدد تسجيلات الإحالات (`refReg`)، الحضور (`refAttend`)، المدفوعات (`refPaid`)، والمكافآت المعلقة للطلاب. | `20` محيل بالعينة (`11` تسجيل، `10` حضور، `8` دفع، `1` مكافأة معلقة). |
| **4** | **Payment Failure Win-back** (`/#/data-center/business/PaymentFailure_winback_SS`) | `a29f876e-936b-4297-ba96-4fecb9ca3cc8` | إجمالي المستخدمين المتعثرين بالدفع (`待挽回用户数`)، غير المربوطين، وتوزيع الأسباب (انتهاء صلاحية الرابط، رفض Tamara، رفض Tabby، عدم كفاية الحد الائتماني...). | **`221` مستخدم متعثر** بـ `8` أسباب فشل، منهم `35` Unmapped. أكبر سببين: انتهاء صلاحية رابط الدفع (`171` + `68`) ورفض Tamara (`31`). |
| **5** | **Deposit Balance Due** (`/#/data-center/business/Deposit`) | `e9cecabb-9e18-43a0-befb-30f9550f62af` | تقسيم العقود التي دُفع لها عربون حسب الـ Cohort (`1-60Lessons`, `61-210Lessons`, `Upgrade-Stage`, `0次卡`, `210+Lessons`): قيمة الباقة، المدفوع، المتبقي للتحصيل (`尾款需付金额`)، ومنحنى التحصيل اليومي. | `28` أوردر، إجمالي `$38,270.90`، مدفوع `$28,441.34` (**74.3%**)، **متبقي `$9,829.56`** (أبرزها `$8,132.38` في شريحة `1-60Lessons`). |
| **6** | **S1 Installment Repayment** (`/#/data-center/business/installment_repay`) | `90bd6ae7-fead-48e9-a6e8-f1583de96dc4` | متابعة خطط التقسيط الشهرية (`202607`–`202611`): عدد الخطط، إجمالي التعاقدات، المبلغ المحصل، المستحق الشهري، ونسبة سداد المستحق (`MTD Due %`). | `14` خطة بقيمة `$13,210`، محصل `$9,675` (`73.2%` إجمالي)، ونسبة تحصيل المستحق الشهري **`77.6%`** (`$9,675 / $12,475`). |
| **7** | **English Club Analytics** (`/#/data-center/business/EnglishClub`) | `afb30f29-8234-4e50-ad74-ebfdb0f06bc9` | إجمالي قاعدة الطلاب المستهدفة لـ English Club، الحجوزات، الحضور الفعلي، ونسبة التغطية مقارنة بالهدف التشغيلي **`45%`** لكل فريق ومندوب. | قاعدة `3,237` طالب (`1,520` SOP Base)، التغطية **`46.1%`**, نسبة الحضور **`63.5%`**. |
| **8** | **SA-SS Core Data & Fixed Teacher** (`/#/data-center/business/SA-SSdata`) | `9255940d-7194-4643-9bd1-f74672d48b84` | لوحة العمليات والترتيب العالمي (`Global Rank`) ومؤشرات دورة حياة تثبيت المعلم (`M0` إلى `M-4+`، نسبة التثبيت، نسبة `>3 Teachers`، وعدد المعلمين المثبتين). | تتبع حي لمراحل `M0` (`71%`), `M-1` (`91.3%`), `M-2` (`89.6%`), `M-3` (`89.7%`), `M-4+` (`79%`). |

---

## 5. هندسة الداشبورد التلقائية الجديدة وكيفية عمل التحديث الذاتي (Live Auto-Sync Architecture)

تم إعادة بناء خط أنابيب البيانات بالكامل في `D:\Lens\Dashboard` ليعمل كنظام حي متصل 24/7 بلا أي تدخل يدوي:

```
  [1. Data Sources]
   ├─ CRM PHP (sc_group_follow_order, deal_order_new, new_order_list_new, schedule)
   ├─ SCRM Gateway (13 Student Pools, query_stu_list, sop/query_toto_list)
   ├─ 8 QuickBI OLAP Boards (call, hosting, zhuanjieshao, PF, Deposit, Installment, EC, SA-SSdata)
   └─ Auto-Discovered Latest BI Excels (extract_latest_bi_excels.py)
            │
            ▼
  [2. Sync Engine: crm_live_sync.js]
   ├─ --fast (~6-8s): CRM Sales + Pending + Closed + Schedule + SCRM 13 Pools + Priority Leads
   ├─ --full (~90-110s): Fast + All 8 QuickBI OLAP Boards via Puppeteer + Latest Excel Parse
   └─ Outputs: live_crm_snapshot.json  +  live_crm_data.js (window.__LIVE_CRM_DATA__)
            │
            ▼
  [3. Always-On Backend Daemon: serve.js (Port 8080)]
   ├─ Background Scheduler: Fast Sync كل 5 دقائق | Full 8-BI Sync كل 30 دقيقة
   ├─ GET  /api/live-crm               -> يرجع Snapshot + syncState لحظياً
   └─ POST /api/sync-live-crm?mode=... -> تشغيل مزامنة فورية عند الطلب (مع Single-Flight Mutex)
            │
            ▼
  [4. Live Reactive Frontend: index.html + dashboard.src.js -> dashboard.js + dashboard_ai_command_suite.js]
   ├─ Polling تلقائي كل 60 ثانية على /api/live-crm لتحديث الشاشة أوتوماتيكياً دون Refresh
   ├─ أزرار تحديث يدوي فوري: "⚡ Sync Live CRM (5s)" و "📡 Full 8-BI Refresh"
   ├─ شريط Telemetry حي من 6 مصادر + عدّاد Sprint متناغم تلقائياً مع الشهر واليوم الحاليين
   └─ تبويب جديد كامل: "CRM 360° Live Hub" (63+ رابط مباشر لملفات الطلاب + كافة جداول الـ 8 BI)
```

### أبرز التحسينات المنفذة في الكود:
1. **إلغاء جميع الأرقام الثابتة (100% Dynamic):**
   - تم تعديل `buildDataModel()` وجميع دوال الرسم في `dashboard.src.js` و `dashboard_ai_command_suite.js` لتعمل أوتوماتيكياً مع أي شهر (`28`/`30`/`31` يوم) وأي يوم حالي، مع حساب تلقائي للمنحنى المرجعي اليومي (`OFFICIAL_PACING_CURVE` الديناميكي) ومؤشر الترتيب التنازلي الصارم للفرق حسب `Target Achievement %`.
   - تم الفصل الرياضي الدقيق بين **توزيع طلبات الشهر الحالي (`9 Normal + 3 Upgrade = 12 Total`)** وبين **قمع تحويل M2 Cohort (`39 / 432 = 9.0%`)** لمنع أي تعارض حسابي في بداية الشهر.
2. **معالجة المظهر (Light & Dark Mode Contrast) وإصلاح النصوص:**
   - تنظيف ملف `index.html` بالكامل من أي رموز `U+FFFD` أو نصوص قديمة من شهور سابقة، وإضافة قواعد CSS متكاملة لتبويب `CRM 360° Live Hub` لضمان وضوح عالي وتمرير أفقي سلس للجداول في الوضعين الفاتح والداكن.
3. **المدقق المنطقي المستمر (`dashboard_logical_integrity_auditor.py`):**
   - تمت ترقية المدقق ليفحص 7 فحوصات آلية (صلاحية الـ Snapshot، تطابق مجموع الكاش عبر الـ 5 فرق والـ 19 مندوب، تطابق تقسيم العقود، صحة الترتيب التنازلي للفرق، اكتمال الـ 13 حوض + الـ 8 لوحات BI، سلامة `index.html` وخلوه من أي ترميز مكسور، وتطابق `dashboard.js` المجمع مع `dashboard.src.js`).

---

## 6. نتائج الاختبار والتحقق الشامل (Verification Evidence)

1. **فحص التدقيق المنطقي (`python dashboard_logical_integrity_auditor.py`):**
   - **7 / 7 Checks PASSED (100% CLEAN)** — تطابق تام (`$12,700` = مجموع الفرق الـ 5 = مجموع الـ 19 مندوب، `9 Normal + 3 Upgrade = 12`، الترتيب الصحيح `EGSS01 14.5% → EGSS05 6.2% → EGSS13 5.5% → EGSS30 4.2% → EGSS10 3.6%`).
2. **فحص المتصفح الشامل (`node scratch/verify_e2e_dashboard.js` عبر Puppeteer Chrome):**
   - **`[PAGE ERRORS] []`** (صفر أخطاء JavaScript عبر كل التبويبات: `overview`, `crmlive`, `teams`, `individuals`, `upgrade`, `englishclub`, `mtd`).
   - التحقق من استجابة **`GET /api/live-crm`** (`200 OK`) و **`POST /api/sync-live-crm?mode=fast`** (`200 OK` في ~6.5 ثانية).
   - التأكد بصرياً عبر لقطات الشاشة الحية من عمل جميع بطاقات الـ KPI، جدول الـ SCRM بـ `63` رابط مباشر لملفات `user-profile?uid=...` مع ترجمة تلقائية لـ IDs المناديب (`amrsafwat (4122006)` إلخ)، وجداول الـ 8 لوحات BI.

---

### طريقة التشغيل الدائمة
- السيرفر المحلي يعمل حالياً بالفعل في الخلفية على المنفذ **`8080`**؛ فقط افتح: **`http://localhost:8080/`**
- لأي إعادة تشغيل مستقبلاً:
  ```powershell
  node D:\Lens\Dashboard\serve.js
  ```
- لإعادة البناء بعد أي تعديل مستقبلي على `dashboard.src.js`:
  ```powershell
  node D:\Lens\Dashboard\obfuscator_engine.js
  python D:\Lens\Dashboard\dashboard_logical_integrity_auditor.py
  ```
