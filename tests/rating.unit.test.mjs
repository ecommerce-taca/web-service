import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupBrowserMocks, makeAxiosHttpError } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const {
  reviewApi,
  extractReviewErrorMessage,
  isWithinEditWindow,
  REVIEW_COMMENT_MAX_LENGTH,
} = await import('../apps/buyer/src/features/account/services/review.api.js');

describe('Rating & Comment Utils & Error Contract', () => {
  it('extracts Backend ReviewExceptionFilter error codes into Vietnamese messages', () => {
    const cases = [
      ['REVIEW_ALREADY_EXISTS', 409, 'đã đánh giá'],
      ['REVIEW_NOT_ELIGIBLE', 409, 'đã giao thành công'],
      ['REVIEW_EDIT_EXPIRED', 409, '30 ngày'],
      ['REVIEW_VERSION_CONFLICT', 409, 'được cập nhật'],
      ['REVIEW_DEPENDENCY_UNAVAILABLE', 503, 'xác minh trạng thái'],
    ];
    for (const [code, status, expectedSubstr] of cases) {
      const err = makeAxiosHttpError({}, status, {
        error: { code, message: 'Raw BE msg', trace_id: 'trace-1' },
      });
      const msg = extractReviewErrorMessage(err);
      assert.ok(msg.includes(expectedSubstr), `Expected "${msg}" to include "${expectedSubstr}"`);
    }
  });

  it('validates 30-day edit window boundary accurately', () => {
    const now = new Date();
    const twentyNineDaysAgo = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000).toISOString();
    const thirtyOneDaysAgo = new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000).toISOString();

    assert.equal(isWithinEditWindow(twentyNineDaysAgo), true);
    assert.equal(isWithinEditWindow(thirtyOneDaysAgo), false);
    assert.equal(isWithinEditWindow(null), false);
  });
});

describe('Rating & Comment API Integration (Real API Mode)', () => {
  let originalAdapter;

  beforeEach(() => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
    storage.setItem('taca_access_token', 'buyer-jwt');
    storage.setItem('taca_user', JSON.stringify({ id: 'usr-101' }));
    originalAdapter = apiClient.defaults.adapter;
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('GET /products/:id/reviews sends exact query params and preserves avg=0', async () => {
    let capturedConfig = null;
    apiClient.defaults.adapter = async (config) => {
      capturedConfig = config;
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: {
          data: {
            aggregate: { avg: 0, count: 0, distribution: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 } },
            reviews: [],
          },
          meta: { request_id: 'r1', page: 1, size: 10, total: 0, total_pages: 0 },
        },
      };
    };

    const controller = new AbortController();
    const res = await reviewApi.getProductReviews(
      'prod-1',
      { rating: 5, with_media: true, sort: 'rating_desc', page: 1, size: 10 },
      { signal: controller.signal }
    );

    assert.equal(capturedConfig.method, 'get');
    assert.equal(capturedConfig.url, '/products/prod-1/reviews');
    assert.deepEqual(capturedConfig.params, {
      rating: 5,
      with_media: true,
      page: 1,
      size: 10,
      sort: 'rating_desc',
    });
    assert.equal(res.data.aggregate.avg, 0);
    assert.equal(res.data.aggregate.count, 0);
  });

  it('POST /products/:id/reviews sends strict CreateReviewDto without extra fields', async () => {
    let capturedBody = null;
    let capturedConfig = null;
    apiClient.defaults.adapter = async (config) => {
      capturedConfig = config;
      capturedBody = JSON.parse(config.data);
      return {
        status: 201,
        statusText: 'Created',
        headers: {},
        config,
        data: {
          data: {
            review_id: 'rv-new-1',
            product_id: 'prod-1',
            sku_id: 'sku-1',
            rating: 5,
            status: 'PUBLISHED',
            is_verified_purchase: true,
            version: 1,
            created_at: '2026-12-05T10:00:00Z',
          },
          meta: { request_id: 'r2' },
        },
      };
    };

    await reviewApi.submitReview('prod-1', {
      order_id: 'ord-1',
      sku_id: 'sku-1',
      rating: 5,
      comment: '   ', // empty after trim -> omitted for optional comment
      variant_label: 'Đen', // extra UI field -> MUST NOT be sent to BE
      product_name: 'Phone', // extra UI field -> MUST NOT be sent to BE
    });

    assert.equal(capturedConfig.method, 'post');
    assert.equal(capturedConfig.url, '/products/prod-1/reviews');
    assert.deepEqual(capturedBody, {
      order_id: 'ord-1',
      sku_id: 'sku-1',
      rating: 5,
    });
    assert.equal(storage.getItem('taca_buyer_submitted_reviews'), null);
  });

  it('POST /products/:id/reviews rejects missing order_id or sku_id (no DEFAULT fallback)', async () => {
    await assert.rejects(
      () => reviewApi.submitReview('prod-1', { order_id: 'ord-1', sku_id: '', rating: 5 }),
      /sku_id/
    );
    await assert.rejects(
      () => reviewApi.submitReview('prod-1', { order_id: '', sku_id: 'sku-1', rating: 5 }),
      /order_id/
    );
  });

  it('PATCH /reviews/:reviewId sends UpdateReviewDto without writing local state', async () => {
    let capturedBody = null;
    let capturedConfig = null;
    apiClient.defaults.adapter = async (config) => {
      capturedConfig = config;
      capturedBody = JSON.parse(config.data);
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: {
          data: {
            review_id: 'rv-1',
            rating: 5,
            comment: 'Updated comment',
            version: 2,
            edited_at: '2026-12-05T11:00:00Z',
          },
          meta: { request_id: 'r3' },
        },
      };
    };

    await reviewApi.updateReview('rv-1', {
      version: 1,
      rating: 5,
      comment: 'Updated comment',
    });

    assert.equal(capturedConfig.method, 'patch');
    assert.equal(capturedConfig.url, '/reviews/rv-1');
    assert.deepEqual(capturedBody, {
      version: 1,
      rating: 5,
      comment: 'Updated comment',
    });

    assert.equal(storage.getItem('taca_buyer_submitted_reviews'), null);
  });

  it('DELETE /reviews/:reviewId sends DeleteReviewDto without writing local state', async () => {
    let capturedConfig = null;
    apiClient.defaults.adapter = async (config) => {
      capturedConfig = config;
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: { data: { review_id: 'rv-1', status: 'DELETED' }, meta: { request_id: 'r4' } },
      };
    };

    await reviewApi.deleteReview('rv-1', { version: 2, reason: 'USER_REQUEST' });

    assert.equal(capturedConfig.method, 'delete');
    assert.equal(capturedConfig.url, '/reviews/rv-1');
    assert.deepEqual(JSON.parse(capturedConfig.data), {
      version: 2,
      reason: 'USER_REQUEST',
    });
    assert.equal(storage.getItem('taca_buyer_submitted_reviews'), null);
  });

  it('GET /users/me/reviews reads all pages from the authenticated API and ignores local reviews', async () => {
    storage.setItem(
      'taca_buyer_submitted_reviews',
      JSON.stringify([{ review_id: 'rv-local', user_id: 'usr-101', rating: 5 }])
    );
    const requests = [];
    apiClient.defaults.adapter = async (config) => {
      requests.push(config);
      const page = config.params.page;
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: {
          data: { reviews: [{ review_id: `rv-server-${page}`, order_id: `ord-${page}` }] },
          meta: { page, size: 100, total: 2, total_pages: 2 },
        },
      };
    };
    const controller = new AbortController();
    const reviews = await reviewApi.getMyReviews({ signal: controller.signal });
    assert.deepEqual(reviews.map((review) => review.review_id), ['rv-server-1', 'rv-server-2']);
    assert.deepEqual(requests.map((request) => request.params), [
      { page: 1, size: 100 },
      { page: 2, size: 100 },
    ]);
    assert.ok(requests.every((request) => request.url === '/users/me/reviews'));
    assert.ok(requests.every((request) => request.signal === controller.signal));
  });

  it('truncates overly long comments to REVIEW_COMMENT_MAX_LENGTH (5000)', async () => {
    let capturedBody = null;
    apiClient.defaults.adapter = async (config) => {
      capturedBody = JSON.parse(config.data);
      return {
        status: 201,
        statusText: 'Created',
        headers: {},
        config,
        data: { data: { review_id: 'rv-long', version: 1 }, meta: {} },
      };
    };

    const longComment = 'a'.repeat(5500);
    await reviewApi.submitReview('prod-1', {
      order_id: 'ord-1',
      sku_id: 'sku-1',
      rating: 4,
      comment: longComment,
    });

    assert.equal(capturedBody.comment.length, REVIEW_COMMENT_MAX_LENGTH);
  });
});
