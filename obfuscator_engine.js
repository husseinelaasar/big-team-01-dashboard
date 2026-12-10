/**
 * Executive Dashboard Security Obfuscator Engine
 * Compiles clean dashboard.src.js into hardened, obfuscated dashboard.js.
 *
 * CRITICAL: debugProtection / selfDefending MUST stay false.
 * Enabling either freezes the main thread on GitHub Pages (infinite center
 * spinner). Staff reliability > anti-tamper for this public dashboard.
 *
 * CRITICAL: Never re-obfuscate an already-obfuscated bundle. Auto Update
 * copies dashboard.js → dashboard.src.js before encrypt; a second pass
 * balloons the file (~800KB → 2.5MB+) and freezes Pages / local serve.
 */
const fs = require('fs');
const path = require('path');
const JavaScriptObfuscator = require('D:/Lens/node_modules/javascript-obfuscator');

const srcPath = path.join(__dirname, 'dashboard.src.js');
const distPath = path.join(__dirname, 'dashboard.js');

/** Hard-locked safe options — never enable anti-debug for Auto Update / Pages. */
const SAFE_OBFUSCATOR_OPTIONS = Object.freeze({
    compact: true,
    controlFlowFlattening: false,
    deadCodeInjection: false,
    debugProtection: false,
    debugProtectionInterval: 0,
    disableConsoleOutput: false,
    identifierNamesGenerator: 'hexadecimal',
    selfDefending: false,
    stringArray: true,
    stringArrayEncoding: ['base64'],
    stringArrayThreshold: 0.75,
    renameGlobals: false,
    // Keep cross-file globals readable by leads/*.js and live_crm_data.js
    reservedNames: [
        '__UNCOVERED_LEADS_DATA__',
        'UNCOVERED_LEADS_DATA',
        '__LIVE_CRM_DATA__',
        'initUncoveredLeads',
        'renderUncoveredTab',
        'renderUncoveredTeamCards',
        'renderUncoveredPoolMatrix'
    ],
    reservedStrings: [
        '__UNCOVERED_LEADS_DATA__',
        'UNCOVERED_LEADS_DATA',
        '__LIVE_CRM_DATA__',
        'leads/uncovered_leads_data.json'
    ],
    target: 'browser'
});

/** Refuse publish-sized explosions that hang Chromium on Pages. */
const MAX_OUTPUT_BYTES = 1.5 * 1024 * 1024; // 1.5 MB hard ceiling

function assertSafeAntiDebugOff(options) {
    if (options.debugProtection === true || options.selfDefending === true) {
        console.error('  [OBFUSCATOR GUARD] Refusing build: debugProtection/selfDefending must be false.');
        process.exit(2);
    }
    if (options.debugProtection !== false || options.selfDefending !== false) {
        console.error('  [OBFUSCATOR GUARD] Refusing build: anti-debug flags must be explicitly false.');
        process.exit(2);
    }
}

function stripBom(text) {
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function looksAlreadyObfuscated(code) {
    const head = code.slice(0, 4000);
    const hexIds = (head.match(/_0x[a-f0-9]{4,}/gi) || []).length;
    const shuffleWhile = (head.match(/while\s*\(\s*!!\s*\[\s*\]\s*\)/g) || []).length;
    // Dense hex identifiers near the top = prior javascript-obfuscator output.
    return hexIds >= 8 || shuffleWhile >= 1;
}

if (!fs.existsSync(srcPath)) {
    console.warn('  [OBFUSCATOR WARN] dashboard.src.js not found. Copying from dashboard.js...');
    fs.copyFileSync(distPath, srcPath);
}

console.log('  [OBFUSCATOR] Reading source code from dashboard.src.js...');
const code = stripBom(fs.readFileSync(srcPath, 'utf8'));

if (looksAlreadyObfuscated(code)) {
    console.warn('  [OBFUSCATOR GUARD] Source already looks obfuscated — pass-through copy to dashboard.js (skip second encrypt).');
    fs.writeFileSync(distPath, code, 'utf8');
    console.log(`  [OBFUSCATOR GUARD] Pass-through OK (${(code.length / 1024).toFixed(1)} KB). Prevents Auto Update double-encrypt hang.`);
    process.exit(0);
}

console.log(`  [OBFUSCATOR] Compiling and obfuscating (${(code.length / 1024).toFixed(1)} KB)...`);
const start = Date.now();

try {
    assertSafeAntiDebugOff(SAFE_OBFUSCATOR_OPTIONS);
    const obfuscationResult = JavaScriptObfuscator.obfuscate(code, { ...SAFE_OBFUSCATOR_OPTIONS });

    const obfuscatedCode = obfuscationResult.getObfuscatedCode();
    if (obfuscatedCode.length > MAX_OUTPUT_BYTES) {
        console.error(
            `  [OBFUSCATOR GUARD] Refusing oversized output ${(obfuscatedCode.length / 1024).toFixed(1)} KB > ${(MAX_OUTPUT_BYTES / 1024).toFixed(0)} KB ceiling (Pages hang risk).`
        );
        process.exit(2);
    }

    fs.writeFileSync(distPath, obfuscatedCode, 'utf8');

    const duration = Date.now() - start;
    console.log(`  [OBFUSCATOR SUCCESS] Encrypted in ${duration}ms! Dist size: ${(obfuscatedCode.length / 1024).toFixed(1)} KB`);
    console.log('  [OBFUSCATOR GUARD] debugProtection=false selfDefending=false (safe for Pages)');
} catch (err) {
    console.error('  [OBFUSCATOR ERROR]:', err.message);
    process.exit(1);
}
