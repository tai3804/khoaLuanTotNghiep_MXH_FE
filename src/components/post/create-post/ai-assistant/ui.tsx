import React from 'react';
import { Loader2, LucideIcon } from 'lucide-react';

/** Các thành phần dùng chung để 5 tab của trợ lý AI có cùng một kiểu giao diện. */

export const AI_INPUT_CLASS =
  'w-full text-[13px] px-3 py-2.5 rounded-lg border border-gray-200 dark:border-[#3e4042] bg-white dark:bg-[#18191a] text-gray-900 dark:text-[#e4e6eb] placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:outline-none focus:border-[#1877f2] focus:ring-1 focus:ring-[#1877f2] resize-none';

export const AI_CARD_CLASS = 'rounded-lg border border-gray-200 dark:border-[#3e4042] bg-white dark:bg-[#18191a]';

export const FieldLabel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="mb-1.5 text-xs font-semibold text-gray-600 dark:text-[#b0b3b8]">{children}</p>
);

export const Hint: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="text-xs leading-relaxed text-gray-500 dark:text-[#b0b3b8]">{children}</p>
);

export interface ChipOption {
  /** Giá trị gửi cho AI */
  value: string;
  vi: string;
  en: string;
}

export const ChipGroup: React.FC<{
  options: ChipOption[];
  value: string;
  onChange: (value: string) => void;
  isEn: boolean;
}> = ({ options, value, onChange, isEn }) => (
  <div className="flex flex-wrap gap-1.5">
    {options.map((option) => (
      <button
        key={option.value}
        type="button"
        aria-pressed={value === option.value}
        onClick={() => onChange(option.value)}
        className={`px-3 py-1 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
          value === option.value
            ? 'border-[#1877f2] bg-[#1877f2]/10 text-[#1877f2] dark:text-[#4599ff]'
            : 'border-gray-200 dark:border-[#3e4042] text-gray-600 dark:text-[#b0b3b8] hover:bg-gray-100 dark:hover:bg-[#3a3b3c]'
        }`}
      >
        {isEn ? option.en : option.vi}
      </button>
    ))}
  </div>
);

export const ActionButton: React.FC<{
  icon: LucideIcon;
  label: string;
  loadingLabel: string;
  loading: boolean;
  disabled?: boolean;
  onClick: () => void;
}> = ({ icon: Icon, label, loadingLabel, loading, disabled, onClick }) => (
  <button
    type="button"
    disabled={loading || disabled}
    onClick={onClick}
    className="w-full h-9 rounded-lg bg-[#1877f2] hover:bg-[#166fe5] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:bg-gray-200 disabled:text-gray-400 dark:disabled:bg-[#3a3b3c] dark:disabled:text-gray-500 disabled:cursor-not-allowed"
  >
    {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Icon className="w-4 h-4" />}
    <span>{loading ? loadingLabel : label}</span>
  </button>
);

export const SmallButton: React.FC<{
  icon: LucideIcon;
  label: string;
  variant?: 'primary' | 'secondary';
  onClick: () => void;
}> = ({ icon: Icon, label, variant = 'secondary', onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`h-7 px-2.5 rounded-md text-xs font-semibold flex items-center gap-1 shrink-0 transition-colors cursor-pointer ${
      variant === 'primary'
        ? 'bg-[#1877f2] hover:bg-[#166fe5] text-white'
        : 'bg-gray-100 dark:bg-[#3a3b3c] text-gray-700 dark:text-[#e4e6eb] hover:bg-gray-200 dark:hover:bg-[#4e4f50]'
    }`}
  >
    <Icon className="w-3.5 h-3.5" />
    <span>{label}</span>
  </button>
);
