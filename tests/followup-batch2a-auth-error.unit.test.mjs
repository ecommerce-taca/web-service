import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError } from 'axios';

const { getAuthErrorMessage } = await import(
  '../apps/buyer/src/features/auth/utils/authError.js'
);
const { lookupBusinessError } = await import('../shared/utils/error-registry.js');
const { normalizeError } = await import('../shared/utils/error-normalizer.js');

const makeAxiosErr = (status, data, { code = 'ERR_BAD_REQUEST', message } = {}) =>
  new AxiosError(
    message || `Request failed with status code ${status}`,
    code,
    {},
    {},
    status > 0
      ? {
          status,
          statusText: String(status),
          headers: {},
          config: {},
          data,
        }
      : undefined
  );

describe('Follow-up Batch 2A – B2-01 Auth Error Normalization', () => {
  it('1. maps known auth codes via Error Registry cleanly', () => {
    const err = makeAxiosErr(401, {
      error: { code: 'AUTH_INVALID_CREDENTIALS', message: 'Invalid login raw' },
    });
    assert.equal(
      getAuthErrorMessage(err, 'signin'),
      lookupBusinessError('AUTH_INVALID_CREDENTIALS', { context: 'signin' }).message
    );
  });

  it('2. never leaks Vietnamese backend messages containing SQL or stack traces', () => {
    const err = Object.freeze(
      makeAxiosErr(400, {
        error: {
          code: 'AUTH_UNKNOWN_SQL',
          message: 'Lỗi truy vấn: SELECT * FROM users WHERE id = 1 at AuthController.java:42',
        },
      })
    );
    const msg = getAuthErrorMessage(err, 'signin');
    assert.doesNotMatch(msg, /SELECT|users|AuthController|SQL|java/i);
    assert.equal(msg, 'Email/Số điện thoại hoặc mật khẩu không chính xác.');
  });

  it('3. never leaks plain JavaScript Error with Vietnamese technical message or raw Vietnamese string', () => {
    const plainErr = new Error('Lỗi kết nối PostgreSQL tại 127.0.0.1:5432');
    const msg1 = getAuthErrorMessage(plainErr, 'signup');
    assert.doesNotMatch(msg1, /PostgreSQL|127\.0\.0\.1|5432/i);
    assert.equal(msg1, 'Đăng ký không thành công. Vui lòng kiểm tra lại thông tin.');

    const rawStringMsg = getAuthErrorMessage('Lỗi nội bộ: JDBC SQLSTATE 42P01', 'profile');
    assert.doesNotMatch(rawStringMsg, /JDBC|SQLSTATE|42P01/i);
    assert.equal(rawStringMsg, 'Cập nhật thông tin hồ sơ thất bại. Vui lòng thử lại.');
  });

  it('4. never exposes raw English backend messages', () => {
    const err = makeAxiosErr(400, {
      error: { code: 'UNKNOWN_EN_ERR', message: 'NullPointerException: user token null' },
    });
    const msg = getAuthErrorMessage(err, 'forgot');
    assert.doesNotMatch(msg, /NullPointerException|user token null/i);
    assert.equal(msg, 'Không thể gửi yêu cầu đặt lại mật khẩu. Vui lòng thử lại.');
  });

  it('5 & 6. handles Axios network errors, ERR_NETWORK, and timeouts via Error Foundation', () => {
    const netErr = new AxiosError('Network Error', 'ERR_NETWORK', {}, {});
    const msg1 = getAuthErrorMessage(netErr, 'signin');
    assert.doesNotMatch(msg1, /Network Error|ERR_NETWORK/i);
    assert.match(msg1, /Không thể kết nối đến máy chủ/);

    const timeoutErr = new AxiosError('timeout of 5000ms exceeded', 'ECONNABORTED', {}, {});
    const msg2 = getAuthErrorMessage(timeoutErr, 'signin');
    assert.doesNotMatch(msg2, /timeout of|ECONNABORTED/i);
    assert.match(msg2, /quá thời gian/);
  });

  it('7. respects pre-attached normalizedError according to contract', () => {
    const err = makeAxiosErr(429, { error: { code: 'AUTH_RESEND_LIMIT_EXCEEDED' } });
    err.normalizedError = normalizeError(err);
    assert.equal(
      getAuthErrorMessage(err, 'resend'),
      lookupBusinessError('AUTH_RESEND_LIMIT_EXCEEDED', { context: 'resend' }).message
    );

    const networkNormalizedOnly = {
      normalizedError: {
        category: 'network',
        status: null,
        code: 'ERR_NETWORK',
        userMessage: 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.',
      },
    };
    assert.equal(
      getAuthErrorMessage(networkNormalizedOnly, 'signin'),
      networkNormalizedOnly.normalizedError.userMessage
    );
  });

  it('8. returns empty string for ERR_CANCELED and AbortError cancellations', () => {
    assert.equal(getAuthErrorMessage(new AxiosError('canceled', 'ERR_CANCELED'), 'signin'), '');
    const abortErr = new Error('Aborted');
    abortErr.name = 'AbortError';
    assert.equal(getAuthErrorMessage(abortErr, 'profile'), '');
  });

  it('9. preserves context-specific fallbacks and status mappings across signin/signup/verify/forgot/reset/profile', () => {
    assert.equal(
      getAuthErrorMessage(makeAxiosErr(401, {}), 'signin'),
      'Email/Số điện thoại hoặc mật khẩu không chính xác.'
    );
    assert.equal(
      getAuthErrorMessage(makeAxiosErr(401, {}), 'signup'),
      'Tài khoản hoặc email này đã tồn tại trong hệ thống. Vui lòng đăng nhập.'
    );
    assert.equal(
      getAuthErrorMessage(makeAxiosErr(401, {}), 'verify'),
      'Đường dẫn xác thực không hợp lệ hoặc đã hết hạn.'
    );
    assert.equal(
      getAuthErrorMessage(makeAxiosErr(409, {}), 'profile'),
      'Email của tài khoản này đã được xác thực trước đó.'
    );
    assert.equal(
      getAuthErrorMessage(makeAxiosErr(404, {}), 'signin'),
      'Tài khoản không tồn tại trên hệ thống. Vui lòng kiểm tra lại hoặc đăng ký mới.'
    );
    assert.equal(
      getAuthErrorMessage(makeAxiosErr(400, {}), 'reset'),
      'Đặt lại mật khẩu thất bại, đường dẫn có thể đã hết hạn.'
    );
    assert.equal(
      getAuthErrorMessage(makeAxiosErr(400, {}), 'forgot'),
      'Không thể gửi yêu cầu đặt lại mật khẩu. Vui lòng thử lại.'
    );
  });

  it('10. resolves previously missed Error Registry auth codes accurately', () => {
    const codes = [
      'AUTH_OTP_INVALID',
      'AUTH_OTP_EXPIRED',
      'AUTH_EMAIL_NOT_VERIFIED',
      'AUTH_REFRESH_TOKEN_INVALID',
    ];
    for (const code of codes) {
      const err = makeAxiosErr(400, { error: { code, message: 'Raw backend text' } });
      assert.equal(
        getAuthErrorMessage(err, 'verify'),
        lookupBusinessError(code, { context: 'verify' }).message
      );
    }
  });
});
