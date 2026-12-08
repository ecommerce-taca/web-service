import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

const require = createRequire(import.meta.url);
const esbuild = require('../apps/buyer/node_modules/esbuild');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const waitForUrl = async (url, timeoutMs = 20000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Retry until ready
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
};

const startWorkspacePreview = (workspace, port) => {
  const child = spawn(
    process.platform === 'win32' ? 'cmd.exe' : 'npm',
    process.platform === 'win32'
      ? ['/c', 'npm', 'run', 'preview', '-w', workspace, '--', '--port', String(port), '--host', '127.0.0.1']
      : ['run', 'preview', '-w', workspace, '--', '--port', String(port), '--host', '127.0.0.1'],
    {
      cwd: ROOT_DIR,
      stdio: 'pipe',
    }
  );
  return child;
};

const stopProcess = (child) => {
  if (!child || child.killed) return;
  try {
    if (process.platform === 'win32' && child.pid) {
      spawn('taskkill', ['/pid', String(child.pid), '/f', '/t'], { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    // Ignore cleanup errors
  }
};

const runStrictModeHarnessServer = async () => {
  const entrySource = `
    import React, { StrictMode, useState } from 'react';
    import { createRoot } from 'react-dom/client';
    import ToastProvider from './shared/ui-components/src/components/ToastProvider.jsx';
    import { useToast } from './shared/ui-components/src/components/useToast.js';

    function RemoteProbe() {
      const { toast } = useToast();
      return (
        <div>
          <button
            id="trigger-toast"
            type="button"
            onClick={() => toast.success('StrictMode Toast OK', { title: 'StrictMode', duration: 0 })}
          >
            Trigger Toast
          </button>
        </div>
      );
    }

    function HarnessApp() {
      const [showOuter, setShowOuter] = useState(true);
      const [showInner, setShowInner] = useState(true);

      const content = showInner ? (
        <ToastProvider>
          <RemoteProbe />
        </ToastProvider>
      ) : (
        <div>Inner Unmounted</div>
      );

      return (
        <div>
          <button id="toggle-outer" type="button" onClick={() => setShowOuter((v) => !v)}>
            Toggle Outer
          </button>
          <button id="toggle-inner" type="button" onClick={() => setShowInner((v) => !v)}>
            Toggle Inner
          </button>
          {showOuter ? <ToastProvider>{content}</ToastProvider> : content}
        </div>
      );
    }

    createRoot(document.getElementById('root')).render(
      <StrictMode>
        <HarnessApp />
      </StrictMode>
    );
  `;

  const built = await esbuild.build({
    stdin: {
      contents: entrySource,
      resolveDir: ROOT_DIR,
      loader: 'jsx',
    },
    bundle: true,
    format: 'iife',
    write: false,
    define: {
      'process.env.NODE_ENV': '"development"',
    },
    jsx: 'automatic',
  });

  const jsCode = built.outputFiles[0].text;
  const html = `<!doctype html><html><body><div id="root"></div><script>${jsCode}</script></body></html>`;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    server,
    url: `http://127.0.0.1:${addr.port}/`,
  };
};

const children = [];
let browser = null;
let strictServer = null;

try {
  console.log('Starting Vite preview servers for buyer, seller, admin, shell...');
  children.push(startWorkspacePreview('@taca/buyer', 5174));
  children.push(startWorkspacePreview('@taca/seller', 5175));
  children.push(startWorkspacePreview('@taca/admin', 5176));
  children.push(startWorkspacePreview('@taca/shell', 5173));

  await Promise.all([
    waitForUrl('http://127.0.0.1:5174/'),
    waitForUrl('http://127.0.0.1:5175/'),
    waitForUrl('http://127.0.0.1:5176/'),
    waitForUrl('http://127.0.0.1:5173/'),
  ]);

  browser = await puppeteer.launch({ headless: true });

  // =========================================================================
  // SCENARIO 1: Buyer Standalone
  // =========================================================================
  {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[role="region"][aria-label="Thông báo hệ thống"]');

    const initialRegions = await page.$$eval(
      '[role="region"][aria-label="Thông báo hệ thống"]',
      (els) => els.map((el) => ({ children: el.children.length, live: el.getAttribute('aria-live') }))
    );
    assert.equal(initialRegions.length, 1, 'Buyer standalone must have exactly 1 Toast viewport');
    assert.equal(initialRegions[0].children, 0, 'Empty live region must remain mounted with 0 children');
    assert.equal(initialRegions[0].live, 'polite');

    await page.evaluate(() => {
      const store = window[Symbol.for('taca.toast.store.v1')];
      store.add({ type: 'success', title: 'Buyer Standalone', message: 'Toast từ Buyer độc lập', duration: 0 });
    });

    await page.waitForSelector('[role="status"]');
    const toastText = await page.$eval('[role="region"][aria-label="Thông báo hệ thống"]', (el) => el.textContent);
    assert.match(toastText, /Buyer Standalone/);
    assert.match(toastText, /Toast từ Buyer độc lập/);

    const viewportCountWithToast = await page.$$eval(
      '[role="region"][aria-label="Thông báo hệ thống"]',
      (els) => els.length
    );
    assert.equal(viewportCountWithToast, 1);

    await page.click('button[aria-label="Đóng thông báo"]');
    await page.waitForFunction(
      () => document.querySelectorAll('[role="region"][aria-label="Thông báo hệ thống"] [role="status"]').length === 0
    );

    const remainingRegionCount = await page.$$eval(
      '[role="region"][aria-label="Thông báo hệ thống"]',
      (els) => els.length
    );
    assert.equal(remainingRegionCount, 1, 'Live region must stay mounted after dismissing toast');
    assert.deepEqual(pageErrors, []);
    await page.close();
    console.log('✔ Scenario 1 PASS: Buyer standalone verified in Chromium');
  }

  // =========================================================================
  // SCENARIO 2: Shell + Remote (Module Federation)
  // =========================================================================
  {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[role="region"][aria-label="Thông báo hệ thống"]');

    const countAtBuyerRoute = await page.$$eval(
      '[role="region"][aria-label="Thông báo hệ thống"]',
      (els) => els.length
    );
    assert.equal(countAtBuyerRoute, 1, 'Shell + Buyer Remote must render exactly 1 Toast viewport');

    await page.evaluate(() => {
      const store = window[Symbol.for('taca.toast.store.v1')];
      store.add({ type: 'error', title: 'MF Remote Toast', message: 'Thông báo từ Remote trong Shell', duration: 0 });
    });

    await page.waitForSelector('[role="alert"]');

    // Navigate to /seller inside Shell (unmounts Buyer remote, mounts Seller remote)
    await page.evaluate(() => {
      window.history.pushState({}, '', '/seller');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await page.waitForFunction(() => window.location.pathname.startsWith('/seller'));
    await new Promise((r) => setTimeout(r, 800));

    const countAfterRouteSwitch = await page.$$eval(
      '[role="region"][aria-label="Thông báo hệ thống"]',
      (els) => els.length
    );
    assert.equal(countAfterRouteSwitch, 1, 'Owner must stay single after remote unmount/route switch');

    const alertTextAfterSwitch = await page.$eval('[role="alert"]', (el) => el.textContent);
    assert.match(alertTextAfterSwitch, /MF Remote Toast/);

    await page.click('button[aria-label="Đóng thông báo"]');
    await page.waitForFunction(() => document.querySelectorAll('[role="alert"]').length === 0);
    assert.deepEqual(pageErrors, []);
    await page.close();
    console.log('✔ Scenario 2 PASS: Shell + Remote Module Federation verified in Chromium');
  }

  // =========================================================================
  // SCENARIO 3: React StrictMode (mount/unmount/remount + owner takeover)
  // =========================================================================
  {
    const harness = await runStrictModeHarnessServer();
    strictServer = harness.server;

    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(harness.url, { waitUntil: 'networkidle0' });
    await page.waitForSelector('#trigger-toast');

    // Initial mount under React 18 development StrictMode
    const regionsInitial = await page.$$eval(
      '[role="region"][aria-label="Thông báo hệ thống"]',
      (els) => els.length
    );
    assert.equal(regionsInitial, 1, 'StrictMode double-mount must still yield exactly 1 viewport');

    // Trigger toast via useToast()
    await page.click('#trigger-toast');
    await page.waitForSelector('[role="status"]');
    const toastText = await page.$eval('[role="status"]', (el) => el.textContent);
    assert.match(toastText, /StrictMode Toast OK/);

    // Unmount Outer ToastProvider -> Inner ToastProvider must take over ownership seamlessly
    await page.click('#toggle-outer');
    await page.waitForFunction(() => {
      const regions = document.querySelectorAll('[role="region"][aria-label="Thông báo hệ thống"]');
      const statuses = document.querySelectorAll('[role="status"]');
      return regions.length === 1 && statuses.length === 1;
    });

    // Remount Outer ToastProvider -> still only 1 viewport (Inner stays owner, no duplicate)
    await page.click('#toggle-outer');
    await new Promise((r) => setTimeout(r, 100));
    const regionsAfterRemount = await page.$$eval(
      '[role="region"][aria-label="Thông báo hệ thống"]',
      (els) => els.length
    );
    assert.equal(regionsAfterRemount, 1, 'Remounting outer provider must not create a duplicate viewport');

    // Dismiss toast via button click
    await page.click('button[aria-label="Đóng thông báo"]');
    await page.waitForFunction(() => document.querySelectorAll('[role="status"]').length === 0);

    assert.deepEqual(pageErrors, []);
    await page.close();
    console.log('✔ Scenario 3 PASS: React StrictMode mount/unmount/remount & owner takeover verified in Chromium');
  }
} finally {
  if (browser) await browser.close();
  if (strictServer) strictServer.close();
  for (const child of children) {
    stopProcess(child);
  }
}
