import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AxiosError } from 'axios';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { reviewApi } = await import('../apps/buyer/src/features/account/services/review.api.js');
const { getSafeErrorMessage, isCancellation } = await import(
  '../shared/utils/error-normalizer.js'
);
const { getGlobalToastStore } = await import(
  '../shared/ui-components/src/components/toastStore.js'
);

const makeAxiosRejection = (config, status, data, code = 'ERR_BAD_REQUEST') =>
  new AxiosError(
    `Request failed with status code ${status}`,
    code,
    config,
    {},
    status > 0
      ? {
          status,
          statusText: String(status),
          headers: {},
          config,
          data,
        }
      : undefined
  );

describe('Phase 4 Batch 3B – PH4-07 ReviewsPage ConfirmDialog', () => {
  const originalAdapter = apiClient.defaults.adapter;
  const toastStore = getGlobalToastStore();

  beforeEach(() => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
    storage.setItem('taca_access_token', 'buyer-jwt');
    toastStore.clear();
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    storage.clear();
    toastStore.clear();
  });

  it('handler simulation + real deleteReview API: cancel does not call API; confirm prevents double-submit and updates list + emits 1 success toast', async () => {
    let apiCalls = 0;
    let resolveDelete;
    let markAdapterEntered;
    const adapterEntered = new Promise((r) => {
      markAdapterEntered = r;
    });
    apiClient.defaults.adapter = async (config) => {
      apiCalls += 1;
      markAdapterEntered();
      await new Promise((r) => {
        resolveDelete = r;
      });
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: { data: { deleted: true } },
      };
    };

    let reviews = [
      { id: 'rv-1', version: 2, name: 'Tai nghe Sony', variant: 'Đen' },
      { id: 'rv-2', version: 1, name: 'Bàn phím cơ', variant: 'Trắng' },
    ];
    let deleteTargetReview = reviews[0];
    let deletingReview = false;
    let deletingRef = false;
    let isMounted = true;

    // 1. Cancel closes dialog without calling API
    const onClose = () => {
      if (!deletingReview) deleteTargetReview = null;
    };
    onClose();
    assert.equal(deleteTargetReview, null);
    assert.equal(apiCalls, 0);

    // 2. Open with target review and confirm twice -> only 1 API call
    deleteTargetReview = reviews[0];
    const handleConfirmDelete = async () => {
      if (!deleteTargetReview || deletingRef) return;
      const target = deleteTargetReview;
      deletingRef = true;
      deletingReview = true;
      try {
        await reviewApi.deleteReview(target.id, { version: target.version });
        if (!isMounted) return;
        reviews = reviews.filter((r) => r.id !== target.id);
        deleteTargetReview = null;
        toastStore.add({ type: 'success', message: 'Đã xóa đánh giá.' });
      } catch (err) {
        if (!isMounted) return;
        if (!isCancellation(err)) {
          toastStore.add({
            type: 'error',
            message: getSafeErrorMessage(err, 'Không thể xóa đánh giá. Vui lòng thử lại.'),
          });
        }
      } finally {
        deletingRef = false;
        if (isMounted) deletingReview = false;
      }
    };

    const p1 = handleConfirmDelete();
    const p2 = handleConfirmDelete(); // double-submit while in flight
    assert.equal(deletingReview, true);
    await adapterEntered;
    assert.equal(apiCalls, 1);

    resolveDelete();
    await Promise.all([p1, p2]);

    assert.equal(deletingReview, false);
    assert.equal(deleteTargetReview, null);
    assert.deepEqual(
      reviews.map((r) => r.id),
      ['rv-2']
    );
    const toasts = toastStore.getSnapshot().toasts;
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].type, 'success');
  });

  it('failure keeps dialog open for retry, masks raw backend errors, and skips cancellation', async () => {
    let shouldFail = true;
    apiClient.defaults.adapter = async (config) => {
      if (shouldFail) {
        throw makeAxiosRejection(config, 500, {
          error: { code: 'UNKNOWN_DB_ERR', message: 'SQLSTATE[23503]: foreign key violation' },
        });
      }
      return { status: 200, statusText: 'OK', headers: {}, config, data: { data: { deleted: true } } };
    };

    let reviews = [{ id: 'rv-1', version: 1, name: 'Sản phẩm A' }];
    let deleteTargetReview = reviews[0];
    let deletingReview = false;

    const runDelete = async () => {
      if (!deleteTargetReview || deletingReview) return;
      const target = deleteTargetReview;
      deletingReview = true;
      try {
        await reviewApi.deleteReview(target.id, { version: target.version });
        reviews = reviews.filter((r) => r.id !== target.id);
        deleteTargetReview = null;
        toastStore.add({ type: 'success', message: 'Đã xóa đánh giá.' });
      } catch (err) {
        if (!isCancellation(err)) {
          toastStore.add({
            type: 'error',
            message: getSafeErrorMessage(err, 'Không thể xóa đánh giá. Vui lòng thử lại.'),
          });
        }
      } finally {
        deletingReview = false;
      }
    };

    // Failure keeps dialog open and review intact, no raw leak
    await runDelete();
    assert.equal(deleteTargetReview?.id, 'rv-1');
    assert.equal(reviews.length, 1);
    let toasts = toastStore.getSnapshot().toasts;
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].type, 'error');
    assert.doesNotMatch(toasts[0].message, /SQLSTATE|foreign key/i);

    // Cancellation emits no toast and keeps dialog open
    toastStore.clear();
    apiClient.defaults.adapter = async () => {
      throw new AxiosError('canceled', 'ERR_CANCELED');
    };
    await runDelete();
    assert.equal(toastStore.getSnapshot().toasts.length, 0);
    assert.equal(deleteTargetReview?.id, 'rv-1');

    // Retry succeeds
    shouldFail = false;
    apiClient.defaults.adapter = async (config) => ({
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
      data: { data: { deleted: true } },
    });
    await runDelete();
    assert.equal(deleteTargetReview, null);
    assert.equal(reviews.length, 0);
    toasts = toastStore.getSnapshot().toasts;
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].type, 'success');
  });

  it('unmount guard prevents post-unmount state updates during in-flight delete', async () => {
    let resolveDelete;
    let markAdapterEntered;
    const adapterEntered = new Promise((r) => {
      markAdapterEntered = r;
    });
    apiClient.defaults.adapter = async (config) => {
      markAdapterEntered();
      await new Promise((r) => {
        resolveDelete = r;
      });
      return { status: 200, statusText: 'OK', headers: {}, config, data: { data: { deleted: true } } };
    };

    let isMounted = true;
    let stateUpdatesAfterUnmount = 0;
    let deleteTargetReview = { id: 'rv-9', version: 1, name: 'Test' };

    const handleConfirm = async () => {
      try {
        await reviewApi.deleteReview(deleteTargetReview.id, { version: deleteTargetReview.version });
        if (!isMounted) return;
        stateUpdatesAfterUnmount += 1;
        toastStore.add({ type: 'success', message: 'Đã xóa đánh giá.' });
      } catch {
        if (!isMounted) return;
        stateUpdatesAfterUnmount += 1;
      }
    };

    const pending = handleConfirm();
    await adapterEntered;
    isMounted = false; // simulate unmount before API resolves
    resolveDelete();
    await pending;

    assert.equal(stateUpdatesAfterUnmount, 0);
    assert.equal(toastStore.getSnapshot().toasts.length, 0);
  });

  it('ReviewsPage.jsx wires ConfirmDialog and preserves AdminCategoriesPage.jsx inline archive prompt (source assertions)', () => {
    const reviewsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/buyer/src/features/account/pages/ReviewsPage.jsx'),
      'utf8'
    );
    assert.match(reviewsSrc, /ConfirmDialog/);
    assert.match(reviewsSrc, /tone="danger"/);
    assert.match(reviewsSrc, /deleteTargetReview/);
    assert.match(reviewsSrc, /deletingReview/);
    assert.match(reviewsSrc, /isMountedRef/);
    assert.match(reviewsSrc, /toast\.success\('Đã xóa đánh giá\.'\)/);
    assert.match(reviewsSrc, /toast\.error\(getSafeErrorMessage\(/);
    assert.match(reviewsSrc, /isCancellation\(err\)/);
    assert.doesNotMatch(reviewsSrc, /confirmDeleteId/);

    const categoriesSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/admin/src/features/categories/pages/AdminCategoriesPage.jsx'),
      'utf8'
    );
    assert.match(categoriesSrc, /showArchivePrompt/);
    assert.match(categoriesSrc, /archiveReason/);
  });
});
