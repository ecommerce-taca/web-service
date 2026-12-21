import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import { ShieldCheck, X, AlertCircle } from 'lucide-react';
import { requestStepUpChallenge, verify2FA } from '../../services/admin-auth.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../shared/utils/error-normalizer';

export default function StepUpMfaModal({
  isOpen,
  onClose,
  onSuccess,
  challengeId: externalChallengeId = '',
  skipAlreadyVerified = false,
  title = 'Xác thực bảo mật 2 lớp (2FA)',
  description = 'Thao tác nhạy cảm yêu cầu xác thực OTP 2FA trước khi hệ thống chấp thuận yêu cầu.',
}) {
  const [code, setCode] = useState('');
  const [method, setMethod] = useState('TOTP');
  const [supportedMethods, setSupportedMethods] = useState(['TOTP', 'RECOVERY_CODE']);
  const [enrollmentRequired, setEnrollmentRequired] = useState(false);
  const [challengeId, setChallengeId] = useState(externalChallengeId);
  const [initializing, setInitializing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const onSuccessRef = useRef(onSuccess);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onSuccessRef.current = onSuccess;
    onCloseRef.current = onClose;
  }, [onSuccess, onClose]);

  useEffect(() => {
    if (!isOpen || externalChallengeId) return;

    let isMounted = true;
    const timer = setTimeout(() => {
      if (!isMounted) return;
      setInitializing(true);
      setErrorMessage('');
      setEnrollmentRequired(false);
      requestStepUpChallenge()
        .then(async (res) => {
          if (!isMounted) return;
          if (res?.already_verified) {
            setInitializing(false);
            if (skipAlreadyVerified && !res?.step_up_token) {
              setErrorMessage(
                'Phiên xác thực 2FA hiện tại chưa được cổng dịch vụ chấp nhận cho thao tác này. Vui lòng thử lại sau ít phút hoặc đăng xuất rồi đăng nhập lại.'
              );
              return;
            }
            if (onSuccessRef.current) {
              await onSuccessRef.current(res?.step_up_token || '');
            }
            if (onCloseRef.current) onCloseRef.current();
            return;
          }
          if (res?.enrollment_required) {
            setEnrollmentRequired(true);
            setChallengeId('');
            setErrorMessage(
              'Tài khoản quản trị của bạn chưa bật bảo mật 2 lớp (2FA). Vui lòng mở mục Thiết lập 2FA trên thanh điều hướng để kích hoạt trước khi thực hiện thao tác này.'
            );
            setInitializing(false);
            return;
          }
          const nextMethods =
            Array.isArray(res?.methods) && res.methods.length > 0
              ? res.methods
              : ['TOTP', 'RECOVERY_CODE'];
          setSupportedMethods(nextMethods);
          if (!nextMethods.includes('TOTP') && nextMethods.includes('RECOVERY_CODE')) {
            setMethod('RECOVERY_CODE');
          } else {
            setMethod('TOTP');
          }
          setChallengeId(res?.challenge_id || '');
          setInitializing(false);
        })
        .catch((err) => {
          if (!isMounted || isCancellation(err)) return;
          setErrorMessage(
            getSafeErrorMessage(err, 'Không thể khởi tạo phiên xác thực 2FA Step-Up. Vui lòng thử lại.')
          );
          setInitializing(false);
        });
    }, 0);

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [isOpen, externalChallengeId, skipAlreadyVerified]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !loading) {
        setCode('');
        setMethod('TOTP');
        setSupportedMethods(['TOTP', 'RECOVERY_CODE']);
        setEnrollmentRequired(false);
        setChallengeId('');
        setErrorMessage('');
        onCloseRef.current?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, loading]);

  if (!isOpen) return null;

  const handleClose = () => {
    setCode('');
    setMethod('TOTP');
    setSupportedMethods(['TOTP', 'RECOVERY_CODE']);
    setEnrollmentRequired(false);
    setChallengeId('');
    setErrorMessage('');
    if (onClose) onClose();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanCode = code.trim();
    if (!cleanCode || (method === 'TOTP' && cleanCode.length < 6)) {
      setErrorMessage(
        method === 'TOTP'
          ? 'Vui lòng nhập đầy đủ mã OTP 6 chữ số từ ứng dụng Authenticator.'
          : 'Vui lòng nhập mã khôi phục (Recovery Code).'
      );
      return;
    }

    setLoading(true);
    setErrorMessage('');

    try {
      let activeChallengeId = externalChallengeId || challengeId;
      if (!activeChallengeId) {
        const challengeRes = await requestStepUpChallenge();
        if (challengeRes?.already_verified) {
          if (onSuccess) {
            await onSuccess(challengeRes?.step_up_token || '');
          }
          handleClose();
          return;
        }
        if (challengeRes?.enrollment_required) {
          setEnrollmentRequired(true);
          setErrorMessage(
            'Tài khoản quản trị của bạn chưa bật bảo mật 2 lớp (2FA). Vui lòng kích hoạt 2FA trước khi thực hiện thao tác này.'
          );
          return;
        }
        activeChallengeId = challengeRes?.challenge_id || '';
        setChallengeId(activeChallengeId);
      }

      if (!activeChallengeId) {
        setErrorMessage('Không lấy được mã phiên xác thực (challenge_id) từ máy chủ.');
        return;
      }

      // Gọi POST /auth/2fa/verify với purpose STEP_UP kèm challenge_id (§2.12 auth-user.md)
      const res = await verify2FA({
        purpose: 'STEP_UP',
        challenge_id: activeChallengeId,
        method,
        code: cleanCode,
      });

      const payload = res?.data || res;
      const stepUpToken = payload?.step_up_token;
      if (!stepUpToken) {
        setErrorMessage('Máy chủ không trả về mã xác thực Step-Up hợp lệ.');
        return;
      }

      if (onSuccess) {
        await onSuccess(stepUpToken);
      }
      handleClose();
    } catch (err) {
      if (isCancellation(err)) return;
      setErrorMessage(
        getSafeErrorMessage(err, 'Mã xác thực không đúng hoặc đã hết hạn. Vui lòng kiểm tra lại.')
      );
    } finally {
      setLoading(false);
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-3 sm:p-6 py-6 sm:py-10 bg-slate-900/60 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stepup-mfa-title"
    >
      <div className="relative my-auto bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-[460px] max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 sm:py-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="stepup-mfa-title" className="text-[16px] font-bold text-slate-900 tracking-tight">
                {title}
              </h2>
              <p className="text-[12px] text-slate-500 mt-0.5">
                Bảo vệ an toàn nghiệp vụ quản trị
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <p className="text-[13px] text-slate-600 leading-relaxed">
            {description}
          </p>

          {errorMessage && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-[12px] font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="stepup-totp-input" className="block text-[11px] font-black uppercase text-slate-700 tracking-wider">
                {method === 'TOTP' ? 'Mã xác thực 2FA / TOTP (6 chữ số)' : 'Mã khôi phục (Recovery Code)'}
              </label>
              {supportedMethods.length > 1 && !enrollmentRequired && (
                <button
                  type="button"
                  onClick={() => {
                    setMethod((m) => (m === 'TOTP' ? 'RECOVERY_CODE' : 'TOTP'));
                    setCode('');
                    setErrorMessage('');
                  }}
                  className="text-[11px] font-semibold text-[#0A68FF] hover:underline cursor-pointer"
                >
                  {method === 'TOTP' ? 'Dùng mã khôi phục' : 'Dùng mã TOTP 6 số'}
                </button>
              )}
            </div>
            <input
              id="stepup-totp-input"
              type="text"
              inputMode={method === 'TOTP' ? 'numeric' : 'text'}
              maxLength={method === 'TOTP' ? 6 : 64}
              value={code}
              onChange={(e) =>
                setCode(method === 'TOTP' ? e.target.value.replace(/[^0-9]/g, '') : e.target.value)
              }
              placeholder={method === 'TOTP' ? '000000' : 'XXXX-XXXX-XXXX'}
              autoFocus
              disabled={initializing || loading || enrollmentRequired}
              className="w-full px-4 py-3 border border-slate-300 rounded-xl text-[20px] font-mono font-bold tracking-[0.25em] text-center text-slate-900 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 disabled:bg-slate-50"
            />
            <p className="text-[11px] text-slate-400 mt-1.5 text-center">
              {initializing
                ? 'Đang khởi tạo phiên xác thực với máy chủ...'
                : enrollmentRequired
                ? 'Đóng hộp thoại này và chọn mục Bảo mật 2FA ở thanh bên để thiết lập.'
                : method === 'TOTP'
                ? 'Nhập mã 6 số từ ứng dụng xác thực (Authenticator) để xác nhận thao tác.'
                : 'Nhập một mã khôi phục chưa sử dụng để xác nhận thao tác.'}
            </p>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={handleClose}
              disabled={loading}
              className="px-4 py-2.5 text-[13px] font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
            >
              {enrollmentRequired ? 'Đóng' : 'Hủy bỏ'}
            </button>
            {!enrollmentRequired && (
              <button
                type="submit"
                disabled={initializing || loading || (method === 'TOTP' ? code.trim().length < 6 : !code.trim())}
                className="px-5 py-2.5 text-[13px] font-bold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl transition-colors shadow-xs cursor-pointer"
              >
                {loading ? 'Đang xác thực...' : 'Xác nhận Thao tác'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}

StepUpMfaModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func.isRequired,
  challengeId: PropTypes.string,
  skipAlreadyVerified: PropTypes.bool,
  title: PropTypes.string,
  description: PropTypes.string,
};
