import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck, Mail, ArrowRight, ArrowLeft } from 'lucide-react';
import { OtpInputField, AuthSubmitButton } from '../../components/common/login-modal/ui';
import { useLanguage } from '../../context/LanguageContext';
import { authService } from '../../services/api';

interface MfaVerificationFormProps {
  /** 'TOTP' (ứng dụng Authenticator) hoặc 'EMAIL' (mã gửi về email) */
  mfaType?: string;
  /** Mã phiên MFA, cần để gửi lại mã qua email */
  mfaToken?: string;
  otpCode: string;
  setOtpCode: (code: string) => void;
  loading: boolean;
  errorMessage: string | null;
  onVerify: (e: React.FormEvent) => void;
  onCancel: () => void;
}

const RESEND_SECONDS = 30;

export const MfaVerificationForm: React.FC<MfaVerificationFormProps> = ({
  mfaType = 'TOTP',
  mfaToken = '',
  otpCode,
  setOtpCode,
  loading,
  errorMessage,
  onVerify,
  onCancel,
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const isEmail = mfaType === 'EMAIL';

  const [maskedEmail, setMaskedEmail] = useState('');
  const [resendIn, setResendIn] = useState(isEmail ? RESEND_SECONDS : 0);
  const [resending, setResending] = useState(false);
  const [resendError, setResendError] = useState<string | null>(null);
  const [resentOk, setResentOk] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const startCooldown = () => {
    if (timer.current) clearInterval(timer.current);
    setResendIn(RESEND_SECONDS);
    timer.current = setInterval(() => {
      setResendIn((n) => {
        if (n <= 1) {
          if (timer.current) clearInterval(timer.current);
          return 0;
        }
        return n - 1;
      });
    }, 1000);
  };

  // Mã vừa được gửi lúc đăng nhập: bắt đầu đếm ngược ngay
  useEffect(() => {
    if (isEmail) startCooldown();
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEmail, mfaToken]);

  const handleResend = async () => {
    if (resendIn > 0 || resending || !mfaToken) return;
    setResending(true);
    setResendError(null);
    setResentOk(false);
    try {
      const masked = await authService.resendMfaLoginCode(mfaToken);
      if (masked) setMaskedEmail(masked);
      setOtpCode('');
      setResentOk(true);
      startCooldown();
    } catch (err: any) {
      setResendError(
        err?.response?.data?.message ||
          (isEn ? 'Could not resend the code. Please sign in again.' : 'Không thể gửi lại mã. Vui lòng đăng nhập lại.')
      );
    } finally {
      setResending(false);
    }
  };

  const hint = isEmail
    ? isEn
      ? `We sent a 6-digit code to ${maskedEmail || 'your email'}. Enter it to continue.`
      : `Chúng tôi đã gửi mã 6 số tới ${maskedEmail || 'email của bạn'}. Nhập mã để tiếp tục.`
    : isEn
    ? 'Open your authenticator app (Google Authenticator, Authy…) to get the 6-digit code.'
    : 'Mở ứng dụng Authenticator (Google Authenticator, Authy…) để lấy mã 6 chữ số.';

  return (
    <form onSubmit={onVerify} className="space-y-4 animate-fade-in">
      <div className="p-3 bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-900/60 rounded-xl flex items-start space-x-2.5 text-xs text-blue-800 dark:text-blue-300">
        {isEmail ? (
          <Mail className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
        ) : (
          <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
        )}
        <span>{hint}</span>
      </div>

      {/* Lỗi xác minh đã được trang cha hiển thị ở phía trên, ở đây chỉ hiện lỗi gửi lại mã */}
      {resendError && (
        <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 text-xs rounded-xl font-medium">
          {resendError}
        </div>
      )}

      {resentOk && !errorMessage && !resendError && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-xs rounded-xl font-medium">
          {isEn ? 'A new code has been sent.' : 'Đã gửi mã mới.'}
        </div>
      )}

      <OtpInputField
        variant="form"
        label={isEmail ? (isEn ? 'Email verification code' : 'Mã xác thực qua email') : isEn ? 'Authenticator code' : 'Mã từ ứng dụng Authenticator'}
        required
        autoFocus
        tabIndex={1}
        value={otpCode}
        onChange={setOtpCode}
      />

      {isEmail && (
        <div className="text-right -mt-2">
          <button
            type="button"
            tabIndex={4}
            onClick={handleResend}
            disabled={resendIn > 0 || resending}
            className="text-xs font-semibold text-[#1877f2] dark:text-[#4599ff] hover:underline disabled:text-gray-400 disabled:no-underline disabled:cursor-not-allowed cursor-pointer"
          >
            {resendIn > 0
              ? isEn ? `Resend code in ${resendIn}s` : `Gửi lại mã sau ${resendIn}s`
              : resending
              ? isEn ? 'Sending...' : 'Đang gửi...'
              : isEn ? 'Resend code' : 'Gửi lại mã'}
          </button>
        </div>
      )}

      <div className="flex flex-col space-y-2 pt-1">
        <AuthSubmitButton
          type="submit"
          tabIndex={2}
          disabled={loading || otpCode.length < 6}
          loading={loading}
          icon={ArrowRight}
          iconPosition="right"
          label={isEn ? 'Verify and sign in' : 'Xác thực và đăng nhập'}
        />

        <button
          type="button"
          tabIndex={3}
          onClick={onCancel}
          disabled={loading}
          className="w-full py-2.5 px-4 rounded-xl font-semibold text-xs text-gray-600 dark:text-[#b0b3b8] hover:bg-gray-100 dark:hover:bg-[#383a3d] hover:text-[#1877f2] dark:hover:text-[#4599ff] transition-all flex items-center justify-center space-x-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{isEn ? 'Back to sign in' : 'Quay lại đăng nhập'}</span>
        </button>
      </div>
    </form>
  );
};
