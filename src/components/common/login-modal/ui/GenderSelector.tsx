import React from 'react';
import { ChevronDown, Users } from 'lucide-react';
import { useLanguage } from '../../../../context/LanguageContext';

export interface GenderSelectorProps {
  gender: string;
  setGender: (gender: string) => void;
  tabIndex?: number;
  label?: string;
  required?: boolean;
}

const GENDER_OPTIONS = [
  { id: 'MALE', vi: 'Nam', en: 'Male' },
  { id: 'FEMALE', vi: 'Nữ', en: 'Female' },
  { id: 'OTHER', vi: 'Khác', en: 'Other' },
];

export const GenderSelector: React.FC<GenderSelectorProps> = ({
  gender,
  setGender,
  tabIndex,
  label,
  required = true,
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const text = label ?? (isEn ? 'Gender' : 'Giới tính');
  return (
    <div className="w-full">
      {text && (
        <label className="block text-xs font-semibold text-gray-700 dark:text-[#e4e6eb] mb-1.5">
          {text} {required && <span className="text-red-500">*</span>}
        </label>
      )}
      <div className="relative group">
        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400 dark:text-[#b0b3b8] group-focus-within:text-[#1877f2] transition-colors">
          <Users className="w-3.5 h-3.5" />
        </div>
        <select
          tabIndex={tabIndex}
          required={required}
          value={gender}
          onChange={(e) => setGender(e.target.value)}
          className="w-full appearance-none pl-9 pr-9 py-2.5 sm:py-3 text-xs sm:text-sm bg-white dark:bg-[#18191a] text-gray-900 dark:text-[#e4e6eb] rounded-xl border border-gray-300 dark:border-[#3e4042] focus:outline-none focus:border-[#1877f2] focus:ring-4 focus:ring-[#1877f2]/15 transition-all shadow-2xs cursor-pointer"
        >
          {GENDER_OPTIONS.map((item) => (
            <option key={item.id} value={item.id}>
              {isEn ? item.en : item.vi}
            </option>
          ))}
        </select>
        <div className="absolute inset-y-0 right-0 pr-3.5 flex items-center pointer-events-none text-gray-400 dark:text-[#b0b3b8]">
          <ChevronDown className="w-3.5 h-3.5" />
        </div>
      </div>
    </div>
  );
};
