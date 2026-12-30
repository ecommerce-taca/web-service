import { useState, useEffect, useCallback, useRef } from 'react';
import { Loader2, Check, Mail, ArrowLeft } from 'lucide-react';
import { Modal, Input, Button } from '@taca/ui-components';
import { authApi } from '../services/auth.api';
import { useAuth } from '../hooks/useAuth';
import { getAuthErrorMessage } from '../utils/authError';
import { executeGoogleLogin } from '../utils/googleLogin';
import { isValidVietnamesePhone, VN_PHONE_ERROR_MESSAGE } from '../../../../../../shared/utils/phone';
import {
  createEmailVerificationState,
  createEmailVerifiedSignInState,
  executePasswordSignIn,
  executeResendVerification,
} from '../utils/authModalHelpers';

const GoogleIcon = () => (
  <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
    />
  </svg>
);

const AuthModal = () => {
  const { isAuthModalOpen, closeAuthModal, login } = useAuth();

  // 'signin' | 'signup' | 'forgot' | 'waiting_email_link'
  const [mode, setMode] = useState('signin');

  // Form state
  const [identifier, setIdentifier] = useState('');
  const [signupPhone, setSignupPhone] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Email verification link state
  const [pendingEmail, setPendingEmail] = useState('');
  const [countdown, setCountdown] = useState(60);
  const [resendInfo, setResendInfo] = useState('');

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleButtonReady, setGoogleButtonReady] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [verifiedBanner, setVerifiedBanner] = useState('');
  const googleInitializedRef = useRef(false);
  const googleCredentialHandlerRef = useRef(null);
  const googleButtonContainerRef = useRef(null);
  const isMountedRef = useRef(true);
  const isOpenRef = useRef(isAuthModalOpen);
  const requestEpochRef = useRef(0);
  const verifiedRedirectTimerRef = useRef(null);
  const resendInfoTimerRef = useRef(null);

  const isRequestActive = useCallback((reqEpoch) => {
    return isMountedRef.current && isOpenRef.current && reqEpoch === requestEpochRef.current;
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (verifiedRedirectTimerRef.current) clearTimeout(verifiedRedirectTimerRef.current);
      if (resendInfoTimerRef.current) clearTimeout(resendInfoTimerRef.current);
    };
  }, []);

  const isSignIn = mode === 'signin';
  const isForgot = mode === 'forgot';
  const isWaitingEmailLink = mode === 'waiting_email_link';

  // Timer countdown khi ở màn hình chờ xác thực email
  useEffect(() => {
    let timer;
    if (isWaitingEmailLink && countdown > 0) {
      timer = setInterval(() => {
        setCountdown(prev => prev - 1);
      }, 1000);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [isWaitingEmailLink, countdown]);

  const resetState = useCallback(() => {
    requestEpochRef.current += 1;
    if (verifiedRedirectTimerRef.current) {
      clearTimeout(verifiedRedirectTimerRef.current);
      verifiedRedirectTimerRef.current = null;
    }
    if (resendInfoTimerRef.current) {
      clearTimeout(resendInfoTimerRef.current);
      resendInfoTimerRef.current = null;
    }
    setMode('signin');
    setIdentifier('');
    setSignupPhone('');
    setPassword('');
    setName('');
    setConfirmPassword('');
    setPendingEmail('');
    setCountdown(60);
    setResendInfo('');
    setLoading(false);
    setGoogleLoading(false);
    setError('');
    setSuccessMessage('');
    setVerifiedBanner('');
    authApi.clearPendingVerification?.();
  }, []);

  const enterWaitingEmailLink = useCallback((userObj, fallbackIdentifier, message) => {
    requestEpochRef.current += 1;
    const next = createEmailVerificationState({
      user: userObj,
      fallbackIdentifier,
      message,
    });
    setLoading(false);
    setPassword(next.password);
    setConfirmPassword(next.confirmPassword);
    setPendingEmail(next.pendingEmail);
    setCountdown(next.countdown);
    setResendInfo(next.resendInfo);
    setSuccessMessage(next.successMessage);
    setVerifiedBanner(next.verifiedBanner);
    setError(next.error);
    setMode(next.mode);
  }, []);

  const switchMode = useCallback((nextMode) => {
    requestEpochRef.current += 1;
    if (nextMode !== 'waiting_email_link') {
      setPendingEmail('');
      setResendInfo('');
      authApi.clearPendingVerification?.();
    }
    setLoading(false);
    setPassword('');
    setConfirmPassword('');
    setError('');
    setSuccessMessage('');
    setVerifiedBanner('');
    setMode(nextMode);
  }, []);

  const handleClose = useCallback(() => {
    isOpenRef.current = false;
    resetState();
    closeAuthModal();
  }, [resetState, closeAuthModal]);

  // Đồng bộ isOpenRef và đảm bảo state nhạy cảm + request cũ luôn bị vô hiệu hóa khi đóng modal
  useEffect(() => {
    isOpenRef.current = isAuthModalOpen;
    if (!isAuthModalOpen) {
      resetState();
    }
  }, [isAuthModalOpen, resetState]);

  // Lắng nghe sự kiện xác thực thành công từ VerifyEmailPage (ở tab khác hoặc cùng tab)
  useEffect(() => {
    if (!isWaitingEmailLink || !pendingEmail) return;

    const handleEmailVerifiedEvent = (eventPayload) => {
      const payload =
        typeof eventPayload === 'string'
          ? { email: eventPayload, userId: '', verified: true }
          : eventPayload || {};
      const verifiedEmail = String(payload.email || '').trim();
      const verifiedUserId = String(payload.userId || '').trim();
      const matchedByEmail =
        verifiedEmail && verifiedEmail.toLowerCase() === pendingEmail.toLowerCase();
      // Live BE POST /auth/email/verify chỉ trả { user_id, email_verified, verified_at } (không trả user.email)
      const matchedByLiveVerify = !verifiedEmail && Boolean(verifiedUserId || payload.verified);

      if (matchedByEmail || matchedByLiveVerify) {
        const reqEpoch = requestEpochRef.current;
        const targetEmail = pendingEmail;
        authApi.clearPendingVerification?.();
        setSuccessMessage('Xác thực email thành công! Tài khoản đã được kích hoạt. Đang chuyển về màn hình Đăng nhập...');
        if (verifiedRedirectTimerRef.current) {
          clearTimeout(verifiedRedirectTimerRef.current);
        }
        verifiedRedirectTimerRef.current = setTimeout(() => {
          verifiedRedirectTimerRef.current = null;
          if (!isRequestActive(reqEpoch)) return;
          const nextSignIn = createEmailVerifiedSignInState(targetEmail);
          setSuccessMessage(nextSignIn.successMessage);
          setMode(nextSignIn.mode);
          setIdentifier(nextSignIn.identifier);
          setPendingEmail(nextSignIn.pendingEmail);
          setPassword(nextSignIn.password);
          setError(nextSignIn.error);
          setVerifiedBanner(nextSignIn.verifiedBanner);
        }, 1200);
      }
    };

    const handleStorageChange = (e) => {
      if (e.key === 'taca_auth_verified_event' && e.newValue) {
        try {
          const eventData = JSON.parse(e.newValue);
          handleEmailVerifiedEvent(eventData);
        } catch {
          // ignore
        }
      }
    };

    const handleCustomEvent = (e) => {
      handleEmailVerifiedEvent(e.detail);
    };

    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('auth:email_verified', handleCustomEvent);
    return () => {
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('auth:email_verified', handleCustomEvent);
    };
  }, [isWaitingEmailLink, pendingEmail, isRequestActive]);

  // Khởi tạo Google Identity Services (GIS) đúng 1 lần, luôn điều hướng qua callback ref mới nhất
  useEffect(() => {
    googleCredentialHandlerRef.current = (credentialResponse) => {
      const idToken = credentialResponse?.credential;
      if (!idToken) {
        setError('Google không trả về ID Token. Vui lòng thử lại.');
        setGoogleLoading(false);
        return;
      }
      const reqEpoch = requestEpochRef.current;
      setGoogleLoading(true);
      setError('');
      executeGoogleLogin({
        idToken,
        loginWithGoogle: authApi.loginWithGoogle,
        onSuccess: (user, tokens) => {
          login(user, tokens);
          handleClose();
        },
        onError: setError,
        onLoadingChange: setGoogleLoading,
        isActive: () => isRequestActive(reqEpoch),
      });
    };
  }, [login, handleClose, isRequestActive]);

  useEffect(() => {
    const showGoogleAuth = isAuthModalOpen && (mode === 'signin' || mode === 'signup');
    if (!showGoogleAuth || typeof window === 'undefined') {
      setGoogleButtonReady(false);
      return undefined;
    }

    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (!clientId) {
      setGoogleButtonReady(false);
      return undefined;
    }

    let cancelled = false;
    let retryCount = 0;
    let retryTimer = null;

    const initAndRenderGoogleButton = () => {
      if (cancelled) return;
      const container = googleButtonContainerRef.current;
      const gsi = window.google?.accounts?.id;

      if (!gsi || !container) {
        if (retryCount < 15) {
          retryCount += 1;
          retryTimer = setTimeout(initAndRenderGoogleButton, 250);
        }
        return;
      }

      try {
        gsi.initialize({
          client_id: clientId,
          callback: (credentialResponse) => {
            googleCredentialHandlerRef.current?.(credentialResponse);
          },
          auto_select: false,
          cancel_on_tap_outside: true,
        });
        googleInitializedRef.current = true;

        container.innerHTML = '';
        const targetWidth = Math.min(Math.max(Math.floor(container.parentElement?.offsetWidth || 360), 240), 400);
        gsi.renderButton(container, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: mode === 'signin' ? 'signin_with' : 'signup_with',
          shape: 'rectangular',
          logo_alignment: 'left',
          width: targetWidth,
          locale: 'vi',
        });
        setGoogleButtonReady(true);
      } catch {
        setGoogleButtonReady(false);
      }
    };

    initAndRenderGoogleButton();

    return () => {
      cancelled = true;
      if (retryTimer) {
        clearTimeout(retryTimer);
      }
    };
  }, [isAuthModalOpen, mode]);

  const validatePassword = (pwd) => {
    return pwd.length >= 12 && pwd.length <= 72;
  };

  const validateSignInPassword = (pwd) => {
    return pwd.length > 0 && pwd.length <= 72;
  };

  const validateIdentifier = (id) => {
    const trimmedId = id.trim();
    if (trimmedId.includes('@')) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(trimmedId)) return 'Email không đúng định dạng.';
      return null;
    }
    const compactPhone = trimmedId.replace(/\s+/g, '');
    if (!isValidVietnamesePhone(compactPhone)) return VN_PHONE_ERROR_MESSAGE;
    return null;
  };

  const validateEmailOnly = (email) => {
    const trimmedEmail = email.trim();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmedEmail)) return 'Email không đúng định dạng.';
    return null;
  };

  const validatePhoneOnly = (phone) => {
    const compactPhone = phone.trim().replace(/\s+/g, '');
    if (!compactPhone) return null; // Không bắt buộc
    if (!isValidVietnamesePhone(compactPhone)) return VN_PHONE_ERROR_MESSAGE;
    return null;
  };

  const validateName = (val) => {
    const trimmed = val.trim();
    if (trimmed.length < 1 || trimmed.length > 120) return 'Họ tên phải từ 1 đến 120 ký tự.';
    return null;
  };

  const handleSignIn = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMessage('');

    if (!identifier || !password) {
      setError('Vui lòng nhập Email/Số điện thoại và mật khẩu.');
      return;
    }

    const idError = validateIdentifier(identifier);
    if (idError) {
      setError(idError);
      return;
    }

    if (!validateSignInPassword(password)) {
      setError('Mật khẩu không hợp lệ (tối đa 72 ký tự).');
      return;
    }

    setLoading(true);
    setVerifiedBanner('');
    let finalIdentifier = identifier.trim();
    if (!finalIdentifier.includes('@')) {
      finalIdentifier = finalIdentifier.replace(/\s+/g, '');
      if (finalIdentifier.startsWith('0')) {
        finalIdentifier = '+84' + finalIdentifier.slice(1);
      }
    }

    const reqEpoch = requestEpochRef.current;
    await executePasswordSignIn({
      identifier: finalIdentifier,
      password,
      authApi,
      isActive: () => isRequestActive(reqEpoch),
      onRequireEmailVerification: (userObj, fallbackId, msg) => {
        enterWaitingEmailLink(userObj, fallbackId, msg);
      },
      onLogin: (u, t) => {
        login(u, t);
        setPassword('');
      },
      onComplete: handleClose,
      onError: setError,
      onLoadingChange: setLoading,
    });
  };

  const handleSignUp = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMessage('');

    if (!name || !identifier || !password || !confirmPassword) {
      setError('Vui lòng nhập đầy đủ thông tin bắt buộc.');
      return;
    }

    const nameError = validateName(name);
    if (nameError) {
      setError(nameError);
      return;
    }

    const emailError = validateEmailOnly(identifier);
    if (emailError) {
      setError(emailError);
      return;
    }

    const phoneError = validatePhoneOnly(signupPhone);
    if (phoneError) {
      setError(phoneError);
      return;
    }

    if (!validatePassword(password)) {
      setError('Mật khẩu cần từ 12-72 ký tự.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Mật khẩu nhập lại không khớp.');
      return;
    }

    setLoading(true);
    setVerifiedBanner('');
    const reqEpoch = requestEpochRef.current;
    try {
      const email = identifier.trim();
      let finalPhone = null;

      if (signupPhone.trim()) {
        const trimmedPhone = signupPhone.trim();
        finalPhone = trimmedPhone.startsWith('0') ? '+84' + trimmedPhone.slice(1) : trimmedPhone;
      }

      const payload = {
        full_name: name.trim(),
        password: password,
        email: email,
        ...(finalPhone && { phone: finalPhone })
      };

      await authApi.register(payload);
      if (!isRequestActive(reqEpoch)) return;

      // Chuyển sang màn hình yêu cầu click link trong email để kích hoạt, CHƯA đăng nhập người dùng
      setPendingEmail(email);
      setCountdown(60);
      setResendInfo('');
      setError('');
      setPassword('');
      setConfirmPassword('');
      setMode('waiting_email_link');
    } catch (err) {
      if (!isRequestActive(reqEpoch)) return;
      const errorMsg = getAuthErrorMessage(err, 'signup');
      setError(errorMsg);
    } finally {
      if (isRequestActive(reqEpoch)) {
        setLoading(false);
      }
    }
  };

  const handleResendLink = async () => {
    if (countdown > 0) return;
    setError('');
    setResendInfo('');
    setLoading(true);
    const reqEpoch = requestEpochRef.current;
    await executeResendVerification({
      authApi,
      isActive: () => isRequestActive(reqEpoch),
      onSuccess: () => {
        setCountdown(60);
        setResendInfo('Đã gửi lại link xác nhận đến email của bạn! Vui lòng kiểm tra hộp thư.');
        if (resendInfoTimerRef.current) {
          clearTimeout(resendInfoTimerRef.current);
        }
        resendInfoTimerRef.current = setTimeout(() => {
          resendInfoTimerRef.current = null;
          if (isRequestActive(reqEpoch)) {
            setResendInfo('');
          }
        }, 5000);
      },
      onError: setError,
      onLoadingChange: setLoading,
    });
  };

  const handleForgot = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMessage('');
    setVerifiedBanner('');

    if (!identifier) {
      setError('Vui lòng nhập Email hoặc Số điện thoại.');
      return;
    }

    const idError = validateIdentifier(identifier);
    if (idError) {
      setError(idError);
      return;
    }

    setLoading(true);
    const reqEpoch = requestEpochRef.current;
    try {
      let finalIdentifier = identifier.trim();
      if (!finalIdentifier.includes('@') && finalIdentifier.startsWith('0')) {
        finalIdentifier = '+84' + finalIdentifier.slice(1);
      }

      await authApi.forgotPassword(finalIdentifier);
      if (!isRequestActive(reqEpoch)) return;
      setSuccessMessage('Yêu cầu thành công! Vui lòng kiểm tra email hoặc tin nhắn SMS để đặt lại mật khẩu.');
    } catch (err) {
      if (!isRequestActive(reqEpoch)) return;
      const errorMsg = getAuthErrorMessage(err, 'forgot');
      setError(errorMsg);
    } finally {
      if (isRequestActive(reqEpoch)) {
        setLoading(false);
      }
    }
  };

  // Xử lý khi người dùng nhấn nút Đăng nhập Google
  const handleGoogleSignIn = () => {
    setGoogleLoading(true);
    setError('');

    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

    // Kiểm tra Google SDK và Client ID
    if (
      !clientId ||
      typeof window === 'undefined' ||
      !window.google?.accounts?.id
    ) {
      setGoogleLoading(false);
      setError(
        'Google Sign-In chưa được cấu hình. Vui lòng kiểm tra Google Client ID và SDK.'
      );
      return;
    }

    try {
      // Luôn khởi tạo lại callback đăng nhập để tránh bị ProfilePage.handleLinkGoogle ghi đè singleton GIS
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: (credentialResponse) => {
          googleCredentialHandlerRef.current?.(credentialResponse);
        },
        auto_select: false,
      });
      googleInitializedRef.current = true;

      // Hiển thị Google One Tap
      window.google.accounts.id.prompt((notification) => {
        if (
          notification.isNotDisplayed() ||
          notification.isSkippedMoment() ||
          notification.isDismissedMoment()
        ) {
          setGoogleLoading(false);
          setError(
            'Trình duyệt đang tạm ẩn hộp thoại Google One Tap. Vui lòng bật pop-up/cookie bên thứ ba hoặc đăng nhập bằng email & mật khẩu.'
          );
        }
      });
    } catch {
      setGoogleLoading(false);
      setError(
        'Không thể khởi tạo Google Sign-In. Vui lòng tải lại trang.'
      );
    }
  };

  return (
    <Modal
      isOpen={isAuthModalOpen}
      onClose={handleClose}
      title={
        isWaitingEmailLink
          ? 'Xác thực email'
          : isForgot
          ? 'Quên mật khẩu'
          : isSignIn
          ? 'Đăng nhập'
          : 'Đăng ký tài khoản'
      }
      width="max-w-[500px]"
      hideHeader={true}
    >
      <div className="flex flex-col">
        {/* Màn hình thành công chung */}
        {successMessage ? (
          <div className="text-center py-6">
            <div className="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-green-100 mb-6">
              <Check className="h-8 w-8 text-green-600" aria-hidden="true" />
            </div>
            <h2 className="text-[24px] font-bold text-taca-text-main mb-4">Thành công!</h2>
            <p className="text-[15px] text-taca-text-muted mb-8">{successMessage}</p>
            <Button onClick={handleClose} className="w-full">
              Bắt đầu mua sắm
            </Button>
          </div>
        ) : isWaitingEmailLink ? (
          /* Màn hình yêu cầu kiểm tra email và bấm vào LINK xác nhận */
          <div className="py-2 text-center">
            <div className="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-taca-primary/10 text-taca-primary mb-4">
              <Mail className="w-8 h-8" aria-hidden="true" />
            </div>
            <h2 className="text-[22px] font-bold text-taca-text-main">
              XÁC THỰC EMAIL CỦA BẠN
            </h2>
            <p className="text-[14px] text-taca-text-muted mt-2">
              Chúng tôi đã gửi một đường dẫn (link) xác nhận đến email:
            </p>

            <div className="font-bold text-taca-text-main bg-gray-50 border border-taca-border px-4 py-2.5 rounded-lg my-3 text-[15px] break-all inline-block max-w-full">
              {pendingEmail || 'Email đã đăng ký của bạn'}
            </div>

            <p className="text-[14px] text-taca-text-muted px-4 mb-4 leading-relaxed">
              Vui lòng kiểm tra hộp thư đến (hoặc thư rác/Spam) và <span className="font-bold text-taca-text-main">bấm vào link xác nhận</span> để kích hoạt tài khoản.
            </p>

            {resendInfo && (
              <div className="bg-green-50 text-green-700 p-2.5 text-[13px] rounded-lg font-medium border border-green-200 mb-4 text-center">
                {resendInfo}
              </div>
            )}

            {error && (
              <div className="bg-taca-sale/10 text-taca-sale p-3 text-[14px] rounded-lg font-medium border border-taca-sale/20 mb-4 text-left">
                {error}
              </div>
            )}


            <div className="mt-6 flex flex-col items-center gap-3 text-[14px]">
              <div className="text-taca-text-muted">
                Chưa nhận được email?{' '}
                {countdown > 0 ? (
                  <span className="font-medium text-taca-text-main">Gửi lại sau {countdown}s</span>
                ) : (
                  <button
                    type="button"
                    onClick={handleResendLink}
                    disabled={loading}
                    className="font-bold text-taca-primary hover:text-taca-primary-hover focus:outline-none cursor-pointer"
                  >
                    Gửi lại link xác nhận
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => switchMode('signup')}
                className="text-[13px] text-taca-text-muted hover:text-taca-text-main underline cursor-pointer mt-1"
              >
                Đổi email hoặc thông tin đăng ký
              </button>

              <Button variant="outline" onClick={handleClose} className="w-full mt-2">
                Đóng
              </Button>
            </div>
          </div>
        ) : (
          /* Màn hình Đăng nhập / Đăng ký / Quên mật khẩu */
          <>
            {/* Title & Subtitle */}
            <div className="mb-6">
              <h2 className="text-[24px] font-bold text-taca-text-main">
                {isForgot ? 'QUÊN MẬT KHẨU' : (isSignIn ? 'ĐĂNG NHẬP TACA' : 'ĐĂNG KÝ TACA')}
              </h2>
              <p className="text-[14px] text-taca-text-muted mt-2">
                {isForgot
                  ? 'Nhập email hoặc số điện thoại để đặt lại mật khẩu.'
                  : (isSignIn
                    ? 'Theo dõi đơn hàng, lưu voucher và mua sắm nhanh hơn.'
                    : 'Tạo tài khoản để mua sắm và nhận nhiều ưu đãi.')}
              </p>
            </div>

            {/* Banner sau khi xác thực email từ tab khác */}
            {isSignIn && verifiedBanner && !error && (
              <div className="bg-green-50 text-green-700 p-3 text-[13px] rounded-lg font-medium border border-green-200 mb-4">
                {verifiedBanner}
              </div>
            )}

            {/* Error Message tiếng Việt */}
            {error && (
              <div className="bg-taca-sale/10 text-taca-sale p-3 text-[14px] rounded-lg font-medium border border-taca-sale/20 mb-4">
                <div>{error}</div>

                {/* Nếu tài khoản chưa kích hoạt khi đăng nhập -> chuyển sang màn hình hướng dẫn link xác thực */}
                {(error.includes('chưa được xác thực email') || error.includes('chưa được kích hoạt') || error.includes('link xác nhận')) && isSignIn && (
                  <button
                    type="button"
                    onClick={() => {
                      authApi.clearPendingVerification?.();
                      enterWaitingEmailLink(null, identifier, '');
                    }}
                    className="mt-2 inline-flex items-center gap-1 text-[13px] font-bold text-taca-primary hover:underline cursor-pointer"
                  >
                    Xem hướng dẫn xác nhận email &rarr;
                  </button>
                )}
              </div>
            )}

            {/* Form */}
            <form onSubmit={isForgot ? handleForgot : (isSignIn ? handleSignIn : handleSignUp)} className="flex flex-col gap-4">

              {!isForgot && !isSignIn && (
                <Input
                  label="Họ và tên"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              )}

              <Input
                label={isSignIn || isForgot ? "Email hoặc số điện thoại" : "Email"}
                type={isSignIn || isForgot ? "text" : "email"}
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                required
              />

              {!isForgot && !isSignIn && (
                <Input
                  label="Số điện thoại (Tuỳ chọn)"
                  type="tel"
                  value={signupPhone}
                  onChange={(e) => setSignupPhone(e.target.value)}
                />
              )}

              {!isForgot && (
                <Input
                  label="Mật khẩu"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              )}

              {!isForgot && !isSignIn && (
                <Input
                  label="Nhập lại mật khẩu"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
              )}

              <Button
                type="submit"
                className="w-full mt-4"
                disabled={loading}
              >
                {loading ? 'Đang xử lý...' : (isForgot ? 'Gửi yêu cầu' : (isSignIn ? 'Đăng nhập' : 'Tiếp tục đăng ký'))}
              </Button>

              {isSignIn && (
                <div className="text-center mt-2">
                  <button type="button" onClick={() => switchMode('forgot')} className="text-[14px] font-bold text-taca-primary hover:text-taca-primary-hover focus:outline-none cursor-pointer">
                    Quên mật khẩu?
                  </button>
                </div>
              )}
            </form>

            {!isForgot && (
              <>
                <div className="relative flex items-center my-5">
                  <div className="flex-grow border-t border-slate-200"></div>
                  <span className="flex-shrink-0 px-3 text-slate-400 text-[12px] font-medium tracking-wide uppercase">
                    Hoặc
                  </span>
                  <div className="flex-grow border-t border-slate-200"></div>
                </div>

                <div className="relative w-full">
                  <div
                    ref={googleButtonContainerRef}
                    id="google-signin-button-container"
                    className={
                      googleButtonReady && !googleLoading
                        ? 'w-full flex justify-center min-h-[44px]'
                        : 'hidden'
                    }
                  />
                  {(!googleButtonReady || googleLoading) && (
                    <button
                      type="button"
                      id="google-signin-button"
                      onClick={handleGoogleSignIn}
                      disabled={loading || googleLoading}
                      aria-label={isSignIn ? 'Đăng nhập với Google' : 'Đăng ký với Google'}
                      className="relative flex items-center justify-center w-full h-11 px-4 bg-white hover:bg-slate-50/90 active:bg-slate-100 border border-slate-300 hover:border-slate-400 rounded-xl font-medium text-[14px] text-slate-700 hover:text-slate-900 transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-2xs hover:shadow-xs active:scale-[0.99] gap-3 select-none focus:outline-hidden focus:ring-2 focus:ring-[#4285F4]/30 focus:border-[#4285F4] group"
                    >
                      {googleLoading ? (
                        <Loader2 className="w-5 h-5 animate-spin text-[#4285F4]" />
                      ) : (
                        <GoogleIcon />
                      )}
                      <span className="font-semibold text-[13px] tracking-tight">
                        {googleLoading
                          ? 'Đang kết nối Google...'
                          : (isSignIn ? 'Đăng nhập với Google' : 'Đăng ký với Google')}
                      </span>
                    </button>
                  )}
                </div>

                {/* <div className="flex items-center justify-center gap-1.5 mt-2.5 mb-5 text-[11px] text-slate-400">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span>Đăng nhập 1-chạm nhanh chóng · Bảo mật chuẩn Google</span>
                </div> */}
              </>
            )}

            <div className="text-center text-[13px] text-slate-600 pt-3 border-t border-slate-100">
              {isForgot ? (
                <button type="button" onClick={() => switchMode('signin')} className="font-bold cursor-pointer hover:text-taca-primary focus:outline-none flex items-center justify-center mx-auto gap-1">
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  Quay lại đăng nhập
                </button>
              ) : (
                isSignIn ? (
                  <>
                    Chưa có tài khoản?{' '}
                    <button type="button" onClick={() => switchMode('signup')} className="font-bold text-taca-primary hover:text-taca-primary-hover hover:underline cursor-pointer focus:outline-none">
                      Đăng ký ngay
                    </button>
                  </>
                ) : (
                  <>
                    Đã có tài khoản?{' '}
                    <button type="button" onClick={() => switchMode('signin')} className="font-bold text-taca-primary hover:text-taca-primary-hover hover:underline cursor-pointer focus:outline-none">
                      Đăng nhập
                    </button>
                  </>
                )
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};

export default AuthModal;
