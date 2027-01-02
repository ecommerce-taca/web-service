import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AxiosError } from 'axios';

import { lookupBusinessError } from '../shared/utils/error-registry.js';
import { getSafeErrorMessage, isCancellation } from '../shared/utils/error-normalizer.js';
import {
  SHIPMENT_ERROR_MESSAGES,
  extractShipmentErrorMessage,
} from '../shared/utils/shipment.js';
import { normalizeCartError } from '../apps/buyer/src/features/cart/services/cart.adapter.js';
import { getCartErrorMessage } from '../mobile/src/features/cart/services/cart-mapper.js';
import { normalizeAdminInventoryError } from '../apps/admin/src/services/admin-inventory.api.js';
import { normalizeInventoryError } from '../apps/seller/src/features/inventory/services/seller-inventory.api.js';
import { extractReviewErrorMessage } from '../apps/buyer/src/features/account/services/review.api.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

const makeErr = (status, code, message = 'raw BE message', hasResponse = true) =>
  new AxiosError(
    message,
    hasResponse ? undefined : code,
    { url: '/test', headers: {} },
    {},
    hasResponse
      ? { status, statusText: String(status), headers: {}, config: {}, data: { error: { code, message } } }
      : undefined
  );

describe('Batch 3 — Duplicate Error Maps & Fallback Hardcodes', () => {
  it('shipment.js derives SHIPMENT_ERROR_MESSAGES from registry and delegates extractShipmentErrorMessage', () => {
    const keys = Object.keys(SHIPMENT_ERROR_MESSAGES);
    assert.equal(keys.length, 18);
    assert.ok(keys.includes('SHIPMENT_PARCEL_DATA_MISSING'));
    assert.ok(Object.isFrozen(SHIPMENT_ERROR_MESSAGES));
    for (const code of keys) {
      assert.equal(SHIPMENT_ERROR_MESSAGES[code], lookupBusinessError(code).message);
      assert.equal(extractShipmentErrorMessage(makeErr(400, code, 'Raw leak')), lookupBusinessError(code).message);
    }
    const canceled = new AxiosError('canceled', 'ERR_CANCELED');
    assert.equal(extractShipmentErrorMessage(canceled), '');
  });

  it('Web & Mobile cart helpers delegate exact-match codes to registry while keeping intentional overrides', () => {
    const delegatedCodes = [
      'CART_INVALID_INPUT',
      'CART_UNAUTHENTICATED',
      'CART_FORBIDDEN',
      'CART_ITEM_NOT_FOUND',
      'CART_PRODUCT_UNAVAILABLE',
      'CART_TOO_MANY_ITEMS',
    ];
    for (const code of delegatedCodes) {
      const expected = lookupBusinessError(code).message;
      assert.equal(normalizeCartError(makeErr(400, code)).message, expected);
      assert.equal(getCartErrorMessage(makeErr(400, code)), expected);
    }

    // 401 without error code in Web cart still resolves CART_UNAUTHENTICATED message
    const bare401 = {
      response: {
        status: 401,
        statusText: 'Unauthorized',
        headers: {},
        config: {},
        data: {},
      },
    };
    const cart401 = normalizeCartError(bare401);
    assert.equal(cart401.code, 'CART_UNAUTHENTICATED');
    assert.equal(cart401.message, lookupBusinessError('CART_UNAUTHENTICATED').message);

    // Intentional Web vs Mobile overrides preserved
    assert.equal(
      normalizeCartError(makeErr(409, 'CART_VERSION_CONFLICT')).message,
      'Giỏ hàng vừa được cập nhật, đang đồng bộ lại dữ liệu mới nhất.'
    );
    assert.equal(
      getCartErrorMessage(makeErr(409, 'CART_VERSION_CONFLICT')),
      'Giỏ hàng vừa được cập nhật ở thiết bị khác, đang đồng bộ lại.'
    );
    assert.equal(
      getCartErrorMessage(makeErr(409, 'CART_IDEMPOTENCY_CONFLICT')),
      'Yêu cầu thêm sản phẩm bị trùng lặp, vui lòng thử lại.'
    );
  });

  it('VnpayQrModal uses getSafeErrorMessage with exact fallback and resolves PAYMENT_* codes', () => {
    const qrSrc = readRepoFile('apps/buyer/src/features/checkout/components/VnpayQrModal.jsx');
    assert.match(qrSrc, /import\s*\{[^}]*getSafeErrorMessage[^}]*isCancellation[^}]*\}\s*from\s*'[^']*shared\/utils\/error-normalizer'/);
    assert.match(
      qrSrc,
      /setVerifyMessage\(\s*getSafeErrorMessage\(err,\s*'Không thể kết nối đến máy chủ thanh toán\. Vui lòng thử lại\.'\)\s*\);/
    );

    const fallback = 'Không thể kết nối đến máy chủ thanh toán. Vui lòng thử lại.';
    assert.equal(
      getSafeErrorMessage(makeErr(400, 'PAYMENT_EXPIRED', 'raw'), fallback),
      lookupBusinessError('PAYMENT_EXPIRED').message
    );
    assert.equal(
      getSafeErrorMessage(makeErr(403, 'PAYMENT_FORBIDDEN', 'raw'), fallback),
      lookupBusinessError('PAYMENT_FORBIDDEN').message
    );
    assert.equal(
      getSafeErrorMessage(makeErr(0, 'ERR_NETWORK', 'Network Error', false), fallback),
      fallback
    );
    assert.equal(isCancellation(new AxiosError('canceled', 'ERR_CANCELED')), true);
  });

  it('preserves intentionally retained local maps (Admin MFA, Seller validation, Review wording)', () => {
    const adminMfa = normalizeAdminInventoryError(makeErr(403, 'INVENTORY_FORBIDDEN', 'MFA step-up required'));
    assert.equal(adminMfa.requiresMfa, true);
    assert.match(adminMfa.message, /xác thực 2 lớp \(2FA\)/i);

    const sellerInvalid = normalizeInventoryError(makeErr(400, 'INVENTORY_ADJUSTMENT_INVALID', 'raw'));
    assert.match(sellerInvalid.message, /999\.999\.999/);

    const reviewDep = extractReviewErrorMessage(makeErr(503, 'REVIEW_DEPENDENCY_UNAVAILABLE', 'raw'));
    assert.match(reviewDep, /xác minh trạng thái/);
  });
});
