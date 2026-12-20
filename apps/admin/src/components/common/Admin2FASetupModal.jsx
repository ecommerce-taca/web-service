import { useState, useEffect } from 'react';
import PropTypes from 'prop-types';
import { Modal } from '@taca/ui-components';
import { ShieldCheck, X, Check, Copy, KeyRound, Download } from 'lucide-react';
import { setup2FA, verify2FA } from '../../services/admin-auth.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../shared/utils/error-normalizer';

export default function Admin2FASetupModal({ isOpen, onClose, onEnrollSuccess }) {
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

  const handleModalClose = () => {
    setLoading(true);
    setSetupData(null);
    setAlreadyEnabled(false);
    setTotpCode('');
    setErrorMessage('');
    setSuccess(false);
    setRecoveryCodes([]);
    if (onClose) onClose();
  };

  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;

    // #11 POST /auth/2fa/setup
    setup2FA()
      .then((res) => {
        if (!isMounted) return;
        const payload = res?.data || res;
        setSetupData(payload);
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
          setAlreadyEnabled(true);
          setErrorMessage('');
          setLoading(false);
          if (onEnrollSuccess) onEnrollSuccess();
          return;
        }
        setErrorMessage(
          getSafeErrorMessage(err, 'Không thể khởi tạo phiên thiết lập 2FA.')
        );
        setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, onEnrollSuccess, setupReloadKey]);

  if (!isOpen) return null;

  const extractSecret = (uri) => {
    if (!uri) return '';
    const match = uri.match(/secret=([A-Z2-7]+)/i);
    return match ? match[1] : '';
  };

  const secretKey = extractSecret(setupData?.otpauth_uri);

  const handleCopySecret = () => {
    if (!secretKey) return;
    navigator.clipboard?.writeText(secretKey).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleCopyRecoveryCodes = () => {
    if (!recoveryCodes.length) return;
    navigator.clipboard?.writeText(recoveryCodes.join('\n')).catch(() => {});
    setCopiedRecovery(true);
    setTimeout(() => setCopiedRecovery(false), 2000);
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
        setup_id: setupData?.setup_id,
        method: 'TOTP',
        code: totpCode.trim(),
      });

      const payload = res?.data || res;
      if (payload?.verified || payload?.status === 'ENABLED') {
        const codes = Array.isArray(payload?.recovery_codes) ? payload.recovery_codes : [];
        setRecoveryCodes(codes);
        setSuccess(true);
        if (onEnrollSuccess) onEnrollSuccess();
        if (codes.length === 0) {
          setTimeout(() => {
            if (onClose) onClose();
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
      isOpen={isOpen}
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
                  {!setupData && (
                    <button
                      type="button"
                      onClick={() => {
                        setLoading(true);
                        setErrorMessage('');
                        setSetupReloadKey((v) => v + 1);
                      }}
                      className="px-3 py-1 bg-rose-700 hover:bg-rose-600 text-white rounded-lg text-[11px] font-bold shrink-0 cursor-pointer"
                    >
                      Thử lại
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-center gap-5 p-4 bg-slate-950/60 border border-slate-800 rounded-2xl">
                {/* Không gửi otpauth_uri (chứa secret gốc) lên dịch vụ QR bên thứ 3 */}
                <div className="w-36 h-36 bg-slate-900 border border-slate-700 p-3 rounded-xl shrink-0 flex flex-col items-center justify-center gap-2 text-center shadow-md">
                  <KeyRound className="w-8 h-8 text-blue-400" aria-hidden="true" />
                  <div className="text-[11px] font-semibold text-slate-200 leading-tight">
                    Khóa bảo mật cục bộ
                  </div>
                  <div className="text-[10px] text-slate-400 leading-tight">
                    Không truyền secret qua máy chủ ngoài
                  </div>
                </div>

                {/* Instructions */}
                <div className="space-y-2 text-[12px] text-slate-300">
                  <p className="font-semibold text-white m-0">
                    1. Nhập khóa bí mật vào ứng dụng Authenticator
                  </p>
                  <p className="text-slate-400 m-0">
                    Mở Google Authenticator / Authy → Chọn <strong>Nhập khóa thiết lập (Enter a setup key)</strong>, dán khóa bên dưới (chế độ Time-based / TOTP).
                  </p>
                  {secretKey && (
                    <div className="flex items-center gap-2 pt-1">
                      <code className="px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-[12px] font-mono text-cyan-300 select-all break-all">
                        {secretKey}
                      </code>
                      <button
                        type="button"
                        onClick={handleCopySecret}
                        className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer"
                      >
                        {copied ? 'Đã copy' : 'Copy'}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Step 2 Form: Verify code */}
              <form onSubmit={handleVerifyEnroll} className="space-y-4">
                <div>
                  <label htmlFor="admin-2fa-enroll-code" className="block text-[11px] font-bold text-slate-300 uppercase mb-1.5 tracking-wider">
                    2. Nhập mã 6 số từ ứng dụng để kích hoạt
                  </label>
                  <input
                    id="admin-2fa-enroll-code"
                    type="text"
                    maxLength={6}
                    required
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="Nhập 6 số"
                    className="w-full px-3.5 py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-white text-center font-mono text-[18px] tracking-widest placeholder:text-slate-500 focus:outline-none focus:border-[#0A68FF]"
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
                    disabled={verifying || totpCode.length < 6}
                    className="flex-1 py-2.5 bg-[#0A68FF] hover:bg-[#0855D2] text-white rounded-xl font-bold text-[13px] shadow-md shadow-blue-500/20 transition-all cursor-pointer disabled:opacity-50"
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

Admin2FASetupModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func,
  onEnrollSuccess: PropTypes.func,
};
