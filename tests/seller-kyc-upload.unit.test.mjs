import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupBrowserMocks } from './test-env.mjs';

setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { BUSINESS_ERROR_REGISTRY } = await import('../shared/utils/error-registry.js');
const { uploadKycDocumentFile } = await import('../apps/seller/src/services/seller-shop.api.js');

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

const makeSampleFile = (overrides = {}) => {
  const bytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52]); // %PDF-1.4
  return {
    name: 'business-registration.pdf',
    type: 'application/pdf',
    size: bytes.byteLength,
    arrayBuffer: async () => bytes.buffer,
    ...overrides,
  };
};

describe('Seller KYC uploadKycDocumentFile (MinIO contract)', () => {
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

  it('registers BE KYC_STORAGE_UNAVAILABLE error code in error-registry', () => {
    assert.ok(BUSINESS_ERROR_REGISTRY.KYC_STORAGE_UNAVAILABLE);
    assert.match(BUSINESS_ERROR_REGISTRY.KYC_STORAGE_UNAVAILABLE.message, /tài liệu KYC/i);
  });

  it('Mock mode keeps mock upload behavior without calling fetch PUT', async () => {
    localStorage.setItem('taca_mock_mode', 'true');
    let fetchCalled = false;
    globalThis.fetch = async () => {
      fetchCalled = true;
      throw new Error('fetch must not run in mock mode');
    };

    const docs = await uploadKycDocumentFile(makeSampleFile(), 'BUSINESS_REGISTRATION');
    assert.equal(fetchCalled, false);
    assert.ok(Array.isArray(docs));
    assert.ok(docs.some((d) => d.original_file_name === 'business-registration.pdf'));
  });

  it('Live mode executes presign (5 fields) -> PUT exact URL & BE required_headers -> complete (5 fields) -> get docs', async () => {
    const events = [];
    const file = makeSampleFile();
    const minioUrl =
      'http://localhost:9000/auth-private/private/kyc/shop-1/doc-1?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=sig';
    const futureExpiry = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    apiClient.post = async (url, body) => {
      events.push({ type: 'api', url, body });
      if (url === '/seller/onboarding/kyc/documents/presign') {
        assert.deepEqual(Object.keys(body).sort(), [
          'content_type',
          'document_type',
          'file_name',
          'sha256',
          'size_bytes',
        ]);
        return {
          data: {
            document_id: '01938000-0000-7000-8000-000000000001',
            object_key: 'private/kyc/shop-1/doc-1',
            upload_url: minioUrl,
            expires_at: futureExpiry,
            required_headers: { 'Content-Type': 'application/pdf' },
          },
        };
      }
      if (url === '/seller/onboarding/kyc/documents/complete') {
        assert.deepEqual(Object.keys(body).sort(), [
          'content_type',
          'document_id',
          'object_key',
          'sha256',
          'size_bytes',
        ]);
        return { data: { document_id: body.document_id, status: 'UPLOADED' } };
      }
      throw new Error(`Unexpected POST ${url}`);
    };
    apiClient.get = async (url) => {
      events.push({ type: 'get', url });
      return {
        data: {
          kyc_documents: [
            { id: '01938000-0000-7000-8000-000000000001', status: 'UPLOADED' },
          ],
        },
      };
    };
    globalThis.fetch = async (url, init) => {
      events.push({
        type: 'fetch',
        url,
        method: init.method,
        body: init.body,
        headers: init.headers,
      });
      return { ok: true, status: 200 };
    };

    const docs = await uploadKycDocumentFile(file, 'BUSINESS_REGISTRATION');
    assert.equal(docs.length, 1);
    assert.equal(docs[0].status, 'UPLOADED');

    assert.deepEqual(
      events.map((e) => `${e.type}:${e.url}`),
      [
        'api:/seller/onboarding/kyc/documents/presign',
        `fetch:${minioUrl}`,
        'api:/seller/onboarding/kyc/documents/complete',
        'get:/seller/onboarding',
      ]
    );
    // Exact URL and exact BE required_headers (no hardcoded x-content-sha256)
    assert.equal(events[1].method, 'PUT');
    assert.equal(events[1].body, file);
    assert.deepEqual(events[1].headers, { 'Content-Type': 'application/pdf' });
  });

  it('Live mode stops immediately when presign fails (no PUT, no complete)', async () => {
    let fetchCalled = false;
    let completeCalled = false;
    apiClient.post = async (url) => {
      if (url.endsWith('/presign')) throw new Error('KYC_STORAGE_UNAVAILABLE');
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

  it('Live mode rejects missing required presign fields, expired URL, or storage.example mock URL', async () => {
    const cases = [
      { document_id: '', object_key: 'k', upload_url: 'http://localhost:9000/a' },
      { document_id: 'd1', object_key: '', upload_url: 'http://localhost:9000/a' },
      { document_id: 'd1', object_key: 'k', upload_url: '' },
      { document_id: 'd1', object_key: 'k', upload_url: 'ftp://invalid-host/a' },
      { document_id: 'd1', object_key: 'k', upload_url: 'https://storage.example/mock-upload/123' },
      {
        document_id: 'd1',
        object_key: 'k',
        upload_url: 'http://localhost:9000/a',
        expires_at: new Date(Date.now() - 60_000).toISOString(),
      },
    ];

    for (const presignData of cases) {
      let fetchCalled = false;
      let completeCalled = false;
      apiClient.post = async (url) => {
        if (url.endsWith('/presign')) return { data: presignData };
        if (url.endsWith('/complete')) completeCalled = true;
        return {};
      };
      globalThis.fetch = async () => {
        fetchCalled = true;
        return { ok: true, status: 200 };
      };

      await assert.rejects(() => uploadKycDocumentFile(makeSampleFile(), 'BUSINESS_REGISTRATION'));
      assert.equal(fetchCalled, false, `PUT must not run for ${JSON.stringify(presignData)}`);
      assert.equal(completeCalled, false, `complete must not run for ${JSON.stringify(presignData)}`);
    }
  });

  it('Live mode rejects empty file before calling presign', async () => {
    let presignCalled = false;
    apiClient.post = async () => {
      presignCalled = true;
      return {};
    };
    await assert.rejects(() =>
      uploadKycDocumentFile(makeSampleFile({ size: 0 }), 'BUSINESS_REGISTRATION')
    );
    assert.equal(presignCalled, false);
  });

  it('Live mode does not call complete when PUT returns 403/500/status 0 or throws network/CORS error', async () => {
    const failures = [
      async () => ({ ok: false, status: 403 }),
      async () => ({ ok: false, status: 500 }),
      async () => ({ ok: false, status: 0 }),
      async () => {
        throw new TypeError('Failed to fetch');
      },
    ];

    for (const failFetch of failures) {
      let completeCalled = false;
      apiClient.post = async (url) => {
        if (url.endsWith('/presign')) {
          return {
            data: {
              document_id: '01938000-0000-7000-8000-000000000001',
              object_key: 'private/kyc/shop-1/doc-1',
              upload_url: 'http://localhost:9000/auth-private/private/kyc/shop-1/doc-1',
              required_headers: { 'Content-Type': 'application/pdf' },
            },
          };
        }
        if (url.endsWith('/complete')) completeCalled = true;
        return {};
      };
      globalThis.fetch = failFetch;

      await assert.rejects(() => uploadKycDocumentFile(makeSampleFile(), 'BUSINESS_REGISTRATION'));
      assert.equal(completeCalled, false);
    }
  });

  it('Live mode rejects when complete fails so UI never reports success', async () => {
    apiClient.post = async (url) => {
      if (url.endsWith('/presign')) {
        return {
          data: {
            document_id: '01938000-0000-7000-8000-000000000001',
            object_key: 'private/kyc/shop-1/doc-1',
            upload_url: 'http://localhost:9000/auth-private/private/kyc/shop-1/doc-1',
            required_headers: { 'Content-Type': 'application/pdf' },
          },
        };
      }
      if (url.endsWith('/complete')) {
        throw new Error('KYC_DOCUMENT_VERIFICATION_FAILED');
      }
      return {};
    };
    globalThis.fetch = async () => ({ ok: true, status: 200 });

    await assert.rejects(() => uploadKycDocumentFile(makeSampleFile(), 'BUSINESS_REGISTRATION'));
  });
});

describe('Admin KycReviewModal and Seller KycStep contract checks', () => {
  it('KycReviewModal validates download_url, handles expired links with refresh, handles UPLOADING, and preserves review actions', () => {
    const modalSrc = readRepoFile('apps/admin/src/features/kyc/components/KycReviewModal.jsx');
    assert.match(modalSrc, /getDocumentAccessState/);
    assert.match(modalSrc, /storage\.example/);
    assert.match(modalSrc, /download_expires_at/);
    assert.match(modalSrc, /Liên kết hết hạn/);
    assert.match(modalSrc, /Làm mới/);
    assert.match(modalSrc, /Chưa hoàn tất tải lên/);
    assert.match(modalSrc, /Chưa thể xem tài liệu/);
    assert.doesNotMatch(modalSrc, /localhost:9000|minio:9000|auth-private/i);
    // Preserve review decisions
    assert.match(modalSrc, /handleDecision\('NEEDS_INFO'\)/);
    assert.match(modalSrc, /handleDecision\('REJECTED'\)/);
    assert.match(modalSrc, /handleDecision\('APPROVED'\)/);
  });

  it('Seller KycStep marks UPLOADING documents as incomplete instead of valid', () => {
    const stepSrc = readRepoFile('apps/seller/src/features/onboarding/components/steps/KycStep.jsx');
    assert.match(stepSrc, /doc\.status === 'UPLOADING'/);
    assert.match(stepSrc, /Chưa hoàn tất/);
  });
});
