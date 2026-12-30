import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupBrowserMocks } from './test-env.mjs';

setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { isCancellation } = await import('../shared/utils/error-normalizer.js');
const {
  uploadKycDocumentFile,
  getOnboardingProgress,
  getKycDocuments,
  clearOnboardingInFlight,
  loadOnboardingBundle,
  deleteAndRefreshKycDocuments,
} = await import('../apps/seller/src/services/seller-shop.api.js');

const createDeferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

const makeSampleFile = () => {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  return {
    name: 'gpdkkd.png',
    type: 'image/png',
    size: bytes.byteLength,
    arrayBuffer: async () => bytes.buffer,
  };
};

describe('Seller KYC uploadKycDocumentFile flow', () => {
  let originalPost;
  let originalGet;
  let originalFetch;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('taca_mock_mode', 'false');
    originalPost = apiClient.post;
    originalGet = apiClient.get;
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    apiClient.post = originalPost;
    apiClient.get = originalGet;
    globalThis.fetch = originalFetch;
    localStorage.clear();
  });

  it('Mock mode preserves mock upload behavior without calling real fetch PUT', async () => {
    localStorage.setItem('taca_mock_mode', 'true');
    let fetchCalled = false;
    globalThis.fetch = async () => {
      fetchCalled = true;
      throw new Error('fetch should not be called in mock mode');
    };

    const docs = await uploadKycDocumentFile(makeSampleFile(), 'BUSINESS_REGISTRATION');
    assert.equal(fetchCalled, false);
    assert.ok(Array.isArray(docs));
    assert.ok(docs.some((d) => d.original_file_name === 'gpdkkd.png'));
  });

  it('Live mode uploads binary via PUT with required headers then calls complete exactly once', async () => {
    const events = [];
    const file = makeSampleFile();

    apiClient.post = async (url, body) => {
      events.push({ type: 'api', url, body });
      if (url === '/seller/onboarding/kyc/documents/presign') {
        return {
          data: {
            document_id: 'doc-123',
            object_key: 'private/kyc/shop-1/doc-123.png',
            upload_url: 'https://s3.taca-test.local/kyc-bucket/private/kyc/shop-1/doc-123.png?X-Amz-Signature=abc',
            required_headers: {
              'Content-Type': 'image/png',
              'x-content-sha256': body.sha256,
            },
          },
        };
      }
      if (url === '/seller/onboarding/kyc/documents/complete') {
        return { data: { document_id: 'doc-123', status: 'UPLOADED' } };
      }
      throw new Error(`Unexpected POST: ${url}`);
    };
    apiClient.get = async (url) => {
      events.push({ type: 'get', url });
      return { data: { kyc_documents: [{ id: 'doc-123', status: 'UPLOADED' }] } };
    };
    globalThis.fetch = async (url, init) => {
      events.push({ type: 'fetch', url, method: init.method, body: init.body, headers: init.headers });
      return { ok: true, status: 200 };
    };

    const docs = await uploadKycDocumentFile(file, 'BUSINESS_REGISTRATION');
    assert.deepEqual(docs, [{ id: 'doc-123', status: 'UPLOADED' }]);

    const callOrder = events.map((e) => `${e.type}:${e.url || ''}`);
    assert.equal(callOrder[0], 'api:/seller/onboarding/kyc/documents/presign');
    assert.equal(
      callOrder[1],
      'fetch:https://s3.taca-test.local/kyc-bucket/private/kyc/shop-1/doc-123.png?X-Amz-Signature=abc'
    );
    assert.equal(callOrder[2], 'api:/seller/onboarding/kyc/documents/complete');
    assert.equal(callOrder[3], 'get:/seller/onboarding');

    const putEvent = events[1];
    assert.equal(putEvent.method, 'PUT');
    assert.equal(putEvent.body, file);
    assert.equal(putEvent.headers['Content-Type'], 'image/png');
    assert.ok(putEvent.headers['x-content-sha256']);

    const completeCalls = events.filter((e) => e.url === '/seller/onboarding/kyc/documents/complete');
    assert.equal(completeCalls.length, 1);
  });

  it('Live mode throws and skips complete when presign returns missing upload_url', async () => {
    let completeCalled = false;
    let fetchCalled = false;
    apiClient.post = async (url) => {
      if (url.endsWith('/presign')) {
        return { data: { document_id: 'doc-1', object_key: 'private/kyc/a.png', upload_url: '' } };
      }
      if (url.endsWith('/complete')) completeCalled = true;
      return {};
    };
    globalThis.fetch = async () => {
      fetchCalled = true;
      return { ok: true, status: 200 };
    };

    await assert.rejects(() => uploadKycDocumentFile(makeSampleFile(), 'BUSINESS_REGISTRATION'));
    assert.equal(fetchCalled, false);
    assert.equal(completeCalled, false);
  });

  it('Live mode throws and skips PUT/complete when presign returns mock storage.example URL', async () => {
    let completeCalled = false;
    let fetchCalled = false;
    apiClient.post = async (url) => {
      if (url.endsWith('/presign')) {
        return {
          data: {
            document_id: 'doc-1',
            object_key: 'private/kyc/a.png',
            upload_url: 'https://storage.example/mock-upload/01912f',
          },
        };
      }
      if (url.endsWith('/complete')) completeCalled = true;
      return {};
    };
    globalThis.fetch = async () => {
      fetchCalled = true;
      return { ok: true, status: 200 };
    };

    await assert.rejects(() => uploadKycDocumentFile(makeSampleFile(), 'BUSINESS_REGISTRATION'));
    assert.equal(fetchCalled, false);
    assert.equal(completeCalled, false);
  });

  it('Live mode does not call complete when PUT returns HTTP 4xx/5xx or status 0', async () => {
    for (const badRes of [
      { ok: false, status: 403 },
      { ok: false, status: 500 },
      { ok: false, status: 0 },
    ]) {
      let completeCalled = false;
      apiClient.post = async (url) => {
        if (url.endsWith('/presign')) {
          return {
            data: {
              document_id: 'doc-1',
              object_key: 'private/kyc/a.png',
              upload_url: 'https://s3.taca-test.local/bucket/a.png',
            },
          };
        }
        if (url.endsWith('/complete')) completeCalled = true;
        return {};
      };
      globalThis.fetch = async () => badRes;

      await assert.rejects(() => uploadKycDocumentFile(makeSampleFile(), 'BUSINESS_REGISTRATION'));
      assert.equal(completeCalled, false, `complete must not run for status ${badRes.status}`);
    }
  });

  it('Live mode does not call complete when PUT throws network/CORS TypeError', async () => {
    let completeCalled = false;
    apiClient.post = async (url) => {
      if (url.endsWith('/presign')) {
        return {
          data: {
            document_id: 'doc-1',
            object_key: 'private/kyc/a.png',
            upload_url: 'https://s3.taca-test.local/bucket/a.png',
          },
        };
      }
      if (url.endsWith('/complete')) completeCalled = true;
      return {};
    };
    globalThis.fetch = async () => {
      throw new TypeError('Failed to fetch');
    };

    await assert.rejects(() => uploadKycDocumentFile(makeSampleFile(), 'BUSINESS_REGISTRATION'));
    assert.equal(completeCalled, false);
  });

  it('Live mode rejects when complete API fails (so UI never reports success)', async () => {
    apiClient.post = async (url) => {
      if (url.endsWith('/presign')) {
        return {
          data: {
            document_id: 'doc-1',
            object_key: 'private/kyc/a.png',
            upload_url: 'https://s3.taca-test.local/bucket/a.png',
          },
        };
      }
      if (url.endsWith('/complete')) {
        throw new Error('VERIFICATION_FAILED');
      }
      return {};
    };
    globalThis.fetch = async () => ({ ok: true, status: 200 });

    await assert.rejects(() => uploadKycDocumentFile(makeSampleFile(), 'BUSINESS_REGISTRATION'));
  });

  it('Admin KycReviewModal guards unreachable storage.example URLs without hardcoding MinIO', () => {
    const modalSrc = readRepoFile('apps/admin/src/features/kyc/components/KycReviewModal.jsx');
    assert.match(modalSrc, /isUnavailableDownloadUrl/);
    assert.match(modalSrc, /Chưa thể xem tài liệu/);
    assert.doesNotMatch(modalSrc, /localhost:9000|minio:9000/i);
  });
});

describe('Batch 5A — Seller onboarding & KYC request deduplication (issue #20 FE)', () => {
  let originalGet;
  let originalPost;
  let originalFetch;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('taca_mock_mode', 'false');
    localStorage.setItem('taca_user', JSON.stringify({ id: 'seller-a', roles: ['SELLER'] }));
    clearOnboardingInFlight();
    originalGet = apiClient.get;
    originalPost = apiClient.post;
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    apiClient.get = originalGet;
    apiClient.post = originalPost;
    globalThis.fetch = originalFetch;
    clearOnboardingInFlight();
    localStorage.clear();
  });

  it('deduplicates concurrent getOnboardingProgress and getKycDocuments calls for the same account', async () => {
    let getCount = 0;
    const req = createDeferred();
    apiClient.get = (url) => {
      assert.equal(url, '/seller/onboarding');
      getCount += 1;
      return req.promise;
    };

    const p1 = getOnboardingProgress();
    const p2 = getKycDocuments();
    const p3 = getOnboardingProgress();

    assert.equal(getCount, 1);

    req.resolve({
      data: {
        shop_id: 'shop-a',
        kyc_status: 'PENDING',
        kyc_documents: [{ id: 'doc-1', status: 'UPLOADED' }],
      },
    });

    const [progress1, docs, progress3] = await Promise.all([p1, p2, p3]);
    assert.equal(progress1.shop_id, 'shop-a');
    assert.equal(progress3.shop_id, 'shop-a');
    assert.deepEqual(docs, [{ id: 'doc-1', status: 'UPLOADED' }]);
    assert.equal(getCount, 1);
  });

  it('preserves map identity on out-of-order completion: A finishes before B while new caller still joins B', async () => {
    const reqA = createDeferred();
    const reqB = createDeferred();
    const reqC = createDeferred();
    const queue = [reqA, reqB, reqC];
    let getCount = 0;
    apiClient.get = () => {
      getCount += 1;
      return queue[getCount - 1].promise;
    };

    const callA = getOnboardingProgress();
    const callB = getOnboardingProgress({ forceRefresh: true });
    assert.equal(getCount, 2);

    // A settles BEFORE B — A must NOT delete B from in-flight map
    reqA.resolve({ data: { shop_id: 'shop-stale-a', kyc_documents: [{ id: 'a' }] } });
    assert.equal((await callA).shop_id, 'shop-stale-a');

    // New passive caller after A finished MUST still join B (no 3rd request)
    const joinB = getKycDocuments();
    assert.equal(getCount, 2);

    reqB.resolve({ data: { shop_id: 'shop-fresh-b', kyc_documents: [{ id: 'b' }] } });
    assert.equal((await callB).shop_id, 'shop-fresh-b');
    assert.deepEqual(await joinB, [{ id: 'b' }]);

    // After B settles, next call creates a fresh C (no permanent cache)
    const callC = getOnboardingProgress();
    assert.equal(getCount, 3);
    reqC.resolve({ data: { shop_id: 'shop-c', kyc_documents: [] } });
    assert.deepEqual((await callC).kyc_documents, []);
  });

  it('preserves map identity when B finishes before A and A finishes after C starts', async () => {
    const reqA = createDeferred();
    const reqB = createDeferred();
    const reqC = createDeferred();
    const queue = [reqA, reqB, reqC];
    let getCount = 0;
    apiClient.get = () => {
      getCount += 1;
      return queue[getCount - 1].promise;
    };

    const callA = getOnboardingProgress();
    const callB = getOnboardingProgress({ forceRefresh: true });
    assert.equal(getCount, 2);

    // B settles first and clears B
    reqB.resolve({ data: { shop_id: 'shop-b' } });
    assert.equal((await callB).shop_id, 'shop-b');

    // C starts after B finished
    const callC = getOnboardingProgress();
    assert.equal(getCount, 3);

    // Late A finishes — A must NOT delete C from the map
    reqA.resolve({ data: { shop_id: 'shop-a-late' } });
    assert.equal((await callA).shop_id, 'shop-a-late');

    const joinC = getOnboardingProgress();
    assert.equal(getCount, 3);

    reqC.resolve({ data: { shop_id: 'shop-c' } });
    assert.equal((await callC).shop_id, 'shop-c');
    assert.equal((await joinC).shop_id, 'shop-c');
  });

  it('clears in-flight entry after HTTP error so retry sends a fresh request', async () => {
    let attempts = 0;
    apiClient.get = async () => {
      attempts += 1;
      if (attempts === 1) {
        const err = new Error('Internal Server Error');
        err.response = { status: 500 };
        throw err;
      }
      return { data: { kyc_status: 'DRAFT', kyc_documents: [{ id: 'doc-retry' }] } };
    };

    await assert.rejects(() => getOnboardingProgress(), /Internal Server Error/);
    const docs = await getKycDocuments();
    assert.equal(attempts, 2);
    assert.deepEqual(docs, [{ id: 'doc-retry' }]);
  });

  it('auth:login switching account A -> B invalidates A while preserving same-account login and new B requests', async () => {
    const reqA = createDeferred();
    const reqA2 = createDeferred();
    const reqB = createDeferred();
    const queue = [reqA, reqA2, reqB];
    let idx = 0;
    apiClient.get = () => queue[idx++].promise;

    const callA = getOnboardingProgress();
    // Same-account auth:login must NOT invalidate A
    window.dispatchEvent(new Event('auth:login'));
    const joinSameA = getOnboardingProgress();
    assert.equal(idx, 1);

    // Switching account A -> B via auth:login invalidates A
    localStorage.setItem('taca_user', JSON.stringify({ id: 'seller-b', roles: ['SELLER'] }));
    window.dispatchEvent(new Event('auth:login'));

    const callB = getOnboardingProgress();
    assert.equal(idx, 2);

    reqA.resolve({ data: { shop_id: 'shop-a-stale', kyc_documents: [{ id: 'doc-a' }] } });
    reqA2.resolve({ data: { shop_id: 'shop-b', kyc_documents: [{ id: 'doc-b' }] } });

    await assert.rejects(() => callA, (err) => isCancellation(err));
    await assert.rejects(() => joinSameA, (err) => isCancellation(err));
    const bRes = await callB;
    assert.equal(bRes.shop_id, 'shop-b');
    assert.deepEqual(bRes.kyc_documents, [{ id: 'doc-b' }]);

    // Verify B request is untouched when an extra unrelated resolve happens
    reqB.resolve({ data: { shop_id: 'unused' } });
  });

  it('window auth:logout event invalidates in-flight onboarding request and prevents getKycDocuments from returning []', async () => {
    const reqA = createDeferred();
    const reqAfterRelogin = createDeferred();
    const queue = [reqA, reqAfterRelogin];
    let idx = 0;
    apiClient.get = () => queue[idx++].promise;

    const progressPromise = getOnboardingProgress();
    const docsPromise = getKycDocuments();
    assert.equal(idx, 1);

    // Dispatch real browser event auth:logout
    localStorage.removeItem('taca_user');
    window.dispatchEvent(new Event('auth:logout'));

    // Late resolution must reject with cancellation instead of returning [] or stale data
    reqA.resolve({ data: { shop_id: 'old-shop', kyc_documents: [{ id: 'old-doc' }] } });
    await assert.rejects(() => progressPromise, (err) => isCancellation(err));
    await assert.rejects(() => docsPromise, (err) => isCancellation(err));

    // Re-login and legitimate empty KYC list still returns []
    localStorage.setItem('taca_user', JSON.stringify({ id: 'seller-a', roles: ['SELLER'] }));
    const emptyDocsPromise = getKycDocuments();
    assert.equal(idx, 2);
    reqAfterRelogin.resolve({ data: { shop_id: 'new-shop', kyc_documents: [] } });
    assert.deepEqual(await emptyDocsPromise, []);
  });

  it('deleteAndRefreshKycDocuments rejects with cancellation on logout during refresh and never returns []', async () => {
    const deleteDeferred = createDeferred();
    const refreshDeferred = createDeferred();
    let refreshedDocsApplied = false;
    let successNotified = false;

    const action = deleteAndRefreshKycDocuments('doc-1', {
      deleteDoc: () => deleteDeferred.promise,
      fetchDocs: () => {
        apiClient.get = () => refreshDeferred.promise;
        return getKycDocuments({ forceRefresh: true });
      },
    }).then((docs) => {
      refreshedDocsApplied = docs;
      successNotified = true;
    });

    deleteDeferred.resolve({ success: true });
    await Promise.resolve();
    await Promise.resolve();

    // Logout occurs mid-refresh
    localStorage.removeItem('taca_user');
    window.dispatchEvent(new Event('auth:logout'));
    refreshDeferred.resolve({ data: { kyc_documents: [] } });

    await assert.rejects(() => action, (err) => isCancellation(err));
    assert.equal(refreshedDocsApplied, false);
    assert.equal(successNotified, false);
  });

  it('uploadKycDocumentFile rejects with cancellation when refresh after complete is invalidated by logout/switch', async () => {
    const refreshDeferred = createDeferred();
    apiClient.post = async (url) => {
      if (url === '/seller/onboarding/kyc/documents/presign') {
        return {
          data: {
            document_id: 'doc-up-1',
            object_key: 'private/kyc/shop-a/doc-up-1.png',
            upload_url: 'https://s3.taca-test.local/kyc-bucket/private/kyc/shop-a/doc-up-1.png',
          },
        };
      }
      if (url === '/seller/onboarding/kyc/documents/complete') {
        return { data: { document_id: 'doc-up-1', status: 'UPLOADED' } };
      }
      throw new Error(`Unexpected POST: ${url}`);
    };
    globalThis.fetch = async () => ({ ok: true, status: 200 });
    apiClient.get = () => refreshDeferred.promise;

    let appliedDocs = null;
    const uploadPromise = uploadKycDocumentFile(makeSampleFile(), 'BUSINESS_REGISTRATION').then(
      (docs) => {
        appliedDocs = docs;
      }
    );

    // Wait microtasks until refresh request has been issued (without timers)
    for (let i = 0; i < 10; i += 1) {
      await Promise.resolve();
    }

    // Account switches A -> B while refresh after complete is in-flight
    localStorage.setItem('taca_user', JSON.stringify({ id: 'seller-b', roles: ['SELLER'] }));
    window.dispatchEvent(new Event('auth:login'));
    refreshDeferred.resolve({ data: { kyc_documents: [{ id: 'doc-up-1' }] } });

    await assert.rejects(() => uploadPromise, (err) => isCancellation(err));
    assert.equal(appliedDocs, null);
  });

  it('loadOnboardingBundle rejects stale progress+shop on request sequence change or unmount', async () => {
    const progressA = createDeferred();
    const shopA = createDeferred();
    const progressB = createDeferred();
    const shopB = createDeferred();
    let seq = 0;
    const applied = [];

    const runLoad = (progressDef, shopDef) => {
      const reqId = ++seq;
      const isCurrent = () => reqId === seq;
      return loadOnboardingBundle({
        forceRefresh: true,
        isCurrent,
        fetchProgress: () => progressDef.promise,
        fetchShop: () => shopDef.promise,
      })
        .then((bundle) => {
          if (isCurrent()) applied.push(bundle);
        })
        .catch((err) => {
          if (!isCancellation(err)) throw err;
        });
    };

    const loadA = runLoad(progressA, shopA);
    const loadB = runLoad(progressB, shopB);

    // B finishes first with fresh data
    progressB.resolve({ shop_id: 'shop-b', kyc_documents: [{ id: 'doc-b' }] });
    shopB.resolve({ id: 'shop-b', name: 'Shop B' });
    await loadB;

    // A finishes later (even with valid progress + late shop) — must NOT overwrite B
    progressA.resolve({ shop_id: 'shop-a', kyc_documents: [{ id: 'doc-a' }] });
    shopA.resolve({ id: 'shop-a', name: 'Shop A' });
    await loadA;

    assert.equal(applied.length, 1);
    assert.equal(applied[0].shop.id, 'shop-b');
    assert.deepEqual(applied[0].docs, [{ id: 'doc-b' }]);

    // Unmount while request is in-flight discards both progress and late shop
    let mounted = true;
    const progressU = createDeferred();
    const shopU = createDeferred();
    const loadU = loadOnboardingBundle({
      isCurrent: () => mounted,
      fetchProgress: () => progressU.promise,
      fetchShop: () => shopU.promise,
    });
    progressU.resolve({ shop_id: 'shop-u', kyc_documents: [{ id: 'doc-u' }] });
    mounted = false;
    shopU.resolve({ id: 'shop-u', name: 'Shop U' });
    await assert.rejects(() => loadU, (err) => isCancellation(err));
  });

  it('OnboardingPage delegates loading and delete refresh to guarded helpers and preserves Mock mode', () => {
    const pageSrc = readRepoFile('apps/seller/src/features/onboarding/pages/OnboardingPage.jsx');
    const apiSrc = readRepoFile('apps/seller/src/services/seller-shop.api.js');

    assert.match(pageSrc, /loadOnboardingBundle\(\{ forceRefresh, isCurrent \}\)/);
    assert.match(pageSrc, /deleteAndRefreshKycDocuments\(pendingDeleteDocId,/);
    assert.match(pageSrc, /window\.addEventListener\('auth:login', handleAuthLogin\)/);
    assert.match(pageSrc, /if \(!isActionCurrent\(\) \|\| isCancellation\(err\)\) return;/);
    assert.match(apiSrc, /window\.addEventListener\('auth:logout', clearOnboardingInFlight\)/);
    assert.match(apiSrc, /window\.addEventListener\('auth:login', handleOnboardingAuthLogin\)/);
    assert.match(apiSrc, /if \(isMockMode\(\)\) \{\s*const \[progress, shop, docs\] = await Promise\.all/);
  });
});
