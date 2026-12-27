import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupBrowserMocks } from './test-env.mjs';

setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { uploadKycDocumentFile } = await import('../apps/seller/src/services/seller-shop.api.js');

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
