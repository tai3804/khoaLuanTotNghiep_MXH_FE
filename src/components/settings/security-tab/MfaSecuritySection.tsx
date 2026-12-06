import React, { useState } from 'react';
import { QRCodeSvg } from '../../common/QRCodeSvg';
import { useLanguage } from '../../../context/LanguageContext';
import { OtpInputField, AuthSubmitButton } from '../../common/login-modal/ui';
import type { MfaMethod } from './useSecuritySettingsData';
import {
  ShieldCheck,
  Smartphone,
  Mail,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  KeyRound,
  RotateCcw,
  ChevronRight,
  ArrowLeft,
  Loader2,
} from 'lucide-react';

interface MfaSecuritySectionProps {
  isMfaEnabled: boolean;
  mfaType: 'NONE' | MfaMethod;
  mfaEmail: string;
  setupMethod: MfaMethod | null;
  resendIn: number;
  mfaQrCode: string | null;
  mfaSecret: string | null;
  otpCode: string;
  setOtpCode: (val: string) => void;
  mfaLoading: boolean;
  mfaStatusMsg: { type: 'success' | 'error'; msg: string } | null;
  handleSetupMfa: () => void;
  handleSetupEmailMfa: () => void;
  handleResendEmailCode: () => void;
  resetSetup: () => void;
  handleEnableMfa: (e: React.FormEvent) => void;
  handleOpenDisableMfaModal: () => void;
}

interface MethodCardProps {
  icon: React.ReactNode;
  title: string;
  desc: string;
  badge?: string;
  disabled?: boolean;
  onClick: () => void;
}

const MethodCard: React.FC<MethodCardProps> = ({ icon, title, desc, badge, disabled, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className="group w-full text-left flex items-center gap-3 p-3.5 rounded-xl border border-gray-200 dark:border-[#393a3b] bg-white dark:bg-[#18191a] hover:border-[#1877f2] hover:bg-[#1877f2]/5 dark:hover:border-[#4599ff] transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
  >
    <span className="w-10 h-10 rounded-xl bg-[#1877f2]/10 text-[#1877f2] dark:text-[#4599ff] flex items-center justify-center shrink-0">
      {icon}
    </span>
    <span className="min-w-0 flex-1">
      <span className="flex items-center gap-2">
        <span className="text-sm font-bold text-gray-900 dark:text-[#e4e6eb]">{title}</span>
        {badge && (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#1877f2]/10 text-[#1877f2] dark:text-[#4599ff]">
            {badge}
          </span>
        )}
      </span>
      <span className="block text-xs text-gray-500 dark:text-[#b0b3b8] mt-0.5">{desc}</span>
    </span>
    <ChevronRight className="w-4 h-4 text-gray-400 group-hover:text-[#1877f2] transition shrink-0" />
  </button>
);

const StepLabel: React.FC<{ icon?: React.ReactNode; children: React.ReactNode }> = ({ icon, children }) => (
  <span className="text-[11px] font-bold text-gray-500 dark:text-[#b0b3b8] uppercase tracking-wider flex items-center gap-1.5">
    {icon}
    <span>{children}</span>
  </span>
);

export const MfaSecuritySection: React.FC<MfaSecuritySectionProps> = ({
  isMfaEnabled,
  mfaType,
  mfaEmail,
  setupMethod,
  resendIn,
  mfaQrCode,
  mfaSecret,
  otpCode,
  setOtpCode,
  mfaLoading,
  mfaStatusMsg,
  handleSetupMfa,
  handleSetupEmailMfa,
  handleResendEmailCode,
  resetSetup,
  handleEnableMfa,
  handleOpenDisableMfaModal,
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const [copiedSecret, setCopiedSecret] = useState(false);

  const handleCopySecret = () => {
    if (!mfaSecret) return;
    navigator.clipboard.writeText(mfaSecret);
    setCopiedSecret(true);
    setTimeout(() => setCopiedSecret(false), 2000);
  };

  const inSetup = setupMethod !== null;
  const methodName =
    mfaType === 'EMAIL'
      ? isEn ? 'Email code' : 'Mã qua email'
      : mfaType === 'TOTP'
      ? isEn ? 'Authenticator app' : 'Ứng dụng Authenticator'
      : isEn ? 'Two-step verification is on' : 'Xác thực 2 bước đang bật'; // chưa biết phương thức: không đoán

  return (
    <div className="rounded-2xl border border-gray-200 dark:border-[#393a3b] bg-white dark:bg-[#242526] p-5 shadow-xs space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`p-2.5 rounded-xl shrink-0 ${
              isMfaEnabled
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400'
                : 'bg-[#1877f2]/10 text-[#1877f2] dark:text-[#4599ff]'
            }`}
          >
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-gray-900 dark:text-[#e4e6eb]">
              {isEn ? 'Two-step verification' : 'Xác thực 2 bước'}
            </h3>
            <p className="text-xs text-gray-500 dark:text-[#b0b3b8] mt-0.5">
              {isEn
                ? 'Add a second step at sign-in so only you can access your account.'
                : 'Thêm bước xác minh thứ hai khi đăng nhập để chỉ mình bạn truy cập được tài khoản.'}
            </p>
          </div>
        </div>
        <span
          className={`shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1.5 ${
            isMfaEnabled
              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
              : 'bg-gray-100 text-gray-600 dark:bg-[#3a3b3c] dark:text-[#b0b3b8]'
          }`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${isMfaEnabled ? 'bg-emerald-500' : 'bg-gray-400'}`} />
          {isMfaEnabled ? (isEn ? 'On' : 'Đã bật') : isEn ? 'Off' : 'Chưa bật'}
        </span>
      </div>

      {/* Status message */}
      {mfaStatusMsg && (
        <div
          className={`px-3.5 py-3 rounded-xl flex items-start gap-2 text-xs font-semibold ${
            mfaStatusMsg.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
          }`}
        >
          {mfaStatusMsg.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{mfaStatusMsg.msg}</span>
        </div>
      )}

      {/* Đã bật: hiện phương thức hiện tại */}
      {isMfaEnabled && !inSetup && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-gray-50 dark:bg-[#18191a] border border-gray-200 dark:border-[#393a3b]">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#1877f2]/10 text-[#1877f2] dark:text-[#4599ff] flex items-center justify-center shrink-0">
              {mfaType === 'EMAIL' ? <Mail className="w-5 h-5" /> : <Smartphone className="w-5 h-5" />}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-gray-900 dark:text-[#e4e6eb]">{methodName}</p>
              <p className="text-xs text-gray-500 dark:text-[#b0b3b8] truncate">
                {mfaType === 'EMAIL'
                  ? isEn
                    ? `Codes are sent to ${mfaEmail || 'your email'}`
                    : `Mã được gửi tới ${mfaEmail || 'email của bạn'}`
                  : mfaType === 'TOTP'
                  ? isEn
                    ? 'Use the 6-digit code from your app'
                    : 'Dùng mã 6 số trong ứng dụng của bạn'
                  : isEn
                  ? 'Loading details...'
                  : 'Đang tải thông tin...'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {mfaType === 'TOTP' && (
              <button
                type="button"
                onClick={handleSetupMfa}
                disabled={mfaLoading}
                className="px-3.5 py-2 text-xs font-semibold text-gray-700 dark:text-[#e4e6eb] hover:bg-gray-100 dark:hover:bg-[#3a3b3c] rounded-xl border border-gray-200 dark:border-[#393a3b] transition cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                title={isEn ? 'Set up again or switch device' : 'Cấu hình lại hoặc chuyển thiết bị'}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isEn ? 'Change device' : 'Đổi thiết bị'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleOpenDisableMfaModal}
              disabled={mfaLoading}
              className="px-3.5 py-2 text-xs font-bold text-red-600 dark:text-red-400 bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-900/40 rounded-xl transition cursor-pointer disabled:opacity-50"
            >
              {isEn ? 'Turn off' : 'Tắt xác thực 2 bước'}
            </button>
          </div>
        </div>
      )}

      {/* Chưa bật: chọn phương thức */}
      {!isMfaEnabled && !inSetup && (
        <div className="space-y-2.5">
          <StepLabel>{isEn ? 'Choose a method' : 'Chọn phương thức'}</StepLabel>
          <MethodCard
            icon={<Smartphone className="w-5 h-5" />}
            title={isEn ? 'Authenticator app' : 'Ứng dụng Authenticator'}
            desc={
              isEn
                ? 'Get a 6-digit code from Google Authenticator, Microsoft Authenticator or Authy.'
                : 'Lấy mã 6 số từ Google Authenticator, Microsoft Authenticator hoặc Authy.'
            }
            badge={isEn ? 'Recommended' : 'Khuyên dùng'}
            disabled={mfaLoading}
            onClick={handleSetupMfa}
          />
          <MethodCard
            icon={mfaLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Mail className="w-5 h-5" />}
            title={isEn ? 'Email code' : 'Mã qua email'}
            desc={
              isEn
                ? 'We email you a 6-digit code every time you sign in.'
                : 'Mỗi lần đăng nhập, chúng tôi gửi mã 6 số tới email của bạn.'
            }
            disabled={mfaLoading}
            onClick={handleSetupEmailMfa}
          />
        </div>
      )}

      {/* Đang thiết lập: Authenticator */}
      {setupMethod === 'TOTP' && mfaQrCode && (
        <div className="pt-4 border-t border-gray-200 dark:border-[#393a3b] space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-gray-900 dark:text-[#e4e6eb]">
              {isEn ? 'Set up Authenticator app' : 'Thiết lập ứng dụng Authenticator'}
            </h4>
            <button
              type="button"
              onClick={resetSetup}
              className="text-xs font-semibold text-gray-500 hover:text-gray-800 dark:text-[#b0b3b8] dark:hover:text-white transition cursor-pointer flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {isEn ? 'Back' : 'Quay lại'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <div className="bg-gray-50 dark:bg-[#18191a] p-4 rounded-xl border border-gray-200 dark:border-[#393a3b] flex flex-col items-center text-center space-y-2">
              <StepLabel>{isEn ? 'Step 1: Scan the QR code' : 'Bước 1: Quét mã QR'}</StepLabel>
              <div className="p-2 bg-white rounded-xl shadow-xs">
                <QRCodeSvg value={mfaQrCode} size={156} />
              </div>
              <p className="text-[11px] text-gray-400 dark:text-[#8a8d91]">
                {isEn ? 'Scan with Google Authenticator, Authy…' : 'Dùng ứng dụng Google Authenticator, Authy… để quét'}
              </p>
            </div>

            <div className="space-y-4">
              <div className="bg-gray-50 dark:bg-[#18191a] p-3.5 rounded-xl border border-gray-200 dark:border-[#393a3b] space-y-1.5">
                <StepLabel icon={<KeyRound className="w-3.5 h-3.5 text-[#1877f2]" />}>
                  {isEn ? 'Step 2: Or enter the key manually' : 'Bước 2: Hoặc nhập khóa thủ công'}
                </StepLabel>
                <div className="flex items-center justify-between gap-2 bg-white dark:bg-[#242526] px-3 py-2 rounded-lg border border-gray-200 dark:border-[#393a3b]">
                  <code className="text-xs font-mono font-bold text-[#1877f2] select-all break-all">{mfaSecret}</code>
                  <button
                    type="button"
                    onClick={handleCopySecret}
                    className="p-1.5 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] rounded-md text-gray-500 dark:text-[#b0b3b8] transition cursor-pointer shrink-0"
                    title={isEn ? 'Copy key' : 'Sao chép khóa'}
                  >
                    {copiedSecret ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <form onSubmit={handleEnableMfa} className="space-y-3">
                <OtpInputField
                  variant="form"
                  value={otpCode}
                  onChange={setOtpCode}
                  autoFocus={false}
                  label={isEn ? 'Step 3: Enter the 6-digit code from the app' : 'Bước 3: Nhập mã 6 số từ ứng dụng'}
                />
                <AuthSubmitButton
                  type="submit"
                  disabled={otpCode.length < 6}
                  loading={mfaLoading}
                  label={isEn ? 'Turn on two-step verification' : 'Bật xác thực 2 bước'}
                />
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Đang thiết lập: Email */}
      {setupMethod === 'EMAIL' && (
        <div className="pt-4 border-t border-gray-200 dark:border-[#393a3b] space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-gray-900 dark:text-[#e4e6eb]">
              {isEn ? 'Set up email code' : 'Thiết lập mã qua email'}
            </h4>
            <button
              type="button"
              onClick={resetSetup}
              className="text-xs font-semibold text-gray-500 hover:text-gray-800 dark:text-[#b0b3b8] dark:hover:text-white transition cursor-pointer flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {isEn ? 'Back' : 'Quay lại'}
            </button>
          </div>

          <div className="p-3 bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-900/60 rounded-xl flex items-start gap-2.5 text-xs text-blue-800 dark:text-blue-300">
            <Mail className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
            <span>
              {isEn ? 'We sent a 6-digit code to ' : 'Chúng tôi đã gửi mã 6 số tới '}
              <strong>{mfaEmail || (isEn ? 'your email' : 'email của bạn')}</strong>
              {isEn ? '. It is valid for 5 minutes.' : '. Mã có hiệu lực trong 5 phút.'}
            </span>
          </div>

          <form onSubmit={handleEnableMfa} className="space-y-3 max-w-sm">
            <OtpInputField
              variant="form"
              value={otpCode}
              onChange={setOtpCode}
              label={isEn ? 'Verification code' : 'Mã xác nhận'}
            />
            <AuthSubmitButton
              type="submit"
              disabled={otpCode.length < 6}
              loading={mfaLoading}
              label={isEn ? 'Turn on two-step verification' : 'Bật xác thực 2 bước'}
            />
            <button
              type="button"
              onClick={handleResendEmailCode}
              disabled={resendIn > 0 || mfaLoading}
              className="w-full py-2 text-xs font-semibold text-[#1877f2] dark:text-[#4599ff] hover:underline disabled:text-gray-400 disabled:no-underline disabled:cursor-not-allowed cursor-pointer"
            >
              {resendIn > 0
                ? isEn ? `Resend code in ${resendIn}s` : `Gửi lại mã sau ${resendIn}s`
                : isEn ? 'Resend code' : 'Gửi lại mã'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
