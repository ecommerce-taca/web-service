import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AxiosError } from 'axios';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { notificationApi } = await import('../shared/utils/notification.api.js');
const { createNotificationSessionManager, bindNotificationEffect } = await import(
  '../shared/utils/useNotifications.js'
);
const { isCancellation } = await import('../shared/utils/error-normalizer.js');

describe('Batch 1 – NEW-10 Notification AbortSignal, Session Lifecycle & Hook Transitions', () => {
  const originalAdapter = apiClient.defaults.adapter;
  let latestState;

  beforeEach(() => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
    latestState = null;
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    storage.clear();
  });

  it('notificationApi forwards AbortSignal to apiClient for getUnreadCount, getNotifications, markRead, and markAllRead', async () => {
    const seenSignals = [];
    let markAdapterEntered;
    const waitAdapterEnter = () =>
      new Promise((resolve) => {
        markAdapterEntered = resolve;
      });

    apiClient.defaults.adapter = (config) => {
      seenSignals.push({ url: config.url, signal: config.signal });
      markAdapterEntered?.();
      return new Promise((_resolve, reject) => {
        if (config.signal?.aborted) {
          reject(new AxiosError('canceled', 'ERR_CANCELED', config));
          return;
        }
        config.signal?.addEventListener('abort', () => {
          reject(new AxiosError('canceled', 'ERR_CANCELED', config));
        });
      });
    };

    const c1 = new AbortController();
    const entered1 = waitAdapterEnter();
    const p1 = notificationApi.getUnreadCount({ signal: c1.signal });
    await entered1;
    c1.abort();
    await assert.rejects(() => p1, (err) => isCancellation(err));

    const c2 = new AbortController();
    const entered2 = waitAdapterEnter();
    const p2 = notificationApi.getNotifications({ page: 1, size: 15, signal: c2.signal });
    await entered2;
    c2.abort();
    await assert.rejects(() => p2, (err) => isCancellation(err));

    const c3 = new AbortController();
    const entered3 = waitAdapterEnter();
    const p3 = notificationApi.markRead('n-1', { signal: c3.signal });
    await entered3;
    c3.abort();
    await assert.rejects(() => p3, (err) => isCancellation(err));

    const c4 = new AbortController();
    const entered4 = waitAdapterEnter();
    const p4 = notificationApi.markAllRead(undefined, { signal: c4.signal });
    await entered4;
    c4.abort();
    await assert.rejects(() => p4, (err) => isCancellation(err));

    assert.equal(seenSignals.length, 4);
    assert.ok(seenSignals.every((s) => s.signal instanceof AbortSignal && s.signal.aborted === true));
  });

  it('hook lifecycle: logout aborts pending GET requests and clears notifications, unreadCount, loading, and error', async () => {
    const capturedSignals = [];
    let resolveList;
    let resolveUnread;

    const mockApi = {
      getUnreadCount: ({ signal }) => {
        capturedSignals.push({ op: 'unread', signal });
        return new Promise((r) => {
          resolveUnread = r;
        });
      },
      getNotifications: ({ signal }) => {
        capturedSignals.push({ op: 'list', signal });
        return new Promise((r) => {
          resolveList = r;
        });
      },
      markRead: async () => ({}),
      markAllRead: async () => ({}),
    };

    const manager = createNotificationSessionManager({
      api: mockApi,
      onStateChange: (next) => {
        latestState = next;
      },
    });

    // Effect 1: User A mounts / enables
    const cleanupA = bindNotificationEffect({
      manager,
      enabled: true,
      accountKey: 'user-A',
    });
    await new Promise((r) => setTimeout(r, 15));

    const listPromise = manager.fetchList();
    assert.equal(latestState.loading, true);
    assert.equal(capturedSignals.length, 2);
    assert.equal(capturedSignals[0].signal.aborted, false);
    assert.equal(capturedSignals[1].signal.aborted, false);

    // Effect 2: User logs out -> cleanup aborts both pending requests immediately
    cleanupA();
    assert.equal(capturedSignals[0].signal.aborted, true);
    assert.equal(capturedSignals[1].signal.aborted, true);

    const cleanupLoggedOut = bindNotificationEffect({
      manager,
      enabled: false,
      accountKey: null,
    });
    await new Promise((r) => setTimeout(r, 15));

    assert.deepEqual(latestState, {
      notifications: [],
      unreadCount: 0,
      loading: false,
      error: '',
    });

    // Late resolution of old aborted requests must not touch state
    resolveUnread({ data: { unread_count: 88 } });
    resolveList({
      data: [{ notification_id: 'old-1', title: 'Cũ', read: false }],
      meta: { unread_count: 88 },
    });
    await listPromise;

    assert.deepEqual(latestState, {
      notifications: [],
      unreadCount: 0,
      loading: false,
      error: '',
    });
    cleanupLoggedOut();
  });

  it('hook lifecycle: rapid logout -> login before setTimeout(0) fires STILL resets Account A state and loads Account B', async () => {
    let userCall = 0;
    const mockApi = {
      getUnreadCount: async () => {
        userCall += 1;
        return { data: { unread_count: userCall === 1 ? 9 : 2 } };
      },
      getNotifications: async () => ({
        data: [{ notification_id: 'n-a1', title: 'Thông báo của A', read: false }],
        meta: { unread_count: 9 },
      }),
      markRead: async () => ({}),
      markAllRead: async () => ({}),
    };

    const manager = createNotificationSessionManager({
      api: mockApi,
      onStateChange: (next) => {
        latestState = next;
      },
    });

    // User A logs in & loads notifications
    const cleanup1 = bindNotificationEffect({ manager, enabled: true, accountKey: 'user-A' });
    await new Promise((r) => setTimeout(r, 15));
    await manager.fetchList();
    assert.equal(latestState.notifications.length, 1);
    assert.equal(latestState.unreadCount, 9);

    // User logs out -> effect runs -> IMMEDIATELY logs back in as User B in same tick (clearTimeout cancels logout timer!)
    cleanup1();
    const cleanup2 = bindNotificationEffect({ manager, enabled: false, accountKey: null });
    cleanup2(); // clearTimeout(timer) happens BEFORE timer(0) of enabled=false ran!
    const cleanup3 = bindNotificationEffect({ manager, enabled: true, accountKey: 'user-B' });

    await new Promise((r) => setTimeout(r, 20));

    // Must NOT contain User A's notification; must show User B's unreadCount (2)
    assert.deepEqual(latestState.notifications, []);
    assert.equal(latestState.unreadCount, 2);
    assert.equal(latestState.error, '');
    cleanup3();
  });

  it('hook lifecycle: direct A -> B account switch in same tab without unmount aborts A and fetches B cleanly', async () => {
    let resolveUserAList;
    let listSignalA;
    let unreadCall = 0;

    const mockApi = {
      getUnreadCount: async () => {
        unreadCall += 1;
        return { data: { unread_count: unreadCall === 1 ? 10 : 4 } };
      },
      getNotifications: ({ signal }) => {
        listSignalA = signal;
        return new Promise((r) => {
          resolveUserAList = r;
        });
      },
      markRead: async () => ({}),
      markAllRead: async () => ({}),
    };

    const manager = createNotificationSessionManager({
      api: mockApi,
      onStateChange: (next) => {
        latestState = next;
      },
    });

    const cleanupA = bindNotificationEffect({ manager, enabled: true, accountKey: 'user-A' });
    await new Promise((r) => setTimeout(r, 15));
    const pendingAList = manager.fetchList();
    assert.equal(listSignalA.aborted, false);

    // Switch directly A -> B without passing through enabled=false or unmounting
    cleanupA();
    const cleanupB = bindNotificationEffect({ manager, enabled: true, accountKey: 'user-B' });
    await new Promise((r) => setTimeout(r, 15));

    assert.equal(listSignalA.aborted, true);
    assert.equal(latestState.unreadCount, 4);
    assert.deepEqual(latestState.notifications, []);

    resolveUserAList({
      data: [{ notification_id: 'secret-a', title: 'Secret A', read: false }],
      meta: { unread_count: 10 },
    });
    await pendingAList;

    assert.deepEqual(latestState.notifications, []);
    assert.equal(latestState.unreadCount, 4);
    cleanupB();
  });

  it('aborts and ignores in-flight markRead and markAllRead mutations when logout happens before completion', async () => {
    let resolveMarkRead;
    let resolveMarkAll;
    let markReadSignal;
    let markAllSignal;

    const mockApi = {
      getUnreadCount: async () => ({ data: { unread_count: 2 } }),
      getNotifications: async () => ({
        data: [
          { notification_id: 'n-1', title: 'One', read: false },
          { notification_id: 'n-2', title: 'Two', read: false },
        ],
        meta: { unread_count: 2 },
      }),
      markRead: (_id, { signal }) => {
        markReadSignal = signal;
        return new Promise((r) => {
          resolveMarkRead = r;
        });
      },
      markAllRead: (_before, { signal }) => {
        markAllSignal = signal;
        return new Promise((r) => {
          resolveMarkAll = r;
        });
      },
    };

    const manager = createNotificationSessionManager({
      api: mockApi,
      onStateChange: (next) => {
        latestState = next;
      },
    });

    manager.syncSession({ enabled: true, accountKey: 'user-A' });
    await manager.fetchList();

    const pRead = manager.markRead('n-1');
    const pAll = manager.markAllRead();
    assert.equal(markReadSignal.aborted, false);
    assert.equal(markAllSignal.aborted, false);

    // Logout while both markRead & markAllRead are pending
    manager.syncSession({ enabled: false, accountKey: undefined });
    assert.equal(markReadSignal.aborted, true);
    assert.equal(markAllSignal.aborted, true);

    resolveMarkRead({ data: { notification_id: 'n-1', read: true } });
    resolveMarkAll({ data: { marked_count: 2 } });
    await Promise.all([pRead, pAll]);

    assert.deepEqual(latestState, {
      notifications: [],
      unreadCount: 0,
      loading: false,
      error: '',
    });
  });

  it('verifies Buyer Header, AdminHeader, and SellerHeader pass accountKey to useNotifications (wiring check)', () => {
    for (const relPath of [
      'apps/buyer/src/components/layout/Header.jsx',
      'apps/admin/src/components/layout/AdminHeader.jsx',
      'apps/seller/src/components/layout/SellerHeader.jsx',
    ]) {
      const src = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
      assert.match(src, /useNotifications\(Boolean\(user\),\s*user\?\.id/);
    }
  });
});
