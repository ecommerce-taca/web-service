import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import axios, { AxiosError } from 'axios';

import { lookupBusinessError } from '../shared/utils/error-registry.js';
import { getSafeErrorMessage, isCancellation } from '../shared/utils/error-normalizer.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

const SHOP_FALLBACK = 'Không thể tải danh sách sản phẩm gian hàng.';
const PDP_FALLBACK = 'Không thể tải thông tin sản phẩm. Vui lòng thử lại!';

const makeAxiosError = ({
  status = 500,
  code = undefined,
  message = 'Request failed with status code 500',
  data = undefined,
  hasResponse = true,
} = {}) =>
  new AxiosError(
    message,
    code,
    { url: '/shops/test-id/products', headers: {} },
    {},
    hasResponse ? { status, statusText: String(status), headers: {}, config: {}, data } : undefined
  );

describe('Batch 2B — Buyer Web Safe Error Messages (EH-07a / EH-07b)', () => {
  it('1 & 2. ShopProductList and ProductDetailPage wire getSafeErrorMessage with exact original fallbacks and cancellation guards', () => {
    const shopListSrc = readRepoFile('apps/buyer/src/features/shops/components/ShopProductList.jsx');
    const pdpSrc = readRepoFile('apps/buyer/src/features/products/pages/ProductDetailPage.jsx');

    assert.match(
      shopListSrc,
      /import\s*\{[^}]*getSafeErrorMessage[^}]*isCancellation[^}]*\}\s*from\s*'[^']*shared\/utils\/error-normalizer'/
    );
    assert.match(
      shopListSrc,
      /if\s*\(!isMounted\s*\|\|\s*isCancellation\(err\)\)\s*return;\s*setError\(getSafeErrorMessage\(err,\s*'Không thể tải danh sách sản phẩm gian hàng\.'\)\);/
    );

    assert.match(
      pdpSrc,
      /import\s*\{[^}]*getSafeErrorMessage[^}]*isCancellation[^}]*\}\s*from\s*'[^']*shared\/utils\/error-normalizer'/
    );
    assert.match(
      pdpSrc,
      /if\s*\(!isMountedRef\.current\s*\|\|\s*controller\.signal\.aborted\s*\|\|\s*isCancellation\(err\)\)\s*return;/
    );
    assert.match(
      pdpSrc,
      /setError\(getSafeErrorMessage\(err,\s*'Không thể tải thông tin sản phẩm\. Vui lòng thử lại!'\)\);/
    );

    // No raw BE/Axios message reads in either file
    for (const [name, src] of [
      ['ShopProductList', shopListSrc],
      ['ProductDetailPage', pdpSrc],
    ]) {
      assert.doesNotMatch(src, /response\??\.data\??\.(error\??\.)?message/, `${name} must not read raw BE message`);
      assert.doesNotMatch(src, /\b(err|error|e)\??\.message\b/, `${name} must not render raw error.message`);
    }
  });

  it('3. resolves PRODUCT_SHOP_SUSPENDED and PRODUCT_NOT_FOUND from registry instead of generic fallback', () => {
    const suspendedErr = makeAxiosError({
      status: 403,
      data: {
        error: {
          code: 'PRODUCT_SHOP_SUSPENDED',
          message: 'Cửa hàng đang bị tạm ngưng hoạt động.',
        },
      },
    });
    const suspendedMsg = getSafeErrorMessage(suspendedErr, SHOP_FALLBACK);
    assert.equal(suspendedMsg, lookupBusinessError('PRODUCT_SHOP_SUSPENDED').message);
    assert.notEqual(suspendedMsg, SHOP_FALLBACK);
    assert.doesNotMatch(suspendedMsg, /đăng bán|cập nhật sản phẩm/i);

    const notFoundErr = makeAxiosError({
      status: 404,
      data: {
        error: {
          code: 'PRODUCT_NOT_FOUND',
          message: 'Product doc 123 missing in MongoDB',
        },
      },
    });
    const notFoundMsg = getSafeErrorMessage(notFoundErr, PDP_FALLBACK);
    assert.equal(notFoundMsg, lookupBusinessError('PRODUCT_NOT_FOUND').message);
    assert.notEqual(notFoundMsg, PDP_FALLBACK);
    assert.doesNotMatch(notFoundMsg, /MongoDB|missing/i);
  });

  it('4 & 5. preserves caller fallbacks on unknown/network errors without raw leaks and suppresses cancellations', () => {
    const unknownShopErr = makeAxiosError({
      status: 500,
      data: {
        error: {
          code: 'CATALOG_UNKNOWN_ERR',
          message: 'MongooseError: Cast to ObjectId failed',
        },
      },
    });
    assert.equal(getSafeErrorMessage(unknownShopErr, SHOP_FALLBACK), SHOP_FALLBACK);

    const netPdpErr = makeAxiosError({
      code: 'ERR_NETWORK',
      message: 'Network Error',
      hasResponse: false,
    });
    assert.equal(getSafeErrorMessage(netPdpErr, PDP_FALLBACK), PDP_FALLBACK);

    const canceled = new axios.CanceledError('aborted');
    const abortErr = new DOMException('Aborted', 'AbortError');
    assert.equal(isCancellation(canceled), true);
    assert.equal(isCancellation(abortErr), true);
    assert.equal(getSafeErrorMessage(canceled, SHOP_FALLBACK), '');
    assert.equal(getSafeErrorMessage(abortErr, PDP_FALLBACK), '');
  });
});
