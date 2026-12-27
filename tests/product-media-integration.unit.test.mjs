import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupBrowserMocks } from './test-env.mjs';

setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const {
  sanitizeMediaUrl,
  extractProductCoverUrl,
  normalizeProduct,
} = await import('../shared/utils/adapters/product.adapter.js');
const { resolveSellerProductMediaUrl } = await import(
  '../apps/seller/src/features/products/utils/seller-product-mapper.js'
);
const { sellerProductApi } = await import(
  '../apps/seller/src/features/products/services/seller-product.api.js'
);
const { extractProductImageUrl } = await import(
  '../apps/buyer/src/features/cart/services/cart.adapter.js'
);
const { normalizeOrderItem } = await import(
  '../apps/buyer/src/features/account/utils/orderAdapter.js'
);

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

const makeImageFile = (overrides = {}) => {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]); // PNG magic bytes
  return {
    name: 'cover.png',
    type: 'image/png',
    size: bytes.byteLength,
    arrayBuffer: async () => bytes.buffer,
    ...overrides,
  };
};

describe('sanitizeMediaUrl & Product Media adapters', () => {
  const SIGNED_URL =
    'https://storage.taca.example.vn/product-media/products/shop-1/p-1/img.webp?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=deadbeef&X-Amz-Expires=3600';

  it('preserves signed URLs, public https/http URLs, and relative paths verbatim', () => {
    assert.equal(sanitizeMediaUrl(SIGNED_URL), SIGNED_URL);
    assert.equal(
      sanitizeMediaUrl('https://cdn.example.com/media/abc.webp'),
      'https://cdn.example.com/media/abc.webp'
    );
    assert.equal(
      sanitizeMediaUrl('http://localhost:9000/bucket/a.png?sig=1'),
      'http://localhost:9000/bucket/a.png?sig=1'
    );
    assert.equal(sanitizeMediaUrl('//cdn.example.com/a.png'), '//cdn.example.com/a.png');
    assert.equal(sanitizeMediaUrl('/assets/local.png'), '/assets/local.png');
    assert.equal(
      sanitizeMediaUrl('data:image/png;base64,AAAA'),
      'data:image/png;base64,AAAA'
    );
  });

  it('rejects raw object keys, storage.example, unsafe schemes, and blob unless opted in', () => {
    assert.equal(sanitizeMediaUrl('products/shop-1/product-1/media-1.jpg'), '');
    assert.equal(sanitizeMediaUrl('https://storage.example/mock-download/123'), '');
    assert.equal(sanitizeMediaUrl('https://sub.storage.example/file.png'), '');
    assert.equal(sanitizeMediaUrl('javascript:alert(1)'), '');
    assert.equal(sanitizeMediaUrl('ftp://example.com/a.png'), '');
    assert.equal(sanitizeMediaUrl('blob:https://taca.vn/abc-123'), '');
    assert.equal(
      sanitizeMediaUrl('blob:https://taca.vn/abc-123', { allowBlob: true }),
      'blob:https://taca.vn/abc-123'
    );
    assert.equal(sanitizeMediaUrl('   '), '');
    assert.equal(sanitizeMediaUrl(null), '');
  });

  it('extractProductCoverUrl skips raw object_key and mock URLs, picks first valid cover', () => {
    assert.equal(
      extractProductCoverUrl({
        cover_media: { url: 'products/shop-1/raw-key.webp' },
        media: [
          { url: 'https://storage.example/mock-download/1', is_cover: true },
          { url: SIGNED_URL, is_cover: false },
        ],
      }),
      SIGNED_URL
    );
  });

  it('normalizeProduct never injects placehold.co and filters raw object_key from gallery', () => {
    const emptyProd = normalizeProduct({
      product_id: 'p-empty',
      title: 'No media product',
      media: [{ media_id: 'm1', url: 'products/shop-1/p-empty/raw.jpg', is_cover: true }],
    });
    assert.equal(emptyProd.coverImage, '');
    assert.equal(emptyProd.image, '');
    assert.deepEqual(emptyProd.images, []);

    const prod = normalizeProduct({
      product_id: 'p-1',
      title: 'Valid product',
      media: [
        { media_id: 'm1', url: SIGNED_URL, is_cover: true },
        { media_id: 'm2', url: 'https://storage.example/mock-download/bad', is_cover: false },
        { media_id: 'm3', url: 'https://cdn.example.com/sub.webp', is_cover: false },
      ],
    });
    assert.equal(prod.coverImage, SIGNED_URL);
    assert.deepEqual(prod.images, [SIGNED_URL, 'https://cdn.example.com/sub.webp']);
  });

  it('seller mapper, cart adapter, and order adapter reject raw keys and preserve signed URLs', () => {
    assert.equal(
      resolveSellerProductMediaUrl({ cover_media: { url: 'products/raw/key.png' } }),
      null
    );
    assert.equal(
      resolveSellerProductMediaUrl({ cover_media: { url: 'https://storage.example/mock' } }),
      null
    );
    assert.equal(resolveSellerProductMediaUrl({ cover_media: { url: SIGNED_URL } }), SIGNED_URL);

    assert.equal(
      extractProductImageUrl({ cover_media: { url: 'products/raw/key.png' }, image: SIGNED_URL }),
      SIGNED_URL
    );
    assert.equal(
      extractProductImageUrl({ cover_media: { url: 'https://storage.example/mock' } }),
      ''
    );

    assert.equal(normalizeOrderItem({ product_image: 'products/raw/key.png' }).image, '');
    assert.equal(normalizeOrderItem({ product_image: SIGNED_URL }).image, SIGNED_URL);
  });
});

describe('Seller uploadProductMedia (Product Catalog MinIO contract)', () => {
  let originalPost;
  let originalFetch;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('taca_mock_mode', 'false');
    originalPost = apiClient.post;
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    apiClient.post = originalPost;
    globalThis.fetch = originalFetch;
    localStorage.clear();
  });

  it('runs presign -> PUT binary with exact URL/Content-Type -> complete once -> returns read URL', async () => {
    const uploadUrl =
      'https://storage.taca.example.vn/product-media/products/s1/p1/m1.png?X-Amz-Signature=sig123';
    const readUrl =
      'https://storage.taca.example.vn/product-media/products/s1/p1/m1.png?X-Amz-Signature=read456';
    const calls = [];

    apiClient.post = async (url, payload) => {
      calls.push({ kind: 'post', url, payload });
      if (url.endsWith('/media/upload-url')) {
        return {
          data: {
            media_id: '01950000-0000-7000-8000-000000000001',
            object_key: 'products/s1/p1/m1.png',
            upload_url: uploadUrl,
            expires_at: '2026-12-30T00:00:00Z',
            status: 'UPLOADING',
          },
        };
      }
      if (url.endsWith('/media/complete')) {
        return {
          data: {
            media_id: payload.media_id,
            status: 'READY',
            url: readUrl,
          },
        };
      }
      throw new Error(`Unexpected POST ${url}`);
    };

    globalThis.fetch = async (url, init) => {
      calls.push({ kind: 'fetch', url, method: init?.method, headers: init?.headers });
      return { ok: true, status: 200 };
    };

    const result = await sellerProductApi.uploadProductMedia('p1', makeImageFile(), {
      is_cover: true,
    });

    assert.equal(calls.length, 3);
    assert.equal(calls[0].kind, 'post');
    assert.equal(calls[0].url, '/seller/products/p1/media/upload-url');
    assert.equal(calls[1].kind, 'fetch');
    assert.equal(calls[1].url, uploadUrl);
    assert.equal(calls[1].method, 'PUT');
    assert.equal(calls[1].headers['Content-Type'], 'image/png');
    assert.equal(calls[2].kind, 'post');
    assert.equal(calls[2].url, '/seller/products/p1/media/complete');
    assert.equal(result.public_url, readUrl);
    assert.equal(result.status, 'READY');
    assert.equal(result.media_id, '01950000-0000-7000-8000-000000000001');
  });

  it('throws and skips complete when upload_url is missing in Live mode', async () => {
    const postCalls = [];
    apiClient.post = async (url) => {
      postCalls.push(url);
      return {
        data: {
          media_id: 'm1',
          object_key: 'products/s1/p1/m1.png',
          upload_url: '',
        },
      };
    };

    await assert.rejects(
      () => sellerProductApi.uploadProductMedia('p1', makeImageFile()),
      /không trả về đầy đủ thông tin/i
    );
    assert.deepEqual(postCalls, ['/seller/products/p1/media/upload-url']);
  });

  it('throws and skips PUT/complete when upload_url points to storage.example in Live mode', async () => {
    const calls = [];
    apiClient.post = async (url) => {
      calls.push({ kind: 'post', url });
      return {
        data: {
          media_id: 'm1',
          object_key: 'products/s1/p1/m1.png',
          upload_url: 'https://storage.example/mock-upload/m1',
        },
      };
    };
    globalThis.fetch = async (url) => {
      calls.push({ kind: 'fetch', url });
      return { ok: true, status: 200 };
    };

    await assert.rejects(
      () => sellerProductApi.uploadProductMedia('p1', makeImageFile()),
      /chưa được cấu hình đúng/i
    );
    assert.equal(calls.length, 1);
  });

  it('rejects empty files before calling presign', async () => {
    let called = false;
    apiClient.post = async () => {
      called = true;
      return { data: {} };
    };
    await assert.rejects(
      () => sellerProductApi.uploadProductMedia('p1', makeImageFile({ size: 0 })),
      /không hợp lệ hoặc đang rỗng/i
    );
    assert.equal(called, false);
  });

  it('skips complete when PUT fails with HTTP error or network/CORS error', async () => {
    const postCalls = [];
    apiClient.post = async (url) => {
      postCalls.push(url);
      return {
        data: {
          media_id: 'm1',
          object_key: 'products/s1/p1/m1.png',
          upload_url: 'https://storage.taca.example.vn/upload/m1?sig=1',
        },
      };
    };
    globalThis.fetch = async () => ({ ok: false, status: 403 });

    await assert.rejects(
      () => sellerProductApi.uploadProductMedia('p1', makeImageFile()),
      /HTTP 403/
    );
    assert.deepEqual(postCalls, ['/seller/products/p1/media/upload-url']);

    postCalls.length = 0;
    globalThis.fetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    await assert.rejects(
      () => sellerProductApi.uploadProductMedia('p1', makeImageFile()),
      /Failed to fetch/
    );
    assert.deepEqual(postCalls, ['/seller/products/p1/media/upload-url']);
  });

  it('never falls back to write-only upload_url when complete omits url', async () => {
    const uploadUrl = 'https://storage.taca.example.vn/upload/m1?X-Amz-Signature=writeonly';
    apiClient.post = async (url) => {
      if (url.endsWith('/media/upload-url')) {
        return {
          data: {
            media_id: 'm1',
            object_key: 'products/s1/p1/m1.png',
            upload_url: uploadUrl,
          },
        };
      }
      return { data: { media_id: 'm1', status: 'READY' } };
    };
    globalThis.fetch = async () => ({ ok: true, status: 200 });

    const res = await sellerProductApi.uploadProductMedia('p1', makeImageFile());
    assert.equal(res.public_url, '');
    assert.notEqual(res.public_url, uploadUrl);
  });

  it('rejects when complete API fails after successful PUT', async () => {
    apiClient.post = async (url) => {
      if (url.endsWith('/media/upload-url')) {
        return {
          data: {
            media_id: 'm1',
            object_key: 'products/s1/p1/m1.png',
            upload_url: 'https://storage.taca.example.vn/upload/m1?sig=1',
          },
        };
      }
      throw new Error('COMPLETE_FAILED');
    };
    globalThis.fetch = async () => ({ ok: true, status: 200 });

    await assert.rejects(
      () => sellerProductApi.uploadProductMedia('p1', makeImageFile()),
      /COMPLETE_FAILED/
    );
  });
});

describe('Static hygiene checks across Buyer, Seller, and Admin product media UI', () => {
  const UI_FILES = [
    'shared/utils/adapters/product.adapter.js',
    'apps/buyer/src/features/products/components/ProductCard.jsx',
    'apps/buyer/src/features/products/components/ProductPurchase.jsx',
    'apps/buyer/src/features/products/components/FlashProductCard.jsx',
    'apps/buyer/src/features/account/components/OrderCard.jsx',
    'apps/buyer/src/features/account/pages/ReviewsPage.jsx',
    'apps/buyer/src/features/account/components/ReviewFormModal.jsx',
    'apps/seller/src/features/products/components/editor/steps/BasicInfoStep.jsx',
    'apps/seller/src/features/orders/components/OrderDetailModal.jsx',
    'apps/seller/src/features/orders/components/PrepareShipmentModal.jsx',
    'apps/admin/src/features/products/pages/AdminProductsPage.jsx',
    'apps/admin/src/features/products/components/ProductDetailModal.jsx',
  ];

  it('contains no placehold.co URLs and no hardcoded MinIO hostnames/buckets', () => {
    for (const relPath of UI_FILES) {
      const content = readRepoFile(relPath);
      assert.equal(
        /placehold\.co/i.test(content),
        false,
        `${relPath} must not contain placehold.co fallback`
      );
      assert.equal(
        /http:\/\/minio:9000/i.test(content),
        false,
        `${relPath} must not hardcode MinIO internal hostname`
      );
      assert.equal(
        /style\.display\s*=\s*'none'/.test(content),
        false,
        `${relPath} should render fallback icon instead of hiding broken image`
      );
    }
  });
});
