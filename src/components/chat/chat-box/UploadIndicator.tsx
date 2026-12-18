import React from 'react';
import { RotateCw, X } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { chatUploads, useChatUpload, useUploadProgress } from '../../../services/chatUploadStore';

interface UploadIndicatorProps {
  uploadId: string;
  /** overlay: phủ lên ảnh/video; bar: thanh tiến độ trong thẻ tệp / tin thoại */
  variant: 'overlay' | 'bar';
}

/** Chỉ báo tiến độ gửi tệp trong chat, dùng chung cho ảnh, video, tệp và tin thoại. */
export const UploadIndicator: React.FC<UploadIndicatorProps> = ({ uploadId, variant }) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const upload = useChatUpload(uploadId);
  const pct = useUploadProgress(uploadId);
  if (!upload) return null;

  const failed = upload.stage === 'failed';
  const processing = upload.stage === 'sending' || pct >= 95;
  const label = failed
    ? isEn ? 'Failed to send' : 'Gửi thất bại'
    : upload.stage === 'sending'
      ? isEn ? 'Sending…' : 'Đang gửi…'
      : processing
        ? isEn ? 'Processing…' : 'Đang xử lý…'
        : `${isEn ? 'Uploading…' : 'Đang tải lên…'} ${pct}%`;

  const actions = failed && (
    <span className="inline-flex items-center gap-2 pointer-events-auto">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          chatUploads.retry(uploadId);
        }}
        className="inline-flex items-center gap-0.5 font-semibold underline cursor-pointer"
      >
        <RotateCw className="w-3 h-3" />
        {isEn ? 'Retry' : 'Gửi lại'}
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          chatUploads.cancel(uploadId);
        }}
        className="inline-flex items-center gap-0.5 font-semibold underline cursor-pointer"
      >
        <X className="w-3 h-3" />
        {isEn ? 'Cancel' : 'Hủy'}
      </button>
    </span>
  );

  if (variant === 'overlay') {
    const r = 15;
    const c = 2 * Math.PI * r;
    const shown = upload.stage === 'sending' ? 100 : pct;
    return (
      <div
        role="status"
        className={`absolute inset-0 rounded-2xl flex flex-col items-center justify-center gap-1 text-white pointer-events-none ${
          failed ? 'bg-red-900/60' : 'bg-black/35'
        }`}
      >
        {!failed && (
          <svg viewBox="0 0 36 36" className={`w-9 h-9 -rotate-90 ${processing ? 'animate-spin motion-reduce:animate-none' : ''}`}>
            <circle cx="18" cy="18" r={r} fill="none" stroke="rgba(255,255,255,.35)" strokeWidth="3" />
            <circle
              cx="18"
              cy="18"
              r={r}
              fill="none"
              stroke="white"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={c * (1 - (processing ? 0.25 : Math.max(0.04, shown / 100)))}
              className="transition-[stroke-dashoffset] duration-200"
            />
          </svg>
        )}
        <span className="text-[10px] font-semibold drop-shadow">{label}</span>
        {actions && <span className="text-[10px]">{actions}</span>}
      </div>
    );
  }

  return (
    <div role="status" className="mt-1">
      <div className="h-1 rounded-full bg-gray-200 dark:bg-[#3e4042] overflow-hidden">
        <div
          className={`h-full transition-[width] duration-200 ${failed ? 'bg-red-500' : 'bg-[var(--chat-accent,#1877f2)]'} ${
            processing && !failed ? 'animate-pulse motion-reduce:animate-none' : ''
          }`}
          style={{ width: `${failed || processing ? 100 : Math.max(4, pct)}%` }}
        />
      </div>
      <p className={`text-[10px] mt-0.5 flex items-center gap-2 ${failed ? 'text-red-500' : 'text-gray-500 dark:text-[#b0b3b8]'}`}>
        <span>{label}</span>
        {actions}
      </p>
    </div>
  );
};
