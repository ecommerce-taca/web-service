import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError } from 'axios';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();
const sessionStore = new Map();
globalThis.sessionStorage = {
  getItem: (key) => (sessionStore.has(String(key)) ? sessionStore.get(String(key)) : null),
  setItem: (key, val) => sessionStore.set(String(key), String(val)),
  removeItem: (key) => sessionStore.delete(String(key)),
  clear: () => sessionStore.clear(),
};

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { authApi } = await import('../apps/buyer/src/features/auth/services/auth.api.js');
const {
  AUTH_EMAIL_NOT_VERIFIED_MESSAGE,
  createAuthModalInitialState,
  createEmailVerificationState,
  createEmailVerifiedSignInState,
  executePasswordSignIn,
  executeResendVerification,
} = await import('../apps/buyer/src/features/auth/utils/authModalHelpers.js');

describe('Batch 1 – NEW-08 & NEW-AUDIT-03 Email Verification & AuthModal Async Lifecycle', () => {
  const originalAdapter = apiClient.defaults.adapter;

  beforeEach(() => {
    storage.clear();
    sessionStore.clear();
    storage.setItem('taca_mock_mode', 'false');
    authApi.clearPendingVerification();
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    authApi.clearPendingVerification();
    storage.clear();
    sessionStore.clear();
  });

  it('NEW-08 (live): login with unverified email returns email_verified: false without tokens and stores ZERO tokens in localStorage', async () => {
    apiClient.defaults.adapter = async (config) => {
      assert.equal(config.url, '/auth/signin');
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: {
          data: {
            user: {
              id: 'u-unverified',
              email: 'unverified@taca.vn',
              email_verified: false,
            },
            tokens: {
              access_token: 'unverified-jwt-secret',
              refresh_token: 'unverified-refresh-secret',
            },
          },
        },
      };
    };

    const res = await authApi.login({ identifier: '0909888999', password: 'Password123456@' });

    assert.equal(res.data.user.email, 'unverified@taca.vn');
    assert.equal(res.data.user.email_verified, false);
    assert.equal(res.data.tokens, null);
    assert.equal(storage.getItem('taca_access_token'), null);
    assert.equal(storage.getItem('taca_refresh_token'), null);
    assert.equal(storage.getItem('taca_user'), null);
  });

  it('NEW-08 (live): resendEmailVerification uses in-memory pending token and clearPendingVerification removes it cleanly', async () => {
    const seenResendAuth = [];

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/signin') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            data: {
              user: { id: 'u-unverified', email: 'buyer@taca.vn', email_verified: false },
              tokens: { access_token: 'ephemeral-verify-jwt', refresh_token: 'ephemeral-rt' },
            },
          },
        };
      }
      if (config.url === '/auth/email/resend') {
        seenResendAuth.push(config.headers?.Authorization || config.headers?.get?.('Authorization') || null);
        return {
          status: 202,
          statusText: 'Accepted',
          headers: {},
          config,
          data: { data: { accepted: true, expires_at: '2026-12-15T00:00:00Z' } },
        };
      }
      throw new Error(`Unexpected url: ${config.url}`);
    };

    await authApi.login({ identifier: 'buyer@taca.vn', password: 'Password123456@' });
    assert.equal(storage.getItem('taca_access_token'), null);

    const resendRes = await authApi.resendEmailVerification();
    assert.equal(resendRes.data.accepted, true);
    assert.equal(seenResendAuth[0], 'Bearer ephemeral-verify-jwt');
    assert.equal(storage.getItem('taca_access_token'), null);

    authApi.clearPendingVerification();
    await authApi.resendEmailVerification();
    assert.equal(seenResendAuth[1], null);
  });

  it('NEW-08 (cross-account isolation): starting login B, failing login B, register, or loginWithGoogle immediately clears Account A pending token', async () => {
    const seenResendAuth = [];

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/signin') {
        const body = typeof config.data === 'string' ? JSON.parse(config.data) : config.data;
        if (body.identifier === 'a@taca.vn') {
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              data: {
                user: { id: 'u-a', email: 'a@taca.vn', email_verified: false },
                tokens: { access_token: 'token-account-A', refresh_token: 'rt-A' },
              },
            },
          };
        }
        const err = new AxiosError('Invalid credentials', 'ERR_BAD_REQUEST', config);
        err.response = {
          status: 401,
          data: { error: { code: 'AUTH_INVALID_CREDENTIALS', message: 'Invalid credentials' } },
          config,
        };
        throw err;
      }
      if (config.url === '/auth/signup') {
        return { status: 201, statusText: 'Created', headers: {}, config, data: { data: { user: { id: 'u-b' } } } };
      }
      if (config.url === '/auth/google') {
        const err = new AxiosError('Google unavailable', 'ERR_BAD_REQUEST', config);
        err.response = { status: 503, data: { error: { code: 'SERVICE_UNAVAILABLE' } }, config };
        throw err;
      }
      if (config.url === '/auth/email/resend') {
        seenResendAuth.push(config.headers?.Authorization || config.headers?.get?.('Authorization') || null);
        return { status: 202, statusText: 'Accepted', headers: {}, config, data: { data: { accepted: true } } };
      }
      throw new Error(`Unexpected url: ${config.url}`);
    };

    // 1. Account A logs in (unverified) -> token A kept in memory
    await authApi.login({ identifier: 'a@taca.vn', password: 'Password123456@' });

    // 2. Account B tries to log in and fails 401 -> token A must ALREADY be cleared
    await assert.rejects(
      () => authApi.login({ identifier: 'b@taca.vn', password: 'WrongPassword123@' }),
      (err) => err?.response?.status === 401
    );
    await authApi.resendEmailVerification();
    assert.equal(seenResendAuth[0], null);

    // 3. Account A logs in again -> then register() -> token A must be cleared
    await authApi.login({ identifier: 'a@taca.vn', password: 'Password123456@' });
    await authApi.register({ full_name: 'User B', email: 'b@taca.vn', password: 'Password123456@' });
    await authApi.resendEmailVerification();
    assert.equal(seenResendAuth[1], null);

    // 4. Account A logs in again -> then loginWithGoogle() fails -> token A must be cleared
    await authApi.login({ identifier: 'a@taca.vn', password: 'Password123456@' });
    await assert.rejects(() => authApi.loginWithGoogle('real-google-id-token'));
    await authApi.resendEmailVerification();
    assert.equal(seenResendAuth[2], null);
  });

  it('NEW-08/NEW-AUDIT-03 (mock end-to-end): password checked before unverified status; signup -> unverified login -> resend -> verifyEmail -> full login succeeds', async () => {
    storage.setItem('taca_mock_mode', 'true');

    await assert.rejects(
      () => authApi.login({ identifier: 'unverified@taca.vn', password: 'WrongPassword123@' }),
      (err) => err?.response?.data?.error?.code === 'AUTH_INVALID_CREDENTIALS'
    );

    const signupRes = await authApi.register({
      full_name: 'Buyer Test',
      email: 'newbuyer@taca.vn',
      password: 'Password123456@',
    });
    const verifyToken = signupRes.data.verification.token;

    const pendingLogin = await authApi.login({
      identifier: 'newbuyer@taca.vn',
      password: 'Password123456@',
    });
    assert.equal(pendingLogin.data.user.email_verified, false);
    assert.equal(pendingLogin.data.tokens, null);
    assert.equal(storage.getItem('taca_access_token'), null);

    const resendRes = await authApi.resendEmailVerification();
    assert.equal(resendRes.data.accepted, true);

    const verifyRes = await authApi.verifyEmail(verifyToken);
    assert.equal(verifyRes.data.email_verified, true);

    const verifiedLogin = await authApi.login({
      identifier: 'newbuyer@taca.vn',
      password: 'Password123456@',
    });
    assert.equal(verifiedLogin.data.user.email_verified, true);
    assert.ok(verifiedLogin.data.tokens?.access_token);
    assert.ok(verifiedLogin.data.tokens?.refresh_token);
  });

  it('NEW-AUDIT-03 (async epoch guard): closing modal while login or resend is pending prevents stale state/login on reopen', async () => {
    let requestEpoch = 1;
    let isModalOpen = true;
    const isActive = (epochAtStart) => isModalOpen && epochAtStart === requestEpoch;

    // 1. Close modal while verified login is pending -> onLogin & onComplete must NOT run
    let resolvePendingLogin;
    let loggedInCalled = 0;
    let completedCalled = 0;
    let loading = true;

    const epoch1 = requestEpoch;
    const loginPromise = executePasswordSignIn({
      identifier: 'buyer@taca.vn',
      password: 'Password123456@',
      authApi: {
        login: () =>
          new Promise((r) => {
            resolvePendingLogin = r;
          }),
        getProfile: async () => ({ data: { user: { id: 'u1' } } }),
      },
      isActive: () => isActive(epoch1),
      onRequireEmailVerification: () => {},
      onLogin: () => {
        loggedInCalled += 1;
      },
      onComplete: () => {
        completedCalled += 1;
      },
      onError: () => {},
      onLoadingChange: (v) => {
        loading = v;
      },
    });

    // User closes then quickly reopens modal before /auth/signin resolves
    isModalOpen = false;
    requestEpoch += 1;
    isModalOpen = true;

    resolvePendingLogin({
      data: {
        user: { id: 'u1', email_verified: true },
        tokens: { access_token: 'at', refresh_token: 'rt' },
      },
    });
    await loginPromise;

    assert.equal(loggedInCalled, 0);
    assert.equal(completedCalled, 0);
    assert.equal(loading, true); // Old finally must not clobber reopened modal's loading state

    // 2. Close & reopen while resendEmailVerification is pending -> stale resend success/error never overwrites new modal
    let resolvePendingResend;
    let countdown = 60;
    let resendInfo = '';
    const epoch2 = requestEpoch;
    const resendPromise = executeResendVerification({
      authApi: {
        resendEmailVerification: () =>
          new Promise((r) => {
            resolvePendingResend = r;
          }),
      },
      isActive: () => isActive(epoch2),
      onSuccess: () => {
        countdown = 59;
        resendInfo = 'Stale resend info';
      },
      onError: () => {
        resendInfo = 'Stale error';
      },
      onLoadingChange: () => {},
    });

    isModalOpen = false;
    requestEpoch += 1;
    isModalOpen = true;
    countdown = 60;
    resendInfo = '';

    resolvePendingResend({ data: { accepted: true } });
    await resendPromise;

    assert.equal(countdown, 60);
    assert.equal(resendInfo, '');
  });

  it('NEW-AUDIT-03 (state helpers & auth:email_verified transition): unverified, reset, and verified sign-in transitions clear successMessage & passwords', () => {
    const verificationState = createEmailVerificationState({
      user: { email: 'unverified@taca.vn', email_verified: false },
      fallbackIdentifier: '+84909888999',
    });
    assert.deepEqual(verificationState, {
      mode: 'waiting_email_link',
      pendingEmail: 'unverified@taca.vn',
      countdown: 0,
      resendInfo: '',
      password: '',
      confirmPassword: '',
      successMessage: '',
      verifiedBanner: '',
      error: AUTH_EMAIL_NOT_VERIFIED_MESSAGE,
    });

    const reset = createAuthModalInitialState();
    assert.equal(reset.mode, 'signin');
    assert.equal(reset.identifier, '');
    assert.equal(reset.password, '');
    assert.equal(reset.verifiedBanner, '');

    const postVerifiedSignIn = createEmailVerifiedSignInState('verified@taca.vn');
    assert.deepEqual(postVerifiedSignIn, {
      mode: 'signin',
      identifier: 'verified@taca.vn',
      pendingEmail: '',
      password: '',
      error: '',
      successMessage: '',
      verifiedBanner: 'Xác thực email thành công! Bạn có thể đăng nhập ngay bây giờ.',
    });
  });

  it('Bug 1 fix: unverified login transitions to waiting_email_link with loading=false and countdown=0 even when onRequireEmailVerification bumps requestEpoch', async () => {
    let requestEpoch = 1;
    let isModalOpen = true;
    const isActive = (epochAtStart) => isModalOpen && epochAtStart === requestEpoch;

    let mode = 'signin';
    let countdown = 60;
    let pendingEmail = '';
    let loading = true;

    const enterWaitingEmailLink = (userObj, fallbackId) => {
      requestEpoch += 1; // Mirrors AuthModal.enterWaitingEmailLink
      const next = createEmailVerificationState({ user: userObj, fallbackIdentifier: fallbackId });
      mode = next.mode;
      countdown = next.countdown;
      pendingEmail = next.pendingEmail;
    };

    const reqEpoch = requestEpoch;
    await executePasswordSignIn({
      identifier: 'unverified@taca.vn',
      password: 'Password123456@',
      authApi: {
        login: async () => ({
          data: {
            user: { id: 'u-unv', email: 'unverified@taca.vn', email_verified: false },
            tokens: null,
          },
        }),
      },
      isActive: () => isActive(reqEpoch),
      onRequireEmailVerification: enterWaitingEmailLink,
      onLogin: () => {
        throw new Error('Must not log in unverified user');
      },
      onComplete: () => {
        throw new Error('Must not close modal on unverified user');
      },
      onError: () => {
        throw new Error('Must not call onError when transitioning to waiting_email_link');
      },
      onLoadingChange: (v) => {
        loading = v;
      },
    });

    assert.equal(mode, 'waiting_email_link');
    assert.equal(pendingEmail, 'unverified@taca.vn');
    assert.equal(countdown, 0);
    assert.equal(loading, false);
    assert.equal(countdown === 0 && !loading, true);

    // Also verify AUTH_EMAIL_NOT_VERIFIED error path resets loading=false even when epoch increments
    loading = true;
    mode = 'signin';
    const errEpoch = requestEpoch;
    await executePasswordSignIn({
      identifier: 'unverified2@taca.vn',
      password: 'Password123456@',
      authApi: {
        login: async () => {
          const err = new Error('Email not verified');
          err.response = { status: 403, data: { error: { code: 'AUTH_EMAIL_NOT_VERIFIED' } } };
          throw err;
        },
      },
      isActive: () => isActive(errEpoch),
      onRequireEmailVerification: enterWaitingEmailLink,
      onLogin: () => {},
      onComplete: () => {},
      onError: () => {},
      onLoadingChange: (v) => {
        loading = v;
      },
    });

    assert.equal(mode, 'waiting_email_link');
    assert.equal(countdown, 0);
    assert.equal(loading, false);
  });

  it('Bug 2 fix: live signup stores ephemeral access_token in memory (never in localStorage/sessionStorage) and resend sends Authorization header', async () => {
    const seenResendAuth = [];

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/signup') {
        return {
          status: 201,
          statusText: 'Created',
          headers: {},
          config,
          data: {
            data: {
              user: { id: 'u-signup-1', email: 'signup1@taca.vn', email_verified: false },
              tokens: {
                token_type: 'Bearer',
                access_token: 'signup-ephemeral-jwt',
                refresh_token: 'signup-ephemeral-rt',
              },
              verification: { email_sent: true, expires_at: '2026-12-15T00:00:00Z' },
            },
          },
        };
      }
      if (config.url === '/auth/email/resend') {
        seenResendAuth.push(config.headers?.Authorization || config.headers?.get?.('Authorization') || null);
        return {
          status: 202,
          statusText: 'Accepted',
          headers: {},
          config,
          data: { data: { accepted: true } },
        };
      }
      throw new Error(`Unexpected url: ${config.url}`);
    };

    const signupRes = await authApi.register({
      full_name: 'Signup User',
      email: 'signup1@taca.vn',
      password: 'Password123456@',
    });
    assert.equal(signupRes.data.user.email_verified, false);
    assert.equal(storage.getItem('taca_access_token'), null);
    assert.equal(storage.getItem('taca_refresh_token'), null);
    assert.equal(storage.getItem('taca_user'), null);
    assert.equal(sessionStorage.getItem('taca_access_token'), null);
    assert.equal(sessionStorage.getItem('taca_refresh_token'), null);
    assert.equal(sessionStorage.getItem('taca_user'), null);

    await authApi.resendEmailVerification();
    assert.equal(seenResendAuth[0], 'Bearer signup-ephemeral-jwt');
    assert.equal(storage.getItem('taca_access_token'), null);
    assert.equal(sessionStorage.getItem('taca_access_token'), null);

    authApi.clearPendingVerification();
    await authApi.resendEmailVerification();
    assert.equal(seenResendAuth[1], null);
  });

  it('Bug 2 fix (cross-account & stale pending signup isolation): signup A -> login/register B or closing modal while signup pending never leaks A token', async () => {
    const seenResendAuth = [];
    let resolveSignupA;
    let notifySignupAStarted;
    const signupAStarted = new Promise((r) => { notifySignupAStarted = r; });

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/signup') {
        const body = typeof config.data === 'string' ? JSON.parse(config.data) : config.data;
        if (body.email === 'a-pending@taca.vn') {
          return new Promise((resolve) => {
            resolveSignupA = () =>
              resolve({
                status: 201,
                statusText: 'Created',
                headers: {},
                config,
                data: {
                  data: {
                    user: { id: 'u-a-pend', email: 'a-pending@taca.vn', email_verified: false },
                    tokens: { access_token: 'stale-signup-token-A', refresh_token: 'rt-A' },
                  },
                },
              });
            notifySignupAStarted();
          });
        }
        return {
          status: 201,
          statusText: 'Created',
          headers: {},
          config,
          data: {
            data: {
              user: { id: 'u-b', email: 'b@taca.vn', email_verified: false },
              tokens: { access_token: 'signup-token-B', refresh_token: 'rt-B' },
            },
          },
        };
      }
      if (config.url === '/auth/signin') {
        const err = new AxiosError('Invalid credentials', 'ERR_BAD_REQUEST', config);
        err.response = {
          status: 401,
          data: { error: { code: 'AUTH_INVALID_CREDENTIALS', message: 'Invalid credentials' } },
          config,
        };
        throw err;
      }
      if (config.url === '/auth/email/resend') {
        seenResendAuth.push(config.headers?.Authorization || config.headers?.get?.('Authorization') || null);
        return { status: 202, statusText: 'Accepted', headers: {}, config, data: { data: { accepted: true } } };
      }
      throw new Error(`Unexpected url: ${config.url}`);
    };

    // 1. Signup A completes -> switch to failing login B -> A token cleared
    await authApi.register({ full_name: 'User B', email: 'b@taca.vn', password: 'Password123456@' });
    await assert.rejects(() => authApi.login({ identifier: 'other@taca.vn', password: 'WrongPassword123@' }));
    await authApi.resendEmailVerification();
    assert.equal(seenResendAuth[0], null);

    // 2. Signup A is pending, modal closes (clearPendingVerification), then Signup A resolves late -> A token MUST NOT be stored
    const pendingSignupPromise = authApi.register({
      full_name: 'Pending A',
      email: 'a-pending@taca.vn',
      password: 'Password123456@',
    });
    await signupAStarted;
    authApi.clearPendingVerification();
    resolveSignupA();
    await pendingSignupPromise;

    await authApi.resendEmailVerification();
    assert.equal(seenResendAuth[1], null);
  });
});
