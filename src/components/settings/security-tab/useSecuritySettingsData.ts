import { useState, useEffect, useRef } from 'react';
import { useToast } from '../../../context/ToastContext';
import { useAuth } from '../../../context/AuthContext';
import { authService } from '../../../services/api';
import { useLanguage } from '../../../context/LanguageContext';
import { peekPrefetch, rememberPrefetch } from '../../../services/prefetch';

export type MfaMethod = 'TOTP' | 'EMAIL';

export const useSecuritySettingsData = () => {
  const toast = useToast();
  const { user } = useAuth();
  const { language } = useLanguage();
  const isEn = language === 'en';

  // Security & Devices States
  const warm = peekPrefetch<{ devices: any[]; mfa: { enabled: boolean; type: 'NONE' | MfaMethod; email: string } }>('security');
  const [devices, setDevices] = useState<any[]>(() => warm?.devices ?? []);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokingAll, setRevokingAll] = useState(false);
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  // MFA 2FA States (trạng thái thật lấy từ máy chủ, sessionStorage chỉ để hiển thị ngay khi tải trang)
  const storageKey = `mfa_enabled_${user?.id || user?.email || 'me'}`;
  const [isMfaEnabled, setIsMfaEnabled] = useState<boolean>(() => {
    return warm ? Boolean(warm.mfa?.enabled) : sessionStorage.getItem(storageKey) === 'true';
  });
  const [mfaType, setMfaType] = useState<'NONE' | MfaMethod>(() => (warm?.mfa?.enabled ? warm.mfa.type : 'NONE'));
  const [mfaEmail, setMfaEmail] = useState(() => warm?.mfa?.email ?? '');
  const [setupMethod, setSetupMethod] = useState<MfaMethod | null>(null);
  const [mfaQrCode, setMfaQrCode] = useState<string | null>(null);
  const [mfaSecret, setMfaSecret] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [mfaLoading, setMfaLoading] = useState(false);
  const [mfaStatusMsg, setMfaStatusMsg] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);
  const [isDisableMfaModalOpen, setIsDisableMfaModalOpen] = useState(false);
  const [disableMfaLoading, setDisableMfaLoading] = useState(false);
  const [disableMfaError, setDisableMfaError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const cooldownTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const startCooldown = (seconds = 30) => {
    if (cooldownTimer.current) clearInterval(cooldownTimer.current);
    setResendIn(seconds);
    cooldownTimer.current = setInterval(() => {
      setResendIn((n) => {
        if (n <= 1) {
          if (cooldownTimer.current) clearInterval(cooldownTimer.current);
          return 0;
        }
        return n - 1;
      });
    }, 1000);
  };

  const applyStatus = (enabled: boolean, type: 'NONE' | MfaMethod) => {
    setIsMfaEnabled(enabled);
    setMfaType(enabled ? type : 'NONE');
    try {
      if (enabled) sessionStorage.setItem(storageKey, 'true');
      else sessionStorage.removeItem(storageKey);
    } catch {}
  };

  const errMsg = (err: any, fallback: string) => err?.response?.data?.message || fallback;

  const [devicesError, setDevicesError] = useState<string | null>(null);

  const loadDevices = async (force: boolean) => {
    if (!peekPrefetch('security')) setLoadingDevices(true);
    setDevicesError(null);
    try {
      const devList = await authService.getDevices(force);
      setDevices(devList);
      rememberPrefetch('security', { devices: devList, mfa: peekPrefetch<any>('security')?.mfa });
      return true;
    } catch (err: any) {
      console.error('Failed to load devices:', err);
      // Không hiện thông điệp kỹ thuật của máy chủ cho người dùng
      setDevicesError(isEn ? 'Could not load the device list. Please try again.' : 'Chưa tải được danh sách thiết bị. Vui lòng thử lại sau ít giây.');
      return false;
    } finally {
      setLoadingDevices(false);
    }
  };

  // Nút làm mới và sau khi thu hồi: bỏ qua bộ nhớ đệm
  const fetchDevices = () => loadDevices(true);

  useEffect(() => {
    loadDevices(false);
    authService
      .getMfaStatus()
      .then((st) => {
        applyStatus(Boolean(st?.enabled), (st?.type as 'NONE' | MfaMethod) || 'NONE');
        setMfaEmail(st?.email || '');
        rememberPrefetch('security', { devices: peekPrefetch<any>('security')?.devices ?? [], mfa: st });
      })
      .catch(() => {});
    return () => {
      if (cooldownTimer.current) clearInterval(cooldownTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRevokeDevice = (deviceId: string) => {
    setConfirmModal({
      isOpen: true,
      title: 'Đăng Xuất Thiết Bị Từ Xa',
      message: 'Bạn có chắc chắn muốn đăng xuất từ xa khỏi thiết bị này không? Phiên làm việc trên thiết bị đó sẽ bị hủy ngay lập tức.',
      onConfirm: async () => {
        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        setRevokingId(deviceId);
        try {
          await authService.revokeDevice(deviceId);
          try { localStorage.setItem('lastRevokedAt', Date.now().toString()); setTimeout(() => { try { localStorage.removeItem('lastRevokedAt'); } catch {} }, 300); } catch {}
          setDevices((prev) =>
            prev.map((d) => (d.id === deviceId ? { ...d, status: 'REVOKED' } : d))
          );
          toast.showSuccess('Đã đăng xuất từ xa thiết bị thành công.');
        } catch (err: any) {
          toast.showError('Không thể thu hồi thiết bị: ' + (err.response?.data?.message || err.message));
        } finally {
          setRevokingId(null);
        }
      },
    });
  };

  const handleRevokeAllOthers = () => {
    const currentFingerprint = localStorage.getItem('deviceFingerprint');
    const activeOtherDevices = devices.filter(
      (d) => d.status !== 'REVOKED' && d.deviceFingerprint !== currentFingerprint
    );

    if (activeOtherDevices.length === 0) {
      toast.showInfo('Không có thiết bị từ xa nào khác đang đăng nhập.');
      return;
    }

    setConfirmModal({
      isOpen: true,
      title: 'Đăng Xuất Tất Cả Thiết Bị Khác',
      message: `Bạn có chắc chắn muốn đăng xuất tất cả ${activeOtherDevices.length} thiết bị từ xa khác? Tất cả các thiết bị đó sẽ bị ép đăng xuất ngay lập tức.`,
      onConfirm: async () => {
        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        setRevokingAll(true);
        try {
          await Promise.all(activeOtherDevices.map((d) => authService.revokeDevice(d.id).catch(() => null)));
          try { localStorage.setItem('lastRevokedAt', Date.now().toString()); setTimeout(() => { try { localStorage.removeItem('lastRevokedAt'); } catch {} }, 300); } catch {}
          toast.showSuccess(`Đã đăng xuất từ xa thành công khỏi ${activeOtherDevices.length} thiết bị.`);
          fetchDevices();
        } catch (err: any) {
          toast.showError('Có lỗi xảy ra khi đăng xuất thiết bị từ xa.');
        } finally {
          setRevokingAll(false);
        }
      },
    });
  };

  const resetSetup = () => {
    setSetupMethod(null);
    setMfaQrCode(null);
    setMfaSecret(null);
    setOtpCode('');
    setResendIn(0);
    if (cooldownTimer.current) clearInterval(cooldownTimer.current);
  };

  /** Bắt đầu thiết lập bằng ứng dụng Authenticator (hiện QR + khóa thủ công). */
  const handleSetupMfa = async () => {
    setMfaLoading(true);
    setMfaStatusMsg(null);
    try {
      const data = await authService.setupMfa();
      setSetupMethod('TOTP');
      setOtpCode('');
      setMfaQrCode(data.qrCodeUrl || data.qrCode || null);
      setMfaSecret(data.secretKey || null);
    } catch (err: any) {
      setMfaStatusMsg({
        type: 'error',
        msg: errMsg(err, isEn ? 'Could not set up 2FA right now.' : 'Không thể thiết lập 2FA lúc này.'),
      });
    } finally {
      setMfaLoading(false);
    }
  };

  /** Bắt đầu thiết lập qua email: gửi mã 6 số về email tài khoản. */
  const handleSetupEmailMfa = async () => {
    setMfaLoading(true);
    setMfaStatusMsg(null);
    try {
      const masked = await authService.sendMfaEmailCode('enable');
      if (masked) setMfaEmail(masked);
      setSetupMethod('EMAIL');
      setOtpCode('');
      startCooldown();
    } catch (err: any) {
      setMfaStatusMsg({
        type: 'error',
        msg: errMsg(err, isEn ? 'Could not send the code. Please try again.' : 'Không thể gửi mã lúc này, vui lòng thử lại.'),
      });
    } finally {
      setMfaLoading(false);
    }
  };

  const handleResendEmailCode = async () => {
    if (resendIn > 0 || mfaLoading) return;
    setMfaLoading(true);
    setMfaStatusMsg(null);
    try {
      const masked = await authService.sendMfaEmailCode('enable');
      if (masked) setMfaEmail(masked);
      startCooldown();
    } catch (err: any) {
      setMfaStatusMsg({ type: 'error', msg: errMsg(err, isEn ? 'Could not resend the code.' : 'Không thể gửi lại mã.') });
    } finally {
      setMfaLoading(false);
    }
  };

  const handleEnableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpCode.trim() || !setupMethod) return;
    const method = setupMethod;
    setMfaLoading(true);
    setMfaStatusMsg(null);
    try {
      await authService.enableMfa(otpCode.trim(), method);
      applyStatus(true, method);
      setMfaStatusMsg({
        type: 'success',
        msg:
          method === 'EMAIL'
            ? isEn
              ? 'Two-step verification by email is now on. A code will be emailed each time you sign in.'
              : 'Đã bật xác thực 2 bước qua email. Mỗi lần đăng nhập, mã xác thực sẽ được gửi về email của bạn.'
            : isEn
            ? 'Two-step verification with your authenticator app is now on.'
            : 'Đã bật xác thực 2 bước bằng ứng dụng Authenticator.',
      });
      resetSetup();
    } catch (err: any) {
      setMfaStatusMsg({
        type: 'error',
        msg: errMsg(err, isEn ? 'The code is incorrect or expired. Please try again.' : 'Mã không chính xác hoặc đã hết hạn. Vui lòng thử lại.'),
      });
    } finally {
      setMfaLoading(false);
    }
  };

  const sendDisableEmailCode = async () => {
    try {
      const masked = await authService.sendMfaEmailCode('disable');
      if (masked) setMfaEmail(masked);
      startCooldown();
      return true;
    } catch (err: any) {
      setDisableMfaError(errMsg(err, isEn ? 'Could not send the code.' : 'Không thể gửi mã lúc này.'));
      return false;
    }
  };

  const handleOpenDisableMfaModal = async () => {
    setDisableMfaError(null);
    setIsDisableMfaModalOpen(true);
    // Đang dùng email thì gửi mã xác nhận ngay khi mở hộp thoại
    if (mfaType === 'EMAIL') await sendDisableEmailCode();
  };

  const handleResendDisableCode = async () => {
    if (resendIn > 0) return;
    setDisableMfaError(null);
    await sendDisableEmailCode();
  };

  const handleConfirmDisableMfa = async (code: string) => {
    setDisableMfaLoading(true);
    setDisableMfaError(null);
    try {
      await authService.disableMfa(code.trim());
      applyStatus(false, 'NONE');
      setMfaStatusMsg({
        type: 'success',
        msg: isEn ? 'Two-step verification has been turned off.' : 'Đã tắt xác thực 2 bước (2FA) thành công.',
      });
      setIsDisableMfaModalOpen(false);
    } catch (err: any) {
      setDisableMfaError(errMsg(err, isEn ? 'Could not turn off 2FA. The code is invalid.' : 'Không thể tắt 2FA. Mã không hợp lệ.'));
    } finally {
      setDisableMfaLoading(false);
    }
  };

  return {
    devices,
    loadingDevices,
    devicesError,
    revokingId,
    revokingAll,
    confirmModal,
    setConfirmModal,
    isMfaEnabled,
    setIsMfaEnabled,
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
  };
};
