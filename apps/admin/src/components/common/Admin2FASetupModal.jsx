import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import PropTypes from 'prop-types';
import { QRCodeSVG } from 'qrcode.react';
import { Modal } from '@taca/ui-components';
import {
  ShieldCheck,
  X,
  Check,
  Copy,
  Download,
  RefreshCw,
  Clock,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  KeyRound,
} from 'lucide-react';
import { setup2FA, verify2FA } from '../../services/admin-auth.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../shared/utils/error-normalizer';
import {
  parseOtpAuthUri,
  getRemainingSeconds,
  formatRemainingTime,
} from './mfaSetupHelpers';

const EXPIRING_SOON_THRESHOLD_SECONDS = 60;

/**
 * Unmounts inner content when closed so `setupData`, `otpauth_uri`, `secret`,
 * OTP input, and timers are wiped immediately from React memory regardless of how the modal closes.
 */
export default function Admin2FASetupModal({ isOpen, onClose, onEnrollSuccess }) {
  if (!isOpen) return null;
  return (
    <Admin2FASetupModalContent
      onClose={onClose}
      onEnrollSuccess={onEnrollSuccess}
    />
  );
}

Admin2FASetupModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func,
  onEnrollSuccess: PropTypes.func,
};

function Admin2FASetupModalContent({ onClose, onEnrollSuccess }) {
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [setupData, setSetupData] = useState(null);
  const [alreadyEnabled, setAlreadyEnabled] = useState(false);
  const [setupReloadKey, setSetupReloadKey] = useState(0);
  const [totpCode, setTotpCode] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [success, setSuccess] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [copied, setCopied] = useState(false);
  const [copiedRecovery, setCopiedRecovery] = useState(false);
  const [showManualSecret, setShowManualSecret] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(null);

  const timersRef = useRef({
    copySecret: null,
    copyRecovery: null,
    autoClose: null,
  });

  const clearAllTimers = useCallback(() => {
    const timers = timersRef.current;
    if (timers.copySecret) {
      clearTimeout(timers.copySecret);
      timers.copySecret = null;
    }
    if (timers.copyRecovery) {
      clearTimeout(timers.copyRecovery);
      timers.copyRecovery = null;
    }
    if (timers.autoClose) {
      clearTimeout(timers.autoClose);
      timers.autoClose = null;
    }
  }, []);

  const resetSensitiveState = useCallback(() => {
    clearAllTimers();
    setSetupData(null);
    setTotpCode('');
    setShowManualSecret(false);
    setCopied(false);
    setCopiedRecovery(false);
    setRemainingSeconds(null);
  }, [clearAllTimers]);

  const handleModalClose = useCallback(() => {
    resetSensitiveState();
    setRecoveryCodes([]);
    if (onClose) onClose();
  }, [onClose, resetSensitiveState]);

  const handleReloadSetup = useCallback(() => {
    resetSensitiveState();
    setLoading(true);
    setErrorMessage('');
    setSetupReloadKey((v) => v + 1);
  }, [resetSensitiveState]);

  useEffect(() => {
    let isMounted = true;

    // #11 POST /auth/2fa/setup
    setup2FA()
      .then((res) => {
        if (!isMounted) return;
        const payload = res?.data || res;
        setSetupData(payload);
        setRemainingSeconds(getRemainingSeconds(payload?.expires_at));
        setShowManualSecret(false);
        setAlreadyEnabled(false);
        setErrorMessage('');
        setLoading(false);
      })
      .catch((err) => {
        if (!isMounted || isCancellation(err)) return;
        const status = err?.response?.status;
        const errCode = String(
          err?.response?.data?.error?.code || err?.normalizedError?.code || ''
        ).toUpperCase();
        if (status === 409 || errCode === 'AUTH_MFA_ALREADY_ENABLED') {
          try {
            const raw = localStorage.getItem('taca_user');
            if (raw) {
              const cached = JSON.parse(raw);
              localStorage.setItem(
                'taca_user',
                JSON.stringify({ ...cached, two_factor_enabled: true })
              );
            }
          } catch {
            // ignore storage error
          }
          setSetupData(null);
          setAlreadyEnabled(true);
          setErrorMessage('');
          setLoading(false);
          if (onEnrollSuccess) onEnrollSuccess();
          return;
        }
        setSetupData(null);
        setRemainingSeconds(null);
        setErrorMessage(
          getSafeErrorMessage(err, 'Không thể khởi tạo phiên thiết lập 2FA.')
        );
        setLoading(false);
      });

    return () => {
      isMounted = false;
      clearAllTimers();
    };
  }, [onEnrollSuccess, setupReloadKey, clearAllTimers]);

  // Countdown strictly from BE `expires_at` (never guesses TTL if missing)
  const expiresAt = setupData?.expires_at;
  useEffect(() => {
    if (success || alreadyEnabled || !expiresAt) {
      return undefined;
    }
    const intervalId = setInterval(() => {
      setRemainingSeconds(getRemainingSeconds(expiresAt));
    }, 1000);
    return () => {
      clearInterval(intervalId);
    };
  }, [success, alreadyEnabled, expiresAt]);

  useEffect(() => () => clearAllTimers(), [clearAllTimers]);

  const parsedOtp = useMemo(
    () => parseOtpAuthUri(setupData?.otpauth_uri),
    [setupData?.otpauth_uri]
  );

  const isExpired = remainingSeconds === 0;
  const isExpiringSoon =
    remainingSeconds !== null &&
    remainingSeconds > 0 &&
    remainingSeconds <= EXPIRING_SOON_THRESHOLD_SECONDS;
  const canSubmitEnroll =
    !verifying && !isExpired && parsedOtp.valid && Boolean(setupData?.setup_id) && totpCode.length === 6;

  const handleCopySecret = () => {
    if (!parsedOtp.secret || isExpired) return;
    navigator.clipboard?.writeText(parsedOtp.secret).catch(() => {});
    setCopied(true);
    if (timersRef.current.copySecret) clearTimeout(timersRef.current.copySecret);
    timersRef.current.copySecret = setTimeout(() => {
      setCopied(false);
      timersRef.current.copySecret = null;
    }, 2000);
  };

  const handleCopyRecoveryCodes = () => {
    if (!recoveryCodes.length) return;
    navigator.clipboard?.writeText(recoveryCodes.join('\n')).catch(() => {});
    setCopiedRecovery(true);
    if (timersRef.current.copyRecovery) clearTimeout(timersRef.current.copyRecovery);
    timersRef.current.copyRecovery = setTimeout(() => {
      setCopiedRecovery(false);
      timersRef.current.copyRecovery = null;
    }, 2000);
  };

  const handleDownloadRecoveryCodes = () => {
    if (!recoveryCodes.length) return;
    const blob = new Blob([`TACA ADMIN 2FA RECOVERY CODES\n${recoveryCodes.join('\n')}\n`], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'taca-admin-recovery-codes.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleVerifyEnroll = async (e) => {
    e.preventDefault();
    if (isExpired) {
      setErrorMessage('Phiên thiết lập 2FA đã hết hạn. Vui lòng tạo mã QR mới.');
      return;
    }
    if (!parsedOtp.valid || !setupData?.setup_id) {
      setErrorMessage('Thông tin thiết lập 2FA không hợp lệ. Vui lòng tạo mã QR mới.');
      return;
    }
    if (!totpCode || totpCode.length < 6) {
      setErrorMessage('Vui lòng nhập đủ 6 chữ số mã từ ứng dụng Authenticator.');
      return;
    }

    setVerifying(true);
    setErrorMessage('');
    try {
      // #12 POST /auth/2fa/verify với purpose: 'ENROLL'
      const res = await verify2FA({
        purpose: 'ENROLL',
        setup_id: setupData.setup_id,
        method: 'TOTP',
        code: totpCode.trim(),
      });

      const payload = res?.data || res;
      if (payload?.verified || payload?.status === 'ENABLED') {
        const codes = Array.isArray(payload?.recovery_codes) ? payload.recovery_codes : [];
        // Wipe secret/URI immediately on enrollment success
        resetSensitiveState();
        setRecoveryCodes(codes);
        setSuccess(true);
        if (onEnrollSuccess) onEnrollSuccess();
        if (codes.length === 0) {
          if (timersRef.current.autoClose) clearTimeout(timersRef.current.autoClose);
          timersRef.current.autoClose = setTimeout(() => {
            timersRef.current.autoClose = null;
            handleModalClose();
          }, 1800);
        }
      } else {
        setErrorMessage('Mã xác thực không hợp lệ. Vui lòng kiểm tra lại đồng hồ thiết bị.');
      }
    } catch (err) {
      if (isCancellation(err)) return;
      setErrorMessage(
        getSafeErrorMessage(err, 'Kích hoạt 2FA thất bại. Vui lòng thử lại.')
      );
    } finally {
      setVerifying(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={handleModalClose}
      title="Thiết lập Xác thực 2 yếu tố (2FA TOTP)"
      width="max-w-lg"
      hideHeader
      hideCloseButton
    >
      <div className="-m-4 bg-slate-900 rounded-panel overflow-hidden text-slate-100">
        {/* Header */}
        <div className="p-6 bg-slate-950 border-b border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-6 h-6 text-blue-400 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-[16px] font-bold text-white m-0">
                Thiết lập Xác thực 2 yếu tố (2FA TOTP)
              </h2>
              <span className="text-[11px] text-slate-400">
                Bảo vệ tài khoản quản trị bằng mã OTP 6 chữ số
              </span>
            </div>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={handleModalClose}
              className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="Đóng cửa sổ"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {success ? (
            <div className="py-4 text-center space-y-4">
              <div className="w-14 h-14 bg-emerald-950/80 border border-emerald-500/50 text-emerald-400 rounded-full flex items-center justify-center mx-auto">
                <Check className="w-7 h-7" aria-hidden="true" />
              </div>
              <h3 className="text-lg font-bold text-white">Bật 2FA thành công!</h3>
              <p className="text-[13px] text-slate-400 max-w-sm mx-auto">
                Tài khoản quản trị của bạn hiện đã được bảo vệ với mã OTP 6 chữ số theo tiêu chuẩn RFC 6238 TOTP.
              </p>

              {recoveryCodes.length > 0 && (
                <div className="text-left p-4 bg-slate-950 border border-amber-500/40 rounded-2xl space-y-3">
                  <p className="text-[12px] font-bold text-amber-300 m-0">
                    Lưu mã khôi phục (Recovery Codes) — chỉ hiển thị một lần duy nhất:
                  </p>
                  <div className="grid grid-cols-2 gap-2 font-mono text-[12px] text-slate-100">
                    {recoveryCodes.map((c) => (
                      <div key={c} className="px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-center">
                        {c}
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleCopyRecoveryCodes}
                      className="flex-1 py-2 px-3 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{copiedRecovery ? 'Đã sao chép' : 'Sao chép tất cả'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadRecoveryCodes}
                      className="flex-1 py-2 px-3 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Tải file .txt</span>
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={handleModalClose}
                className="w-full py-2.5 bg-[#0A68FF] hover:bg-[#0855D2] text-white rounded-xl text-[13px] font-bold cursor-pointer"
              >
                Tôi đã lưu mã khôi phục & Hoàn tất
              </button>
            </div>
          ) : alreadyEnabled ? (
            <div className="py-6 text-center space-y-4">
              <div className="w-14 h-14 bg-emerald-950/80 border border-emerald-500/50 text-emerald-400 rounded-full flex items-center justify-center mx-auto">
                <ShieldCheck className="w-7 h-7" aria-hidden="true" />
              </div>
              <h3 className="text-lg font-bold text-white">Bảo mật 2FA đã được kích hoạt</h3>
              <p className="text-[13px] text-slate-400 max-w-sm mx-auto">
                Tài khoản quản trị này đã thiết lập xác thực 2 yếu tố (2FA TOTP) trước đó và sẵn sàng thực hiện các thao tác Step-Up MFA.
              </p>
              <button
                type="button"
                onClick={handleModalClose}
                className="w-full py-2.5 bg-[#0A68FF] hover:bg-[#0855D2] text-white rounded-xl text-[13px] font-bold cursor-pointer"
              >
                Đóng
              </button>
            </div>
          ) : loading ? (
            <div className="py-12 text-center text-slate-400">
              <div className="inline-block w-6 h-6 border-2 border-[#0A68FF] border-t-transparent rounded-full animate-spin mb-2" />
              <div>Đang tạo khóa bí mật 2FA từ máy chủ...</div>
            </div>
          ) : (
            <>
              {errorMessage && (
                <div className="p-3 bg-rose-950/60 border border-rose-800/60 rounded-xl text-[12px] text-rose-300 flex items-center justify-between gap-3">
                  <span>{errorMessage}</span>
                  {(!setupData || isExpired) && (
                    <button
                      type="button"
                      onClick={handleReloadSetup}
                      className="px-3 py-1 bg-rose-700 hover:bg-rose-600 text-white rounded-lg text-[11px] font-bold shrink-0 cursor-pointer inline-flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                      <span>Tạo mã QR mới</span>
                    </button>
                  )}
                </div>
              )}

              {/* Step 1: Scan QR Code */}
              <div className="p-4 bg-slate-950/60 border border-slate-800 rounded-2xl space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="font-semibold text-[13px] text-white m-0">
                    Bước 1: Quét mã QR
                  </p>
                  {remainingSeconds !== null && (
                    <span
                      aria-live="polite"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                        isExpired
                          ? 'bg-rose-950/80 border-rose-500/50 text-rose-300'
                          : isExpiringSoon
                            ? 'bg-amber-950/80 border-amber-500/50 text-amber-300'
                            : 'bg-slate-900 border-slate-700 text-slate-300'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      {isExpired
                        ? 'Mã QR đã hết hạn'
                        : `Còn hiệu lực: ${formatRemainingTime(remainingSeconds)}`}
                    </span>
                  )}
                </div>

                {isExpired ? (
                  <div className="py-6 px-4 text-center rounded-xl bg-rose-950/40 border border-rose-800/60 space-y-3">
                    <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto" aria-hidden="true" />
                    <p className="text-[12px] text-rose-200 m-0">
                      Phiên thiết lập 2FA đã hết hạn. Vui lòng tạo mã QR mới để tiếp tục.
                    </p>
                    <button
                      type="button"
                      onClick={handleReloadSetup}
                      className="px-4 py-2 bg-[#0A68FF] hover:bg-[#0855D2] text-white rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Tạo mã QR mới</span>
                    </button>
                  </div>
                ) : !parsedOtp.valid ? (
                  <div className="py-6 px-4 text-center rounded-xl bg-amber-950/40 border border-amber-700/50 space-y-3">
                    <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" aria-hidden="true" />
                    <p className="text-[12px] text-amber-200 m-0">
                      Không thể hiển thị mã QR do dữ liệu thiết lập từ máy chủ không hợp lệ.
                    </p>
                    <button
                      type="button"
                      onClick={handleReloadSetup}
                      className="px-4 py-2 bg-[#0A68FF] hover:bg-[#0855D2] text-white rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Tạo mã QR mới</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center text-center gap-3">
                    <div
                      className="bg-white p-3 rounded-2xl shadow-lg inline-flex items-center justify-center"
                      aria-label="Mã QR thiết lập xác thực 2 yếu tố"
                    >
                      <QRCodeSVG
                        value={parsedOtp.uri}
                        size={192}
                        level="M"
                        includeMargin
                        bgColor="#FFFFFF"
                        fgColor="#0F172A"
                      />
                    </div>
                    <p className="text-[12px] text-slate-300 max-w-sm m-0 leading-relaxed">
                      Mở Google Authenticator hoặc Microsoft Authenticator, chọn thêm tài khoản và quét mã QR này.
                    </p>
                    {(setupData?.issuer || parsedOtp.issuer || setupData?.account) && (
                      <div className="text-[11px] text-slate-400 space-y-0.5">
                        {(setupData?.issuer || parsedOtp.issuer) && (
                          <div>Tổ chức: <span className="text-slate-200 font-medium">{setupData?.issuer || parsedOtp.issuer}</span></div>
                        )}
                        {setupData?.account && (
                          <div>Tài khoản: <span className="text-slate-200 font-medium">{setupData.account}</span></div>
                        )}
                      </div>
                    )}
                    {isExpiringSoon && (
                      <p className="text-[11px] text-amber-300 m-0 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Mã QR sắp hết hạn. Vui lòng hoàn tất xác nhận hoặc tạo mã mới.</span>
                      </p>
                    )}

                    {/* Fallback: Manual Secret (collapsed by default) */}
                    <div className="w-full pt-2 border-t border-slate-800/80 text-left">
                      <button
                        type="button"
                        onClick={() => setShowManualSecret((prev) => !prev)}
                        aria-expanded={showManualSecret}
                        className="w-full flex items-center justify-between text-[12px] font-semibold text-blue-400 hover:text-blue-300 py-1 cursor-pointer bg-transparent border-0"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <KeyRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Không thể quét mã QR?</span>
                        </span>
                        {showManualSecret ? (
                          <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                        )}
                      </button>

                      {showManualSecret && parsedOtp.secret && (
                        <div className="mt-2 p-3 rounded-xl bg-slate-900 border border-slate-700/80 space-y-2">
                          <p className="text-[11px] text-slate-400 m-0">
                            Nhập thủ công khóa bí mật sau (chế độ Time-based / TOTP, 6 chữ số, 30 giây):
                          </p>
                          <div className="flex items-center gap-2">
                            <code className="flex-1 px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-[12px] font-mono text-cyan-300 select-all break-all">
                              {parsedOtp.secret}
                            </code>
                            <button
                              type="button"
                              onClick={handleCopySecret}
                              className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer inline-flex items-center gap-1"
                            >
                              <Copy className="w-3 h-3" aria-hidden="true" />
                              <span>{copied ? 'Đã copy' : 'Sao chép'}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Step 2 Form: Verify code */}
              <form onSubmit={handleVerifyEnroll} className="space-y-4">
                <div>
                  <label htmlFor="admin-2fa-enroll-code" className="block text-[11px] font-bold text-slate-300 uppercase mb-1.5 tracking-wider">
                    Bước 2: Nhập mã xác thực (6 chữ số)
                  </label>
                  <input
                    id="admin-2fa-enroll-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    disabled={isExpired || !parsedOtp.valid}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="Nhập 6 số"
                    className="w-full px-3.5 py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-white text-center font-mono text-[18px] tracking-widest placeholder:text-slate-500 focus:outline-none focus:border-[#0A68FF] disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleModalClose}
                    className="w-1/3 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl font-bold text-[13px] transition-colors cursor-pointer"
                  >
                    Hủy bỏ
                  </button>
                  <button
                    type="submit"
                    disabled={!canSubmitEnroll}
                    className="flex-1 py-2.5 bg-[#0A68FF] hover:bg-[#0855D2] text-white rounded-xl font-bold text-[13px] shadow-md shadow-blue-500/20 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {verifying ? 'Đang kích hoạt...' : 'Kích hoạt bảo mật 2FA'}
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

Admin2FASetupModalContent.propTypes = {
  onClose: PropTypes.func,
  onEnrollSuccess: PropTypes.func,
};
