import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import { X, Zap } from 'lucide-react';
import { BrandLogo, Button } from '@taca/ui-components';
import { isMockMode } from '../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../shared/utils/error-normalizer';
import { signinSeller, quickDemoLogin } from '../../services/seller-auth.api';

export default function SellerLoginModal({ isOpen, onClose, onSuccess }) {
  const isMock = isMockMode();
  const [identifier, setIdentifier] = useState(() => (isMock ? 'minhanh@example.com' : ''));
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (!isOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleEsc = (e) => {
      if (e.key === 'Escape' && onClose) onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setErrorMessage('');
    try {
      await signinSeller({ identifier, password });
      if (onSuccess) onSuccess();
      if (onClose) onClose();
    } catch (err) {
      if (isCancellation(err)) return;
      setErrorMessage(
        getSafeErrorMessage(err, 'Đăng nhập không thành công. Vui lòng kiểm tra lại thông tin.', {
          context: 'signin',
        })
      );
    } finally {
      setLoading(false);
    }
  };

  const handleQuickDemo = () => {
    quickDemoLogin();
    if (onSuccess) onSuccess();
    if (onClose) onClose();
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="seller-login-title"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BrandLogo alt="TACA" width={140} height={32} className="h-[26px] w-auto object-contain" />
            <span className="text-[10px] font-bold tracking-wider uppercase px-2 py-0.5 rounded bg-indigo-50 text-[#4F46E5] border border-indigo-100">
              Kênh Người Bán
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            aria-label="Đóng cửa sổ đăng nhập"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5">
          <div>
            <h2 id="seller-login-title" className="text-[18px] font-extrabold text-slate-900 tracking-tight">
              Đăng nhập Kênh Người Bán
            </h2>
            <p className="text-[12px] text-slate-500 mt-1">
              Đăng nhập bằng tài khoản người bán để quản lý sản phẩm, đơn hàng và doanh thu.
            </p>
          </div>

          {errorMessage && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-[12px] text-rose-700">
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4 text-[13px]">
            <div>
              <label htmlFor="seller-login-identifier" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
                Email hoặc Số điện thoại
              </label>
              <input
                id="seller-login-identifier"
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="Nhập email hoặc số điện thoại"
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:border-[#4F46E5]"
              />
            </div>

            <div>
              <label htmlFor="seller-login-password" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
                Mật khẩu
              </label>
              <input
                id="seller-login-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Nhập mật khẩu"
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:border-[#4F46E5]"
              />
            </div>

            <Button type="submit" variant="primary" className="w-full" loading={loading}>
              {loading ? 'Đang đăng nhập...' : 'Đăng nhập'}
            </Button>
          </form>

          {isMock && (
            <div className="pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={handleQuickDemo}
                className="w-full py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl font-bold text-[12px] transition-colors cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Zap className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                <span>Đăng nhập nhanh với tài khoản mẫu</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

SellerLoginModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
};
