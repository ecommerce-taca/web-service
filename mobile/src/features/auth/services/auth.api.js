import { apiClient, isMockMode, unwrapApiResponse } from '../../../lib/api';
import { MOCK_BUYER_USER, mockDelay } from '../../../lib/mock-data';
import { tokenStorage } from '../../../lib/storage';
import { toBackendPhone } from '../../../../../shared/utils/phone';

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
  /**
   * Đăng nhập thật qua API Gateway: POST /auth/signin
   */
  signIn: async ({ identifier, password, rememberMe = true }) => {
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

    return extractSessionFromResponse(response);
  },

  /**
   * Đăng nhập Google OAuth: POST /auth/google
   */
  signInWithGoogle: async (idToken) => {
    const response = await apiClient.post('/auth/google', {
      id_token: idToken,
    });
    return extractSessionFromResponse(response);
  },

  /**
   * Đăng xuất phía Backend: POST /auth/signout
   */
  signOut: async () => {
    if (isMockMode()) {
      await mockDelay(150);
      return;
    }
    const refreshToken = await tokenStorage.getRefreshToken();
    if (!refreshToken) return;
    try {
      await apiClient.post('/auth/signout', { refresh_token: refreshToken });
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
      return { verified: true, token };
    }
    const response = await apiClient.post('/auth/email/verify', {
      token: String(token || '').trim(),
    });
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
    const response = await apiClient.post('/auth/email/resend', {
      purpose: 'EMAIL_VERIFY',
      ...(email ? { email: String(email).trim().toLowerCase() } : {}),
    });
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
};
