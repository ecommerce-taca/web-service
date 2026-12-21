import { isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { getAuthErrorMessage } from './authError';

export const AUTH_EMAIL_NOT_VERIFIED_MESSAGE =
  'Tài khoản chưa được kích hoạt. Vui lòng kiểm tra email và nhấp vào đường link xác nhận.';

/**
 * Chuẩn hóa state reset đầy đủ khi đóng modal hoặc chuyển tài khoản.
 * Đảm bảo không giữ identifier, password hoặc trạng thái xác minh nhạy cảm.
 */
export const createAuthModalInitialState = () => ({
  mode: 'signin',
  identifier: '',
  signupPhone: '',
  password: '',
  name: '',
  confirmPassword: '',
  pendingEmail: '',
  countdown: 60,
  resendInfo: '',
  loading: false,
  googleLoading: false,
  error: '',
  successMessage: '',
  verifiedBanner: '',
});

/**
 * Tạo dữ liệu chuyển sang màn hình chờ xác thực email (`waiting_email_link`).
 * Đưa countdown về 0 để người dùng có thể bấm gửi lại ngay khi đăng nhập bằng tài khoản chưa kích hoạt.
 */
export const createEmailVerificationState = ({
  user = null,
  fallbackIdentifier = '',
  message = AUTH_EMAIL_NOT_VERIFIED_MESSAGE,
} = {}) => {
  const emailCandidate =
    user?.email || (String(fallbackIdentifier).includes('@') ? String(fallbackIdentifier).trim() : '');
  return {
    mode: 'waiting_email_link',
    pendingEmail: emailCandidate,
    countdown: 0,
    resendInfo: '',
    password: '',
    confirmPassword: '',
    successMessage: '',
    verifiedBanner: '',
    error: message === undefined ? AUTH_EMAIL_NOT_VERIFIED_MESSAGE : message,
  };
};

/**
 * Tạo state chuyển từ màn hình thông báo xác thực thành công về lại form đăng nhập (`signin`).
 */
export const createEmailVerifiedSignInState = (email = '') => ({
  mode: 'signin',
  identifier: String(email || '').trim(),
  pendingEmail: '',
  password: '',
  error: '',
  successMessage: '',
  verifiedBanner: 'Xác thực email thành công! Bạn có thể đăng nhập ngay bây giờ.',
});

/**
 * Thực thi luồng đăng nhập email/số điện thoại kèm request epoch guard (`isActive`)
 * để request cũ không thể cập nhật state hoặc đăng nhập người dùng sau khi đóng/chuyển modal.
 */
export const executePasswordSignIn = async ({
  identifier,
  password,
  authApi,
  isActive = () => true,
  onRequireEmailVerification,
  onLogin,
  onComplete,
  onError,
  onLoadingChange,
}) => {
  try {
    const response = await authApi.login({ identifier, password });
    if (!isActive()) return;

    const userFromLogin = response?.data?.user || response?.user;
    const tokens = response?.data?.tokens || response?.tokens;

    if (userFromLogin && userFromLogin.email_verified === false) {
      onLoadingChange(false);
      onRequireEmailVerification(userFromLogin, identifier, AUTH_EMAIL_NOT_VERIFIED_MESSAGE);
      return;
    }

    onLogin(userFromLogin, tokens);

    try {
      const profileRes = await authApi.getProfile();
      if (!isActive()) return;
      const fullUser = profileRes?.data?.user || profileRes?.data;
      if (fullUser) {
        // Không truyền lại tokens cũ từ signin để tránh ghi đè token mới đã refresh/rotate
        onLogin(fullUser);
      }
    } catch {
      // Giữ lại thông tin user cơ bản từ signin response nếu GET /users/me tạm lỗi
    }

    if (!isActive()) return;
    onComplete();
  } catch (err) {
    if (!isActive() || isCancellation(err)) {
      return;
    }
    const errorCode = err?.normalizedError?.code || err?.response?.data?.error?.code;
    const errorMsg = getAuthErrorMessage(err, 'signin');
    if (errorCode === 'AUTH_EMAIL_NOT_VERIFIED') {
      onLoadingChange(false);
      onRequireEmailVerification(err?.user || null, identifier, errorMsg);
      return;
    }
    onError(errorMsg);
  } finally {
    if (isActive()) {
      onLoadingChange(false);
    }
  }
};

/**
 * Thực thi gửi lại email xác thực kèm request epoch guard (`isActive`),
 * tránh request cũ ghi đè `countdown` hoặc `resendInfo` lên modal đã đóng/mở lại.
 */
export const executeResendVerification = async ({
  authApi,
  isActive = () => true,
  onSuccess,
  onError,
  onLoadingChange,
}) => {
  try {
    await authApi.resendEmailVerification();
    if (!isActive()) return;
    onSuccess();
  } catch (err) {
    if (!isActive() || isCancellation(err)) {
      return;
    }
    onError(getAuthErrorMessage(err, 'verify'));
  } finally {
    if (isActive()) {
      onLoadingChange(false);
    }
  }
};
