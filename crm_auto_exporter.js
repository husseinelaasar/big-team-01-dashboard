/**

 * 51Talk Master Live CRM Automated Exporter (v38.0 - PERMANENT PRODUCTION STANDARD)

 * ======================================================================================

 * Official Automated Ingestion Pipeline for Big Team 01 (Senior Manager: Saber Hussien)

 * Downloads all 5 official raw CRM reference workbooks directly & 100% live from QuickBI:

 *   1. Student-Detail (SS Lens Dashboard_Student-Detail_*.xlsx)

 *   2. Area Hierarchy (SS Lens Dashboard_Area_Big Team_Small Team_SS_*.xlsx, Full 33 Rows Expanded)

 *   3. English Club (中东English Club数据看板_ Details_*.xlsx)

 *   4. Full Master Dashboard (SS Lens Dashboard_*.xlsx, Full Multi-Sheet 1.3 MB)

 *   5. Overseas NEW SOP (海外NEW_SOP_*.xlsx, Extracted 100% Fresh from Master Dashboard)

 * ZERO Reliance on Backups - 100% Live Fresh Data Capture

 * ======================================================================================

 */



const puppeteer = require('D:\\Lens\\node_modules\\puppeteer-core');

const fs        = require('fs');

const path      = require('path');

const { execFileSync, execSync } = require('child_process');



const CHROME_PATH   = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const PROFILE_DIR   = 'D:\\Lens\\automation_chrome_profile';

const DOWNLOADS_DIR = 'C:\\Users\\husse\\Downloads';



function getDefaultTargetDir() {

    const now = new Date();

    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    return path.join('D:\\Lens\\Dashboard\\Data Center', `${now.getDate()}${months[now.getMonth()]}`);

}

const TARGET_INPUTS_DIR = process.argv[2] || getDefaultTargetDir();

const ONLY_CATEGORIES = (process.argv[3] || '').trim();



function shouldExportCategory(catId, catName) {

    if (!ONLY_CATEGORIES) return true;

    const tokens = ONLY_CATEGORIES.split(',').map(s => s.trim().toLowerCase());

    return tokens.includes(String(catId)) || tokens.some(t => catName.toLowerCase().includes(t));

}



// ============================================================================

// 1. TELEMETRY & TRACKING SYSTEM

// ============================================================================

class TelemetryAuditTracker {

    constructor(targetDir) {

        this.targetDir = targetDir;

        this.startTime = Date.now();

        this.reports = {

            1: { name: 'Student-Detail (All Student Records)', category: 'Student-Detail', status: 'PENDING', attempts: 0, file: null, sizeKb: 0, healingApplied: [], logs: [], diagnostics: [] },

            2: { name: 'Area Hierarchy (33-Row Sector/Team Tree)', category: 'Area Hierarchy', status: 'PENDING', attempts: 0, file: null, sizeKb: 0, healingApplied: [], logs: [], diagnostics: [] },

            3: { name: 'Overseas NEW SOP (Pending & Tasks Details)', category: 'Overseas NEW SOP', status: 'PENDING', attempts: 0, file: null, sizeKb: 0, healingApplied: [], logs: [], diagnostics: [] },

            4: { name: 'English Club (Attendance & Target Base)', category: 'English Club', status: 'PENDING', attempts: 0, file: null, sizeKb: 0, healingApplied: [], logs: [], diagnostics: [] },

            5: { name: 'Full Master Dashboard (33 Multi-Sheet CRM)', category: 'Full Master Dashboard', status: 'PENDING', attempts: 0, file: null, sizeKb: 0, healingApplied: [], logs: [], diagnostics: [] }

        };

    }



    log(id, msg) {

        const ts = new Date().toISOString().substring(11, 19);

        const line = `[${ts}] ${msg}`;

        console.log(`   ${line}`);

        if (this.reports[id]) {

            this.reports[id].logs.push(line);

        }

    }



    recordAttempt(id) {

        if (this.reports[id]) {

            this.reports[id].attempts += 1;

        }

    }



    recordHealing(id, actionDesc) {

        const ts = new Date().toISOString().substring(11, 19);

        const entry = `[${ts}] ${actionDesc}`;

        console.log(`   🛠️ [SELF-HEALING FIX] ${actionDesc}`);

        if (this.reports[id]) {

            this.reports[id].healingApplied.push(entry);

        }

    }



    recordDiagnostic(id, diagData) {

        if (this.reports[id]) {

            this.reports[id].diagnostics.push(diagData);

        }

    }



    recordSuccess(id, filePath, sizeBytes) {

        if (this.reports[id]) {

            this.reports[id].status = 'PASS';

            this.reports[id].file = path.basename(filePath);

            this.reports[id].fullPath = filePath;

            this.reports[id].sizeKb = Number((sizeBytes / 1024).toFixed(1));

        }

    }



    recordFailure(id, errorMsg) {

        if (this.reports[id] && this.reports[id].status !== 'PASS') {

            this.reports[id].status = 'FAIL';

            this.reports[id].error = errorMsg;

        }

    }



    printSummaryAndSave() {

        const durationSec = ((Date.now() - this.startTime) / 1000).toFixed(1);

        let passCount = 0;

        Object.values(this.reports).forEach(r => { if (r.status === 'PASS') passCount++; });



        console.log('\n========================================================================================');

        console.log(`📊 51TALK CRM EXPORT AUDIT & TELEMETRY REPORT (Total Time: ${durationSec}s)`);

        console.log(`   Target Destination: ${this.targetDir}`);

        console.log(`   Success Rate: ${passCount} / 5 Verified Fresh Files`);

        console.log('========================================================================================');

        console.log(

            '#'.padEnd(4) +

            'Category'.padEnd(26) +

            'Status'.padEnd(10) +

            'Attempts'.padEnd(11) +

            'Size (KB)'.padEnd(12) +

            'Healing Fixes Applied'

        );

        console.log('-'.repeat(88));



        for (let i = 1; i <= 5; i++) {

            const r = this.reports[i];

            const statusStr = r.status === 'PASS' ? '✔ PASS' : '❌ FAIL';

            const healingStr = r.healingApplied.length > 0 

                ? r.healingApplied.map(h => h.replace(/^\[.*?\]\s*/, '')).join('; ')

                : 'None (Clean Run)';

            console.log(

                `[${i}]`.padEnd(4) +

                r.category.padEnd(26) +

                statusStr.padEnd(10) +

                String(r.attempts).padEnd(11) +

                String(r.sizeKb || 0).padEnd(12) +

                healingStr

            );

        }

        console.log('========================================================================================\n');



        try {

            const outReportPath = path.join(this.targetDir, 'audit_tracking_report.json');

            fs.writeFileSync(outReportPath, JSON.stringify({

                timestamp: new Date().toISOString(),

                durationSeconds: parseFloat(durationSec),

                passCount: passCount,

                totalExpected: 5,

                success: passCount === 5,

                reports: this.reports

            }, null, 2));

            console.log(`   📝 Telemetry audit report persisted to: ${outReportPath}\n`);

        } catch(e) {}

    }

}



// ============================================================================

// 2. CHROME CRASH PREVENTION & PROFILE CLEANER

// ============================================================================

function sanitizeChromeProfile() {
    console.log('   -> Sanitizing Chrome Profile & Eliminating Crash Warnings...');
    try {
        execFileSync('powershell.exe', [
            '-NoProfile',
            '-ExecutionPolicy', 'Bypass',
            '-Command',
            "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'chrome.exe' -and $_.CommandLine -like '*automation_chrome_profile*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
        ], { stdio: 'ignore' });
    } catch(e) {}

    const end = Date.now() + 500;
    while (Date.now() < end) {}

    const lockFiles = ['DevToolsActivePort', 'LOCK', 'SingletonLock', 'SingletonSocket', 'SingletonCookie', 'lockfile'];
    for (const lf of lockFiles) {
        try {
            const p = path.join(PROFILE_DIR, lf);
            if (fs.existsSync(p)) fs.unlinkSync(p);
        } catch(e) {}
    }



    try {

        const prefPath = path.join(PROFILE_DIR, 'Default', 'Preferences');

        if (fs.existsSync(prefPath)) {

            let prefs = JSON.parse(fs.readFileSync(prefPath, 'utf8'));

            if (!prefs.profile) prefs.profile = {};

            prefs.profile.exit_type = 'Normal';

            prefs.profile.exited_cleanly = true;

            if (!prefs.profile.default_content_setting_values) prefs.profile.default_content_setting_values = {};

            prefs.profile.default_content_setting_values.automatic_downloads = 1;

            fs.writeFileSync(prefPath, JSON.stringify(prefs));

        }

    } catch(e) {}

}



// ============================================================================

// 3. ROBUST QUICKBI FRAME LOCATOR (EXACT + DYNAMIC RESILIENT FALLBACK)

// ============================================================================

async function findBiFrame(page, pageIdSubstr = null, maxWaitSeconds = 15) {
    if (!page || page.isClosed()) return null;
    const deadline = Date.now() + maxWaitSeconds * 1000;
    const start = Date.now();
    while (Date.now() < deadline) {
        let frames = [];
        try {
            frames = page.frames();
        } catch(e) {
            await new Promise(r => setTimeout(r, 1000));
            continue;
        }

        let fallbackFrame = null;
        for (const frame of frames) {
            try {
                if (typeof frame.isDetached === 'function' && frame.isDetached()) continue;
                const url = frame.url();
                const isBi = url.includes('bi.aliyuncs.com') || url.includes('bi.aliyun') || url.includes('quickbi') || url.includes('dashboard') || url.includes('token3rd');
                if (!isBi) continue;
                if (typeof frame.isDetached === 'function' && frame.isDetached()) continue;

                if (pageIdSubstr && url.includes(pageIdSubstr)) {
                    return frame;
                }

                if (!fallbackFrame) {
                    fallbackFrame = frame;
                }
            } catch(e) {}
        }
        if (fallbackFrame && !pageIdSubstr && (Date.now() - start >= 4000)) {
            return fallbackFrame;
        }
        await new Promise(r => setTimeout(r, 1000));
    }
    return null;
}

async function safeNavigate(page, browser, targetUrl, timeout = 45000) {
    try {
        if (!page || page.isClosed()) {
            page = await browser.newPage();
            await page.setViewport({ width: 1920, height: 1080 });
            await setupDownload(browser, page, TARGET_INPUTS_DIR);
            await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout });
            return page;
        }

        const cur = page.url();
        const curHash = (cur.split('#')[1] || '').replace(/^\/+/, '');
        const targetHash = (targetUrl.split('#')[1] || '').replace(/^\/+/, '');

        if (curHash && targetHash && curHash !== targetHash) {
            await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout });
            await new Promise(r => setTimeout(r, 2000));
            await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
            await new Promise(r => setTimeout(r, 5000));
            return page;
        }

        if (!cur.includes(targetHash)) {
            await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout });
            return page;
        }

        return page;
    } catch(err) {
        const isFrameOrConn = err.message.includes('detached Frame') || 
                              err.message.includes('Target closed') || 
                              err.message.includes('Session closed') || 
                              err.message.includes('Connection closed') ||
                              err.message.includes('Execution context was destroyed');
        if (isFrameOrConn) {
            console.log(`  🛡️ [SELF-HEALING] Frame or connection reset during navigation. Safely recovering page...`);
            let newPage = null;
            try {
                const pages = await browser.pages().catch(() => null);
                if (pages) {
                    newPage = await browser.newPage();
                    await newPage.setViewport({ width: 1920, height: 1080 });
                    await setupDownload(browser, newPage, TARGET_INPUTS_DIR);
                }
            } catch(e) {}
            try { await page.close().catch(() => {}); } catch(e) {}
            if (newPage) {
                await newPage.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout }).catch(() => {});
                return newPage;
            }
        }
        throw err;
    }
}



async function navigateAndEnsureBiFrame(page, browser, menuName, targetUrl, pageIdSubstr, reportId, tracker) {
    tracker.log(reportId, `Navigating to ${menuName} (${targetUrl})...`);
    page = await safeNavigate(page, browser, targetUrl, 45000);
    await new Promise(r => setTimeout(r, 2000));

    // Enforce zh-CN so menu item titles are never empty in Chinese backend
    await page.evaluate(() => {
        try {
            if (localStorage.getItem('actualLangCode') !== 'zh-CN') {
                localStorage.setItem('language', JSON.stringify({ currlang: 'zh-CN', langList: [] }));
                localStorage.setItem('actualLangCode', 'zh-CN');
                localStorage.setItem('ulicb-langcode', 'zh-CN');
                localStorage.setItem('currLang', 'zh-CN');
                localStorage.setItem('responsive-locale', JSON.stringify({ locale: 'zh-CN' }));
            }
        } catch(e) {}
    }).catch(() => {});

    let currentUrl = page.url();
    if (currentUrl.includes('/login') || currentUrl.includes('ams.51talkjr.com')) {
        tracker.log(reportId, `⚠️ Login screen detected. Submitting stored credentials...`);
        await page.evaluate(() => {
            const btn = document.querySelector('button[type="submit"], .ant-btn-primary, button');
            if (btn) btn.click();
        }).catch(() => {});
        await new Promise(r => setTimeout(r, 4000));
    }

    // Check if QuickBI iframe is already loaded (give up to 25s for natural token mounting)
    let biFrame = await findBiFrame(page, pageIdSubstr, 25);
    if (biFrame) return { biFrame, page };

    // Click leaf menu item directly (Never collapse an already-open Data Center accordion)
    await page.evaluate((name) => {
        window.dispatchEvent(new Event('resize'));
        const isLens = name.includes('Lens') || name.includes('SA-SS') || name.includes('看板');
        const isEC = name.includes('English') || name.includes('Club');

        function findLeaf() {
            const allEls = Array.from(document.querySelectorAll('*'));
            return allEls.find(el => {
                const t = (el.innerText || '').trim();
                if (isLens && (t === 'ME Lens Dashboard' || t.includes('ME Lens') || t === '中东 Lens 看板' || t.includes('Lens 看板') || t.includes('SA-SS'))) return el.children.length === 0;
                if (isEC && (t === 'English Club' || t.includes('English Club') || t === 'English Club数据看板')) return el.children.length === 0;
                return false;
            });
        }

        let target = findLeaf();
        if (!target) {
            // Only click Data Center / Business Data accordion if leaf is NOT already visible!
            const dcKeywords = ['business data', 'business', '数据中心', 'data center', 'مركز البيانات', 'datacenter'];
            const allEls = Array.from(document.querySelectorAll('*'));
            const dc = allEls.find(e => dcKeywords.some(k => (e.innerText || '').trim().toLowerCase().includes(k)) && e.children.length === 0);
            if (dc) {
                dc.click();
                dc.parentElement?.click();
            }
            target = findLeaf();
        }

        if (target) {
            target.scrollIntoView({ behavior: 'instant', block: 'center' });
            target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
            target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
            target.click();
            target.parentElement?.click();
            target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
        }
    }, menuName).catch(() => {});
    await new Promise(r => setTimeout(r, 4000));

    biFrame = await findBiFrame(page, pageIdSubstr, 15);
    if (biFrame) return { biFrame, page };

    // Fallback: reload page and click leaf directly
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 3000));
    await page.evaluate((name) => {
        const isLens = name.includes('Lens') || name.includes('SA-SS') || name.includes('看板');
        const isEC = name.includes('English') || name.includes('Club');
        const allEls = Array.from(document.querySelectorAll('*'));
        const target = allEls.find(el => {
            const t = (el.innerText || '').trim();
            if (isLens && (t === '中东 Lens 看板' || t.includes('Lens 看板') || t.includes('SA-SS') || t === 'ME Lens Dashboard' || t.includes('ME Lens'))) return el.children.length === 0;
            if (isEC && (t === 'English Club数据看板' || t.includes('English Club'))) return el.children.length === 0;
            return false;
        });
        if (target) {
            target.click();
            target.parentElement?.click();
        }
    }, menuName).catch(() => {});
    await new Promise(r => setTimeout(r, 4000));

    biFrame = await findBiFrame(page, pageIdSubstr, 15);
    if (biFrame) return { biFrame, page };

    throw new Error(`QuickBI frame for ${menuName} (${pageIdSubstr}) failed to mount.`);
}



// ============================================================================

// 4. PRECISE COORDINATE CLICK & MODAL CONFIRMATION

// ============================================================================

async function clickInFrameViaCoordinates(page, frame, elementInfo) {

    try {

        let clickX, clickY;

        if (!frame || frame === page) {

            clickX = Math.round(elementInfo.x + (elementInfo.width || elementInfo.w || 10) / 2);

            clickY = Math.round(elementInfo.y + (elementInfo.height || elementInfo.h || 10) / 2);

        } else {

            const iframeHandle = await frame.frameElement();

            const iframeBox = await iframeHandle.boundingBox();

            if (!iframeBox) return null;

            clickX = Math.round(iframeBox.x + elementInfo.x + (elementInfo.width || elementInfo.w || 10) / 2);

            clickY = Math.round(iframeBox.y + elementInfo.y + (elementInfo.height || elementInfo.h || 10) / 2);

        }

        if (clickX > 0 && clickY > 0 && clickX < 1920 && clickY < 1080) {

            await page.mouse.move(clickX, clickY);

            await new Promise(r => setTimeout(r, 150));

            await page.mouse.click(clickX, clickY);

            return { clickX, clickY };

        }

    } catch(e) {}

    return null;

}



async function clickModalConfirm(frame, page, maxAttempts = 20) {
    // STRATEGY: QuickBI (Ant Design) modals mount via createPortal at <body> of
    // EVERY frame context. We must search ALL contexts (page + every frame) and
    // use MULTIPLE click strategies in priority order until the modal disappears.
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        await new Promise(r => setTimeout(r, 800));

        // Build context list: caller frame FIRST, then page, then all other frames
        const allContexts = [frame, page];
        if (page && typeof page.frames === 'function') {
            try {
                for (const f of page.frames()) {
                    if (f && !allContexts.includes(f)) allContexts.push(f);
                }
            } catch(e) {}
        }

        for (const ctx of allContexts.filter(Boolean)) {
            try {
                // Phase 1: Find visible modal button and get its absolute page coordinates
                const btnResult = await ctx.evaluate(() => {
                    const modalSels = '.ant-modal, [role="dialog"], .ant-modal-content, .next-dialog, .next-overlay-wrapper, .qbi-modal-content, .bi-modal-content';
                    const modals = Array.from(document.querySelectorAll(modalSels)).reverse();
                    for (const m of modals) {
                        const wrap = m.closest('.ant-modal-wrap, .next-overlay-wrapper, [class*="modal-wrap"]');
                        if (wrap && (wrap.classList.contains('ant-modal-wrap-hidden') || wrap.style.display === 'none')) continue;
                        const style = window.getComputedStyle(m);
                        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
                        if (m.offsetWidth === 0 || m.offsetHeight === 0) continue;

                        const buttons = Array.from(m.querySelectorAll('button, .ant-btn, .next-btn')).filter(b => b.offsetWidth > 0 && !b.hasAttribute('disabled'));

                        // 1. Exact or keyword matching for confirm/export buttons
                        const confirmWords = ['ok', '确定', '确认', 'confirm', 'export', '导出', 'download', '下载', 'yes'];
                        let btn = buttons.find(b => {
                            const cleanTxt = (b.innerText || '').replace(/\s+/g, '').toLowerCase();
                            return confirmWords.some(w => cleanTxt === w || cleanTxt.includes(w));
                        });

                        // 2. Primary button fallback
                        if (!btn) {
                            btn = m.querySelector('.ant-modal-footer .ant-btn-primary:not([disabled]), .ant-modal-footer button.ant-btn-primary') ||
                                  m.querySelector('.next-dialog-footer .next-btn-primary:not([disabled])') ||
                                  buttons.find(b => b.classList.contains('ant-btn-primary'));
                        }

                        if (btn) {
                            btn.scrollIntoView({ behavior: 'instant', block: 'center' });
                            btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
                            btn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
                            try { btn.click(); } catch(e) {}
                            btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
                            try { btn.focus(); } catch(e) {}
                            const r = btn.getBoundingClientRect();
                            return { x: r.x, y: r.y, width: r.width, height: r.height, inFrame: (window !== window.top) };
                        }
                    }
                    return null;
                });

                if (btnResult) {
                    let clickX = btnResult.x + btnResult.width / 2;
                    let clickY = btnResult.y + btnResult.height / 2;

                    // Translate iframe-local coords to page-global coords
                    if (ctx !== page && typeof ctx.frameElement === 'function') {
                        try {
                            const fh = await ctx.frameElement().catch(() => null);
                            if (fh) {
                                const fb = await fh.boundingBox().catch(() => null);
                                if (fb) {
                                    clickX += fb.x;
                                    clickY += fb.y;
                                }
                            }
                        } catch(e) {}
                    }

                    // CDP mouse click (native browser-level, most reliable)
                    if (clickX > 0 && clickY > 0 && clickX < 1920 && clickY < 1080) {
                        await page.mouse.move(Math.round(clickX), Math.round(clickY));
                        await new Promise(r => setTimeout(r, 100));
                        await page.mouse.click(Math.round(clickX), Math.round(clickY));
                    }

                    // Also fire keyboard Enter on the focused button via CDP (belt-and-suspenders)
                    try {
                        await page.keyboard.press('Enter');
                    } catch(e) {}

                    await new Promise(r => setTimeout(r, 1500));

                    // VERIFY: Check if the modal actually closed
                    let modalGone = false;
                    try {
                        modalGone = await ctx.evaluate(() => {
                            const modalSels = '.ant-modal, [role="dialog"], .ant-modal-content, .next-dialog, .next-overlay-wrapper, .qbi-modal-content, .bi-modal-content';
                            const modals = Array.from(document.querySelectorAll(modalSels));
                            const visible = modals.filter(m => {
                                const s = window.getComputedStyle(m);
                                return s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0' && m.offsetWidth > 0;
                            });
                            return visible.length === 0;
                        }).catch(() => false);
                    } catch(e) {}

                    if (modalGone) return true;

                    // Modal still open: try one more aggressive CDP click + Enter
                    if (clickX > 0 && clickY > 0 && clickX < 1920 && clickY < 1080) {
                        await page.mouse.click(Math.round(clickX), Math.round(clickY));
                        await new Promise(r => setTimeout(r, 300));
                        try { await page.keyboard.press('Enter'); } catch(e) {}
                        await new Promise(r => setTimeout(r, 1000));
                    }
                    return true;
                }
            } catch(e) {}
        }
    }
    return false;
}

async function clickExportMenuItem(frame, page) {
    for (const ctx of [frame, page].filter(Boolean)) {
        try {
            const clickedInfo = await ctx.evaluate(() => {
                const selectors = [
                    '.ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item:not(.ant-dropdown-menu-item-disabled)',
                    '.ant-dropdown:not(.ant-dropdown-hidden) li:not(.ant-dropdown-menu-item-disabled)',
                    '.ant-dropdown:not(.ant-dropdown-hidden) [role="menuitem"]',
                    '.bi-menu-item',
                    '.next-menu-item',
                    '.qbi-dropdown-menu-item'
                ];
                // Multilingual keywords: English, Chinese, Arabic
                const exportKeywords = ['export', '导出', 'تصدير', 'download', '下载', 'تحميل', 'تنزيل'];

                for (const sel of selectors) {
                    const items = Array.from(document.querySelectorAll(sel));
                    let target = items.find(i => {
                        const txt = (i.innerText || '').trim().toLowerCase();
                        return exportKeywords.some(k => txt.includes(k));
                    });

                    // Structural / Icon fallback: if text didn't match, check for download / export icons
                    if (!target) {
                        target = items.find(i => i.querySelector('i.anticon-download, i.anticon-export, [data-icon="download"], [data-icon="export"], use[*|href*="download"], use[*|href*="daochu"]') !== null);
                    }

                    if (target) {
                        target.scrollIntoView({ behavior: 'instant', block: 'center' });
                        target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
                        target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
                        try { target.click(); } catch(e) {}
                        target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
                        const r = target.getBoundingClientRect();
                        return { x: r.x, y: r.y, width: r.width, height: r.height };
                    }
                }
                return null;
            });

            if (clickedInfo) {
                let clickX = clickedInfo.x + clickedInfo.width / 2;
                let clickY = clickedInfo.y + clickedInfo.height / 2;
                if (ctx !== page && typeof ctx.frameElement === 'function') {
                    const fh = await ctx.frameElement().catch(() => null);
                    if (fh) {
                        const fb = await fh.boundingBox().catch(() => null);
                        if (fb) {
                            clickX += fb.x;
                            clickY += fb.y;
                        }
                    }
                }
                if (clickX > 0 && clickY > 0 && clickX < 1920 && clickY < 1080) {
                    await page.mouse.move(Math.round(clickX), Math.round(clickY));
                    await new Promise(r => setTimeout(r, 100));
                    await page.mouse.click(Math.round(clickX), Math.round(clickY));
                }
                return true;
            }
        } catch(e) {}
    }
    return false;
}



// ============================================================================

// 5. MULTI-CHANNEL DOWNLOAD MONITOR (STAGING + USER DOWNLOADS)

// ============================================================================

async function setupDownload(browser, page, dir) {
    try {
        const cdp = await page.target().createCDPSession();
        await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
    } catch(e) {}
    try {
        const cdpBrowser = await browser.target().createCDPSession();
        await cdpBrowser.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
    } catch(e) {}
}



async function waitForNewDownload(existingFiles, timeoutSeconds = 90, minSize = 2000, fileNameFilter = null) {

    const start = Date.now();

    while ((Date.now() - start) < timeoutSeconds * 1000) {

        await new Promise(r => setTimeout(r, 1000));

        

        // 1. Check TARGET_INPUTS_DIR

        let current = [];

        try {

            current = fs.readdirSync(TARGET_INPUTS_DIR).filter(f =>

                f.endsWith('.xlsx') && !f.endsWith('.crdownload') && !f.startsWith('~$'));

        } catch(e) { continue; }



        let newFiles = current.filter(f => {

            if (fileNameFilter && !fileNameFilter.some(kw => f.includes(kw))) return false;

            const fullP = path.join(TARGET_INPUTS_DIR, f);

            try {

                const st = fs.statSync(fullP);

                if (st.mtimeMs >= start - 3000 && st.size >= minSize) return true;

            } catch(e) {}

            if (existingFiles.includes(f)) return false;

            return true;

        });



        // 2. Also check C:\Users\husse\Downloads

        if (newFiles.length === 0 && fs.existsSync(DOWNLOADS_DIR)) {

            try {

                const dlFiles = fs.readdirSync(DOWNLOADS_DIR).filter(f =>

                    f.endsWith('.xlsx') && !f.endsWith('.crdownload') && !f.startsWith('~$'));

                for (const df of dlFiles) {

                    if (fileNameFilter && !fileNameFilter.some(kw => df.includes(kw))) continue;

                    const fullP = path.join(DOWNLOADS_DIR, df);

                    const st = fs.statSync(fullP);

                    if (st.mtimeMs >= start - 15000 && st.size >= minSize) {

                        const targetP = path.join(TARGET_INPUTS_DIR, df);

                        try {

                            fs.copyFileSync(fullP, targetP);

                            newFiles.push(df);

                        } catch(e) {}

                    }

                }

            } catch(e) {}

        }



        if (newFiles.length > 0) {

            newFiles.sort((a,b) => fs.statSync(path.join(TARGET_INPUTS_DIR,b)).mtimeMs - fs.statSync(path.join(TARGET_INPUTS_DIR,a)).mtimeMs);

            const p = path.join(TARGET_INPUTS_DIR, newFiles[0]);

            try {

                if (fs.statSync(p).size >= minSize) {

                    await new Promise(r => setTimeout(r, 1500));

                    return p;

                }

            } catch(e) {}

        }

    }

    return null;

}



// ============================================================================

// 6. MASTER EXPORTER

// ============================================================================

async function runExporter() {

    console.log('========================================================================');

    console.log('   51TALK LIVE CRM EXPORTER (v38.0 - PERMANENT PRODUCTION STANDARD)');

    console.log(`   Target Directory: ${TARGET_INPUTS_DIR}`);

    console.log('========================================================================');



    if (!fs.existsSync(TARGET_INPUTS_DIR)) {

        fs.mkdirSync(TARGET_INPUTS_DIR, { recursive: true });

    }



    const tracker = new TelemetryAuditTracker(TARGET_INPUTS_DIR);

    sanitizeChromeProfile();

    await new Promise(r => setTimeout(r, 1500));



    let browser = await puppeteer.launch({
        executablePath: CHROME_PATH,
        userDataDir: PROFILE_DIR,
        headless: false,
        args: [
            '--start-maximized',
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-notifications',
            '--disable-session-crashed-bubble',
            '--hide-crash-restore-bubble',
            '--no-default-browser-check',
            '--no-first-run',
            '--disable-features=SessionCrashedBubble,InfiniteSessionRestore',
            '--lang=zh-CN',
            '--window-size=1920,1080'
        ]
    });

    let page = (await browser.pages())[0] || await browser.newPage();
    await page.setViewport({ width: 1920, height: 1080 });
    await setupDownload(browser, page, TARGET_INPUTS_DIR);

    async function ensureBrowserReady() {
        let alive = false;
        try {
            if (browser) {
                const p = await browser.pages().catch(() => null);
                if (p && Array.isArray(p)) alive = true;
            }
        } catch(e) { alive = false; }

        if (!alive) {
            console.log('  🛡️ [SELF-HEALING] Browser not connected. Launching clean Chrome instance...');
            sanitizeChromeProfile();
            browser = await puppeteer.launch({
                executablePath: CHROME_PATH,
                userDataDir: PROFILE_DIR,
                headless: false,
                args: [
                    '--start-maximized',
                    '--no-sandbox',
                    '--disable-setuid-sandbox',
                    '--disable-notifications',
                    '--disable-session-crashed-bubble',
                    '--hide-crash-restore-bubble',
                    '--no-default-browser-check',
                    '--no-first-run',
                    '--disable-features=SessionCrashedBubble,InfiniteSessionRestore',
                    '--lang=zh-CN',
                    '--window-size=1920,1080'
                ]
            });
            const pages = await browser.pages();
            page = pages.length > 0 ? pages[0] : await browser.newPage();
            await page.setViewport({ width: 1920, height: 1080 });
            await setupDownload(browser, page, TARGET_INPUTS_DIR);
        } else if (!page || page.isClosed()) {
            const pages = await browser.pages().catch(() => []);
            page = pages.length > 0 ? pages[0] : await browser.newPage();
            await page.setViewport({ width: 1920, height: 1080 });
            await setupDownload(browser, page, TARGET_INPUTS_DIR);
        }
    }



    try {

        // =====================================================================

        // [2/5] Area/Big Team/Small Team/SS Hierarchy Breakdown (33 ROWS EXPANDED)

        // =====================================================================

        const r2Id = 2;

        if (!shouldExportCategory(2, 'Area Hierarchy')) {

            console.log('\n------------------------------------------------------------------------');

            console.log('>>> [2/5] SKIPPED: Area Hierarchy (Already verified / not in delta list)');

            console.log('------------------------------------------------------------------------');

            tracker.log(r2Id, 'SKIPPED: Not requested in delta run');

            tracker.reports[r2Id].status = 'SKIPPED';

        } else {

            console.log('\n------------------------------------------------------------------------');

            console.log('>>> [1/5] EXPORTING: Area/Big Team/Small Team/SS (Full 33-Row Hierarchy)...');

            console.log('------------------------------------------------------------------------');



        for (let attempt = 1; attempt <= 3; attempt++) {
            tracker.recordAttempt(r2Id);
            await ensureBrowserReady();

            try {
                let existingFiles = fs.readdirSync(TARGET_INPUTS_DIR);
                let nav2 = await navigateAndEnsureBiFrame(page, browser, 'ME Lens Dashboard', 'https://lp.51talkjr.com/#/data-center/business/SA-SSdata', '9255940d', r2Id, tracker);
                let biFrame = nav2.biFrame;
                page = nav2.page;
                await setupDownload(browser, page, TARGET_INPUTS_DIR);

                tracker.log(r2Id, 'Ensuring CASH & ACHIEVEMENT Tab is selected via CDP click...');
                await new Promise(r => setTimeout(r, 4000));
                const freshAreaFrame = await findBiFrame(page, '9255940d', 15);
                if (freshAreaFrame) biFrame = freshAreaFrame;
                const tabCoord2 = await biFrame.evaluate(() => {
                    const tabTexts = Array.from(document.querySelectorAll('.bi-tab-item-text, [class*="tab-item"]'));
                    const target = tabTexts.find(t => (t.innerText || '').includes('CASH & ACHIEVEMENT') || (t.innerText || '').includes('业绩大盘'));
                    if (!target) return null;
                    const clickable = target.closest('.bi-tab-item, [class*="tab-item"]') || target;
                    try { clickable.click(); } catch(e) {}
                    const r = clickable.getBoundingClientRect();
                    return { x: r.x, y: r.y, w: r.width, h: r.height };
                });
                if (tabCoord2) {
                    const fh = await biFrame.frameElement();
                    const fb = await fh.boundingBox();
                    const cx = Math.round(fb.x + tabCoord2.x + tabCoord2.w / 2);
                    const cy = Math.round(fb.y + tabCoord2.y + tabCoord2.h / 2);
                    await page.mouse.click(cx, cy);
                    await new Promise(r => setTimeout(r, 4000));
                }

                tracker.log(r2Id, 'Scrolling down 1500px to Area Hierarchy table...');
                await biFrame.evaluate(() => {
                    window.scrollTo(0, 1500);
                    for (const el of Array.from(document.querySelectorAll('*'))) {
                        if (el.scrollHeight > el.clientHeight + 50) el.scrollTop = 1500;
                    }
                });
                await new Promise(r => setTimeout(r, 3000));

                tracker.log(r2Id, 'Expanding all levels on Area cross table...');
                const expAll = await biFrame.evaluate(async () => {
                    const op = document.querySelector('.cross-table-expand-operator, [class*="expand-operator"], .crossTable-expand-icon, th .anticon, [class*="expand-icon"]');
                    if (!op) return 'no-expand-op';
                    op.scrollIntoView({ behavior: 'instant', block: 'center' });
                    op.click();
                    await new Promise(r => setTimeout(r, 800));
                    const items = Array.from(document.querySelectorAll('.ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item, .bi-menu-item, li, [role="menuitem"]'));
                    const exp = items.find(i => (i.innerText || '').trim().toLowerCase().includes('expand all') || (i.innerText || '').includes('全部展开'));
                    if (exp) { exp.click(); return 'clicked-expand-all'; }
                    if (items.length > 0) { items[items.length - 1].click(); return 'clicked-last'; }
                    return 'no-items';
                });
                tracker.log(r2Id, `Expand result: ${expAll}`);
                await new Promise(r => setTimeout(r, 8000));

                let areaDotsInfo = await biFrame.evaluate(() => {
                    const allEls = Array.from(document.querySelectorAll('*'));
                    const titleEl = allEls.find(el => {
                        const t = (el.innerText || '').trim();
                        return (t === 'Area/Big Team/Small Team/SS' || t.startsWith('Area/Big Team')) && el.children.length === 0;
                    });
                    if (!titleEl) return null;
                    const card = titleEl.closest('.component-card-wrapper, .bi-layout-tile, .react-grid-item, [class*="card-wrapper"], [class*="tile"]');
                    if (!card) return null;
                    const more = card.querySelector('.card-menu-wrapper i.common-more-outlined, i.common-more-outlined, .card-menu-wrapper [class*="common-more"], .card-menu-wrapper');
                    if (!more) return null;
                    more.classList.remove('card-menu-hide');
                    const icon = more.tagName === 'I' ? more : (more.querySelector('i.common-more-outlined') || more);
                    icon.classList.remove('card-menu-hide');
                    icon.style.opacity = '1';
                    icon.style.visibility = 'visible';
                    icon.style.display = 'inline-block';
                    icon.scrollIntoView({ behavior: 'instant', block: 'center' });
                    const r = icon.getBoundingClientRect();
                    return { x: r.x, y: r.y, width: r.width, height: r.height };
                });

                if (!areaDotsInfo) {
                    tracker.log(r2Id, 'Area table not detected on view. Reloading page to force QuickBI default Tab 1...');
                    await page.reload({ waitUntil: 'networkidle2', timeout: 35000 }).catch(() => {});
                    await new Promise(r => setTimeout(r, 8000));
                    const fR = await findBiFrame(page, '9255940d', 20);
                    if (fR) biFrame = fR;
                    await biFrame.evaluate(() => {
                        window.scrollTo(0, 1500);
                        for (const el of Array.from(document.querySelectorAll('*'))) {
                            if (el.scrollHeight > el.clientHeight + 50) el.scrollTop = 1500;
                        }
                    });
                    await new Promise(r => setTimeout(r, 4000));
                    areaDotsInfo = await biFrame.evaluate(() => {
                        const allEls = Array.from(document.querySelectorAll('*'));
                        const titleEl = allEls.find(el => {
                            const t = (el.innerText || '').trim();
                            return (t === 'Area/Big Team/Small Team/SS' || t.startsWith('Area/Big Team')) && el.children.length === 0;
                        });
                        if (!titleEl) return null;
                        const card = titleEl.closest('.component-card-wrapper, .bi-layout-tile, .react-grid-item, [class*="card-wrapper"], [class*="tile"]');
                        if (!card) return null;
                        const more = card.querySelector('.card-menu-wrapper i.common-more-outlined, i.common-more-outlined, .card-menu-wrapper [class*="common-more"], .card-menu-wrapper');
                        if (!more) return null;
                        more.classList.remove('card-menu-hide');
                        const icon = more.tagName === 'I' ? more : (more.querySelector('i.common-more-outlined') || more);
                        icon.classList.remove('card-menu-hide');
                        icon.style.opacity = '1';
                        icon.style.visibility = 'visible';
                        icon.style.display = 'inline-block';
                        icon.scrollIntoView({ behavior: 'instant', block: 'center' });
                        const r = icon.getBoundingClientRect();
                        return { x: r.x, y: r.y, width: r.width, height: r.height };
                    });
                }

                if (areaDotsInfo) {
                    tracker.log(r2Id, `Clicking Area 3-dots (source: ${areaDotsInfo.source || 'unknown'})...`);
                    await clickInFrameViaCoordinates(page, biFrame, areaDotsInfo);
                    await new Promise(r => setTimeout(r, 1500));

                    tracker.log(r2Id, 'Selecting Export from menu...');
                    const exportClicked = await biFrame.evaluate(() => {
                        const items = Array.from(document.querySelectorAll('.ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item, .bi-menu-item, [role="menuitem"], li'));
                        const target = items.find(i => {
                            const txt = (i.innerText || '').trim();
                            return txt === 'Export' || txt === '导出' || txt.includes('Export');
                        });
                        if (target) { target.click(); return true; }
                        return false;
                    });

                    if (exportClicked) {
                        tracker.log(r2Id, 'Confirming export dialog...');
                        await new Promise(r => setTimeout(r, 1500));
                        const conf = await clickModalConfirm(biFrame, page);
                        tracker.log(r2Id, `Modal confirmed: ${conf}`);

                        tracker.log(r2Id, 'Waiting for Area Hierarchy Excel download...');
                        const file2 = await waitForNewDownload(existingFiles, 90, 4000, ['Area', 'SS Lens Dashboard_Area', 'Hierarchy', 'Team', 'Small']);
                        if (file2) {
                            try {
                                const checkOutput = execSync(`python -c "import openpyxl; wb=openpyxl.load_workbook(r'${file2}', read_only=True); ws=wb.active; r1=[str(c) for c in next(ws.iter_rows(values_only=True))]; print('SALES' if any('REVENUE' in c.upper() or 'CASH' in c.upper() for c in r1) else 'TEACHERS')"`, { encoding: 'utf-8' }).trim();
                                if (checkOutput === 'TEACHERS') {
                                    tracker.log(r2Id, '⚠️ [INTEGRITY VIOLATION] Downloaded Area Hierarchy is Fixed Teachers table, not Sales Ledger! Discarding & retrying...');
                                    try { fs.unlinkSync(file2); } catch(e) {}
                                    throw new Error('Downloaded Area file is Fixed Teachers table instead of Sales Ledger');
                                }
                            } catch(chkErr) {
                                if (chkErr.message && chkErr.message.includes('Fixed Teachers')) throw chkErr;
                            }
                            const sz = fs.statSync(file2).size;
                            tracker.recordSuccess(r2Id, file2, sz);
                            tracker.log(r2Id, `Captured: ${path.basename(file2)} (${(sz/1024).toFixed(1)} KB) [VALIDATED: Sales Ledger]`);
                            break;
                        }
                    }
                }



                if (attempt === 1) {

                    tracker.recordHealing(r2Id, 'Attempt 1 missing Area file: re-executing export');

                }

            } catch(err) {

                tracker.log(r2Id, `Error on attempt ${attempt}: ${err.message}`);

                tracker.recordDiagnostic(r2Id, { attempt, error: err.message });

            }

        }

        }



        // =====================================================================

        // [1/5] Student-Detail Table (Full Student Records)

        // =====================================================================

        const r1Id = 1;

        if (!shouldExportCategory(1, 'Student-Detail')) {

            console.log('\n------------------------------------------------------------------------');

            console.log('>>> [1/5] SKIPPED: Student-Detail Table (Already verified / not in delta list)');

            console.log('------------------------------------------------------------------------');

            tracker.log(r1Id, 'SKIPPED: Not requested in delta run');

            tracker.reports[r1Id].status = 'SKIPPED';

        } else {

            console.log('\n------------------------------------------------------------------------');

            console.log('>>> [2/5] EXPORTING: Student-Detail Table (Full Student Records)...');

            console.log('------------------------------------------------------------------------');



        for (let attempt = 1; attempt <= 3; attempt++) {
            tracker.recordAttempt(r1Id);
            await ensureBrowserReady();

            try {
                let existingFiles = fs.readdirSync(TARGET_INPUTS_DIR);
                let nav1 = await navigateAndEnsureBiFrame(page, browser, 'ME Lens Dashboard', 'https://lp.51talkjr.com/#/data-center/business/SA-SSdata', '9255940d', r1Id, tracker);
                let biFrame = nav1.biFrame;
                page = nav1.page;
                await setupDownload(browser, page, TARGET_INPUTS_DIR);

                tracker.log(r1Id, 'Waiting 12s for QuickBI tabs and canvas layout to stabilize...');
                await new Promise(r => setTimeout(r, 12000));

                const freshBiFrame = await findBiFrame(page, '9255940d', 20);
                if (freshBiFrame) biFrame = freshBiFrame;

                tracker.log(r1Id, 'Switching to Effective Coverage tab via native CDP click...');
                const tabCoord = await biFrame.evaluate(() => {
                    const tabTexts = Array.from(document.querySelectorAll('.bi-tab-item-text, [class*="tab-item"]'));
                    const target = tabTexts.find(el => (el.innerText || '').includes('Effective Coverage') || (el.innerText || '').includes('有效覆盖'));
                    if (!target) return null;
                    const clickable = target.closest('.bi-tab-item, [class*="tab-item"]') || target;
                    const r = clickable.getBoundingClientRect();
                    return { x: r.x, y: r.y, w: r.width, h: r.height };
                });
                if (tabCoord) {
                    const fh = await biFrame.frameElement();
                    const fb = await fh.boundingBox();
                    const cx = Math.round(fb.x + tabCoord.x + tabCoord.w / 2);
                    const cy = Math.round(fb.y + tabCoord.y + tabCoord.h / 2);
                    await page.mouse.click(cx, cy);
                    await new Promise(r => setTimeout(r, 6000));
                }
                const fSD1 = await findBiFrame(page, '9255940d', 15);
                if (fSD1) biFrame = fSD1;

                tracker.log(r1Id, 'Scrolling down 3000px to Student-Detail table...');
                await biFrame.evaluate(() => {
                    window.scrollTo(0, 3000);
                    for (const el of Array.from(document.querySelectorAll('*'))) {
                        if (el.scrollHeight > el.clientHeight + 50) el.scrollTop = 3000;
                    }
                });
                await new Promise(r => setTimeout(r, 6000));
                const fSD2 = await findBiFrame(page, '9255940d', 15);
                if (fSD2) biFrame = fSD2;

                // Ensure no single-team filter restricts student records
                const filterCleared = await biFrame.evaluate(() => {
                    let clearedCount = 0;
                    const clearIcons = Array.from(document.querySelectorAll('.ant-select-clear, .common-close, .bi-filter-clear, [class*="clear-icon"]'));
                    for (const c of clearIcons) {
                        if (c && c.offsetParent !== null) {
                            try { c.click(); clearedCount++; } catch(e) {}
                        }
                    }
                    return clearedCount;
                });
                if (filterCleared > 0) {
                    tracker.log(r1Id, `Cleared ${filterCleared} filter(s) to guarantee all 5 teams. Waiting 6s...`);
                    await new Promise(r => setTimeout(r, 6000));
                    const fSD3 = await findBiFrame(page, '9255940d', 15);
                    if (fSD3) biFrame = fSD3;
                }

                tracker.log(r1Id, 'Waiting up to 35s for Student-Detail card and 3-dots icon to mount...');
                let dotsInfo = null;
                for (let waitSec = 0; waitSec < 35; waitSec++) {
                    dotsInfo = await biFrame.evaluate(() => {
                        const all = Array.from(document.querySelectorAll('*'));
                        const titleEl = all.find(e => {
                            const txt = (e.innerText || '').trim();
                            return (txt === 'Student-Detail' || txt.includes('Student-Detail')) && e.children.length === 0;
                        }) || all.find(e => (e.innerText || '').trim() === 'Student-Detail');
                        if (!titleEl) return null;

                        const card = titleEl.closest('.component-card-wrapper') || titleEl.closest('[class*="component-card"]') || titleEl.closest('.bi-layout-tile');
                        if (!card) return null;

                        card.scrollIntoView({ behavior: 'instant', block: 'center' });

                        // Unhide menu wrappers
                        const menuWrappers = card.querySelectorAll('.card-menu-wrapper, [class*="card-menu"]');
                        menuWrappers.forEach(m => {
                            m.classList.remove('card-menu-hide');
                            m.style.opacity = '1';
                            m.style.visibility = 'visible';
                            m.style.display = 'inline-block';
                        });

                        const more = card.querySelector('i.common-more-outlined, [class*="common-more"], [class*="more-outlined"], i.anticon-more');
                        if (!more) return null;

                        more.classList.remove('card-menu-hide');
                        more.style.opacity = '1';
                        more.style.visibility = 'visible';
                        more.style.display = 'inline-block';
                        more.scrollIntoView({ behavior: 'instant', block: 'center' });
                        const rect = more.getBoundingClientRect();
                        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, visible: rect.width > 0 && rect.height > 0 };
                    });
                    if (dotsInfo && dotsInfo.visible) break;
                    await new Promise(r => setTimeout(r, 1000));
                }



                if (dotsInfo && dotsInfo.visible) {

                    tracker.log(r1Id, 'Clicking Student-Detail 3-dots...');

                    await clickInFrameViaCoordinates(page, biFrame, dotsInfo);

                    await new Promise(r => setTimeout(r, 1500));



                    const exportClicked = await biFrame.evaluate(() => {

                        const items = Array.from(document.querySelectorAll('.ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item, .bi-menu-item, [role="menuitem"], li'));

                        const target = items.find(i => {

                            const txt = (i.innerText || '').trim();

                            return txt === 'Export' || txt === '导出' || txt.includes('Export');

                        });

                        if (target) { target.click(); return true; }

                        return false;

                    });



                    if (exportClicked) {
                        tracker.log(r1Id, 'Confirming export dialog...');
                        await new Promise(r => setTimeout(r, 2000));

                        let confResult = await biFrame.evaluate(() => {
                            const modals = Array.from(document.querySelectorAll('.ant-modal, [role="dialog"], .ant-modal-content, .next-dialog')).reverse();
                            for (const m of modals) {
                                const wrap = m.closest('.ant-modal-wrap, .next-overlay-wrapper, [class*="modal-wrap"]');
                                if (wrap && (wrap.classList.contains('ant-modal-wrap-hidden') || wrap.style.display === 'none')) continue;
                                const style = window.getComputedStyle(m);
                                if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
                                if (m.offsetWidth === 0 || m.offsetHeight === 0) continue;

                                const btns = Array.from(m.querySelectorAll('button, .ant-btn, .next-btn')).filter(b => b.offsetWidth > 0 && !b.hasAttribute('disabled'));
                                const ok = btns.find(b => {
                                    const t = (b.innerText || '').trim().toLowerCase();
                                    return t === 'ok' || t === '确定' || t === '确认' || t.includes('export') || t.includes('导出');
                                }) || m.querySelector('.ant-btn-primary');
                                if (ok) {
                                    ok.scrollIntoView({ behavior: 'instant', block: 'center' });
                                    ok.click();
                                    return true;
                                }
                            }
                            return false;
                        });

                        if (!confResult) {
                            confResult = await clickModalConfirm(biFrame, page);
                        }
                        tracker.log(r1Id, `Modal confirmed: ${confResult}`);

                        tracker.log(r1Id, 'Waiting for Student-Detail Excel download (up to 120s)...');
                        const file1 = await waitForNewDownload(existingFiles, 120, 150000, ['Student-Detail']);

                        if (file1) {

                            const sz = fs.statSync(file1).size;

                            tracker.recordSuccess(r1Id, file1, sz);

                            tracker.log(r1Id, `Captured: ${path.basename(file1)} (${(sz/1024).toFixed(1)} KB)`);

                            break;

                        }

                    }

                }



                if (attempt === 1) {

                    tracker.recordHealing(r1Id, 'Attempt 1 timed out: retrying Student-Detail export');

                }

            } catch(err) {

                tracker.log(r1Id, `Error on attempt ${attempt}: ${err.message}`);

                tracker.recordDiagnostic(r1Id, { attempt, error: err.message });

            }

        }

        }



        // =====================================================================

        // [3/5] English Club Report (Details Table)

        // =====================================================================

        const r4Id = 4;

        if (!shouldExportCategory(4, 'English Club')) {

            console.log('\n------------------------------------------------------------------------');

            console.log('>>> [3/5] SKIPPED: English Club (Already verified / not in delta list)');

            console.log('------------------------------------------------------------------------');

            tracker.log(r4Id, 'SKIPPED: Not requested in delta run');

            tracker.reports[r4Id].status = 'SKIPPED';

        } else {

            console.log('\n------------------------------------------------------------------------');

            console.log('>>> [3/5] EXPORTING: English Club Report (Details Table)...');

            console.log('------------------------------------------------------------------------');



        for (let attempt = 1; attempt <= 3; attempt++) {
            tracker.recordAttempt(r4Id);
            await ensureBrowserReady();

            try {

                let existingFiles = fs.readdirSync(TARGET_INPUTS_DIR);
                let nav4 = await navigateAndEnsureBiFrame(page, browser, 'English Club', 'https://lp.51talkjr.com/#/data-center/business/EnglishClub', 'afb30f29', r4Id, tracker);
                let biFrameEC = nav4.biFrame;
                page = nav4.page;
                await setupDownload(browser, page, TARGET_INPUTS_DIR);

                tracker.log(r4Id, 'Scrolling down 2200px to English Club Details Table...');
                await biFrameEC.evaluate(() => {
                    window.scrollTo(0, 2200);
                    for (const el of Array.from(document.querySelectorAll('*'))) {
                        if (el.scrollHeight > el.clientHeight + 50) el.scrollTop = 2200;
                    }
                });
                await new Promise(r => setTimeout(r, 10000));
                const fEC = await findBiFrame(page, 'afb30f29', 15);
                if (fEC) biFrameEC = fEC;



                const ecDotsInfo = await biFrameEC.evaluate(() => {

                    const candidates = Array.from(document.querySelectorAll('.common-more-outlined, [class*="more-outlined"], i.anticon-more'));

                    const ecKeywords = ['details', '明细', 'club', 'english', 'تفاصيل', 'نادي'];

                    for (const icon of candidates) {

                        const card = icon.closest('.component-card-wrapper') || icon.closest('.bi-layout-tile') || icon.parentElement.parentElement;

                        const txt = card ? (card.innerText || '').toLowerCase() : '';

                        if (ecKeywords.some(k => txt.includes(k))) {

                            icon.classList.remove('card-menu-hide');

                            icon.style.opacity = '1';

                            icon.style.visibility = 'visible';

                            icon.scrollIntoView({ behavior: 'instant', block: 'center' });

                            const rect = icon.getBoundingClientRect();

                            return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };

                        }

                    }

                    if (candidates.length > 0) {

                        const last = candidates[candidates.length - 1];

                        last.classList.remove('card-menu-hide');

                        last.style.opacity = '1';

                        last.style.visibility = 'visible';

                        last.scrollIntoView({ behavior: 'instant', block: 'center' });

                        const rect = last.getBoundingClientRect();

                        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };

                    }

                    return null;

                });



                if (ecDotsInfo) {
                    tracker.log(r4Id, 'Clicking English Club 3-dots...');
                    await clickInFrameViaCoordinates(page, biFrameEC, ecDotsInfo);
                    await new Promise(r => setTimeout(r, 1500));

                    tracker.log(r4Id, 'Selecting Export from menu...');
                    const exportClicked = await biFrameEC.evaluate(() => {
                        const items = Array.from(document.querySelectorAll('.ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item, .bi-menu-item, [role="menuitem"], li'));
                        const target = items.find(i => {
                            const txt = (i.innerText || '').trim();
                            return txt === 'Export' || txt === '导出' || txt.includes('Export');
                        });
                        if (target) { target.click(); return true; }
                        return false;
                    });

                    if (exportClicked) {
                        tracker.log(r4Id, 'Confirming export dialog...');
                        await new Promise(r => setTimeout(r, 2000));

                        let confEC = await biFrameEC.evaluate(() => {
                            const modals = Array.from(document.querySelectorAll('.ant-modal, [role="dialog"], .ant-modal-content, .next-dialog')).reverse();
                            for (const m of modals) {
                                const wrap = m.closest('.ant-modal-wrap, .next-overlay-wrapper, [class*="modal-wrap"]');
                                if (wrap && (wrap.classList.contains('ant-modal-wrap-hidden') || wrap.style.display === 'none')) continue;
                                const style = window.getComputedStyle(m);
                                if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
                                if (m.offsetWidth === 0 || m.offsetHeight === 0) continue;

                                const btns = Array.from(m.querySelectorAll('button, .ant-btn, .next-btn')).filter(b => b.offsetWidth > 0 && !b.hasAttribute('disabled'));
                                const ok = btns.find(b => {
                                    const t = (b.innerText || '').trim().toLowerCase();
                                    return t === 'ok' || t === '确定' || t === '确认' || t.includes('export') || t.includes('导出');
                                }) || m.querySelector('.ant-btn-primary');
                                if (ok) {
                                    ok.scrollIntoView({ behavior: 'instant', block: 'center' });
                                    ok.click();
                                    return true;
                                }
                            }
                            return false;
                        });

                        if (!confEC) {
                            confEC = await clickModalConfirm(biFrameEC, page);
                        }
                        tracker.log(r4Id, `Modal confirmed: ${confEC}`);
                        tracker.log(r4Id, 'Waiting for English Club Excel download...');
                        const file4 = await waitForNewDownload(existingFiles, 90, 30000, ['EnglishClub', 'English Club', '中东', 'English']);
                        if (file4) {
                            const sz = fs.statSync(file4).size;
                            tracker.recordSuccess(r4Id, file4, sz);
                            tracker.log(r4Id, `Captured: ${path.basename(file4)} (${(sz/1024).toFixed(1)} KB)`);
                            break;
                        }
                    }
                }



                if (attempt === 1) {

                    tracker.recordHealing(r4Id, 'Attempt 1 missing English Club file: retrying');

                }

            } catch(err) {

                tracker.log(r4Id, `Error on attempt ${attempt}: ${err.message}`);

                tracker.recordDiagnostic(r4Id, { attempt, error: err.message });

            }

        }

        }



        // =====================================================================

        // [4/5] Full SS Lens Multi-Sheet Dashboard (Master Workbook)

        // =====================================================================

        const r5Id = 5;

        if (!shouldExportCategory(5, 'Full Master Dashboard') && !shouldExportCategory(3, 'Overseas NEW SOP')) {

            console.log('\n------------------------------------------------------------------------');

            console.log('>>> [4/5] SKIPPED: Full Master Dashboard (Already verified / not in delta list)');

            console.log('------------------------------------------------------------------------');

            tracker.log(r5Id, 'SKIPPED: Not requested in delta run');

            tracker.reports[r5Id].status = 'SKIPPED';

        } else {

            console.log('\n------------------------------------------------------------------------');

            console.log('>>> [4/5] EXPORTING: Full SS Lens Multi-Sheet Dashboard (Master Workbook)...');

            console.log('------------------------------------------------------------------------');



        for (let attempt = 1; attempt <= 3; attempt++) {
            tracker.recordAttempt(r5Id);
            await ensureBrowserReady();

            try {

                let existingFiles = fs.readdirSync(TARGET_INPUTS_DIR);
                let nav5 = await navigateAndEnsureBiFrame(page, browser, 'ME Lens Dashboard', 'https://lp.51talkjr.com/#/data-center/business/SA-SSdata', '9255940d', r5Id, tracker);
                let biFullFrame = nav5.biFrame;
                page = nav5.page;
                await setupDownload(browser, page, TARGET_INPUTS_DIR);



                tracker.log(r5Id, 'Mounting QuickBI action toolbar: scrolling 1500px and returning to top...');

                await biFullFrame.evaluate(() => {

                    window.scrollTo(0, 1500);

                    for (const el of Array.from(document.querySelectorAll('*'))) {

                        if (el.scrollHeight > el.clientHeight + 50) el.scrollTop = 1500;

                    }

                }).catch(() => {});

                await new Promise(r => setTimeout(r, 3000));



                await biFullFrame.evaluate(() => {
                    window.scrollTo(0, 0);
                    for (const el of Array.from(document.querySelectorAll('*'))) {
                        if (el.scrollHeight > el.clientHeight + 50) el.scrollTop = 0;
                    }
                }).catch(() => {});
                await new Promise(r => setTimeout(r, 2000));
                const fFull = await findBiFrame(page, '9255940d', 15);
                if (fFull) biFullFrame = fFull;



                // Hover mouse over upper right area to awaken toolbar
                await page.mouse.move(1750, 150);
                await new Promise(r => setTimeout(r, 500));
                await page.mouse.move(1850, 100);
                await new Promise(r => setTimeout(r, 1000));

                await biFullFrame.evaluate(() => {
                    const icons = document.querySelectorAll('.preview-mini-menu-list-item-icon, [class*="preview-mini-menu"]');
                    icons.forEach(ic => {
                        ic.style.display = 'inline-block';
                        ic.style.visibility = 'visible';
                        ic.style.opacity = '1';
                    });
                }).catch(() => {});



                let dlBtnInfo = null;

                for (let sec = 0; sec < 15; sec++) {

                    dlBtnInfo = await biFullFrame.evaluate(() => {

                        const icon = document.querySelector('.preview-mini-menu-list-item-icon.common-download-outlined, .preview-mini-menu-list-item .common-download-outlined');

                        if (icon) {

                            const li = icon.closest('li') || icon;

                            // Clean coordinate discovery without pre-click toggle

                            const r = li.getBoundingClientRect();

                            if (r.width > 0 && r.height > 0) {

                                return { x: r.x, y: r.y, width: r.width, height: r.height };

                            }

                        }

                        return null;

                    }).catch(() => null);



                    if (dlBtnInfo) break;

                    await new Promise(r => setTimeout(r, 1000));

                }



                tracker.log(r5Id, `Download icon found: ${Boolean(dlBtnInfo)}`);
                if (dlBtnInfo) {
                    tracker.log(r5Id, 'Clicking Full Master download icon via coordinates...');
                    await clickInFrameViaCoordinates(page, biFullFrame, dlBtnInfo);
                    await new Promise(r => setTimeout(r, 2500));

                    tracker.log(r5Id, 'Confirming Export modal (strict modal OK)...');
                    await new Promise(r => setTimeout(r, 2000));
                    let conf = await biFullFrame.evaluate(() => {
                        const modals = Array.from(document.querySelectorAll('.ant-modal, [role="dialog"], .ant-modal-content, .next-dialog')).reverse();
                        for (const m of modals) {
                            const wrap = m.closest('.ant-modal-wrap, .next-overlay-wrapper, [class*="modal-wrap"]');
                            if (wrap && (wrap.classList.contains('ant-modal-wrap-hidden') || wrap.style.display === 'none')) continue;
                            const style = window.getComputedStyle(m);
                            if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
                            if (m.offsetWidth === 0 || m.offsetHeight === 0) continue;

                            const btns = Array.from(m.querySelectorAll('button, .ant-btn, .next-btn')).filter(b => b.offsetWidth > 0 && !b.hasAttribute('disabled'));
                            const ok = btns.find(b => {
                                const t = (b.innerText || '').trim().toLowerCase();
                                return t === 'ok' || t === '确定' || t === '确认' || t.includes('export') || t.includes('导出');
                            }) || m.querySelector('.ant-btn-primary');
                            if (ok) {
                                ok.scrollIntoView({ behavior: 'instant', block: 'center' });
                                ok.click();
                                return true;
                            }
                        }
                        return false;
                    });
                    if (!conf) {
                        conf = await clickModalConfirm(biFullFrame, page);
                    }
                    tracker.log(r5Id, `Modal confirmed: ${conf}`);

                    tracker.log(r5Id, 'Waiting for Full Master Excel download (up to 360s)...');
                    const file5 = await waitForNewDownload(existingFiles, 360, 200000, ['SS Lens Dashboard_2', 'SS Lens Dashboard']);
                    if (file5) {
                        const sz = fs.statSync(file5).size;
                        tracker.recordSuccess(r5Id, file5, sz);
                        tracker.log(r5Id, `Captured: ${path.basename(file5)} (${(sz/1024).toFixed(1)} KB)`);
                        break;
                    }
                }



                if (attempt === 1) {

                    tracker.recordHealing(r5Id, 'Attempt 1 missing Full Master file: retrying');

                }

            } catch(err) {

                tracker.log(r5Id, `Error on attempt ${attempt}: ${err.message}`);

                tracker.recordDiagnostic(r5Id, { attempt, error: err.message });

            }

        }

        }



        // =====================================================================

        // [5/5] Overseas NEW SOP Report (Extracted 100% Fresh from Master)

        // =====================================================================

        const r3Id = 3;

        if (!shouldExportCategory(3, 'Overseas NEW SOP')) {

            console.log('\n------------------------------------------------------------------------');

            console.log('>>> [5/5] SKIPPED: Overseas NEW SOP (Already verified / not in delta list)');

            console.log('------------------------------------------------------------------------');

            tracker.log(r3Id, 'SKIPPED: Not requested in delta run');

            tracker.reports[r3Id].status = 'SKIPPED';

        } else {

            console.log('\n------------------------------------------------------------------------');

            console.log('>>> [5/5] EXTRACTING: Overseas NEW SOP Report (From Live Master Dashboard)...');

            console.log('------------------------------------------------------------------------');

            tracker.recordAttempt(r3Id);



        const masterFile = fs.readdirSync(TARGET_INPUTS_DIR).find(f => f.startsWith('SS Lens Dashboard_') && !f.includes('Student-Detail') && !f.includes('Area') && f.endsWith('.xlsx'));

        if (masterFile) {

            try {

                const fullMasterPath = path.join(TARGET_INPUTS_DIR, masterFile);

                let extractorPy = path.join(__dirname, 'extract_sop_from_master.py');

                if (!fs.existsSync(extractorPy)) {

                    extractorPy = 'D:\\51Talk_Workspace\\00_core\\extract_sop_from_master.py';

                }

                execSync(`python "${extractorPy}" "${fullMasterPath}" "${TARGET_INPUTS_DIR}"`, { stdio: 'inherit' });

                

                const generatedSop = fs.readdirSync(TARGET_INPUTS_DIR).find(f => (f.includes('NEW_SOP') || f.includes('海外NEW')) && f.endsWith('.xlsx'));

                if (generatedSop) {

                    const sopFullPath = path.join(TARGET_INPUTS_DIR, generatedSop);

                    const sz = fs.statSync(sopFullPath).size;

                    tracker.recordSuccess(r3Id, sopFullPath, sz);

                    tracker.recordHealing(r3Id, 'Extracted live SOP details directly from fresh Master Workbook');

                    tracker.log(r3Id, `Captured: ${generatedSop} (${(sz/1024).toFixed(1)} KB)`);

                } else {

                    tracker.recordFailure(r3Id, 'SOP extractor produced no file');

                }

            } catch(e) {

                tracker.recordFailure(r3Id, `SOP extraction error: ${e.message}`);

                tracker.log(r3Id, `Extraction failed: ${e.message}`);

            }

        } else {

            tracker.recordFailure(r3Id, 'Master Workbook missing, cannot extract SOP');

            tracker.log(r3Id, 'Master Workbook missing, cannot extract SOP');

        }

        }



    } finally {
        await browser.close().catch(() => {});
        sanitizeChromeProfile();
        tracker.printSummaryAndSave();
    }
}

process.on('SIGINT', () => {
    sanitizeChromeProfile();
    process.exit(1);
});

process.on('SIGTERM', () => {
    sanitizeChromeProfile();
    process.exit(1);
});

runExporter().catch(err => {
    console.error('FATAL:', err);
    sanitizeChromeProfile();
    process.exit(1);
});

