import React from 'react';
import {
  FileText,
  FileSpreadsheet,
  FileArchive,
  FileCode,
  FileImage,
  FileVideo,
  FileAudio,
  Presentation,
  Workflow,
  Package,
  File,
  Download,
} from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { fileCategory, fileExt, formatBytes, FileCategory } from './chatAttachment';

interface ChatFileAttachmentProps {
  fileUrl: string;
  fileName: string;
  fileSize?: number;
  isMe?: boolean;
  /** 0-100 khi đang tải lên; undefined khi đã gửi xong */
  progress?: number;
}

const ICONS: Record<FileCategory['icon'], React.ElementType> = {
  pdf: FileText,
  doc: FileText,
  sheet: FileSpreadsheet,
  slide: Presentation,
  archive: FileArchive,
  code: FileCode,
  text: FileText,
  image: FileImage,
  video: FileVideo,
  audio: FileAudio,
  design: Workflow,
  app: Package,
  file: File,
};

type BrandIcon = 'word' | 'excel' | 'ppt' | 'pdf' | 'text' | 'code';

const BRAND_EXT: Record<BrandIcon, string[]> = {
  word: ['doc', 'docx', 'docm', 'dot', 'dotx', 'odt', 'rtf'],
  excel: ['xls', 'xlsx', 'xlsm', 'xlsb', 'xlt', 'xltx', 'csv', 'ods'],
  ppt: ['ppt', 'pptx', 'pptm', 'pps', 'ppsx', 'potx', 'odp'],
  pdf: ['pdf'],
  text: ['txt', 'md', 'log'],
  code: [],
};

const brandOf = (ext: string): BrandIcon | null => {
  for (const key of Object.keys(BRAND_EXT) as BrandIcon[]) if (BRAND_EXT[key].includes(ext)) return key;
  return fileCategory(ext).icon === 'code' ? 'code' : null;
};

/** Trang tài liệu có góc gấp; dùng chung cho các biểu tượng bên dưới. */
const Page: React.FC<{ fill: string; fold: string; stroke?: string }> = ({ fill, fold, stroke }) => (
  <>
    <path d="M12 4h17l9 9v29a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" fill={fill} stroke={stroke} strokeWidth={stroke ? 1.2 : 0} />
    <path d="M29 4v7a2 2 0 0 0 2 2h7z" fill={fold} />
  </>
);

/** Ô chữ Office nằm lệch trái bên dưới như logo Microsoft 365. */
const OfficeTile: React.FC<{ page: string; fold: string; tile: string; letter: string }> = ({ page, fold, tile, letter }) => (
  <>
    <Page fill={page} fold={fold} />
    <rect x="3" y="15" width="24" height="24" rx="3.5" fill={tile} />
    <text x="15" y="33" textAnchor="middle" fontSize="17" fontWeight="800" fill="#fff" fontFamily="Segoe UI, Arial, sans-serif">
      {letter}
    </text>
  </>
);

const BrandSvg: React.FC<{ brand: BrandIcon; ext: string; className: string }> = ({ brand, ext, className }) => {
  let inner: React.ReactNode;
  switch (brand) {
    case 'word':
      inner = (
        <>
          <OfficeTile page="#41a5ee" fold="#a8d5fa" tile="#185abd" letter="W" />
          <path d="M30 22h6M30 27h6M30 32h6M30 37h6" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" opacity=".85" />
        </>
      );
      break;
    case 'excel':
      inner = (
        <>
          <OfficeTile page="#33c481" fold="#9be3c0" tile="#107c41" letter="X" />
          <path d="M30 22h6M30 27h6M30 32h6M30 37h6" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" opacity=".85" />
        </>
      );
      break;
    case 'ppt':
      inner = (
        <>
          <OfficeTile page="#ff8f6b" fold="#ffd0c0" tile="#c43e1c" letter="P" />
          <circle cx="33" cy="30" r="5" fill="none" stroke="#fff" strokeWidth="1.8" opacity=".85" />
        </>
      );
      break;
    case 'pdf':
      inner = (
        <>
          <Page fill="#ffffff" fold="#f2b8b5" stroke="#d9d9d9" />
          <rect x="4" y="22" width="30" height="14" rx="2.5" fill="#e5252a" />
          <text x="19" y="32.5" textAnchor="middle" fontSize="10" fontWeight="800" fill="#fff" fontFamily="Arial, sans-serif">
            PDF
          </text>
        </>
      );
      break;
    case 'text':
      inner = (
        <>
          <Page fill="#ffffff" fold="#d0d5db" stroke="#cfd4da" />
          <path d="M16 20h16M16 25h16M16 30h16M16 35h10" stroke="#8b95a1" strokeWidth="2" strokeLinecap="round" />
        </>
      );
      break;
    default:
      inner = (
        <>
          <Page fill="#6d4cd9" fold="#b9a8f0" />
          <path d="M21 22l-5 6 5 6M27 22l5 6-5 6" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <text x="24" y="42" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#fff" fontFamily="Arial, sans-serif">
            {ext.toUpperCase().slice(0, 4)}
          </text>
        </>
      );
  }
  return (
    <svg viewBox="0 0 48 48" className={`${className} shrink-0`} role="img" aria-label={brand}>
      {inner}
    </svg>
  );
};

/** Biểu tượng theo loại tệp (dùng chung cho khung chat, tab File, tìm kiếm, chuyển tiếp). Word/Excel/PowerPoint/PDF/văn bản/mã nguồn có hình riêng; loại lạ dùng ô mặc định. */
export const FileTypeIcon: React.FC<{ ext: string; className?: string }> = ({ ext, className = 'w-10 h-10' }) => {
  const lower = ext.toLowerCase();
  const brand = brandOf(lower);
  if (brand) {
    return (
      <span title={fileCategory(lower).label} className="inline-flex shrink-0">
        <BrandSvg brand={brand} ext={lower} className={className} />
      </span>
    );
  }
  const category = fileCategory(lower);
  const Icon = ICONS[category.icon];
  if (category.solid) {
    return (
      <div
        className={`${className} rounded-xl flex items-center justify-center shrink-0 ${category.solid} text-white font-extrabold text-[10px] leading-none select-none`}
        title={category.label}
      >
        {lower.toUpperCase().slice(0, 4) || <Icon className="w-5 h-5" />}
      </div>
    );
  }
  return (
    <div className={`${className} rounded-xl flex items-center justify-center shrink-0 ${category.tone}`} title={category.label}>
      <Icon className="w-5 h-5" />
    </div>
  );
};

/** Thẻ tập tin kiểu Messenger: biểu tượng theo loại, tên, loại + dung lượng, nút tải về. */
export const ChatFileAttachment: React.FC<ChatFileAttachmentProps> = ({ fileUrl, fileName, fileSize, isMe = false, progress }) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const ext = fileExt(fileName) || fileExt(fileUrl);
  const category = fileCategory(ext);
  const displayName = fileName || (isEn ? 'Attached file' : 'Tập tin đính kèm');
  const processing = progress !== undefined;

  const open = (e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    if (!processing && fileUrl) window.open(fileUrl, '_blank', 'noopener,noreferrer');
  };

  const typeLabel = isEn || category.label.toUpperCase() === ext.toUpperCase() ? null : category.label;
  const meta = [ext ? ext.toUpperCase() : null, typeLabel, formatBytes(fileSize) || null].filter(Boolean).join(' · ');

  return (
    <div
      onClick={open}
      onKeyDown={(e) => e.key === 'Enter' && open(e)}
      role="button"
      tabIndex={0}
      title={processing ? displayName : isEn ? `Download ${displayName}` : `Tải về ${displayName}`}
      className={`group flex items-center gap-2.5 p-2.5 w-[230px] max-w-full rounded-2xl border transition select-none shadow-xs ${
        processing ? 'cursor-default' : 'cursor-pointer'
      } ${
        isMe
          ? 'bg-white dark:bg-[#2b2d2f] border-gray-200 dark:border-[#3e4042] hover:border-[var(--chat-accent,#1877f2)]'
          : 'bg-white dark:bg-[#2b2d2f] border-gray-200 dark:border-[#3e4042] hover:border-gray-300 dark:hover:border-gray-600'
      }`}
    >
      <FileTypeIcon ext={ext} />

      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold text-gray-900 dark:text-[#e4e6eb] truncate leading-tight" title={displayName}>
          {displayName}
        </p>
        {processing ? (
          <div className="mt-1">
            <div className="h-1 rounded-full bg-gray-200 dark:bg-[#3e4042] overflow-hidden">
              <div
                className="h-full bg-[var(--chat-accent,#1877f2)] transition-[width] duration-200"
                style={{ width: `${Math.max(4, progress!)}%` }}
              />
            </div>
            <p className="text-[10px] text-gray-500 dark:text-[#b0b3b8] mt-0.5">
              {isEn ? 'Processing…' : 'Đang xử lý…'} {progress! < 100 ? `${progress}%` : ''}
            </p>
          </div>
        ) : (
          <p className="text-[10px] text-gray-500 dark:text-[#b0b3b8] mt-0.5 truncate">{meta || (isEn ? 'File' : 'Tập tin')}</p>
        )}
      </div>

      {!processing && (
        <span
          className="w-8 h-8 rounded-full flex items-center justify-center text-gray-400 group-hover:text-[var(--chat-accent,#1877f2)] group-hover:bg-gray-100 dark:group-hover:bg-[#3e4042] transition shrink-0"
          aria-hidden
        >
          <Download className="w-4 h-4" />
        </span>
      )}
    </div>
  );
};
