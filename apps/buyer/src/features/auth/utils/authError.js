import {
  ERROR_CATEGORIES,
  getSafeErrorMessage,
  isCancellation,
  resolveNormalizedError,
} from '../../../../../../shared/utils/error-normalizer';
import { lookupBusinessError } from '../../../../../../shared/utils/error-registry';

const CONTEXT_FALLBACKS = Object.freeze({
  signin: 'Email/Số điện thoại hoặc mật khẩu không chính xác.',
  signup: 'Đăng ký không thành công. Vui lòng kiểm tra lại thông tin.',
  verify: 'Đường dẫn xác thực không hợp lệ hoặc đã hết hạn.',
  resend: 'Không thể gửi lại email xác thực. Vui lòng thử lại sau.',
  profile: 'Cập nhật thông tin hồ sơ thất bại. Vui lòng thử lại.',
  forgot: 'Không thể gửi yêu cầu đặt lại mật khẩu. Vui lòng thử lại.',
  reset: 'Đặt lại mật khẩu thất bại, đường dẫn có thể đã hết hạn.',
  google: 'Đăng nhập Google không thành công. Vui lòng thử lại.',
});

const DEFAULT_AUTH_FALLBACK = 'Đã có lỗi xảy ra. Vui lòng thử lại sau.';

const getContextFallback = (context) => CONTEXT_FALLBACKS[context] || DEFAULT_AUTH_FALLBACK;

/**
 * Chuẩn hóa thông báo lỗi xác thực Buyer qua Error Foundation.
 * Không bao giờ hiển thị raw backend/framework message hoặc chuỗi chưa xác thực ra UI.
 *
 * @param {unknown} err
 * @param {'signin'|'signup'|'verify'|'resend'|'profile'|'forgot'|'reset'|string} [context='signin']
 * @returns {string}
 */
export const getAuthErrorMessage = (err, context = 'signin') => {
  if (!err) {
    return 'Đã có lỗi xảy ra. Vui lòng thử lại.';
  }

  if (isCancellation(err)) {
    return '';
  }

  const normalized =
    err && typeof err === 'object' && err.normalizedError
      ? err.normalizedError
      : resolveNormalizedError(err, { context });

  const verifiedBusiness = lookupBusinessError(normalized?.code, { context });
  if (verifiedBusiness?.message) {
    return verifiedBusiness.message;
  }

  if (
    normalized?.category === ERROR_CATEGORIES.NETWORK ||
    normalized?.category === ERROR_CATEGORIES.TIMEOUT ||
    normalized?.category === ERROR_CATEGORIES.SERVER ||
    normalized?.category === ERROR_CATEGORIES.RATE_LIMIT
  ) {
    return normalized.userMessage;
  }

  const status = normalized?.status ?? err?.response?.status ?? err?.status ?? null;

  if (status === 409) {
    if (context === 'resend' || context === 'verify' || context === 'profile') {
      return 'Email của tài khoản này đã được xác thực trước đó.';
    }
    return 'Tài khoản hoặc email này đã tồn tại trong hệ thống. Vui lòng đăng nhập.';
  }

  if (status === 401) {
    if (context === 'signin') {
      return 'Email/Số điện thoại hoặc mật khẩu không chính xác.';
    }
    if (context === 'signup') {
      return 'Tài khoản hoặc email này đã tồn tại trong hệ thống. Vui lòng đăng nhập.';
    }
    if (context === 'verify') {
      return 'Đường dẫn xác thực không hợp lệ hoặc đã hết hạn.';
    }
    return 'Phiên đăng nhập đã hết hạn hoặc chưa được xác thực. Vui lòng đăng nhập lại.';
  }

  if (status === 404) {
    if (context === 'signin') {
      return 'Tài khoản không tồn tại trên hệ thống. Vui lòng kiểm tra lại hoặc đăng ký mới.';
    }
    if (context === 'verify') {
      return 'Đường dẫn xác thực không hợp lệ hoặc không tìm thấy tài khoản.';
    }
    return 'Không tìm thấy dữ liệu yêu cầu hoặc máy chủ chưa sẵn sàng.';
  }

  if (status === 403) {
    return 'Tài khoản chưa được kích hoạt hoặc bạn không có quyền thực hiện thao tác này.';
  }

  return getSafeErrorMessage(err, getContextFallback(context), { context });
};
