import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AxiosError } from 'axios';

const { getAuthErrorMessage } = await import(
  '../apps/buyer/src/features/auth/utils/authError.js'
);
const { executeGoogleLogin, INVALID_GOOGLE_PAYLOAD_MESSAGE } = await import(
  '../apps/buyer/src/features/auth/utils/googleLogin.js'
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

  it('11. executes real executeGoogleLogin for success, missing user/tokens, ERR_CANCELED, AbortError, backend errors, and unmount safety', async () => {
    // 1. Success -> calls onSuccess, no error, loading released
    {
      let errorMsg = '';
      let loggedIn = null;
      let loading = true;
      await executeGoogleLogin({
        idToken: 'google-id-token',
        loginWithGoogle: async () => ({ data: { user: { id: 'u1' }, tokens: { access_token: 't1' } } }),
        onSuccess: (u, t) => { loggedIn = { u, t }; },
        onError: (m) => { errorMsg = m; },
        onLoadingChange: (v) => { loading = v; },
      });
      assert.equal(errorMsg, '');
      assert.deepEqual(loggedIn, { u: { id: 'u1' }, t: { access_token: 't1' } });
      assert.equal(loading, false);
    }

    // 2. Invalid payload missing user or tokens -> safe Vietnamese message, loading released
    for (const badRes of [
      { data: { tokens: { access_token: 't1' } } }, // missing user
      { data: { user: { id: 'u1' } } },             // missing tokens
      {},
    ]) {
      let errorMsg = '';
      let loggedIn = false;
      let loading = true;
      await executeGoogleLogin({
        idToken: 'google-id-token',
        loginWithGoogle: async () => badRes,
        onSuccess: () => { loggedIn = true; },
        onError: (m) => { errorMsg = m; },
        onLoadingChange: (v) => { loading = v; },
      });
      assert.equal(loggedIn, false);
      assert.equal(loading, false);
      assert.equal(errorMsg, INVALID_GOOGLE_PAYLOAD_MESSAGE);
    }

    // 3. ERR_CANCELED -> no error shown, loading released
    {
      let errorMsg = null;
      let loading = true;
      await executeGoogleLogin({
        idToken: 'google-id-token',
        loginWithGoogle: async () => { throw new AxiosError('canceled', 'ERR_CANCELED'); },
        onSuccess: () => {},
        onError: (m) => { errorMsg = m; },
        onLoadingChange: (v) => { loading = v; },
      });
      assert.equal(errorMsg, null);
      assert.equal(loading, false);
    }

    // 4. AbortError -> no error shown, loading released
    {
      let errorMsg = null;
      let loading = true;
      await executeGoogleLogin({
        idToken: 'google-id-token',
        loginWithGoogle: async () => {
          const abortErr = new Error('The user aborted a request.');
          abortErr.name = 'AbortError';
          throw abortErr;
        },
        onSuccess: () => {},
        onError: (m) => { errorMsg = m; },
        onLoadingChange: (v) => { loading = v; },
      });
      assert.equal(errorMsg, null);
      assert.equal(loading, false);
    }

    // 5. Normal backend error -> google context fallback & no raw leak, loading released
    {
      let errorMsg = '';
      let loading = true;
      const rawGoogleErr = makeAxiosErr(400, {
        error: { code: 'GOOGLE_RAW_ERR', message: 'SQLSTATE 42000 OAuth token verify failed' },
      });
      await executeGoogleLogin({
        idToken: 'google-id-token',
        loginWithGoogle: async () => { throw rawGoogleErr; },
        onSuccess: () => {},
        onError: (m) => { errorMsg = m; },
        onLoadingChange: (v) => { loading = v; },
      });
      assert.equal(errorMsg, 'Đăng nhập Google không thành công. Vui lòng thử lại.');
      assert.doesNotMatch(errorMsg, /SQLSTATE|OAuth/i);
      assert.equal(loading, false);
    }

    // 6. Unmounted during in-flight request -> no post-unmount state updates
    {
      let active = true;
      let called = false;
      await executeGoogleLogin({
        idToken: 'google-id-token',
        loginWithGoogle: async () => {
          active = false;
          return { data: { user: { id: 'u1' }, tokens: { access_token: 't1' } } };
        },
        onSuccess: () => { called = true; },
        onError: () => { called = true; },
        onLoadingChange: () => { called = true; },
        isActive: () => active,
      });
      assert.equal(called, false);
    }

    // 7. Existing contexts remain intact
    assert.equal(getAuthErrorMessage(makeAxiosErr(400, {}), 'resend'), 'Không thể gửi lại email xác thực. Vui lòng thử lại sau.');
    assert.equal(getAuthErrorMessage(makeAxiosErr(400, {}), 'unknown_ctx'), 'Đã có lỗi xảy ra. Vui lòng thử lại sau.');

    // 8. AuthModal.jsx wires Google login callbacks to shared executeGoogleLogin handler without `||` fallback
    const authModalSrc = fs.readFileSync(
      new URL('../apps/buyer/src/features/auth/components/AuthModal.jsx', import.meta.url),
      'utf8'
    );
    const executeMatches = authModalSrc.match(/executeGoogleLogin\(/g) || [];
    const handlerInvocations = authModalSrc.match(/googleCredentialHandlerRef\.current\?\.\(/g) || [];
    assert.ok(executeMatches.length >= 1, 'AuthModal must invoke executeGoogleLogin');
    assert.equal(handlerInvocations.length, 2, 'Both GIS initialize callbacks must delegate to googleCredentialHandlerRef');
    assert.doesNotMatch(authModalSrc, /getAuthErrorMessage\(err,\s*'google'\)\s*\|\|/);
  });

  it('apiClient does not trigger refresh or clear session on 401 CART_UNAUTHENTICATED', async () => {
    const { setupBrowserMocks } = await import('./test-env.mjs');
    const storage = setupBrowserMocks();
    storage.setItem('taca_access_token', 'valid-jwt-placeholder');
    storage.setItem('taca_refresh_token', 'valid-refresh-placeholder');
    storage.setItem('taca_user', JSON.stringify({ id: 'u1' }));

    const { default: apiClient } = await import('../shared/utils/api-client.js');
    const originalAdapter = apiClient.defaults.adapter;
    const calledUrls = [];

    apiClient.defaults.adapter = async (config) => {
      calledUrls.push(config.url);
      const err = new AxiosError('Request failed with status code 401', 'ERR_BAD_REQUEST', config);
      err.response = {
        status: 401,
        data: { error: { code: 'CART_UNAUTHENTICATED', message: 'Authentication required' } },
        config,
      };
      throw err;
    };

    try {
      await assert.rejects(() => apiClient.get('/cart'), (err) => err?.response?.status === 401);
      assert.deepEqual(calledUrls, ['/cart']);
      assert.equal(storage.getItem('taca_access_token'), 'valid-jwt-placeholder');
      assert.equal(storage.getItem('taca_refresh_token'), 'valid-refresh-placeholder');
    } finally {
      apiClient.defaults.adapter = originalAdapter;
      storage.clear();
    }
  });
});
