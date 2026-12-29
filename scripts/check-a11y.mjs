import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { chromium } from 'playwright-core';

const require = createRequire(import.meta.url);
const axePath = require.resolve('axe-core/axe.min.js');
const axeSource = fs.readFileSync(axePath, 'utf8');

const PORT = Number(process.env.A11Y_PORT || 4173);
const BASE_URL = process.env.BASE_URL || `http://127.0.0.1:${PORT}`;
const MANAGED_SERVER = !process.env.BASE_URL;

function findSystemChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Wait for preview server to start
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server at ${url} did not respond within ${timeoutMs}ms`);
}

function startPreviewServer() {
  const viteBin = path.resolve(process.cwd(), 'node_modules/vite/bin/vite.js');
  const child = spawn(
    process.execPath,
    [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    { stdio: 'pipe' }
  );
  return child;
}

async function runAxe(page, screenName) {
  await page.waitForTimeout(250);
  await page.addScriptTag({ content: axeSource });
  const results = await page.evaluate(async () => {
    return await window.axe.run(document, {
      resultTypes: ['violations'],
    });
  });
  const violations = results.violations || [];
  if (violations.length > 0) {
    console.error(`\n[axe FAIL] ${screenName}: ${violations.length} violation(s)`);
    for (const v of violations) {
      console.error(`  - ${v.id} (${v.impact}): ${v.help}`);
      for (const n of v.nodes.slice(0, 5)) {
        console.error(`      target: ${n.target.join(', ')}`);
      }
    }
  } else {
    console.log(`[axe PASS] ${screenName}: 0 violations`);
  }
  return violations.map((v) => ({ screen: screenName, ...v }));
}

async function main() {
  let server;
  if (MANAGED_SERVER) {
    server = startPreviewServer();
    await waitForServer(BASE_URL);
  }

  const executablePath = findSystemChrome();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });

  const allViolations = [];
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      colorScheme: 'dark',
    });
    const page = await context.newPage();

    // Seed local state with 5 cards (legacy migration path populates IndexedDB automatically)
    await page.addInitScript(() => {
      if (!window.localStorage.getItem('cardpick.state.v1')) {
        window.localStorage.setItem(
          'cardpick.state.v1',
          JSON.stringify({
            version: 1,
            enabledCards: {
              axis: true,
              power: true,
              goldx: true,
              goldx_upi: true,
              millennia: true,
            },
            capUsage: {},
            resetDays: { axis: 15, power: 10, goldx: 1, goldx_upi: 1, millennia: 5 },
            channelByMerchant: {},
            recents: [],
            pins: [],
            customAliases: {},
            unmatchedSearches: [],
            theme: 'dark',
            installHintDismissed: true,
            onboardingDone: true,
            homeCoachMarksDone: true,
            setupChecklistDismissed: true,
          })
        );
      }
    });

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('.home-headline', { timeout: 10000 });

    // 1. Home
    allViolations.push(...(await runAxe(page, 'Home')));

    // 2. Cards
    await page.getByRole('button', { name: 'My cards' }).click();
    await page.waitForSelector('.cards-view', { timeout: 5000 });
    allViolations.push(...(await runAxe(page, 'Cards')));

    // 3. Add card sheet
    await page.getByRole('button', { name: /Add card/i }).first().click();
    await page.waitForSelector('[role="dialog"]', { timeout: 5000 });
    allViolations.push(...(await runAxe(page, 'Add card sheet')));

    // Close Add card sheet
    await page.getByRole('button', { name: 'Close' }).first().click();
    await page.waitForTimeout(200);

    // 4. Settings
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.waitForSelector('.settings-view', { timeout: 5000 });
    allViolations.push(...(await runAxe(page, 'Settings')));

    // 5. Privacy policy (dark & light)
    await page.goto(`${BASE_URL}/privacy.html`, { waitUntil: 'networkidle' });
    allViolations.push(...(await runAxe(page, 'Privacy policy (dark)')));
    await page.emulateMedia({ colorScheme: 'light' });
    allViolations.push(...(await runAxe(page, 'Privacy policy (light)')));

    await context.close();
  } finally {
    await browser.close();
    if (server) {
      server.kill('SIGTERM');
    }
  }

  if (allViolations.length > 0) {
    console.error(`\nTotal axe violations: ${allViolations.length}`);
    process.exit(1);
  }
  console.log('\nAll axe accessibility checks passed with 0 violations.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
