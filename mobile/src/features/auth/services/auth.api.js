import { apiClient, isMockMode, unwrapApiResponse } from '../../../lib/api';
import { MOCK_BUYER_USER, mockDelay } from '../../../lib/mock-data';
import { tokenStorage } from '../../../lib/storage';
import { toBackendPhone } from '../../../../../shared/utils/phone';

let pendingVerificationAccessToken = null;
let pendingVerificationEpoch = 0;

export const clearPendingVerification = () => {
  pendingVerificationEpoch += 1;
  pendingVerificationAccessToken = null;
};

const extractSessionFromResponse = (response) => {
  const payload = unwrapApiResponse(response) || response;
  const user = payload?.user || response?.data?.user || response?.user || null;
  const tokensObj = payload?.tokens || response?.data?.tokens || payload;
  const accessToken =
    tokensObj?.access_token ||
    payload?.access_token ||
    response?.data?.access_token ||
    null;
  const refreshToken =
    tokensObj?.refresh_token ||
    payload?.refresh_token ||
    response?.data?.refresh_token ||
    null;

  return { user, accessToken, refreshToken, raw: payload };
};

export const authApi = {
  clearPendingVerification,

  /**
   * Đăng nhập thật qua API Gateway: POST /auth/signin
   */
  signIn: async ({ identifier, password, rememberMe = true }) => {
    clearPendingVerification();
    const requestEpoch = pendingVerificationEpoch;
    const rawId = String(identifier || '').trim();
    const isEmail = rawId.includes('@');

    if (isMockMode()) {
      await mockDelay(450);
      if (rawId.toLowerCase() === 'unverified@taca.vn') {
        const err = new Error(
          'Tài khoản chưa được xác minh email. Vui lòng kiểm tra hộp thư để kích hoạt.'
        );
        err.response = {
          status: 403,
          data: { error: { code: 'AUTH_EMAIL_NOT_VERIFIED', message: err.message } },
        };
        err.unverifiedEmail = rawId.toLowerCase();
        throw err;
      }
      if (!password || password.length < 6) {
        const err = new Error('Email/Số điện thoại hoặc mật khẩu không chính xác.');
        err.response = {
          status: 401,
          data: { error: { code: 'AUTH_INVALID_CREDENTIALS', message: err.message } },
        };
        throw err;
      }
      const user = {
        ...MOCK_BUYER_USER,
        ...(isEmail ? { email: rawId.toLowerCase() } : { phone: toBackendPhone(rawId) }),
      };
      return {
        user,
        accessToken: `mock-access-token-${Date.now()}`,
        refreshToken: `mock-refresh-token-${Date.now()}`,
        raw: { user },
      };
    }

    const normalizedId = isEmail ? rawId.toLowerCase() : toBackendPhone(rawId);

    const response = await apiClient.post('/auth/signin', {
      identifier: normalizedId,
      password,
      remember_me: rememberMe !== false,
    });

    const session = extractSessionFromResponse(response);

    if (session.user && session.user.email_verified === false) {
      // Giữ access_token tạm trong RAM (KHÔNG lưu xuống SecureStore) chỉ để gọi POST /auth/email/resend
      if (requestEpoch === pendingVerificationEpoch) {
        pendingVerificationAccessToken = session.accessToken || null;
      }
      const err = new Error(
        'Tài khoản chưa được xác minh email. Vui lòng kiểm tra hộp thư để kích hoạt.'
      );
      err.response = {
        status: 403,
        data: {
          error: {
            code: 'AUTH_EMAIL_NOT_VERIFIED',
            message: err.message,
          },
        },
      };
      err.unverifiedEmail = session.user.email || rawId;
      throw err;
    }

    if (!session.accessToken) {
      throw new Error('Phản hồi đăng nhập không chứa mã phiên hợp lệ.');
    }

    return session;
  },

  /**
   * Đăng ký tài khoản mới: POST /auth/signup
   */
  signUp: async ({ fullName, email, phone, password }) => {
    clearPendingVerification();
    const requestEpoch = pendingVerificationEpoch;
    const cleanPhone = String(phone || '').trim();
    const normalizedPhone = cleanPhone ? toBackendPhone(cleanPhone) : null;

    if (isMockMode()) {
      await mockDelay(500);
      const user = {
        ...MOCK_BUYER_USER,
        id: `mock-user-${Date.now()}`,
        full_name: String(fullName || '').trim(),
        email: String(email || '').trim().toLowerCase(),
        phone: normalizedPhone || MOCK_BUYER_USER.phone,
        email_verified: false,
      };
      return {
        user,
        accessToken: null,
        refreshToken: null,
        raw: { user },
      };
    }

    const response = await apiClient.post('/auth/signup', {
      full_name: String(fullName || '').trim(),
      email: String(email || '').trim().toLowerCase(),
      password,
      ...(normalizedPhone ? { phone: normalizedPhone } : {}),
    });

    const session = extractSessionFromResponse(response);
    if (
      requestEpoch === pendingVerificationEpoch &&
      session.user?.email_verified !== true &&
      session.accessToken
    ) {
      // Giữ access_token tạm trong RAM để người dùng bấm "Gửi lại email xác minh" không bị 401
      pendingVerificationAccessToken = session.accessToken;
    } else if (requestEpoch === pendingVerificationEpoch) {
      pendingVerificationAccessToken = null;
    }

    return session;
  },

  /**
   * Đăng nhập Google OAuth: POST /auth/google
   */
  signInWithGoogle: async (idToken) => {
    clearPendingVerification();
    const cleanToken = String(idToken || '').trim();
    if (isMockMode()) {
      await mockDelay(400);
      return {
        user: { ...MOCK_BUYER_USER, google_linked: true },
        accessToken: `mock-google-access-${Date.now()}`,
        refreshToken: `mock-google-refresh-${Date.now()}`,
        raw: { user: MOCK_BUYER_USER },
      };
    }
    if (!cleanToken) {
      throw new Error('Không lấy được mã xác thực hợp lệ từ Google. Vui lòng thử lại.');
    }
    const response = await apiClient.post('/auth/google', {
      id_token: cleanToken,
    });
    const session = extractSessionFromResponse(response);
    if (!session.accessToken) {
      throw new Error('Phản hồi đăng nhập Google không chứa mã phiên hợp lệ.');
    }
    return session;
  },

  /**
   * Liên kết tài khoản Google vào tài khoản hiện tại: POST /auth/identities/google/link
   */
  linkGoogleIdentity: async (idToken) => {
    if (isMockMode()) {
      await mockDelay(350);
      const saved = (await tokenStorage.getUser()) || MOCK_BUYER_USER;
      await tokenStorage.setUser({ ...saved, google_linked: true });
      return { linked: true };
    }
    const response = await apiClient.post('/auth/identities/google/link', {
      id_token: String(idToken || '').trim(),
    });
    return unwrapApiResponse(response);
  },

  /**
   * Đăng xuất phía Backend: POST /auth/signout
   */
  signOut: async () => {
    clearPendingVerification();
    if (isMockMode()) {
      await mockDelay(150);
      return;
    }
    const refreshToken = await tokenStorage.getRefreshToken();
    try {
      await apiClient.post('/auth/signout', refreshToken ? { refresh_token: refreshToken } : {});
    } catch {
      // Vẫn tiếp tục xóa phiên cục bộ nếu token đã hết hạn hoặc mất mạng
    }
  },

  /**
   * Lấy hồ sơ người dùng hiện tại: GET /users/me
   */
  getCurrentUser: async () => {
    if (isMockMode()) {
      const saved = await tokenStorage.getUser();
      return saved || MOCK_BUYER_USER;
    }
    const response = await apiClient.get('/users/me');
    const payload = unwrapApiResponse(response);
    return payload?.user || payload || null;
  },

  /**
   * Xác thực email từ mã / link: POST /auth/email/verify
   */
  verifyEmail: async (token) => {
    if (isMockMode()) {
      await mockDelay(400);
      pendingVerificationAccessToken = null;
      return { verified: true, token };
    }
    const response = await apiClient.post('/auth/email/verify', {
      token: String(token || '').trim(),
    });
    pendingVerificationAccessToken = null;
    return unwrapApiResponse(response);
  },

  /**
   * Gửi lại email xác thực: POST /auth/email/resend
   */
  resendVerificationEmail: async (email) => {
    if (isMockMode()) {
      await mockDelay(400);
      return { accepted: true, email };
    }
    const storedAccessToken = pendingVerificationAccessToken
      ? null
      : await tokenStorage.getAccessToken();
    if (!pendingVerificationAccessToken && !storedAccessToken) {
      const err = new Error(
        'Phiên xác minh tạm đã hết hạn. Vui lòng đăng nhập lại để gửi lại email xác minh.'
      );
      err.response = {
        status: 401,
        data: {
          error: {
            code: 'AUTH_SESSION_EXPIRED',
            message: err.message,
          },
        },
      };
      throw err;
    }
    const config = pendingVerificationAccessToken
      ? {
          _preserveAuthHeader: true,
          headers: { Authorization: `Bearer ${pendingVerificationAccessToken}` },
        }
      : undefined;
    const response = await apiClient.post(
      '/auth/email/resend',
      { purpose: 'EMAIL_VERIFY' },
      config
    );
    return unwrapApiResponse(response);
  },

  /**
   * Khởi tạo quên mật khẩu: POST /auth/password/forgot
   */
  forgotPassword: async (identifier) => {
    const rawId = String(identifier || '').trim();
    const isEmail = rawId.includes('@');
    if (isMockMode()) {
      await mockDelay(400);
      return { accepted: true, identifier: rawId };
    }
    const normalizedId = isEmail ? rawId.toLowerCase() : toBackendPhone(rawId);

    const response = await apiClient.post('/auth/password/forgot', {
      identifier: normalizedId,
    });
    return unwrapApiResponse(response);
  },

  /**
   * Đặt lại mật khẩu mới: POST /auth/password/reset
   */
  resetPassword: async ({ token, newPassword }) => {
    if (isMockMode()) {
      await mockDelay(450);
      return { success: true };
    }
    const response = await apiClient.post('/auth/password/reset', {
      token: String(token || '').trim(),
      new_password: newPassword,
    });
    return unwrapApiResponse(response);
  },

  /**
   * Cập nhật hồ sơ người dùng: PUT /users/me
   * Chỉ gửi các trường hợp lệ: full_name, phone, date_of_birth
   */
  updateProfile: async ({ full_name, phone, date_of_birth } = {}) => {
    const cleanPayload = {};
    if (full_name !== undefined && String(full_name).trim()) {
      cleanPayload.full_name = String(full_name).trim();
    }
    if (phone !== undefined) {
      const trimmedPhone = phone === null ? '' : String(phone).trim();
      cleanPayload.phone = trimmedPhone ? toBackendPhone(trimmedPhone) : null;
    }
    if (date_of_birth !== undefined) {
      cleanPayload.date_of_birth = date_of_birth ? String(date_of_birth).trim() : null;
    }

    if (isMockMode()) {
      await mockDelay(350);
      const saved = (await tokenStorage.getUser()) || MOCK_BUYER_USER;
      const updated = { ...saved, ...cleanPayload };
      await tokenStorage.setUser(updated);
      return updated;
    }

    const response = await apiClient.put('/users/me', cleanPayload);
    const payload = unwrapApiResponse(response);
    const updated = payload?.user || payload || cleanPayload;
    if (updated && typeof updated === 'object') {
      const saved = await tokenStorage.getUser();
      await tokenStorage.setUser(saved ? { ...saved, ...updated } : updated);
    }
    return updated;
  },

  /**
   * Đổi mật khẩu tài khoản: POST /auth/password/change
   * Contract BE: { current_password, new_password } (12-72 ký tự)
   */
  changePassword: async ({ currentPassword, newPassword, allSessions = false }) => {
    const cleanCurrent = String(currentPassword ?? '');
    const cleanNew = String(newPassword ?? '');

    if (isMockMode()) {
      await mockDelay(400);
      if (!cleanCurrent || cleanCurrent.length < 6) {
        const err = new Error('Mật khẩu hiện tại không chính xác.');
        err.response = {
          status: 400,
          data: {
            error: {
              code: 'AUTH_INVALID_CREDENTIALS',
              message: err.message,
            },
          },
        };
        throw err;
      }
      return { success: true };
    }

    const response = await apiClient.post('/auth/password/change', {
      current_password: cleanCurrent,
      new_password: cleanNew,
      all_sessions: Boolean(allSessions),
    });
    const session = extractSessionFromResponse(response);
    const tokenUpdates = {};
    if (session.accessToken) tokenUpdates.accessToken = session.accessToken;
    if (session.refreshToken) tokenUpdates.refreshToken = session.refreshToken;
    if (tokenUpdates.accessToken || tokenUpdates.refreshToken) {
      await tokenStorage.setTokens(tokenUpdates);
    }
    return unwrapApiResponse(response) || { success: true };
  },

  /**
   * Gửi OTP xác thực số điện thoại: POST /auth/phone/request-otp
   */
  requestPhoneOtp: async (phone) => {
    const normalizedPhone = toBackendPhone(String(phone || '').trim());
    if (isMockMode()) {
      await mockDelay(350);
      return { challenge_id: `mock-otp-${Date.now()}` };
    }
    const response = await apiClient.post('/auth/phone/request-otp', {
      phone: normalizedPhone,
    });
    return unwrapApiResponse(response);
  },

  /**
   * Xác thực OTP số điện thoại: POST /auth/phone/verify-otp
   */
  verifyPhoneOtp: async ({ challengeId, otp }) => {
    if (isMockMode()) {
      await mockDelay(350);
      if (String(otp || '').trim() !== '123456') {
        const err = new Error('Mã OTP không đúng (dùng 123456 trong chế độ Mock).');
        err.response = {
          status: 400,
          data: { error: { code: 'AUTH_OTP_INVALID', message: err.message } },
        };
        throw err;
      }
      const saved = (await tokenStorage.getUser()) || MOCK_BUYER_USER;
      await tokenStorage.setUser({ ...saved, phone_verified: true });
      return { success: true };
    }
    const response = await apiClient.post('/auth/phone/verify-otp', {
      challenge_id: String(challengeId || '').trim(),
      otp: String(otp || '').trim(),
    });
    return unwrapApiResponse(response);
  },
};
