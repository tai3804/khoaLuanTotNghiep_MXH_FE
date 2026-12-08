import React, { useState } from 'react';
import { Lock, Eye, EyeOff, LucideIcon } from 'lucide-react';
import { AuthInput, AuthInputProps } from './AuthInput';
import { useLanguage } from '../../../../context/LanguageContext';

export interface AuthPasswordInputProps
  extends Omit<AuthInputProps, 'type' | 'icon' | 'rightElement'> {
  showPassword?: boolean;
  setShowPassword?: (show: boolean | ((prev: boolean) => boolean)) => void;
  icon?: LucideIcon;
  passwordsMatch?: boolean;
  passwordsMismatch?: boolean;
  matchText?: string;
  mismatchText?: string;
  /** Ẩn nút mắt (dùng khi một ô khác đã điều khiển chung trạng thái hiện/ẩn) */
  hideToggle?: boolean;
}

export const AuthPasswordInput: React.FC<AuthPasswordInputProps> = ({
  showPassword: externalShowPassword,
  setShowPassword: externalSetShowPassword,
  icon: Icon = Lock,
  passwordsMatch = false,
  passwordsMismatch = false,
  matchText,
  mismatchText,
  hideToggle = false,
  label,
  labelAction,
  error,
  sizeVariant = 'default',
  ...restProps
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const matchLabel = matchText ?? (isEn ? 'Match' : 'Khớp');
  const mismatchLabel = mismatchText ?? (isEn ? 'Does not match' : 'Chưa khớp');
  const [internalShowPassword, setInternalShowPassword] = useState(false);

  const isControlled = externalShowPassword !== undefined && externalSetShowPassword !== undefined;
  const isShown = isControlled ? externalShowPassword : internalShowPassword;

  const toggleShowPassword = () => {
    if (isControlled) {
      externalSetShowPassword((prev) => !prev);
    } else {
      setInternalShowPassword((prev) => !prev);
    }
  };

  const isCompact = sizeVariant === 'compact';
  const iconSizeClass = isCompact ? 'w-3.5 h-3.5' : 'w-4 h-4';

  const computedLabelAction = labelAction || (
    <>
      {passwordsMatch && (
        <span className="text-[11px] font-semibold text-gray-500 dark:text-[#b0b3b8]">
          {matchLabel}
        </span>
      )}
      {passwordsMismatch && (
        <span className="text-[11px] font-semibold text-red-500">
          {mismatchLabel}
        </span>
      )}
    </>
  );

  const rightElement = hideToggle ? undefined : (
    <div className="absolute inset-y-0 right-0 pr-3.5 flex items-center">
      <button
        type="button"
        tabIndex={-1}
        onClick={toggleShowPassword}
        className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors cursor-pointer flex items-center focus:outline-none"
        title={isShown ? (isEn ? 'Hide password' : 'Ẩn mật khẩu') : (isEn ? 'Show password' : 'Hiển thị mật khẩu')}
      >
        {isShown ? (
          <EyeOff className={iconSizeClass} />
        ) : (
          <Eye className={iconSizeClass} />
        )}
      </button>
    </div>
  );

  return (
    <AuthInput
      type={isShown ? 'text' : 'password'}
      icon={Icon}
      label={label}
      labelAction={computedLabelAction}
      error={error || passwordsMismatch}
      sizeVariant={sizeVariant}
      rightElement={rightElement}
      {...restProps}
    />
  );
};

