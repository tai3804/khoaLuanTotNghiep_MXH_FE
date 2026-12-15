import React from 'react';
import { X, Play, Plus, Image as ImageIcon } from 'lucide-react';
import type { PendingPostMedia } from './useCreatePost';

interface CreatePostMediaPreviewProps {
  showImageInput: boolean;
  setShowImageInput: (show: boolean) => void;
  imageUrl: string;
  setImageUrl: (url: string) => void;
  mediaItems: PendingPostMedia[];
  maxMedia: number;
  onRemoveMedia: (id: string) => void;
  onAddMore: () => void;
  onClearFile: () => void;
}

export const CreatePostMediaPreview: React.FC<CreatePostMediaPreviewProps> = ({
  showImageInput,
  setShowImageInput,
  imageUrl,
  setImageUrl,
  mediaItems,
  maxMedia,
  onRemoveMedia,
  onAddMore,
  onClearFile,
}) => {
  const isSingle = mediaItems.length === 1;
  const canAddMore = mediaItems.length < maxMedia;

  return (
    <div className="space-y-2">
      {/* Remote Image URL Input Section */}
      {showImageInput && (
        <div className="relative p-3 bg-gray-50 dark:bg-[#18191a] rounded-xl border border-gray-200 dark:border-[#393a3b] space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-600 dark:text-[#b0b3b8] flex items-center space-x-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-[#1877f2]" aria-hidden="true" />
              <span>Thêm liên kết hình ảnh / media</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setShowImageInput(false);
                setImageUrl('');
              }}
              className="text-gray-400 hover:text-red-500 text-xs font-medium cursor-pointer"
            >
              Đóng
            </button>
          </div>
          <input
            type="text"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="Dán đường dẫn ảnh hoặc video (URL)..."
            aria-label="Đường dẫn ảnh hoặc video"
            className="w-full bg-white dark:bg-[#242526] text-gray-900 dark:text-[#e4e6eb] text-xs p-2.5 rounded-lg border border-gray-200 dark:border-[#393a3b] focus:outline-none focus:ring-1 focus:ring-[#1877f2]"
          />
          {imageUrl.trim() && (
            <div className="relative rounded-lg overflow-hidden max-h-48 bg-black/5 flex items-center justify-center">
              {imageUrl.match(/\.(mp4|webm|ogg|mov|m4v)(\?.*)?$/i) ? (
                <video src={imageUrl} controls className="w-full max-h-48 object-contain bg-black" />
              ) : (
                <img
                  src={imageUrl}
                  alt="Remote Preview"
                  className="w-full max-h-48 object-cover"
                  onError={(e) => {
                    (e.currentTarget as HTMLElement).style.display = 'none';
                  }}
                />
              )}
            </div>
          )}
        </div>
      )}

      {/* Local File Attachments Preview: một tệp xem lớn, nhiều tệp xem dạng lưới (xoá từng ảnh, thêm tiếp) */}
      {isSingle && (
        <div className="relative rounded-xl overflow-hidden bg-black/10 dark:bg-black/30 border border-gray-200 dark:border-[#393a3b]">
          {mediaItems[0].type === 'video' ? (
            <div className="relative w-full bg-black rounded-xl overflow-hidden">
              <video src={mediaItems[0].previewUrl} controls playsInline className="w-full max-h-64 object-contain bg-black" />
              <div className="absolute top-2 left-2 px-2 py-0.5 bg-black/70 text-white text-[10px] font-semibold rounded-md flex items-center space-x-1">
                <Play className="w-3 h-3 fill-white" aria-hidden="true" />
                <span>Video đã chọn</span>
              </div>
            </div>
          ) : (
            <img
              src={mediaItems[0].previewUrl}
              alt="Ảnh đã chọn"
              className="w-full max-h-64 object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLElement).style.display = 'none';
              }}
            />
          )}

          <button
            type="button"
            onClick={() => onRemoveMedia(mediaItems[0].id)}
            className="absolute top-0 right-0 z-10 flex h-11 w-11 items-center justify-center cursor-pointer group"
            title="Xóa tệp đính kèm"
            aria-label="Xóa tệp đính kèm"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white transition group-hover:bg-black/80">
              <X className="w-4 h-4" aria-hidden="true" />
            </span>
          </button>
        </div>
      )}

      {mediaItems.length > 1 && (
        <div className="rounded-xl border border-gray-200 dark:border-[#393a3b] bg-gray-50/60 dark:bg-[#18191a] p-2">
          <div className="flex items-center justify-between px-1 pb-2">
            <span className="text-xs font-semibold text-gray-600 dark:text-[#b0b3b8]">
              {mediaItems.length}/{maxMedia} ảnh/video
            </span>
            <button
              type="button"
              onClick={onClearFile}
              className="min-h-[32px] px-1 text-xs font-medium text-red-500 hover:underline cursor-pointer"
            >
              Xóa tất cả
            </button>
          </div>
          <ul className="grid grid-cols-2 sm:grid-cols-3 gap-2" aria-label="Ảnh và video đã chọn">
            {mediaItems.map((item, index) => (
              <li key={item.id} className="relative aspect-square overflow-hidden rounded-lg bg-black/10 dark:bg-black/40">
                {item.type === 'video' ? (
                  <>
                    <video
                      src={item.previewUrl}
                      muted
                      playsInline
                      preload="metadata"
                      aria-label={`Video ${index + 1}`}
                      className="h-full w-full object-cover bg-black"
                    />
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white">
                        <Play className="w-4 h-4 fill-white" aria-hidden="true" />
                      </span>
                    </span>
                  </>
                ) : (
                  <img
                    src={item.previewUrl}
                    alt={`Ảnh ${index + 1}`}
                    className="h-full w-full object-cover"
                    onError={(e) => {
                      (e.currentTarget as HTMLElement).style.display = 'none';
                    }}
                  />
                )}
                <button
                  type="button"
                  onClick={() => onRemoveMedia(item.id)}
                  className="absolute top-0 right-0 z-10 flex h-11 w-11 items-center justify-center cursor-pointer group"
                  title={`Xóa ${item.type === 'video' ? 'video' : 'ảnh'} ${index + 1}`}
                  aria-label={`Xóa ${item.type === 'video' ? 'video' : 'ảnh'} ${index + 1}`}
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white transition group-hover:bg-black/85">
                    <X className="w-4 h-4" aria-hidden="true" />
                  </span>
                </button>
              </li>
            ))}
            {canAddMore && (
              <li className="aspect-square">
                <button
                  type="button"
                  onClick={onAddMore}
                  className="flex h-full w-full flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-gray-300 dark:border-[#4e4f50] text-gray-500 dark:text-[#b0b3b8] hover:border-[#1877f2] hover:text-[#1877f2] transition-colors cursor-pointer"
                  aria-label="Thêm ảnh hoặc video"
                >
                  <Plus className="w-6 h-6" aria-hidden="true" />
                  <span className="text-xs font-semibold">Thêm ảnh/video</span>
                </button>
              </li>
            )}
          </ul>
        </div>
      )}

      {isSingle && canAddMore && (
        <button
          type="button"
          onClick={onAddMore}
          className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-gray-300 dark:border-[#4e4f50] text-xs font-semibold text-gray-500 dark:text-[#b0b3b8] hover:border-[#1877f2] hover:text-[#1877f2] transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Thêm ảnh/video</span>
        </button>
      )}
    </div>
  );
};
