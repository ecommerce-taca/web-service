import React, { useState, useEffect, useCallback } from 'react';
import { Modal, Input, Button } from '@taca/ui-components';
import { authApi } from '../services/auth.api';
import { getAuthErrorMessage } from '../utils/authError';
import {
  formatPhoneDisplay,
  toBackendPhone,
  isValidVietnamesePhone,
  VN_PHONE_ERROR_MESSAGE,
} from '../../../../../../shared/utils/phone';

const PhoneVerificationModal = ({ isOpen, onClose, phone, onVerificationSuccess }) => {
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [challengeId, setChallengeId] = useState(null);
  const [countdown, setCountdown] = useState(0);
  const [isResending, setIsResending] = useState(false);

  const requestRef = React.useRef(0);

  const isCountdownActive = countdown > 0;

  useEffect(() => {
    if (!isOpen || !isCountdownActive) return undefined;
    const timer = setInterval(() => {
      setCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [isOpen, isCountdownActive]);

  const handleRequestOtp = useCallback(async () => {
    const currentRequest = ++requestRef.current;
    setError('');
    setIsResending(true);
    try {
      const cleanPhone = (phone || '').replace(/\s+/g, '');
      if (!isValidVietnamesePhone(cleanPhone)) {
        if (currentRequest === requestRef.current) {
          setError(VN_PHONE_ERROR_MESSAGE);
          setIsResending(false);
        }
        return;
      }

      const finalPhone = toBackendPhone(cleanPhone);
      const response = await authApi.requestPhoneOtp(finalPhone);
      if (currentRequest !== requestRef.current) return;

      const nextChallengeId =
        response?.data?.challenge_id || response?.challenge_id || response?.data?.data?.challenge_id;
      if (!nextChallengeId) {
        setError('Không nhận được mã phiên xác thực OTP. Vui lòng thử gửi lại.');
        return;
      }

      setChallengeId(nextChallengeId);
      setCountdown(60);
    } catch (err) {
      if (currentRequest !== requestRef.current) return;
      setError(getAuthErrorMessage(err, 'verify'));
    } finally {
      if (currentRequest === requestRef.current) {
        setIsResending(false);
      }
    }
  }, [phone]);

  useEffect(() => {
    if (!isOpen || !phone) return undefined;
    const timer = setTimeout(() => {
      handleRequestOtp();
    }, 0);
    return () => clearTimeout(timer);
  }, [isOpen, phone, handleRequestOtp]);

  const handleVerify = async (e) => {
    e.preventDefault();
    if (!otp || otp.length !== 6) {
      setError('Vui lòng nhập đúng 6 số OTP.');
      return;
    }
    
    setLoading(true);
    setError('');
    try {
      await authApi.verifyPhoneOtp(challengeId, otp);
      onVerificationSuccess();
      handleClose();
    } catch (err) {
      setError(getAuthErrorMessage(err, 'verify'));
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    setOtp('');
    setError('');
    setChallengeId(null);
    setCountdown(0);
    onClose();
  };

  return (
    <Modal 
      isOpen={isOpen} 
      onClose={handleClose} 
      title="Xác thực số điện thoại"
      width="max-w-[400px]"
      hideHeader={true}
    >
      <div className="flex flex-col text-center">
        <h2 className="text-[24px] font-bold text-taca-text-main mb-2">
          Xác thực số điện thoại
        </h2>
        <p className="text-[14px] text-taca-text-muted mb-6">
          Mã xác thực gồm 6 số đã được gửi tới số điện thoại <br />
          <span className="font-bold text-taca-text-main">{formatPhoneDisplay(phone)}</span>
        </p>

        {error && (
          <div className="bg-taca-sale/10 text-taca-sale p-3 text-[14px] rounded-lg font-medium border border-taca-sale/20 mb-4 text-left">
            {error}
          </div>
        )}

        <form onSubmit={handleVerify} className="flex flex-col gap-4">
          <Input 
            type="text"
            placeholder="Nhập 6 số OTP"
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
            required
            className="text-center tracking-widest text-[18px] font-bold"
          />

          <Button 
            type="submit" 
            className="w-full mt-2"
            disabled={loading || otp.length !== 6 || !challengeId}
          >
            {loading ? 'Đang xác thực...' : 'Xác thực'}
          </Button>
        </form>

        <div className="mt-6 text-[14px] text-taca-text-muted">
          Chưa nhận được mã?{' '}
          {countdown > 0 ? (
            <span className="font-medium">Gửi lại sau {countdown}s</span>
          ) : (
            <button 
              type="button" 
              onClick={handleRequestOtp} 
              disabled={isResending}
              className="font-bold text-taca-primary hover:text-taca-primary-hover focus:outline-none"
            >
              {isResending ? 'Đang gửi...' : 'Gửi lại mã'}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
};

export default PhoneVerificationModal;
