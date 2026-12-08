import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError } from 'axios';

const {
  normalizeError,
  resolveNormalizedError,
  getSafeErrorMessage,
  isCancellation,
  getFieldErrors,
} = await import('../shared/utils/error-normalizer.js');

const makeAxiosValidationError = (data, status = 400) => {
  const err = new AxiosError(
    `Request failed with status code ${status}`,
    'ERR_BAD_REQUEST',
    {},
    {},
    { status, statusText: String(status), headers: {}, config: {}, data }
  );
  err.normalizedError = normalizeError(err);
  return err;
};

describe('Phase 4 Batch 3C – PH4-06 getFieldErrors Helper', () => {
  it('1. extracts multiple fields from error.normalizedError.fieldErrors', () => {
    const err = makeAxiosValidationError({
      error: {
        code: 'GATEWAY_INVALID_REQUEST',
        details: [
          { field: 'email', message: 'Email không hợp lệ.' },
          { field: 'phone', message: 'Số điện thoại không hợp lệ.' },
        ],
      },
    });

    assert.deepEqual(getFieldErrors(err), {
      email: 'Email không hợp lệ.',
      phone: 'Số điện thoại không hợp lệ.',
    });
  });

  it('2. extracts directly from error.fieldErrors object', () => {
    const err = {
      fieldErrors: {
        tax_code: 'Mã số thuế phải gồm 10 đến 14 chữ số.',
        shop_name: 'Tên gian hàng không được để trống.',
      },
    };

    assert.deepEqual(getFieldErrors(err), {
      tax_code: 'Mã số thuế phải gồm 10 đến 14 chữ số.',
      shop_name: 'Tên gian hàng không được để trống.',
    });
  });

  it('3 & 4. supports string and string[] field messages from normalizer and response envelope', () => {
    const err = makeAxiosValidationError({
      error: {
        errors: {
          title: 'Tiêu đề quá ngắn.',
          tags: ['Danh sách thẻ không hợp lệ.', 'Tối đa 5 thẻ.'],
        },
      },
    });

    assert.deepEqual(getFieldErrors(err), {
      title: 'Tiêu đề quá ngắn.',
      tags: 'Danh sách thẻ không hợp lệ.',
    });
  });

  it('5 & 6. applies explicit opt-in fieldAliasMap without heuristic conversion and avoids unintended overwrites', () => {
    const err = {
      fieldErrors: {
        sku_id: 'SKU không hợp lệ.',
        delta_available: 'Số lượng phải khác 0.',
        quantity: 'Số lượng tối thiểu là 1.',
        deltaQty: 'Giá trị delta cũ.',
      },
    };

    const mapped = getFieldErrors(err, {
      sku_id: 'skuId',
      delta_available: 'deltaQty',
    });

    assert.deepEqual(mapped, {
      skuId: 'SKU không hợp lệ.',
      deltaQty: 'Số lượng phải khác 0.',
      quantity: 'Số lượng tối thiểu là 1.',
    });
    // No heuristic camelCase conversion for unaliased snake_case key
    assert.deepEqual(getFieldErrors({ fieldErrors: { tax_rate_bps: 'Thuế suất không hợp lệ.' } }), {
      tax_rate_bps: 'Thuế suất không hợp lệ.',
    });
  });

  it('7. ignores invalid field keys, prototype pollution keys, and nested/non-string values', () => {
    const weird = {
      fieldErrors: {
        '': 'Empty key',
        '   ': 'Whitespace key',
        nested_obj: { message: 'Nested' },
        numeric_val: 12345,
        empty_str: '   ',
        valid_field: 'Hợp lệ.',
      },
    };
    Object.defineProperty(weird.fieldErrors, '__proto__', {
      value: 'Polluted',
      enumerable: true,
    });
    weird.fieldErrors.constructor = 'Polluted constructor';

    const res = getFieldErrors(weird);
    assert.deepEqual(res, { valid_field: 'Hợp lệ.' });
    assert.equal(Object.prototype.hasOwnProperty.call(res, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(res, 'constructor'), false);
  });

  it('8. safely handles null, undefined, primitives, arrays, and cancellations', () => {
    assert.deepEqual(getFieldErrors(null), {});
    assert.deepEqual(getFieldErrors(undefined), {});
    assert.deepEqual(getFieldErrors('raw string'), {});
    assert.deepEqual(getFieldErrors(42), {});
    assert.deepEqual(getFieldErrors(['a', 'b']), {});
    assert.deepEqual(getFieldErrors({ fieldErrors: ['not-an-object'] }), {});
    assert.deepEqual(getFieldErrors(new AxiosError('canceled', 'ERR_CANCELED')), {});
  });

  it('9. sanitizes technical leaks, SQL, stack traces, and framework messages inside fieldErrors', () => {
    const err = {
      fieldErrors: {
        email: 'SELECT * FROM users WHERE email = ? failed',
        sku_id: 'NullPointerException at InventoryService.java:42',
        order_id: 'at processOrder (D:\\app\\order.js:12:4)',
        note: 'JDBC SQLSTATE 22P02 invalid syntax',
        safe: 'Vui lòng nhập ghi chú.',
      },
    };

    const res = getFieldErrors(err);
    assert.equal(res.email, 'Giá trị không hợp lệ.');
    assert.equal(res.sku_id, 'Giá trị không hợp lệ.');
    assert.equal(res.order_id, 'Giá trị không hợp lệ.');
    assert.equal(res.note, 'Giá trị không hợp lệ.');
    assert.equal(res.safe, 'Vui lòng nhập ghi chú.');
  });

  it('10. does not mutate input error or fieldAliasMap', () => {
    const fieldErrors = Object.freeze({ sku_id: 'Thiếu SKU.' });
    const err = Object.freeze({ fieldErrors });
    const aliasMap = Object.freeze({ sku_id: 'skuId' });

    const res = getFieldErrors(err, aliasMap);
    assert.deepEqual(res, { skuId: 'Thiếu SKU.' });
    assert.deepEqual(err.fieldErrors, { sku_id: 'Thiếu SKU.' });
    assert.deepEqual(aliasMap, { sku_id: 'skuId' });
  });

  it('11. preserves existing error-normalizer exports without regression', () => {
    const raw = makeAxiosValidationError({
      error: { code: 'CART_INVALID_INPUT', message: 'Raw msg' },
    });
    assert.equal(typeof normalizeError, 'function');
    assert.equal(typeof resolveNormalizedError, 'function');
    assert.equal(isCancellation(raw), false);
    assert.match(getSafeErrorMessage(raw, 'Fallback'), /Dữ liệu giỏ hàng không hợp lệ/);
  });

  it('12. PH4-06-INP-01: falls back to normalizedError or raw envelope when direct fieldErrors is empty {}', () => {
    const withNormalized = {
      fieldErrors: {},
      normalizedError: {
        fieldErrors: {
          email: 'Email không hợp lệ.',
        },
      },
    };
    assert.deepEqual(getFieldErrors(withNormalized), {
      email: 'Email không hợp lệ.',
    });

    const withRawFallback = {
      fieldErrors: {},
      error: {
        details: [{ field: 'quantity', message: 'Số lượng phải lớn hơn 0.' }],
      },
    };
    assert.deepEqual(getFieldErrors(withRawFallback), {
      quantity: 'Số lượng phải lớn hơn 0.',
    });
  });

  it('13. extracts fieldErrors from raw backend envelope without response wrapper', () => {
    const rawEnvelope = {
      error: {
        details: [
          { field: 'sku_id', message: 'SKU không tồn tại.' },
          { field: 'note', message: 'SELECT * FROM notes WHERE id = 1' },
        ],
      },
    };

    assert.deepEqual(getFieldErrors(rawEnvelope), {
      sku_id: 'SKU không tồn tại.',
      note: 'Giá trị không hợp lệ.',
    });
  });

  it('14. ignores invalid or prototype-pollution alias destinations without dropping valid fields', () => {
    const err = Object.freeze({
      fieldErrors: Object.freeze({
        bad_proto: 'Lỗi 1',
        bad_ctor: 'Lỗi 2',
        bad_proto_prop: 'Lỗi 3',
        bad_empty: 'Lỗi 4',
        valid_field: 'Lỗi hợp lệ.',
      }),
    });
    const aliasMap = Object.freeze({
      bad_proto: '__proto__',
      bad_ctor: 'constructor',
      bad_proto_prop: 'prototype',
      bad_empty: '   ',
      valid_field: 'mappedField',
    });

    const res = getFieldErrors(err, aliasMap);
    assert.deepEqual(res, { mappedField: 'Lỗi hợp lệ.' });
    assert.equal(Object.prototype.hasOwnProperty.call(res, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(res, 'constructor'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(res, 'prototype'), false);
  });
});
