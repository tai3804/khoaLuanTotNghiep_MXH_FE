import React from 'react';
import { ConfirmModal } from '../common/ConfirmModal';
import { OtpModal } from '../common/OtpModal';
import {
  useSecuritySettingsData,
  ActiveDevicesSection,
  MfaSecuritySection,
} from './security-tab';
import { Lock } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

export const SecuritySettingsTab: React.FC = () => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const {
    devices,
    loadingDevices,
    devicesError,
    revokingId,
    revokingAll,
    confirmModal,
    setConfirmModal,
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
    isDisableMfaModalOpen,
    setIsDisableMfaModalOpen,
    disableMfaLoading,
    disableMfaError,
    fetchDevices,
    handleRevokeDevice,
    handleRevokeAllOthers,
    handleSetupMfa,
    handleSetupEmailMfa,
    handleResendEmailCode,
    handleResendDisableCode,
    resetSetup,
    handleEnableMfa,
    handleOpenDisableMfaModal,
    handleConfirmDisableMfa,
  } = useSecuritySettingsData();

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="pb-4 border-b border-gray-200 dark:border-[#393a3b] flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-[#1877f2]">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-black text-gray-900 dark:text-[#e4e6eb]">
                {isEn ? 'Password & security' : 'Mật khẩu & Bảo mật'}
              </h2>
              <p className="text-xs text-gray-500 dark:text-[#b0b3b8]">
                {isEn
                  ? 'Protect your account with two-step verification and review devices signed in to it.'
                  : 'Bảo vệ tài khoản với xác thực 2 bước (2FA) và giám sát các thiết bị đăng nhập từ xa.'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Section 1: Xác thực 2 bước (ứng dụng Authenticator hoặc email) */}
      <MfaSecuritySection
        isMfaEnabled={isMfaEnabled}
        mfaType={mfaType}
        mfaEmail={mfaEmail}
        setupMethod={setupMethod}
        resendIn={resendIn}
        mfaQrCode={mfaQrCode}
        mfaSecret={mfaSecret}
        otpCode={otpCode}
        setOtpCode={setOtpCode}
        mfaLoading={mfaLoading}
        mfaStatusMsg={mfaStatusMsg}
        handleSetupMfa={handleSetupMfa}
        handleSetupEmailMfa={handleSetupEmailMfa}
        handleResendEmailCode={handleResendEmailCode}
        resetSetup={resetSetup}
        handleEnableMfa={handleEnableMfa}
        handleOpenDisableMfaModal={handleOpenDisableMfaModal}
      />

      {/* Section 2: Active Devices Management */}
      <ActiveDevicesSection
        devices={devices}
        loadingDevices={loadingDevices}
        devicesError={devicesError}
        revokingId={revokingId}
        revokingAll={revokingAll}
        fetchDevices={fetchDevices}
        handleRevokeDevice={handleRevokeDevice}
        handleRevokeAllOthers={handleRevokeAllOthers}
      />

      {/* Confirmation Modal for Revoking Device */}
      <ConfirmModal
        isOpen={confirmModal.isOpen}
        title={confirmModal.title}
        message={confirmModal.message}
        onConfirm={confirmModal.onConfirm}
        onClose={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
      />

      {/* OTP Modal for Disabling 2FA */}
      <OtpModal
        isOpen={isDisableMfaModalOpen}
        title={isEn ? 'Turn off two-step verification' : 'Xác nhận tắt xác thực 2 bước'}
        description={
          mfaType === 'EMAIL'
            ? isEn
              ? `Enter the 6-digit code we emailed to ${mfaEmail || 'you'} to turn off two-step verification:`
              : `Nhập mã 6 số vừa được gửi tới ${mfaEmail || 'email của bạn'} để xác nhận tắt xác thực 2 bước:`
            : isEn
            ? 'Enter the 6-digit code from your authenticator app to turn off two-step verification:'
            : 'Nhập mã 6 số từ ứng dụng Authenticator để xác nhận tắt xác thực 2 bước:'
        }
        confirmText={isEn ? 'Turn off' : 'Xác nhận tắt'}
        cancelText={isEn ? 'Cancel' : 'Hủy'}
        onResend={mfaType === 'EMAIL' ? handleResendDisableCode : undefined}
        resendIn={resendIn}
        resendText={isEn ? 'Resend code' : 'Gửi lại mã'}
        resendWaitText={(s) => (isEn ? `Resend code in ${s}s` : `Gửi lại mã sau ${s}s`)}
        loading={disableMfaLoading}
        error={disableMfaError}
        onConfirm={handleConfirmDisableMfa}
        onClose={() => setIsDisableMfaModalOpen(false)}
      />
    </div>
  );
};
