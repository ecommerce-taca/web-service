import { isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { getAuthErrorMessage } from './authError';

export const INVALID_GOOGLE_PAYLOAD_MESSAGE =
  'Dữ liệu đăng nhập Google không hợp lệ. Vui lòng thử lại.';

/**
 * Execute Google ID-token login with unified payload validation,
 * cancellation handling, safe error normalization, and loading/unmount guards.
 *
 * @param {object} params
 * @param {string} params.idToken
 * @param {(token: string) => Promise<any>} params.loginWithGoogle
 * @param {(user: any, tokens: any) => void} params.onSuccess
 * @param {(message: string) => void} params.onError
 * @param {(loading: boolean) => void} params.onLoadingChange
 * @param {() => boolean} [params.isActive]
 */
export const executeGoogleLogin = async ({
  idToken,
  loginWithGoogle,
  onSuccess,
  onError,
  onLoadingChange,
  isActive = () => true,
}) => {
  try {
    const res = await loginWithGoogle(idToken);
    if (!isActive()) return;

    const payload = res?.data?.data || res?.data || res;
    if (!payload?.user || !payload?.tokens) {
      onError(INVALID_GOOGLE_PAYLOAD_MESSAGE);
      return;
    }

    onSuccess(payload.user, payload.tokens);
  } catch (err) {
    if (!isActive() || isCancellation(err)) {
      return;
    }
    onError(getAuthErrorMessage(err, 'google'));
  } finally {
    if (isActive()) {
      onLoadingChange(false);
    }
  }
};
