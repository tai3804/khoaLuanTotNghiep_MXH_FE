import React from 'react';
import { Logo } from '../../components/common/Logo';
import { useLanguage } from '../../context/LanguageContext';

interface AuthCardHeaderProps {
  isMfa: boolean;
  mfaType?: string;
  isForgotPassword: boolean;
  isLogin: boolean;
  forgotStep?: 1 | 2;
  registerStep?: 1 | 2 | 3;
  onGoHome?: () => void;
}

export const AuthCardHeader: React.FC<AuthCardHeaderProps> = ({
  isMfa,
  mfaType,
  isForgotPassword,
  isLogin,
  forgotStep = 1,
  registerStep = 1,
  onGoHome,
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const getHeading = () => {
    if (isMfa) return isEn ? 'Two-factor authentication' : 'Xác thực hai yếu tố';
    if (isForgotPassword) return forgotStep === 1 ? (isEn ? 'Forgot password' : 'Quên mật khẩu') : (isEn ? 'Reset password' : 'Đặt lại mật khẩu');
    if (isLogin) return isEn ? 'Log in' : 'Đăng nhập';
    return isEn ? 'Create new account' : 'Tạo tài khoản mới';
  };

  const getSubheading = () => {
    if (isMfa && mfaType === 'EMAIL') return isEn ? 'Enter the 6-digit code we sent to your email' : 'Vui lòng nhập mã 6 chữ số đã gửi tới email của bạn';
    if (isMfa) return isEn ? 'Enter the 6-digit security code from your authenticator app' : 'Vui lòng nhập mã bảo mật 6 chữ số từ ứng dụng xác thực';
    if (isForgotPassword) {
      return forgotStep === 1
        ? (isEn ? 'Enter your account email to receive a recovery OTP' : 'Nhập email tài khoản để nhận mã OTP khôi phục')
        : (isEn ? 'Enter the OTP code and set a new password' : 'Nhập mã xác thực OTP và thiết lập mật khẩu mới');
    }
    if (isLogin) return isEn ? 'Welcome back! Please enter your account details.' : 'Chào mừng bạn trở lại! Vui lòng nhập thông tin tài khoản.';
    if (registerStep === 1) return isEn ? 'Enter your email to receive an activation OTP' : 'Nhập email để nhận mã OTP kích hoạt tài khoản';
    if (registerStep === 2) return isEn ? 'Enter the 6-digit OTP sent to your inbox' : 'Nhập mã OTP 6 số đã được gửi tới hộp thư của bạn';
    return isEn ? 'Fill in your personal details to finish creating your account' : 'Điền thông tin cá nhân để hoàn tất tạo tài khoản';
  };

  return (
    <div className="text-center mb-5">
      <div className="flex justify-center mb-2.5">
        <Logo size="md" onClick={onGoHome} />
      </div>
      <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-[#e4e6eb] tracking-tight transition-all duration-150">
        {getHeading()}
      </h1>
      <p className="text-xs sm:text-sm text-gray-500 dark:text-[#b0b3b8] mt-1 leading-relaxed min-h-[20px] transition-all duration-150">
        {getSubheading()}
      </p>
    </div>
  );
};
