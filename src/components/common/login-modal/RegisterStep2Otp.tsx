import React, { useState, useEffect } from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { ArrowRight, RotateCw, Edit3, ShieldCheck } from 'lucide-react';
import { OtpInputField, AuthSubmitButton } from './ui';

interface RegisterStep2OtpProps {
  email: string;
  registerOtp: string;
  setRegisterOtp: (otp: string) => void;
  loading: boolean;
  onVerifyOtp: (e: React.FormEvent) => void;
  onResendOtp: () => void;
  onChangeEmail: () => void;
}

export const RegisterStep2Otp: React.FC<RegisterStep2OtpProps> = ({
  email,
  registerOtp,
  setRegisterOtp,
  loading,
  onVerifyOtp,
  onResendOtp,
  onChangeEmail,
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const [cooldown, setCooldown] = useState(60);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleResend = () => {
    if (cooldown > 0 || loading) return;
    setCooldown(60);
    onResendOtp();
  };

  return (
    <form onSubmit={onVerifyOtp} className="space-y-4 animate-fade-in">
      {/* Email Display Banner */}
      <div className="px-3.5 py-2.5 bg-gray-50 dark:bg-[#18191a] border border-gray-300 dark:border-[#3e4042] rounded-xl flex items-center justify-between shadow-2xs">
        <div className="flex items-center space-x-2.5 truncate pr-2">
          <div className="w-8 h-8 rounded-lg bg-[#1877f2]/10 flex items-center justify-center text-[#1877f2] dark:text-[#4599ff] shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div className="text-left truncate">
            <p className="text-[11px] text-gray-500 dark:text-[#b0b3b8]">
              {isEn ? 'OTP code sent to:' : 'Mã OTP đã được gửi tới:'}
            </p>
            <p className="text-sm font-semibold text-gray-900 dark:text-[#e4e6eb] truncate">
              {email}
            </p>
          </div>
        </div>
        <button
          type="button"
          tabIndex={4}
          onClick={onChangeEmail}
          className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#1877f2] dark:text-[#4599ff] hover:bg-[#1877f2]/10 transition cursor-pointer shrink-0"
          title={isEn ? 'Use a different email' : 'Đổi địa chỉ email khác'}
        >
          <Edit3 className="w-3.5 h-3.5" />
          <span>{isEn ? 'Edit' : 'Sửa'}</span>
        </button>
      </div>

      {/* OTP Input Field - tabIndex 1 */}
      <OtpInputField
        label={isEn ? 'Enter OTP code (6 digits)' : 'Nhập mã xác thực OTP (6 chữ số)'}
        required
        autoFocus
        tabIndex={1}
        variant="form"
        value={registerOtp}
        onChange={setRegisterOtp}
      />

      {/* Resend OTP */}
      <div className="flex items-center justify-between text-xs pt-0.5">
        <span className="text-gray-500 dark:text-[#b0b3b8]">{isEn ? "Didn't receive the code?" : 'Không nhận được mã?'}</span>
        <button
          type="button"
          tabIndex={3}
          disabled={cooldown > 0 || loading}
          onClick={handleResend}
          className="flex items-center space-x-1.5 font-semibold text-[#1877f2] dark:text-[#4599ff] hover:underline disabled:opacity-50 disabled:no-underline transition cursor-pointer"
        >
          <RotateCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{cooldown > 0 ? (isEn ? `Resend in (${cooldown}s)` : `Gửi lại sau (${cooldown}s)`) : (isEn ? 'Resend OTP' : 'Gửi lại mã OTP')}</span>
        </button>
      </div>

      {/* Submit Button - tabIndex 2 ensures Tab from OTP goes straight here */}
      <AuthSubmitButton
        type="submit"
        tabIndex={2}
        disabled={loading || registerOtp.length < 6}
        loading={loading}
        icon={ArrowRight}
        iconPosition="right"
        label={isEn ? 'Verify OTP & Continue' : 'Xác Thực OTP & Tiếp Tục'}
        className="mt-3"
      />
    </form>
  );
};
