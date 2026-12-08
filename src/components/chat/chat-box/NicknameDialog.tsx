import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../../../context/LanguageContext';

interface NicknameDialogProps {
  open: boolean;
  realName: string;
  current: string;
  onSave: (nickname: string) => void;
  onClose: () => void;
}

/** Hộp đặt biệt danh cho người trong cuộc trò chuyện (chỉ lưu trên trình duyệt này). */
export const NicknameDialog: React.FC<NicknameDialogProps> = ({ open, realName, current, onSave, onClose }) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const [value, setValue] = useState(current);

  useEffect(() => {
    if (open) setValue(current);
  }, [open, current]);

  if (!open) return null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(value.trim());
    onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xs bg-white dark:bg-[#242526] rounded-2xl shadow-2xl border border-gray-200 dark:border-[#393a3b] p-4"
      >
        <h3 className="text-sm font-bold text-gray-900 dark:text-[#e4e6eb]">{isEn ? 'Set nickname' : 'Đặt biệt danh'}</h3>
        <p className="mt-1 text-xs text-gray-500 dark:text-[#b0b3b8]">
          {isEn
            ? `Only you see this nickname for ${realName}. Leave empty to use the real name.`
            : `Chỉ bạn thấy biệt danh này của ${realName}. Để trống để dùng lại tên thật.`}
        </p>
        <input
          autoFocus
          value={value}
          maxLength={50}
          onChange={(e) => setValue(e.target.value)}
          placeholder={realName}
          className="mt-3 w-full px-3 py-2 text-sm rounded-xl bg-gray-100 dark:bg-[#3a3b3c] text-gray-900 dark:text-[#e4e6eb] outline-none border border-transparent focus:border-[#1877f2]"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 dark:bg-[#3a3b3c] text-gray-700 dark:text-[#e4e6eb] hover:bg-gray-200 dark:hover:bg-[#4e4f50] cursor-pointer"
          >
            {isEn ? 'Cancel' : 'Hủy'}
          </button>
          <button
            type="submit"
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#1877f2] text-white hover:bg-[#166fe5] cursor-pointer"
          >
            {isEn ? 'Save' : 'Lưu'}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
};
