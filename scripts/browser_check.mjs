#!/usr/bin/env node
/**
 * BlueLens SOC end-to-end browser check.
 *
 * Starts the real server on a throwaway workspace and drives Chromium through the analyst
 * workflow: upload, triage, evidence, notes, reports, rule tuning, training datasets,
 * rejected and hostile files, the dataset library, keyboard use, languages, themes and a
 * phone-sized screen. The server is restarted midway to prove that notes persist. Any
 * failed step, console error, uncaught exception, CSP violation or 5xx response fails it.
 *
 *   npm install --no-save playwright && npx playwright install chromium
 *   node scripts/browser_check.mjs
 *   node scripts/browser_check.mjs --screenshots docs/screenshots   # also refresh README images
 *
 * Options: --headed shows the browser; --artifacts DIR saves a screenshot of each failure;
 * --browser firefox|webkit runs another engine (install it first with npx playwright install).
 * Python comes from $PYTHON, else python3 (python on Windows).
 */
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'data');
const require = createRequire(import.meta.url);

let playwright;
try {
  playwright = require('playwright');
} catch {
  console.error('Playwright is not installed. Run:\n  npm install --no-save playwright\n  npx playwright install chromium');
  process.exit(2);
}

const args = process.argv.slice(2);
const optionValue = name => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const HEADED = args.includes('--headed');
const SCREENSHOTS = optionValue('--screenshots');
const ARTIFACTS = optionValue('--artifacts');
const ENGINE = optionValue('--browser') ?? 'chromium';
if (!['chromium', 'firefox', 'webkit'].includes(ENGINE)) {
  console.error(`Unknown --browser ${ENGINE}; use chromium, firefox or webkit.`);
  process.exit(2);
}
const PYTHON = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const sleep = ms => new Promise(done => setTimeout(done, ms));

/* ------------------------------------------------------------------ server */
async function startServer(db, port = 0) {
  const child = spawn(PYTHON, ['-m', 'bluelens', '--port', String(port), '--db', db],
    {cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, PYTHONUNBUFFERED: '1'}});
  let output = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { output += chunk; });
  const url = await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error(`BlueLens did not start within 20 s:\n${output}`)), 20000);
    child.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/Interface:\s+(http:\/\/\S+)/);
      if (match) { clearTimeout(timer); done(match[1]); }
    });
    child.once('exit', code => { clearTimeout(timer); fail(new Error(`BlueLens exited with ${code}:\n${output}`)); });
  });
  for (let attempt = 0; ; attempt += 1) {
    try {
      if ((await fetch(`${url}/api/health`)).ok) break;
    } catch { /* not listening yet */ }
    if (attempt > 50) throw new Error(`BlueLens health check failed:\n${output}`);
    await sleep(100);
  }
  return {child, url, port: Number(new URL(url).port), db};
}

async function stopServer(server) {
  const {child} = server;
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill(process.platform === 'win32' ? undefined : 'SIGINT'); // SIGINT lets BlueLens close cleanly.
  if (await Promise.race([exited.then(() => 'exited'), sleep(5000).then(() => 'timeout')]) === 'timeout') {
    child.kill('SIGKILL');
    await exited;
  }
}

/* ------------------------------------------------------------------ checks */
const results = [];
const problems = [];
let activePage = null;

async function check(name, run) {
  const started = Date.now();
  try {
    await run();
    results.push({name, ok: true});
    console.log(`  ✓ ${name} (${Date.now() - started} ms)`);
  } catch (error) {
    results.push({name, ok: false});
    const message = String(error?.message || error).split('\n').slice(0, 8).join('\n      ');
    console.log(`  ✗ ${name}\n      ${message}`);
    if (ARTIFACTS && activePage) {
      mkdirSync(ARTIFACTS, {recursive: true});
      await activePage.screenshot({path: join(ARTIFACTS, `failure-${results.length}.png`), fullPage: true}).catch(() => {});
    }
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/** Retry `probe` until it returns true; anything else it returns describes the last state seen. */
async function until(probe, description, timeout = 8000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    let last;
    try {
      last = await probe();
      if (last === true) return;
    } catch (error) {
      last = error.message;
    }
    if (Date.now() > deadline) {
      const seen = last === undefined || last === false ? '' : ` (saw: ${typeof last === 'string' ? last : JSON.stringify(last)})`;
      throw new Error(`${description}${seen}`);
    }
    await sleep(100);
  }
}

const squash = text => (text || '').replace(/\s+/g, ' ').trim();
async function textOf(locator) {
  return (await locator.count()) ? squash(await locator.first().textContent()) : '<missing>';
}
async function seeText(locator, expected, what) {
  await until(async () => {
    const text = await textOf(locator);
    return (expected instanceof RegExp ? expected.test(text) : text.includes(expected)) || text;
  }, `${what}: expected “${expected}”`);
}
async function seeCount(locator, count, what) {
  await until(async () => {
    const seen = await locator.count();
    return seen === count || `${seen}`;
  }, `${what}: expected ${count}`);
}
async function seeToast(page, text) {
  await until(async () => (await page.locator('#toasts .toast-text', {hasText: text}).count()) > 0
    || (await page.locator('#toasts .toast-text').allTextContents()).join(' | ') || 'no toast', `toast “${text}”`);
}
/** Run `action` and return the file chooser it opens. Interception is enabled first, so fast actions are not missed. */
async function expectFileChooser(page, action) {
  const chooser = new Promise(done => page.once('filechooser', done));
  await sleep(300); // Playwright enables file-chooser interception asynchronously once a listener exists.
  await action();
  return Promise.race([chooser, sleep(8000).then(() => { throw new Error('no file chooser opened'); })]);
}
async function clearToasts(page) {
  await page.evaluate(() => document.querySelectorAll('#toasts .toast').forEach(item => item.remove()));
}

function watch(page, label) {
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const text = message.text();
    // Refused uploads answer 4xx on purpose; the app reports them in a toast.
    if (/Failed to load resource: the server responded with a status of 4\d\d/.test(text)) return;
    problems.push(`${label} console error: ${text}`);
  });
  page.on('pageerror', error => problems.push(`${label} uncaught exception: ${error.message}`));
  page.on('response', response => {
    if (response.status() >= 500) problems.push(`${label} HTTP ${response.status()} ${response.url()}`);
  });
  page.on('dialog', dialog => {
    problems.push(`${label} unexpected ${dialog.type()} dialog: ${dialog.message()}`);
    (dialog.type() === 'beforeunload' ? dialog.accept() : dialog.dismiss()).catch(() => {});
  });
}
function reportCspViolations() {
  document.addEventListener('securitypolicyviolation', event => {
    console.error(`CSP violation: ${event.violatedDirective} blocked ${event.blockedURI || 'inline code'}`);
  });
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const body = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (body[i + 1] === '"') { field += '"'; i += 1; } else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && body[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/* ------------------------------------------------------------------ test data */
const ALERTS = {
  success_after_failures: {ip: '192.0.2.70', evidence: 4},
  brute_force: {ip: '198.51.100.23', evidence: 6},
  password_spray: {ip: '203.0.113.44', evidence: 5},
};
const NOTE = '<img src=x onerror="window.__xss=1"> =HYPERLINK("http://example.invalid","open") '
  + 'Six failures for service.demo from one address in 75 s; owner contacted.';
const HOSTILE_NAME = '<img src=x onerror=window.__xss=4>.jsonl';
const HOSTILE_USER = '<img src=x onerror="window.__xss=2">';
const HOSTILE_HOST = '<script>window.__xss=3</script>';
const FORMULA_USER = "=cmd|' /C calc'!A0";

function hostileDataset() {
  const event = (second, user, result) => JSON.stringify({
    timestamp: `2026-10-15T10:00:${String(second).padStart(2, '0')}+00:00`, host: HOSTILE_HOST, user,
    source_ip: '192.0.2.200', event_type: 'authentication', result});
  const lines = [0, 5, 10, 15, 20].map(second => event(second, HOSTILE_USER, 'failure'));
  lines.push(event(40, FORMULA_USER, 'success'), event(45, '+SUM(1,2)', 'success'), event(50, '@risky', 'success'));
  return Buffer.from(`${lines.join('\n')}\n`);
}

/* ------------------------------------------------------------------ the workflow */
async function runChecks(browser, work) {
  const db = join(work, 'workspace.sqlite3');
  let server = await startServer(db);
  const base = server.url;
  const context = await browser.newContext({viewport: {width: 1440, height: 900}, colorScheme: 'dark', acceptDownloads: true});
  await context.addInitScript(reportCspViolations);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  watch(page, 'desktop');
  activePage = page;

  let state = null;
  const ruleName = id => state.guidance.en.rules[id].name;
  const alertRow = ip => page.locator('.table-alerts tbody tr', {hasText: ip});
  const nav = view => page.locator(`#nav a[href="#/${view}"]`).click();
  const drawer = page.locator('.drawer');

  try {
    await check('serves the workspace with a strict Content-Security-Policy', async () => {
      const response = await page.goto(`${base}/`);
      const headers = response.headers();
      const csp = headers['content-security-policy'] || '';
      for (const part of ["default-src 'none'", "script-src 'self'", "style-src 'self'", "frame-ancestors 'none'"]) {
        assert(csp.includes(part), `CSP lacks ${part}: ${csp}`);
      }
      assert(headers['x-content-type-options'] === 'nosniff', 'missing X-Content-Type-Options: nosniff');
      await page.locator('.start').waitFor();
      await seeText(page.locator('.dataset-chip-name'), 'No dataset loaded', 'dataset chip');
    });

    await check('uploads a JSONL file through the file chooser', async () => {
      const chooser = await expectFileChooser(page, () => page.locator('.page-head').getByRole('button', {name: 'Upload JSONL'}).click());
      await chooser.setFiles(join(DATA, 'suspicious.jsonl'));
      await seeToast(page, 'Loaded 55 events · 3 alerts');
      await seeText(page.locator('.dataset-chip-name'), 'suspicious.jsonl', 'dataset chip');
      await seeText(page.locator('#nav a[href="#/investigations"] .nav-badge'), '3', 'open cases badge');
      await seeText(page.locator('.kpi-value').first(), '55', 'events KPI');
      await page.locator('.chart-svg .chart-band').first().waitFor();
      state = await (await page.request.get(`${base}/api/state`)).json();
      assert(state.alerts.length === 3, `expected 3 alerts, got ${state.alerts.length}`);
    });

    await check('lists, filters and searches investigations', async () => {
      await nav('investigations');
      await page.waitForURL(/#\/investigations$/);
      const rows = page.locator('.table-alerts tbody tr');
      await seeCount(rows, 3, 'alert rows');
      await seeText(rows.first(), ALERTS.success_after_failures.ip, 'high-severity alert first');
      const severity = page.getByRole('combobox', {name: 'Severity'});
      await severity.selectOption('high');
      await seeCount(rows, 1, 'rows with severity high');
      await severity.selectOption('');
      await seeCount(rows, 3, 'rows after clearing the severity');
      const search = page.getByRole('searchbox', {name: /Search rule/});
      await search.fill('203.0.113.44');
      await seeCount(rows, 1, 'rows matching an IP');
      await seeText(rows.first(), ruleName('password_spray'), 'row matching the spray source');
      await search.fill('T1110.001');
      await seeCount(rows, 2, 'rows matching a technique');
      await search.fill('');
      await seeCount(rows, 3, 'rows after clearing the search');
    });

    await check('explains each alert with its evidence and qualifying window', async () => {
      for (const [rule, expected] of Object.entries(ALERTS)) {
        await alertRow(expected.ip).locator('.row-title').click();
        await seeText(drawer.locator('#drawer-title'), ruleName(rule), `${rule} title`);
        await seeText(drawer.locator('.drawer-badges .tag-link'), 'T1110', `${rule} ATT&CK technique`);
        await seeCount(drawer.locator('.timeline > li'), expected.evidence, `${rule} timeline entries`);
        await seeCount(drawer.locator('.timeline .tag-witness'), expected.evidence, `${rule} entries in the qualifying window`);
        await seeText(drawer.locator('.witness'), 'Qualifying window', `${rule} qualifying window`);
        await seeText(drawer.locator('.hypotheses'), 'If malicious', `${rule} hypotheses`);
        assert((await textOf(drawer.locator('.drawer-lead'))).length > 40, `${rule} has no explanation`);
        await page.keyboard.press('Escape');
        await seeCount(drawer, 0, `${rule} drawer after Escape`);
        await until(() => page.evaluate(() => document.activeElement?.classList.contains('row-title')), 'focus returns to the alert row');
      }
    });

    await check('opens original evidence lines and pivots to the events table', async () => {
      await alertRow(ALERTS.brute_force.ip).locator('.row-title').click();
      const line = drawer.locator('.timeline .line-btn').first();
      const label = squash(await line.textContent());
      await line.click();
      await seeText(drawer.locator('#drawer-title'), label, 'event drawer title');
      await seeText(drawer.locator('.code-wrap .code-pre'), '"user":"service.demo"', 'original line');
      await drawer.getByRole('button', {name: 'Back to the case'}).click();
      await seeText(drawer.locator('#drawer-title'), ruleName('brute_force'), 'alert drawer after Back');
      await drawer.getByRole('link', {name: 'Show this evidence in the events table'}).click();
      await page.waitForURL(/#\/events\?of=/);
      await seeCount(drawer, 0, 'drawer after the pivot');
      await seeCount(page.locator('.table-events tbody tr'), 6, 'evidence rows');
      await seeText(page.locator('.chips'), 'Evidence of', 'evidence filter chip');
    });

    await check('filters and pages events and exports the filtered rows as CSV', async () => {
      await nav('events');
      await page.waitForURL(/#\/events$/);
      const range = page.locator('.table-foot > span').first();
      await seeText(range, '1–50 of 55', 'events range');
      const result = page.getByRole('combobox', {name: 'Result'});
      const search = page.getByRole('searchbox', {name: /Search account/});
      await result.selectOption('failure');
      await seeText(range, '1–17 of 17', 'failed sign-ins');
      await search.fill('service.demo');
      await seeText(range, '1–6 of 6', 'failed sign-ins for service.demo');
      const href = await page.locator('a[download="bluelens-events.csv"]').getAttribute('href');
      assert(href.includes('result=failure') && href.includes('q=service.demo'), `export ignores the filters: ${href}`);
      const rows = parseCsv(await (await page.request.get(base + href)).text());
      assert(rows.length === 7, `CSV should hold a header and 6 rows, got ${rows.length}`);
      assert(rows.slice(1).every(row => row.includes('service.demo') && row.includes('failure')), 'CSV holds rows outside the filter');
      await search.fill('');
      await result.selectOption('');
      await page.getByRole('combobox', {name: 'Rows per page'}).selectOption('25');
      await seeText(range, '1–25 of 55', 'first page');
      const next = page.getByRole('button', {name: 'Next', exact: true});
      await next.click();
      await seeText(range, '26–50 of 55', 'second page');
      await next.click();
      await seeText(range, '51–55 of 55', 'last page');
      assert(await next.isDisabled(), 'Next stays enabled on the last page');
    });

    await check('saves case status and notes with history', async () => {
      await nav('investigations');
      await alertRow(ALERTS.brute_force.ip).locator('.row-title').click();
      const save = drawer.getByRole('button', {name: 'Save assessment'});
      await seeText(drawer.locator('.save-state'), 'Not saved yet', 'initial save state');
      assert(await save.isDisabled(), 'Save is enabled before anything changed');
      await drawer.locator('label.status-investigating').click();
      await drawer.locator('#notes').fill(NOTE);
      await seeText(drawer.locator('.save-state'), 'Unsaved changes', 'save state while editing');
      await save.click();
      await seeToast(page, 'Assessment saved.');
      await seeText(drawer.locator('.save-state'), 'Saved', 'save state after saving');
      assert(await save.isDisabled(), 'Save stays enabled after saving');
      await drawer.locator('#notes').press('Control+Enter');
      await seeCount(drawer.locator('.history .history-item'), 1, 'case history entries (an unchanged save adds none)');
      await seeText(drawer.locator('.drawer-badges'), 'Investigating', 'status badge');
    });

    await check('keeps notes across a reload and a server restart', async () => {
      const verify = async when => {
        await seeText(drawer.locator('#drawer-title'), ruleName('brute_force'), `drawer restored from the URL after ${when}`);
        await until(async () => (await drawer.locator('#notes').inputValue()) === NOTE || 'different notes', `notes after ${when}`);
        assert(await drawer.locator('input[value="investigating"]').isChecked(), `status after ${when}`);
        const injected = await page.evaluate(() => ({xss: window.__xss, images: document.querySelectorAll('img[src="x"]').length}));
        assert(injected.xss === undefined && injected.images === 0, `note markup became active: ${JSON.stringify(injected)}`);
      };
      await page.reload();
      await verify('a reload');
      await stopServer(server);
      server = await startServer(db, server.port);
      await page.reload();
      await verify('a server restart');
    });

    await check('exports an escaped investigation report and CSV files', async () => {
      await clearToasts(page);
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        drawer.locator('.drawer-foot').getByRole('link', {name: 'Export report'}).click(),
      ]);
      const id = state.alerts.find(alert => alert.rule_id === 'brute_force').id;
      assert(download.suggestedFilename() === `bluelens-report-${id}.html`, `report file name: ${download.suggestedFilename()}`);
      const html = readFileSync(await download.path(), 'utf8');
      for (const part of ['Investigation report', 'Investigating', 'Limitations', 'Recommended next steps', '&lt;img src=x onerror=', 'service.demo']) {
        assert(html.includes(part), `report lacks “${part}”`);
      }
      assert(!/<img src=x/i.test(html) && !/<script/i.test(html), 'report contains active markup');
      const summary = await (await page.request.get(`${base}/api/reports/summary?lang=ru`)).text();
      assert(summary.includes('Сводка расследования'), 'Russian summary report has no Russian title');
      const alertsCsv = parseCsv(await (await page.request.get(`${base}/api/export/alerts.csv`)).text());
      assert(alertsCsv.length === 4, `alerts CSV should hold a header and 3 rows, got ${alertsCsv.length}`);
      await page.keyboard.press('Escape');
      await seeCount(drawer, 0, 'drawer after Escape');
    });

    await check('previews and applies detection thresholds, then restores defaults', async () => {
      await nav('rules');
      const status = page.locator('.rules-status');
      await seeText(status, 'Current settings produce 3 alerts.', 'rules status');
      await page.locator('#setting-brute_force_threshold').fill('7');
      await seeText(status, 'With these values: 2 alerts (now 3).', 'preview with a higher brute-force threshold');
      assert(await page.locator('#setting-brute_force_threshold').evaluate(input => input.classList.contains('is-changed')),
        'the changed field is not highlighted');
      await page.locator('#setting-spray_threshold').fill('6');
      await page.locator('#setting-success_threshold').fill('4');
      await seeText(status, 'With these values: 0 alerts (now 3).', 'preview with every threshold raised');
      await page.getByRole('button', {name: 'Save and recalculate'}).click();
      await seeToast(page, 'Detection settings saved');
      await seeText(status, 'Current settings produce 0 alerts.', 'status after saving');
      await seeCount(page.locator('#nav a[href="#/investigations"] .nav-badge'), 0, 'open cases badge without alerts');
      await page.getByRole('button', {name: 'Restore defaults'}).click();
      await seeText(status, 'With these values: 3 alerts (now 0).', 'preview of the defaults');
      await page.getByRole('button', {name: 'Save and recalculate'}).click();
      await seeText(status, 'Current settings produce 3 alerts.', 'status after restoring the defaults');
      await nav('investigations');
      await alertRow(ALERTS.brute_force.ip).locator('.row-title').click();
      await until(async () => (await drawer.locator('#notes').inputValue()) === NOTE || 'different notes',
        'the recalculated alert keeps its notes');
      await page.keyboard.press('Escape');
    });

    await check('loads every training dataset with the expected results', async () => {
      const load = async name => {
        await nav('datasets');
        await page.locator('.sample', {hasText: name}).getByRole('button').click();
        await page.waitForURL(/#\/overview$/);
      };
      await load('Routine sign-ins');
      await seeToast(page, 'Loaded 40 events · 0 alerts');
      await seeText(page.locator('.queue-card'), 'No alerts in this dataset', 'empty priority queue');
      await load('Empty dataset');
      await seeText(page.locator('.notice'), 'This dataset has no valid events', 'empty dataset notice');
      await load('Validation lab');
      await seeText(page.locator('.notice'), '7 lines were rejected', 'validation notice');
      await page.locator('.notice summary').click();
      await seeCount(page.locator('.error-list > li'), 7, 'rejected lines listed');
      await seeText(page.locator('.kpi-value').first(), '1', 'valid events');
      await load('Window boundaries');
      await seeToast(page, 'Loaded 36 events · 3 alerts');
    });

    await check('refuses oversized and UTF-16 files without changing the dataset', async () => {
      const before = await textOf(page.locator('.dataset-chip-name'));
      await page.locator('#file-input').setInputFiles({name: 'too-big.jsonl', mimeType: 'application/x-ndjson',
        buffer: Buffer.alloc(2 * 1024 * 1024 + 1, 32)});
      await seeToast(page, 'the upload limit is');
      const line = readFileSync(join(DATA, 'normal.jsonl'), 'utf8').split('\n')[0];
      await page.locator('#file-input').setInputFiles({name: 'powershell.jsonl', mimeType: 'application/x-ndjson',
        buffer: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(line, 'utf16le')])});
      await seeToast(page, 'UTF-16');
      await seeText(page.locator('.dataset-chip-name'), before, 'dataset after the refused uploads');
    });

    await check('shows hostile file names and values as inert text', async () => {
      await page.locator('#file-input').setInputFiles({name: HOSTILE_NAME, mimeType: 'application/x-ndjson', buffer: hostileDataset()});
      await seeToast(page, 'Loaded 8 events · 1 alert');
      await seeText(page.locator('.dataset-chip-name'), HOSTILE_NAME, 'file name shown as text');
      await nav('investigations');
      await page.locator('.table-alerts .row-title').first().click();
      await seeText(drawer.locator('.facts'), HOSTILE_USER, 'account shown as text');
      await drawer.locator('.timeline .line-btn').first().click();
      await seeText(drawer.locator('.code-wrap .code-pre'), HOSTILE_HOST, 'host shown as text in the original line');
      await page.keyboard.press('Escape');
      await seeCount(drawer, 0, 'drawer after Escape');
      await nav('events');
      await seeText(page.locator('.table-events'), FORMULA_USER, 'formula-like account in the table');
      const injected = await page.evaluate(() => ({
        xss: window.__xss,
        images: document.querySelectorAll('img[src="x"]').length,
        scripts: [...document.scripts].filter(script => !/\/(i18n|app)\.js$/.test(script.src)).length,
      }));
      assert(injected.xss === undefined && injected.images === 0 && injected.scripts === 0, `markup became active: ${JSON.stringify(injected)}`);
      const rows = parseCsv(await (await page.request.get(`${base}/api/export/events.csv`)).text());
      const cells = rows.slice(1).flatMap(row => row.slice(0, -1)); // The last column is the original line, kept verbatim.
      assert(cells.includes(`'${FORMULA_USER}`), 'formula-like account is not neutralised in the CSV');
      const risky = cells.filter(cell => /^[=+\-@\t\r]/.test(cell));
      assert(!risky.length, `CSV cells start with formula characters: ${risky.join(' | ')}`);
    });

    await check('opens and deletes datasets from the library', async () => {
      await nav('datasets');
      const rows = page.locator('.table-library tbody tr');
      await seeCount(rows, 6, 'library rows');
      await rows.filter({hasText: 'suspicious.jsonl'}).getByRole('button', {name: 'Open'}).click();
      await seeToast(page, 'Loaded 55 events');
      await seeText(page.locator('.dataset-chip-name'), 'suspicious.jsonl', 'reopened dataset');
      await nav('datasets');
      const remove = page.getByRole('button', {name: `Delete ${HOSTILE_NAME}`});
      const dialog = page.getByRole('dialog', {name: 'Delete this dataset?'});
      await remove.click();
      await dialog.getByRole('button', {name: 'Cancel'}).click();
      await seeCount(dialog, 0, 'confirmation after Cancel');
      await seeCount(rows, 6, 'library rows after Cancel');
      await remove.click();
      await dialog.getByRole('button', {name: 'Delete', exact: true}).click();
      await seeToast(page, 'and its notes from the library');
      await seeCount(rows, 5, 'library rows after deleting');
    });

    await check('supports keyboard navigation and shortcuts', async () => {
      await nav('overview');
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press('g');
      await page.keyboard.press('i');
      await page.waitForURL(/#\/investigations$/);
      await until(() => page.evaluate(() => document.activeElement?.classList.contains('page-title')), 'g i focuses the page title');
      await page.keyboard.press('/');
      await until(() => page.evaluate(() => document.activeElement?.matches('[data-search]')), '/ focuses the search box');
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press('?');
      await page.getByRole('dialog', {name: 'Keyboard shortcuts'}).waitFor();
      await page.keyboard.press('Escape');
      await seeCount(page.getByRole('dialog'), 0, 'shortcut list after Escape');
      const first = page.locator('.table-alerts .row-title').first();
      await first.focus();
      await page.keyboard.press('Enter');
      await seeText(drawer.locator('.drawer-count'), '1 / 3', 'drawer position');
      await page.keyboard.press('j');
      await seeText(drawer.locator('.drawer-count'), '2 / 3', 'j opens the next alert');
      await page.keyboard.press('k');
      await seeText(drawer.locator('.drawer-count'), '1 / 3', 'k opens the previous alert');
      await page.keyboard.press('Escape');
      await seeCount(drawer, 0, 'drawer after Escape');
      await until(() => first.evaluate(button => button === document.activeElement), 'focus returns to the row that opened the drawer');
      await page.keyboard.press('t');
      await until(() => page.evaluate(() => document.documentElement.dataset.theme === 'light'), 't switches to the light theme');
      await page.keyboard.press('t');
      await until(() => page.evaluate(() => document.documentElement.dataset.theme === 'dark'), 't switches back to the dark theme');
      await expectFileChooser(page, () => page.keyboard.press('u'));
      await page.reload();
      await page.locator('.page-title').waitFor();
      const hash = await page.evaluate(() => location.hash);
      await page.keyboard.press('Tab');
      assert(await page.evaluate(() => document.activeElement?.classList.contains('skip-link')), 'the first Tab does not reach the skip link');
      await page.keyboard.press('Enter');
      await until(() => page.evaluate(() => document.activeElement?.id === 'main'), 'the skip link moves focus to the content');
      assert(await page.evaluate(() => location.hash) === hash, 'the skip link changed the route');
    });

    await check('switches language and theme and remembers both', async () => {
      await page.locator('.seg-btn', {hasText: 'RU'}).click();
      await seeText(page.locator('#nav'), 'Расследования', 'Russian navigation');
      await seeText(page.locator('.dataset-chip-meta'), '55 событий', 'Russian plural for 55 events');
      await page.getByRole('button', {name: 'Включить светлую тему'}).click();
      await page.reload();
      await seeText(page.locator('#nav'), 'Расследования', 'Russian after a reload');
      const prefs = await page.evaluate(() => ({lang: document.documentElement.lang, theme: document.documentElement.dataset.theme}));
      assert(prefs.lang === 'ru' && prefs.theme === 'light', `preferences after a reload: ${JSON.stringify(prefs)}`);
      await nav('investigations');
      await page.locator('.table-alerts .row-title').first().click();
      await seeText(drawer, 'Подтверждающее окно', 'Russian investigation drawer');
      await page.keyboard.press('Escape');
      await page.locator('.seg-btn', {hasText: 'EN'}).click();
      await page.getByRole('button', {name: 'Switch to dark theme'}).click();
      await seeText(page.locator('#nav'), 'Investigations', 'English navigation');
    });

    await check('fits a phone screen without horizontal scrolling', async () => {
      const mobile = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, colorScheme: 'dark'});
      await mobile.addInitScript(reportCspViolations);
      const phone = await mobile.newPage();
      phone.setDefaultTimeout(8000);
      watch(phone, 'mobile');
      activePage = phone;
      try {
        await phone.goto(`${base}/#/overview`);
        await phone.locator('.kpis').waitFor();
        assert(await phone.locator('#mobile-nav').isVisible(), 'the bottom navigation is hidden');
        assert(!(await phone.locator('.sidebar').isVisible()), 'the sidebar is shown on a phone');
        for (const view of ['overview', 'investigations', 'events', 'datasets', 'rules', 'guide']) {
          await phone.locator(`#mobile-nav a[href="#/${view}"]`).tap();
          await phone.waitForURL(new RegExp(`#/${view}$`));
          await phone.locator(`.page-${view} .page-title`).waitFor();
          const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          assert(overflow <= 1, `${view} is ${overflow}px wider than the screen`);
        }
        await phone.locator('#mobile-nav a[href="#/investigations"]').tap();
        await phone.locator('.table-alerts .row-title').first().tap();
        await until(async () => {
          const box = await phone.locator('.drawer').boundingBox();
          return Boolean(box && box.x >= -1 && box.x + box.width <= 391) || JSON.stringify(box);
        }, 'the investigation drawer fits the screen');
      } finally {
        activePage = page;
        await mobile.close();
      }
    });

    await check('no console errors, uncaught exceptions, CSP violations or server errors', async () => {
      assert(!problems.length, problems.join('\n'));
    });
  } finally {
    await context.close();
    await stopServer(server);
  }
}

/* ------------------------------------------------------------------ README screenshots */
async function captureScreenshots(browser, work, folder) {
  const target = resolve(ROOT, folder);
  mkdirSync(target, {recursive: true});
  const server = await startServer(join(work, 'screenshots.sqlite3'));
  const options = {colorScheme: 'dark', reducedMotion: 'reduce', deviceScaleFactor: 2};
  const context = await browser.newContext({...options, viewport: {width: 1440, height: 900}});
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const shoot = async (name, on = page) => {
    await clearToasts(on);
    await on.mouse.move(1, 1);
    await on.evaluate(() => document.activeElement?.blur());
    await sleep(250);
    await on.screenshot({path: join(target, name)});
    console.log(`  saved ${join(folder, name)}`);
  };
  try {
    await page.goto(`${server.url}/`);
    await page.getByRole('button', {name: 'Load scenario'}).click();
    await page.locator('.chart-svg .chart-band').first().waitFor();
    await page.locator('#nav a[href="#/investigations"]').click();
    await page.locator('.table-alerts tbody tr', {hasText: ALERTS.success_after_failures.ip}).locator('.row-title').click();
    await page.locator('.drawer label.status-investigating').click();
    await page.locator('.drawer #notes').fill('Three failed sign-ins for ops.demo from 192.0.2.70, then a success at 09:32 UTC. '
      + 'Asked the account owner to confirm the sign-in; reviewing lab-auth-01 for new sessions.');
    await page.locator('.drawer').getByRole('button', {name: 'Save assessment'}).click();
    await page.locator('.drawer .history-item').waitFor();
    await page.locator('.drawer-body').evaluate(body => { body.scrollTop = 0; });
    await shoot('investigation.png');
    await page.keyboard.press('Escape');
    await page.locator('#nav a[href="#/overview"]').click();
    await page.locator('.chart-svg .chart-band').first().waitFor();
    await shoot('overview.png');
    await page.goto(`${server.url}/#/events?result=failure`);
    await page.locator('.table-events tbody tr').first().waitFor();
    await shoot('events.png');
    await page.locator('#nav a[href="#/rules"]').click();
    await page.locator('#setting-brute_force_threshold').fill('7');
    await page.locator('.rules-status', {hasText: 'With these values'}).waitFor();
    await shoot('rules.png');
    await page.locator('#nav a[href="#/overview"]').click();
    await page.locator('.seg-btn', {hasText: 'RU'}).click();
    await page.getByRole('button', {name: 'Включить светлую тему'}).click();
    await page.locator('.chart-svg .chart-band').first().waitFor();
    await shoot('overview-light-ru.png');

    const mobile = await browser.newContext({...options, viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
    const phone = await mobile.newPage();
    await phone.goto(`${server.url}/#/overview`);
    await phone.locator('.chart-svg .chart-band').first().waitFor();
    await shoot('mobile-overview.png', phone);
    await phone.locator('#mobile-nav a[href="#/investigations"]').tap();
    await phone.locator('.table-alerts .row-title').first().tap();
    await phone.locator('.drawer .timeline').waitFor();
    await shoot('mobile-investigation.png', phone);
    await mobile.close();
  } finally {
    await context.close();
    await stopServer(server);
  }
}

/* ------------------------------------------------------------------ main */
const work = mkdtempSync(join(tmpdir(), 'bluelens-browser-'));
const browser = await playwright[ENGINE].launch({headless: !HEADED});
let exitCode = 0;
try {
  console.log(`BlueLens browser check (${ENGINE} ${browser.version()})`);
  await runChecks(browser, work);
  const failed = results.filter(result => !result.ok).length;
  console.log(failed ? `\n${failed} of ${results.length} checks failed.` : `\nAll ${results.length} checks passed.`);
  exitCode = failed ? 1 : 0;
  if (!failed && SCREENSHOTS) {
    console.log('\nScreenshots');
    await captureScreenshots(browser, work, SCREENSHOTS);
  }
} catch (error) {
  console.error(error);
  exitCode = 1;
} finally {
  await browser.close();
  try { rmSync(work, {recursive: true, force: true}); } catch { /* a locked file on Windows is harmless */ }
}
process.exit(exitCode);
