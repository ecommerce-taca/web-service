import apiClient, { isMockMode } from '../../../../../../shared/utils/api-client';
import { toBackendPhone } from '../../../../../../shared/utils/phone';

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// Giữ access_token ngắn hạn trong bộ nhớ chỉ phục vụ /auth/email/resend khi email chưa xác minh;
// tuyệt đối không ghi token chưa xác thực vào localStorage hoặc sessionStorage.
let pendingVerificationAccessToken = null;
let pendingVerificationEpoch = 0;

const resetPendingVerificationToken = () => {
  pendingVerificationEpoch += 1;
  pendingVerificationAccessToken = null;
  return pendingVerificationEpoch;
};

const extractPendingVerificationToken = (response) => {
  const tokens = response?.data?.tokens || response?.tokens;
  return tokens?.access_token || response?.data?.access_token || response?.access_token || null;
};

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('auth:logout', () => {
    resetPendingVerificationToken();
  });
}

// Lấy danh sách tài khoản Mock đã đăng ký và kích hoạt trong localStorage
const getMockUsers = () => {
  const data = localStorage.getItem('taca_mock_users');
  if (data) {
    try {
      return JSON.parse(data);
    } catch {
      // fallback
    }
  }
  const initialUsers = [
    {
      id: '01912f31-7a1b-7c12-9c55-8b1c34a6d001',
      full_name: 'Nguyễn Minh Anh',
      email: 'test@taca.vn',
      phone: '+84909123456',
      password: 'Password123456@',
      email_verified: true,
      phone_verified: false,
      date_of_birth: '1995-01-01'
    },
    {
      id: '01912f31-7a1b-7c12-9c55-8b1c34a6d002',
      full_name: 'Tài Khoản Chưa Kích Hoạt',
      email: 'unverified@taca.vn',
      phone: '+84909888999',
      password: 'Password123456@',
      email_verified: false,
      phone_verified: false,
      date_of_birth: '1998-05-15'
    }
  ];
  localStorage.setItem('taca_mock_users', JSON.stringify(initialUsers));
  return initialUsers;
};

const saveMockUsers = (users) => {
  localStorage.setItem('taca_mock_users', JSON.stringify(users));
};

// Lấy danh sách đăng ký chờ xác thực email qua link (Pending)
const getMockPending = () => {
  const data = localStorage.getItem('taca_mock_pending');
  if (data) {
    try {
      return JSON.parse(data);
    } catch {
      // fallback
    }
  }
  return [];
};

const saveMockPending = (list) => {
  localStorage.setItem('taca_mock_pending', JSON.stringify(list));
};

export const authApi = {
  /**
   * Đăng nhập: POST /auth/signin
   * Hỗ trợ cả Mock và Backend thật qua API Gateway
   */
  login: async (credentials) => {
    // Xóa token tạm của phiên xác minh trước ngay khi bắt đầu luồng đăng nhập mới
    const attemptEpoch = resetPendingVerificationToken();
    if (isMockMode()) {
      await delay(600);
      const rawId = (credentials.identifier || '').trim().toLowerCase();
      const isEmail = rawId.includes('@');

      // 1. Kiểm tra danh sách người dùng đang chờ kích hoạt email (pending)
      const pendings = getMockPending();
      const pendingUser = pendings.find(p => {
        if (isEmail) return (p.email || '').toLowerCase() === rawId;
        const cleanUserPhone = (p.phone || '').replace(/\D/g, '');
        const cleanInputPhone = rawId.replace(/\D/g, '');
        return cleanUserPhone && cleanInputPhone && cleanUserPhone.endsWith(cleanInputPhone.slice(-9));
      });

      if (pendingUser) {
        if (pendingUser.password && credentials.password !== pendingUser.password) {
          const err = new Error('Email/Số điện thoại hoặc mật khẩu không chính xác.');
          err.response = {
            status: 401,
            data: {
              error: {
                code: 'AUTH_INVALID_CREDENTIALS',
                message: 'Email/Số điện thoại hoặc mật khẩu không chính xác.'
              }
            }
          };
          throw err;
        }
        pendingVerificationAccessToken = null;
        return {
          data: {
            user: {
              id: pendingUser.id,
              full_name: pendingUser.full_name,
              email: pendingUser.email,
              phone: pendingUser.phone,
              email_verified: false,
              phone_verified: false
            },
            tokens: null
          }
        };
      }

      // 2. Tìm trong danh sách users chính thức
      const users = getMockUsers();
      const user = users.find(u => {
        if (isEmail) {
          return (u.email || '').toLowerCase() === rawId;
        }
        const cleanUserPhone = (u.phone || '').replace(/\D/g, '');
        const cleanInputPhone = rawId.replace(/\D/g, '');
        return cleanUserPhone && cleanInputPhone && cleanUserPhone.endsWith(cleanInputPhone.slice(-9));
      });

      if (!user) {
        const err = new Error('Email/Số điện thoại hoặc mật khẩu không chính xác.');
        err.response = {
          status: 401,
          data: {
            error: {
              code: 'AUTH_INVALID_CREDENTIALS',
              message: 'Email/Số điện thoại hoặc mật khẩu không chính xác.'
            }
          }
        };
        throw err;
      }

      // 3. Kiểm tra mật khẩu trước khi tiết lộ trạng thái xác thực email
      if (user.password && credentials.password !== user.password) {
        const err = new Error('Email/Số điện thoại hoặc mật khẩu không chính xác.');
        err.response = {
          status: 401,
          data: {
            error: {
              code: 'AUTH_INVALID_CREDENTIALS',
              message: 'Email/Số điện thoại hoặc mật khẩu không chính xác.'
            }
          }
        };
        throw err;
      }

      // 4. Trả về user với email_verified: false (không cấp tokens) để AuthModal chuyển sang màn hình xác minh
      if (user.email_verified === false) {
        pendingVerificationAccessToken = null;
        return {
          data: {
            user: {
              id: user.id,
              full_name: user.full_name,
              email: user.email,
              phone: user.phone,
              email_verified: false,
              phone_verified: user.phone_verified,
              date_of_birth: user.date_of_birth
            },
            tokens: null
          }
        };
      }

      return {
        data: {
          user: {
            id: user.id,
            full_name: user.full_name,
            email: user.email,
            phone: user.phone,
            email_verified: user.email_verified,
            phone_verified: user.phone_verified,
            date_of_birth: user.date_of_birth
          },
          tokens: {
            token_type: 'Bearer',
            access_token: `mock_access_${Date.now()}`,
            refresh_token: `mock_refresh_${Date.now()}`,
            expires_in: 900
          }
        }
      };
    }

    // Kết nối Backend thật
    const rawId = (credentials.identifier || '').trim();
    const isEmail = rawId.includes('@');
    const finalId = isEmail ? rawId : toBackendPhone(rawId);
    const payload = {
      identifier: finalId,
      password: credentials.password,
      remember_me: credentials.remember_me !== false
    };
    const response = await apiClient.post('/auth/signin', payload);
    const loggedUser = response?.data?.user || response?.user;
    if (loggedUser && loggedUser.email_verified === false) {
      // Giữ access_token tạm trong bộ nhớ cho /auth/email/resend, không lưu vào localStorage
      if (attemptEpoch === pendingVerificationEpoch) {
        pendingVerificationAccessToken = extractPendingVerificationToken(response);
      }
      return {
        ...(response && typeof response === 'object' ? response : {}),
        data: {
          ...(response?.data && typeof response.data === 'object' ? response.data : {}),
          user: loggedUser,
          tokens: null,
        },
        ...(response?.user ? { user: loggedUser, tokens: null } : {}),
      };
    }
    if (attemptEpoch === pendingVerificationEpoch) {
      pendingVerificationAccessToken = null;
    }
    return response;
  },

  clearPendingVerification: () => {
    resetPendingVerificationToken();
  },

  /**
   * Đăng nhập / Đăng ký nhanh qua Google: POST /auth/google (Section 3.49 auth-user.md)
   * Nhận Google id_token và trả về session chuẩn (tokens + user)
   */
  loginWithGoogle: async (idToken) => {
    // Không giữ lại token tạm của tài khoản chưa xác minh khi đăng nhập Google
    resetPendingVerificationToken();
    // ==========================================
    // MOCK MODE
    // ==========================================
    if (isMockMode()) {
      await delay(600);

      const mockGoogleUser = {
        id: '01912f31-7a1b-7c12-9c55-google000001',
        full_name: 'Nguyễn Văn Google (Demo)',
        email: 'taca.google.user@gmail.com',
        phone: '+84909123456',
        email_verified: true,
        phone_verified: false,
        roles: ['BUYER'],
        status: 'ACTIVE',
        avatar_url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100'
      };

      const mockTokens = {
        token_type: 'Bearer',
        access_token: `mock_jwt_google_${Date.now()}`,
        refresh_token: `mock_refresh_google_${Date.now()}`,
        expires_in: 900
      };

      // Đồng bộ session vào localStorage
      localStorage.setItem('taca_access_token', mockTokens.access_token);
      localStorage.setItem('taca_refresh_token', mockTokens.refresh_token);
      localStorage.setItem('taca_user', JSON.stringify(mockGoogleUser));

      // Lưu vào danh sách mockUsers nếu chưa có
      const users = getMockUsers();

      if (!users.some(u => u.email === mockGoogleUser.email)) {
        users.push(mockGoogleUser);
        saveMockUsers(users);
      }

      window.dispatchEvent(new Event('auth:login'));

      return {
        data: {
          user: mockGoogleUser,
          tokens: mockTokens
        }
      };
    }

    // ==========================================
    // LIVE BACKEND MODE
    // ==========================================

    // Không cho phép gửi request nếu thiếu Google ID Token
    if (typeof idToken !== 'string' || !idToken.trim()) {
      throw new Error(
        'Không nhận được Google ID Token. Vui lòng thử đăng nhập lại.'
      );
    }

    // Ngăn chặn việc gửi Mock Token lên Backend thật
    if (idToken.startsWith('mock_google_id_token')) {
      throw new Error(
        'Không được sử dụng Mock Google Token khi kết nối Backend thật.'
      );
    }

    // Gửi Google ID Token thật đến Backend
    const response = await apiClient.post('/auth/google', {
      id_token: idToken
    });

    const payload = response?.data?.data || response?.data || response;
    const loggedUser = payload?.user || payload;
    const tokens = payload?.tokens;

    if (!tokens?.access_token) {
      throw new Error('Phản hồi đăng nhập Google thiếu mã xác thực. Vui lòng thử lại.');
    }

    // Đồng bộ session chỉ sau khi xác nhận có access_token hợp lệ
    localStorage.setItem('taca_access_token', tokens.access_token);

    if (tokens?.refresh_token) {
      localStorage.setItem('taca_refresh_token', tokens.refresh_token);
    }

    if (loggedUser && typeof loggedUser === 'object') {
      localStorage.setItem('taca_user', JSON.stringify(loggedUser));
    }

    window.dispatchEvent(new Event('auth:login'));

    return response;
  },

  /**
   * Liên kết tài khoản Google với tài khoản hiện tại: POST /auth/identities/google/link
   * Yêu cầu Bearer JWT và Google ID Token.
   */
  linkGoogleIdentity: async (idToken) => {
    if (isMockMode()) {
      await delay(400);
      return {
        data: {
          provider: 'GOOGLE',
          linked: true,
        },
      };
    }

    if (typeof idToken !== 'string' || !idToken.trim()) {
      throw new Error('Không nhận được Google ID Token. Vui lòng thử lại.');
    }

    if (idToken.startsWith('mock_google_id_token')) {
      throw new Error('Không được sử dụng Mock Google Token khi kết nối Backend thật.');
    }

    const response = await apiClient.post('/auth/identities/google/link', {
      id_token: idToken.trim(),
    });
    return response;
  },

  /**
   * Đăng ký tài khoản: POST /auth/signup
   * Tạo tài khoản với email_verified: false và gửi link kích hoạt đến email
   */
  register: async (userData) => {
    // Xóa token tạm của phiên trước khi đăng ký tài khoản mới
    const attemptEpoch = resetPendingVerificationToken();
    if (isMockMode()) {
      await delay(700);
      const users = getMockUsers();
      const targetEmail = (userData.email || '').trim().toLowerCase();

      // Kiểm tra email đã đăng ký và kích hoạt chưa
      const existingUser = users.find(u => (u.email || '').toLowerCase() === targetEmail);
      if (existingUser && existingUser.email_verified) {
        const err = new Error('Tài khoản hoặc email này đã tồn tại trong hệ thống. Vui lòng đăng nhập.');
        err.response = {
          status: 409,
          data: {
            error: {
              code: 'AUTH_EMAIL_EXISTS',
              message: 'Tài khoản hoặc email này đã tồn tại trong hệ thống. Vui lòng đăng nhập.'
            }
          }
        };
        throw err;
      }

      // Tạo mã token xác thực cho link gửi về email
      const verifyToken = `mock_token_${Date.now()}`;
      const pendings = getMockPending();
      const filtered = pendings.filter(p => (p.email || '').toLowerCase() !== targetEmail);

      const pendingUser = {
        id: `01912f31-7a1b-7c12-9c55-${Date.now().toString().slice(-12)}`,
        full_name: userData.full_name,
        email: targetEmail,
        phone: userData.phone || '',
        password: userData.password,
        email_verified: false,
        token: verifyToken,
        created_at: Date.now()
      };

      filtered.push(pendingUser);
      saveMockPending(filtered);

      return {
        data: {
          user: {
            id: pendingUser.id,
            full_name: pendingUser.full_name,
            email: targetEmail,
            email_verified: false,
            phone: userData.phone || '',
            phone_verified: false,
            roles: ['BUYER'],
            status: 'ACTIVE'
          },
          verification: {
            email_sent: true,
            expires_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
            token: verifyToken // Token link phục vụ kiểm thử tiện lợi trong Mock mode
          }
        }
      };
    }

    // Kết nối Backend thật: chỉ gửi phone nếu người dùng có nhập
    const rawPhone = userData.phone ? userData.phone.trim() : '';
    const finalPhone = rawPhone ? toBackendPhone(rawPhone) : null;
    const payload = {
      full_name: userData.full_name,
      email: userData.email,
      password: userData.password,
      ...(finalPhone ? { phone: finalPhone } : {})
    };
    const response = await apiClient.post('/auth/signup', payload);
    const registeredUser = response?.data?.user || response?.user;
    if (attemptEpoch === pendingVerificationEpoch) {
      pendingVerificationAccessToken =
        registeredUser?.email_verified === true
          ? null
          : extractPendingVerificationToken(response);
    }
    return response;
  },

  /**
   * Đăng xuất: POST /auth/signout
   */
  logout: async () => {
    resetPendingVerificationToken();
    if (isMockMode()) {
      await delay(200);
      return;
    }
    const refreshToken = localStorage.getItem('taca_refresh_token');
    if (refreshToken) {
      await apiClient.post('/auth/signout', { refresh_token: refreshToken });
    }
  },

  /**
   * Xác thực Email qua đường link (token): POST /auth/email/verify
   * Request body: { token: "..." }
   */
  verifyEmail: async (token) => {
    if (isMockMode()) {
      await delay(900);
      const cleanToken = String(token || '').trim();

      if (!cleanToken || cleanToken === 'error') {
        const err = new Error('Đường dẫn xác thực không hợp lệ hoặc đã hết hạn.');
        err.response = {
          status: 400,
          data: {
            error: {
              code: 'AUTH_VERIFICATION_INVALID',
              message: 'Đường dẫn xác thực không hợp lệ hoặc đã hết hạn.'
            }
          }
        };
        throw err;
      }

      const pendings = getMockPending();
      const pendingIndex = pendings.findIndex(p => p.token === cleanToken);

      if (pendingIndex !== -1) {
        const pendingUser = pendings[pendingIndex];
        const activatedUser = {
          id: pendingUser.id,
          full_name: pendingUser.full_name,
          email: pendingUser.email,
          phone: pendingUser.phone,
          password: pendingUser.password,
          email_verified: true,
          phone_verified: false,
          date_of_birth: ''
        };

        const users = getMockUsers();
        const updatedUsers = users.filter(u => (u.email || '').toLowerCase() !== (pendingUser.email || '').toLowerCase());
        updatedUsers.push(activatedUser);
        saveMockUsers(updatedUsers);

        // Xóa khỏi pending
        pendings.splice(pendingIndex, 1);
        saveMockPending(pendings);
        pendingVerificationAccessToken = null;

        return {
          data: {
            user_id: activatedUser.id,
            email_verified: true,
            verified_at: new Date().toISOString(),
            user: {
              id: activatedUser.id,
              full_name: activatedUser.full_name,
              email: activatedUser.email,
              phone: activatedUser.phone,
              email_verified: true,
              phone_verified: false
            }
            // Không trả về tokens theo chuẩn Section 2.5 auth-user.md
          }
        };
      }

      const err = new Error('Đường dẫn xác thực không hợp lệ, đã hết hạn hoặc đã được sử dụng.');
      err.response = {
        status: 400,
        data: {
          error: {
            code: 'AUTH_VERIFICATION_INVALID',
            message: 'Đường dẫn xác thực không hợp lệ, đã hết hạn hoặc đã được sử dụng.'
          }
        }
      };
      throw err;
    }

    // Kết nối Backend thật theo đặc tả API
    const response = await apiClient.post('/auth/email/verify', { token });
    resetPendingVerificationToken();
    return response;
  },

  /**
   * Gửi lại email xác thực: POST /auth/email/resend
   */
  resendEmailVerification: async () => {
    if (isMockMode()) {
      await delay(700);
      const savedUser = localStorage.getItem('taca_user');
      let currentUser = null;
      try {
        currentUser = savedUser ? JSON.parse(savedUser) : null;
      } catch {
        // ignore
      }
      if (currentUser?.email_verified) {
        const err = new Error('Tài khoản này đã được xác thực trước đó.');
        err.response = {
          status: 409,
          data: {
            error: {
              code: 'AUTH_VERIFICATION_ALREADY_COMPLETE',
              message: 'Tài khoản này đã được xác thực trước đó.'
            }
          }
        };
        throw err;
      }
      return {
        data: {
          accepted: true,
          expires_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString()
        }
      };
    }

    const requestConfig = pendingVerificationAccessToken
      ? {
          _preserveAuthHeader: true,
          headers: { Authorization: `Bearer ${pendingVerificationAccessToken}` },
        }
      : undefined;
    const response = await apiClient.post(
      '/auth/email/resend',
      {
        purpose: 'EMAIL_VERIFY'
      },
      requestConfig
    );
    return response;
  },

  requestPhoneOtp: async (phone) => {
    const finalPhone = toBackendPhone(phone);
    if (isMockMode()) {
      await delay(700);
      return { data: { challenge_id: 'mock_challenge_123' } };
    }
    const response = await apiClient.post('/auth/phone/request-otp', { phone: finalPhone });
    return response;
  },

  verifyPhoneOtp: async (challenge_id, otp) => {
    if (isMockMode()) {
      await delay(700);
      if (otp !== '123456') {
        const err = new Error('Mã OTP không đúng. Hãy nhập 123456 để test.');
        err.response = { status: 400, data: { message: 'Mã OTP không đúng. Hãy nhập 123456 để test.' } };
        throw err;
      }
      return { data: { success: true } };
    }
    const response = await apiClient.post('/auth/phone/verify-otp', { challenge_id, otp });
    return response;
  },

  /**
   * Khởi tạo reset mật khẩu: POST /auth/password/forgot (Section 2.9 auth-user.md)
   * Request body: { "identifier": "email hoặc phone" }
   */
  forgotPassword: async (identifier) => {
    const rawId = String(identifier || '').trim();
    const cleanId = rawId.includes('@') ? rawId : toBackendPhone(rawId);
    if (isMockMode()) {
      await delay(700);
      const token = 'mock_reset_token_' + Date.now();
      const mockPendingResets = JSON.parse(localStorage.getItem('taca_mock_resets') || '{}');
      mockPendingResets[token] = cleanId;
      localStorage.setItem('taca_mock_resets', JSON.stringify(mockPendingResets));
      return {
        data: {
          accepted: true,
          message: 'Nếu tài khoản tồn tại, hướng dẫn đặt lại mật khẩu sẽ được gửi.',
          mock_token: token,
          mock_reset_url: `/reset-password?t=${token}`
        }
      };
    }
    const response = await apiClient.post('/auth/password/forgot', { identifier: cleanId });
    return response;
  },

  /**
   * Đặt lại mật khẩu mới: POST /auth/password/reset (Section 2.10 auth-user.md)
   * Request body: { "token": "...", "new_password": "..." } (12-72 ký tự)
   */
  resetPassword: async (token, newPassword) => {
    if (isMockMode()) {
      await delay(700);
      const mockPendingResets = JSON.parse(localStorage.getItem('taca_mock_resets') || '{}');
      const identifier = mockPendingResets[token];
      if (identifier) {
        const users = getMockUsers();
        const user = users.find(u =>
          (u.email || '').toLowerCase() === identifier.toLowerCase() ||
          (u.phone || '').replace(/\D/g, '') === identifier.replace(/\D/g, '')
        );
        if (user) {
          user.password = newPassword;
          saveMockUsers(users);
        }
        delete mockPendingResets[token];
        localStorage.setItem('taca_mock_resets', JSON.stringify(mockPendingResets));
      }
      return { data: { success: true } };
    }
    const response = await apiClient.post('/auth/password/reset', {
      token: String(token || '').trim(),
      new_password: newPassword
    });
    return response;
  },

  /**
   * Đổi mật khẩu trực tiếp: nhập mật khẩu cũ và mật khẩu mới
   * @param {{ currentPassword?: string, oldPassword?: string, newPassword: string }}
   */
  changePassword: async ({ currentPassword, oldPassword, newPassword }) => {
    const cleanOld = String(currentPassword ?? oldPassword ?? '');
    const cleanNew = String(newPassword ?? '');

    if (isMockMode()) {
      await delay(500);
      const savedUserStr = localStorage.getItem('taca_user');
      const currentUser = savedUserStr ? JSON.parse(savedUserStr) : null;
      const mockUsers = getMockUsers();
      const userInMock = currentUser
        ? mockUsers.find(
          (u) =>
            u.id === currentUser.id ||
            (u.email && u.email.toLowerCase() === (currentUser.email || '').toLowerCase())
        )
        : null;

      const currentStoredPassword = userInMock?.password || currentUser?.password;

      // Nếu có lưu mật khẩu trước đó, kiểm tra xem mật khẩu cũ nhập vào có khớp không
      if (currentStoredPassword && cleanOld !== currentStoredPassword) {
        const err = new Error('Mật khẩu hiện tại không chính xác.');
        err.response = {
          status: 400,
          data: {
            error: {
              code: 'AUTH_INVALID_CREDENTIALS',
              message: 'Mật khẩu hiện tại không chính xác.'
            }
          }
        };
        throw err;
      }

      // Cập nhật mật khẩu mới vào mock storage
      if (userInMock) {
        userInMock.password = cleanNew;
        saveMockUsers(mockUsers);
      }
      if (currentUser) {
        currentUser.password = cleanNew;
        localStorage.setItem('taca_user', JSON.stringify(currentUser));
      }

      return {
        data: {
          success: true,
          message: 'Đổi mật khẩu thành công.'
        }
      };
    }

    // Khi kết nối Backend thật: gọi thẳng POST /auth/password/change (user-auth-service)
    const response = await apiClient.post('/auth/password/change', {
      current_password: cleanOld,
      new_password: cleanNew,
    });
    const tokens = response?.data?.tokens || response?.tokens;
    if (tokens?.access_token) {
      localStorage.setItem('taca_access_token', tokens.access_token);
    }
    if (tokens?.refresh_token) {
      localStorage.setItem('taca_refresh_token', tokens.refresh_token);
    }
    return response;
  },

  /**
   * Lấy hồ sơ người dùng: GET /users/me (Section 2.13 auth-user.md)
   */
  getProfile: async () => {
    if (isMockMode()) {
      await delay(400);
      const savedUser = localStorage.getItem('taca_user');
      if (!savedUser) {
        const err = new Error('Phiên làm việc đã hết hạn hoặc bạn chưa đăng nhập.');
        err.response = {
          status: 401,
          data: {
            error: {
              code: 'AUTH_UNAUTHORIZED',
              message: 'Phiên làm việc đã hết hạn hoặc bạn chưa đăng nhập.'
            }
          }
        };
        throw err;
      }
      const parsed = JSON.parse(savedUser);
      return {
        data: { user: parsed, data: parsed }
      };
    }
    const response = await apiClient.get('/users/me');
    // Chuẩn hóa và đồng bộ vào localStorage
    const rawData = response?.data || response?.user || response;
    if (rawData && typeof rawData === 'object' && rawData.id) {
      try {
        const saved = localStorage.getItem('taca_user');
        const merged = saved ? { ...JSON.parse(saved), ...rawData } : rawData;
        localStorage.setItem('taca_user', JSON.stringify(merged));
      } catch {
        localStorage.setItem('taca_user', JSON.stringify(rawData));
      }
    }
    return response;
  },

  /**
   * Cập nhật hồ sơ: PUT /users/me (Section 2.14 auth-user.md)
   * Request body chỉ nhận: full_name, phone, date_of_birth
   */
  updateProfile: async (data) => {
    const payload = { ...data };
    if (payload.phone) {
      payload.phone = toBackendPhone(payload.phone);
    }
    if (isMockMode()) {
      await delay(700);
      const savedUser = localStorage.getItem('taca_user');
      const currentUser = savedUser ? JSON.parse(savedUser) : { id: '01912f31-7a1b-7c12-9c55-8b1c34a6d001', email_verified: true, phone_verified: true };
      const updatedUser = { ...currentUser, ...payload };
      localStorage.setItem('taca_user', JSON.stringify(updatedUser));

      const mockUsers = getMockUsers();
      const uIdx = mockUsers.findIndex(u => u.id === updatedUser.id || (u.email && u.email.toLowerCase() === (updatedUser.email || '').toLowerCase()));
      if (uIdx !== -1) {
        mockUsers[uIdx] = { ...mockUsers[uIdx], ...payload };
        saveMockUsers(mockUsers);
      }
      return { data: { user: updatedUser, data: updatedUser } };
    }
    const response = await apiClient.put('/users/me', payload);
    const updatedData = response?.data || response?.user || response;
    if (updatedData && typeof updatedData === 'object') {
      try {
        const saved = localStorage.getItem('taca_user');
        const merged = saved ? { ...JSON.parse(saved), ...updatedData } : updatedData;
        localStorage.setItem('taca_user', JSON.stringify(merged));
      } catch {
        localStorage.setItem('taca_user', JSON.stringify(updatedData));
      }
    }
    return response;
  }
};
