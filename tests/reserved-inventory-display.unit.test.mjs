import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupBrowserMocks } from './test-env.mjs';

setupBrowserMocks();
globalThis.__VITE_ENV__ = { VITE_API_URL: '/api/v1', VITE_USE_MOCK: 'false' };

import {
  formatOptionalNumberVi,
  parseOptionalFiniteNumber,
  sumOptionalNumbers,
} from '../shared/utils/format.js';
import {
  createInventoryRefetchController,
  isRbacForbiddenError,
} from '../shared/utils/inventory-refetch.js';

const { normalizeAdminInventoryError } = await import(
  '../apps/admin/src/services/admin-inventory.api.js'
);

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

const createDeferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const createFakeEventTarget = (initialProps = {}) => {
  const listeners = new Map();
  return {
    ...initialProps,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type) {
      const set = listeners.get(type);
      if (!set) return;
      for (const fn of [...set]) fn({ type });
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
  };
};

const createFakeTimers = () => {
  let nextId = 1;
  const intervals = new Map();
  return {
    setIntervalFn(fn, ms) {
      const id = nextId++;
      intervals.set(id, { fn, ms });
      return id;
    },
    clearIntervalFn(id) {
      intervals.delete(id);
    },
    tick() {
      for (const entry of [...intervals.values()]) {
        entry.fn();
      }
    },
    activeCount() {
      return intervals.size;
    },
  };
};

describe('Optional numeric formatting helpers (distinguish 0 vs missing/null)', () => {
  it('parseOptionalFiniteNumber preserves 0 and rejects null/undefined/blank/boolean/NaN', () => {
    assert.equal(parseOptionalFiniteNumber(0), 0);
    assert.equal(parseOptionalFiniteNumber('0'), 0);
    assert.equal(parseOptionalFiniteNumber(42), 42);
    assert.equal(parseOptionalFiniteNumber('1250'), 1250);
    assert.equal(parseOptionalFiniteNumber(null), null);
    assert.equal(parseOptionalFiniteNumber(undefined), null);
    assert.equal(parseOptionalFiniteNumber(''), null);
    assert.equal(parseOptionalFiniteNumber('   '), null);
    assert.equal(parseOptionalFiniteNumber(true), null);
    assert.equal(parseOptionalFiniteNumber(false), null);
    assert.equal(parseOptionalFiniteNumber(Number.NaN), null);
    assert.equal(parseOptionalFiniteNumber(Number.POSITIVE_INFINITY), null);
    assert.equal(parseOptionalFiniteNumber('abc'), null);
  });

  it('formatOptionalNumberVi renders "0" for 0 and "—" for missing/null/invalid', () => {
    assert.equal(formatOptionalNumberVi(0), '0');
    assert.equal(formatOptionalNumberVi('0'), '0');
    assert.equal(formatOptionalNumberVi(1234567), '1.234.567');
    assert.equal(formatOptionalNumberVi(null), '—');
    assert.equal(formatOptionalNumberVi(undefined), '—');
    assert.equal(formatOptionalNumberVi(''), '—');
    assert.equal(formatOptionalNumberVi(Number.NaN), '—');
  });

  it('sumOptionalNumbers returns 0 for empty/zero rows, null when all non-empty rows lack field', () => {
    assert.equal(sumOptionalNumbers([], (r) => r.reserved_qty), 0);
    assert.equal(
      sumOptionalNumbers([{ reserved_qty: 0 }, { reserved_qty: 0 }], (r) => r.reserved_qty),
      0
    );
    assert.equal(
      sumOptionalNumbers([{ reserved_qty: 2 }, { reserved_qty: 5 }], (r) => r.reserved_qty),
      7
    );
    assert.equal(
      sumOptionalNumbers([{ reserved_qty: null }, {}], (r) => r.reserved_qty),
      null
    );
    assert.equal(
      sumOptionalNumbers([{ reserved_qty: 3 }, { reserved_qty: null }], (r) => r.reserved_qty),
      3
    );
  });
});

describe('createInventoryRefetchController runtime lifecycle (REV-001, REV-002, REV-003)', () => {
  it('[REV-001] resets isRefreshing when non-silent request supersedes silent request and ignores late stale settle', async () => {
    const calls = [];
    let loading = false;
    let refreshing = false;

    const controller = createInventoryRefetchController({
      onLoadingChange: (v) => {
        loading = v;
      },
      onRefreshingChange: (v) => {
        refreshing = v;
      },
      fetcher: async ({ signal, silent, isCurrent }) => {
        const d = createDeferred();
        calls.push({ signal, silent, isCurrent, deferred: d });
        await d.promise;
      },
    });

    const pSilent = controller.run({ silent: true });
    assert.equal(calls.length, 1);
    assert.equal(refreshing, true);
    assert.equal(loading, false);
    assert.equal(controller.getState().inFlight, true);

    const pNonSilent = controller.run({ silent: false });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].signal.aborted, true);
    assert.equal(calls[0].isCurrent(), false);
    assert.equal(refreshing, false);
    assert.equal(loading, true);
    assert.equal(controller.getState().inFlight, true);

    // Complete the newer non-silent request BEFORE the stale silent one settles.
    calls[1].deferred.resolve();
    const resNew = await pNonSilent;
    assert.equal(resNew.status, 'ok');
    assert.equal(loading, false);
    assert.equal(refreshing, false);
    assert.equal(controller.getState().inFlight, false);

    // Now the stale silent request resolves late: must not flip flags or throw.
    calls[0].deferred.resolve();
    const resOld = await pSilent;
    assert.equal(resOld.status, 'aborted');
    assert.equal(loading, false);
    assert.equal(refreshing, false);
    assert.equal(controller.getState().inFlight, false);
  });

  it('never leaves inFlight, loading, or isRefreshing stuck after error or abort', async () => {
    let loading = false;
    let refreshing = false;
    let mode = 'error';

    const controller = createInventoryRefetchController({
      onLoadingChange: (v) => {
        loading = v;
      },
      onRefreshingChange: (v) => {
        refreshing = v;
      },
      fetcher: async () => {
        if (mode === 'error') throw new Error('Network boom');
        const abortErr = new Error('aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      },
    });

    const r1 = await controller.run({ silent: false });
    assert.equal(r1.status, 'error');
    assert.equal(loading, false);
    assert.equal(refreshing, false);
    assert.equal(controller.getState().inFlight, false);

    mode = 'abort';
    const r2 = await controller.run({ silent: true });
    assert.equal(r2.status, 'aborted');
    assert.equal(loading, false);
    assert.equal(refreshing, false);
    assert.equal(controller.getState().inFlight, false);
  });

  it('[REV-002] stops Admin polling immediately on RBAC 403 and distinguishes requiresMfa: true', async () => {
    const rbacErr = normalizeAdminInventoryError({
      response: {
        status: 403,
        data: { error: { code: 'INVENTORY_FORBIDDEN', message: 'Missing required admin permission' } },
      },
    });
    const mfaErr403 = normalizeAdminInventoryError({
      response: {
        status: 403,
        data: { error: { code: 'INVENTORY_FORBIDDEN', message: 'MFA step-up required' } },
      },
    });
    const mfaErr428 = normalizeAdminInventoryError({
      response: {
        status: 428,
        data: { error: { code: 'STEP_UP_REQUIRED', message: 'Please verify 2FA' } },
      },
    });

    assert.equal(isRbacForbiddenError(rbacErr), true);
    assert.equal(rbacErr.requiresMfa, false);
    assert.equal(isRbacForbiddenError(mfaErr403), false);
    assert.equal(mfaErr403.requiresMfa, true);
    assert.equal(isRbacForbiddenError(mfaErr428), false);
    assert.equal(mfaErr428.requiresMfa, true);

    let nowMs = 10000;
    let fetchCount = 0;
    let permissionDenied = false;
    let hasStepUp = true;
    const fakeWin = createFakeEventTarget();
    const fakeDoc = createFakeEventTarget({ visibilityState: 'visible' });
    const fakeTimers = createFakeTimers();

    const controller = createInventoryRefetchController({
      now: () => nowMs,
      windowTarget: fakeWin,
      documentTarget: fakeDoc,
      setIntervalFn: fakeTimers.setIntervalFn,
      clearIntervalFn: fakeTimers.clearIntervalFn,
      fetcher: async () => {
        fetchCount += 1;
        if (isRbacForbiddenError(rbacErr)) {
          permissionDenied = true;
          controller.stopAutoRefresh();
          throw rbacErr;
        }
      },
    });

    controller.startAutoRefresh({
      canRefresh: () => !permissionDenied && hasStepUp,
    });
    assert.equal(fakeTimers.activeCount(), 1);
    assert.equal(fakeWin.listenerCount('focus'), 1);
    assert.equal(fakeDoc.listenerCount('visibilitychange'), 1);

    // First poll triggers request which returns RBAC 403 -> polling must stop cleanly.
    fakeTimers.tick();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(fetchCount, 1);
    assert.equal(permissionDenied, true);
    assert.equal(fakeTimers.activeCount(), 0);
    assert.equal(fakeWin.listenerCount('focus'), 0);
    assert.equal(fakeDoc.listenerCount('visibilitychange'), 0);

    // Advance time past throttle and trigger everything again -> zero extra requests.
    nowMs += 60000;
    fakeTimers.tick();
    fakeWin.dispatch('focus');
    fakeDoc.dispatch('visibilitychange');
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(fetchCount, 1);
    assert.equal(hasStepUp, true);
  });

  it('[REV-003] blocks duplicate/hidden/throttled/debounced refetches and cleans up & remounts cleanly', async () => {
    let nowMs = 5000;
    let fetchCount = 0;
    const deferreds = [];
    const fakeWin = createFakeEventTarget();
    const fakeDoc = createFakeEventTarget({ visibilityState: 'visible' });
    const fakeTimers = createFakeTimers();

    const controller = createInventoryRefetchController({
      throttleMs: 3000,
      now: () => nowMs,
      windowTarget: fakeWin,
      documentTarget: fakeDoc,
      setIntervalFn: fakeTimers.setIntervalFn,
      clearIntervalFn: fakeTimers.clearIntervalFn,
      fetcher: async () => {
        fetchCount += 1;
        const d = createDeferred();
        deferreds.push(d);
        await d.promise;
      },
    });

    controller.startAutoRefresh();

    // Debounce window active: focus/visibility/poll must not fire early request.
    controller.setDebouncePending(true);
    fakeWin.dispatch('focus');
    fakeDoc.dispatch('visibilitychange');
    fakeTimers.tick();
    assert.equal(fetchCount, 0);

    // Initial debounced run fires.
    const p1 = controller.run({ silent: false });
    assert.equal(fetchCount, 1);
    assert.equal(controller.getState().debouncePending, false);

    // While in flight, focus/visibility/poll must not spawn duplicate requests.
    nowMs += 10000;
    fakeWin.dispatch('focus');
    fakeDoc.dispatch('visibilitychange');
    fakeTimers.tick();
    assert.equal(fetchCount, 1);

    deferreds[0].resolve();
    await p1;

    // Throttled right after completion (< 3000ms).
    nowMs += 1000;
    fakeWin.dispatch('focus');
    assert.equal(fetchCount, 1);

    // Hidden tab must not poll or refetch.
    nowMs += 5000;
    fakeDoc.visibilityState = 'hidden';
    fakeDoc.dispatch('visibilitychange');
    fakeTimers.tick();
    assert.equal(fetchCount, 1);

    // Visible tab after throttle allows silent refetch.
    fakeDoc.visibilityState = 'visible';
    fakeDoc.dispatch('visibilitychange');
    assert.equal(fetchCount, 2);
    deferreds[1].resolve();
    await new Promise((r) => setTimeout(r, 0));

    // Destroy cleans up listeners & timers; remount restores operation (React StrictMode).
    controller.destroy();
    assert.equal(fakeTimers.activeCount(), 0);
    assert.equal(fakeWin.listenerCount('focus'), 0);
    assert.equal(fakeDoc.listenerCount('visibilitychange'), 0);
    assert.equal(controller.getState().mounted, false);

    controller.mount();
    assert.equal(controller.getState().mounted, true);
    controller.startAutoRefresh();
    assert.equal(fakeTimers.activeCount(), 1);
    controller.destroy();
  });

  it('passes latest query/params via args and getArgs without stale closure', async () => {
    let nowMs = 1000;
    const seenArgs = [];
    const fakeWin = createFakeEventTarget();
    const fakeDoc = createFakeEventTarget({ visibilityState: 'visible' });
    const fakeTimers = createFakeTimers();

    const controller = createInventoryRefetchController({
      throttleMs: 3000,
      now: () => nowMs,
      windowTarget: fakeWin,
      documentTarget: fakeDoc,
      setIntervalFn: fakeTimers.setIntervalFn,
      clearIntervalFn: fakeTimers.clearIntervalFn,
      fetcher: async ({ args }) => {
        seenArgs.push(args);
      },
    });

    await controller.run({ silent: false, args: { page: 1, statusTab: 'ALL' } });
    controller.startAutoRefresh({ getArgs: () => ({ page: 1, statusTab: 'ALL' }) });

    // Re-register with updated query (mirrors filter/page change effect).
    controller.startAutoRefresh({ getArgs: () => ({ page: 2, statusTab: 'ACTIVE' }) });
    nowMs += 5000;
    fakeWin.dispatch('focus');
    await new Promise((r) => setTimeout(r, 0));

    nowMs += 5000;
    fakeDoc.dispatch('visibilitychange');
    await new Promise((r) => setTimeout(r, 0));

    nowMs += 5000;
    fakeTimers.tick();
    await new Promise((r) => setTimeout(r, 0));

    assert.deepEqual(seenArgs, [
      { page: 1, statusTab: 'ALL' },
      { page: 2, statusTab: 'ACTIVE' },
      { page: 2, statusTab: 'ACTIVE' },
      { page: 2, statusTab: 'ACTIVE' },
    ]);
    controller.destroy();
  });
});

describe('Integration wiring checks for Inventory pages, StockAdjustModal, and API contract', () => {
  it('Seller InventoryPage wires shared refetch controller, honest KPI subtitle, and optional reserved_qty', () => {
    const src = readRepoFile('apps/seller/src/features/inventory/pages/InventoryPage.jsx');
    assert.match(src, /createInventoryRefetchController/);
    assert.match(src, /controller\.setDebouncePending\(true\)/);
    assert.match(src, /controller\.run\(\{ silent: isSilent, args: queryParams \}\)/);
    assert.match(src, /getArgs: \(\) => queryParams/);
    assert.doesNotMatch(src, /latestQueryRef/);
    assert.doesNotMatch(src, /Tự động cập nhật khi phát sinh đơn hàng/);
    assert.match(src, /Tự làm mới mỗi 30 giây & khi quay lại tab/);
    assert.match(src, /sumOptionalNumbers\(items, \(i\) => i\?\.reserved_qty\)/);
    assert.match(src, /formatOptionalNumberVi\(item\.reserved_qty\)/);
    assert.doesNotMatch(src, /item\.reserved_qty \?\? 0/);
  });

  it('AdminInventoryReconciliationPage wires shared refetch controller, RBAC 403 handling, Access Denied UI, and KPI label', () => {
    const src = readRepoFile(
      'apps/admin/src/features/inventory/pages/AdminInventoryReconciliationPage.jsx'
    );
    assert.match(src, /createInventoryRefetchController/);
    assert.match(src, /isRbacForbiddenError\(err\)/);
    assert.match(src, /setPermissionDenied\(true\)/);
    assert.match(src, /controller\.stopAutoRefresh\(\)/);
    assert.match(src, /controller\.run\(\{ silent: false, args: requestParams \}\)/);
    assert.match(src, /getArgs: \(\) => requestParams/);
    assert.doesNotMatch(src, /latestParamsRef/);
    assert.match(src, /const visibleItems = isAuthorized \? items : EMPTY_ITEMS;/);
    assert.match(src, /Không có quyền truy cập/);
    assert.match(src, /if \(err\?\.requiresMfa\)[\s\S]*setStepUpToken\(''\);[\s\S]*setStepUpVerified\(false\);/);
    assert.doesNotMatch(src, /Đang giữ đơn \(trang này\)/);
    assert.doesNotMatch(src, /Lệnh đang giữ chỗ/);
    assert.match(src, /Tổng lượt SKU đang giữ \(trang này\)/);
    assert.match(src, /Cộng theo từng SKU — đơn nhiều SKU có thể lặp/);
    assert.match(src, /formatOptionalNumberVi\(row\.balance\?\.reserved_qty\)/);
    assert.match(src, /formatOptionalNumberVi\(row\.active_reservations\)/);
    assert.doesNotMatch(src, /row\.balance\?\.reserved_qty \?\? 0/);
    assert.doesNotMatch(src, /row\.active_reservations \?\? 0/);
  });

  it('Seller StockAdjustModal keeps managed total label and adjustment contract', () => {
    const src = readRepoFile('apps/seller/src/features/inventory/components/StockAdjustModal.jsx');
    assert.doesNotMatch(src, /Tổng tồn vật lý/);
    assert.match(src, /Tổng đang quản lý/);
    assert.match(src, /Tổng đang quản lý = Khả dụng \+ Đang giữ/);
    assert.match(src, /không đại diện cho tổng tồn vật lý thực tế/);
    assert.match(src, /parseOptionalFiniteNumber\(item\.reserved_qty\)/);
    assert.doesNotMatch(src, /item\.reserved_qty \?\? 0/);
    assert.match(src, /delta_available: delta,\s*reason: finalReason,\s*version: versionNum/);
  });

  it('Seller inventory API remains contract-faithful (no fake reservation data)', () => {
    const src = readRepoFile('apps/seller/src/features/inventory/services/seller-inventory.api.js');
    assert.doesNotMatch(src, /active_reservations/);
    assert.doesNotMatch(src, /\/reservations/);
  });
});
