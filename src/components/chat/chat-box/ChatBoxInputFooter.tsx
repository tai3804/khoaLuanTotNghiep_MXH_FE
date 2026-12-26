import React, { RefObject, useRef, useState } from 'react';
import { Image as ImageIcon, Paperclip, Loader2, Smile, Send, Mic, ThumbsUp, Plus, ChevronRight, X } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { ChatVoiceRecorder } from './ChatVoiceRecorder';
import { UserAvatar } from '../../common/UserAvatar';

interface ChatBoxInputFooterProps {
  inputText: string;
  setInputText: (text: string) => void;
  uploading: boolean;
  chatFileInputRef: RefObject<HTMLInputElement | null>;
  chatDocInputRef?: RefObject<HTMLInputElement | null>;
  onChatFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onChatDocSelect?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  /** Dán ảnh từ clipboard (Ctrl+V) vào ô soạn tin. */
  onPasteFiles?: (files: File[]) => void;
  /** Ảnh đã dán, đang chờ gửi */
  pendingImages?: { id: string; previewUrl: string }[];
  onRemovePendingImage?: (id: string) => void;
  /** Chat nhóm: danh sách thành viên để gõ @ nhắc tên */
  mentionCandidates?: { id: string; name: string; avatar: string }[];
  onSend: (e: React.FormEvent) => void;
  onSendVoice?: (audioBlob: Blob) => void;
  onQuickReaction?: () => void;
  quickEmoji?: string;
}

export const ChatBoxInputFooter: React.FC<ChatBoxInputFooterProps> = ({
  inputText,
  setInputText,
  uploading,
  chatFileInputRef,
  chatDocInputRef,
  onChatFileSelect,
  onChatDocSelect,
  onPasteFiles,
  pendingImages = [],
  onRemovePendingImage,
  mentionCandidates,
  onSend,
  onSendVoice,
  onQuickReaction,
  quickEmoji = '👍',
}) => {
  const { t, language } = useLanguage();
  const isEn = language === 'en';
  const [isRecording, setIsRecording] = useState(false);
  const [showMoreTools, setShowMoreTools] = useState(false);

  const hasText = inputText.trim().length > 0;
  const canSend = hasText || pendingImages.length > 0;

  // Gõ "@" (đầu câu hoặc sau khoảng trắng) rồi chữ cái: gợi ý thành viên nhóm
  const inputRef = useRef<HTMLInputElement>(null);
  const [caret, setCaret] = useState(0);
  const mentionMatch = mentionCandidates?.length ? /(^|\s)@([^\s@]*)$/.exec(inputText.slice(0, caret)) : null;
  const mentionQuery = mentionMatch ? mentionMatch[2].toLowerCase() : null;
  const mentionOptions =
    mentionQuery === null
      ? []
      : (mentionCandidates || []).filter((m) => m.name.toLowerCase().includes(mentionQuery)).slice(0, 5);

  const pickMention = (name: string) => {
    if (!mentionMatch) return;
    const start = caret - mentionMatch[2].length - 1; // vị trí dấu @
    const next = `${inputText.slice(0, start)}@${name} ${inputText.slice(caret)}`;
    const pos = start + name.length + 2;
    setInputText(next);
    setCaret(pos);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(pos, pos);
    });
  };

  if (isRecording && onSendVoice) {
    return (
      <ChatVoiceRecorder
        uploading={uploading}
        onSendVoice={onSendVoice}
        onCancel={() => setIsRecording(false)}
      />
    );
  }

  return (
    <div className="w-full min-w-0 bg-white dark:bg-[#242526] border-t border-gray-200 dark:border-[#393a3b]">
    {pendingImages.length > 0 && (
      <div className="flex gap-2 px-2 pt-2 overflow-x-auto">
        {pendingImages.map((img) => (
          <div key={img.id} className="relative shrink-0">
            <img src={img.previewUrl} alt="" className="h-16 w-16 object-cover rounded-lg border border-gray-200 dark:border-[#4e4f50]" />
            <button
              type="button"
              onClick={() => onRemovePendingImage?.(img.id)}
              className="absolute -top-1.5 -right-1.5 bg-gray-700 text-white rounded-full p-0.5 shadow cursor-pointer"
              title={isEn ? 'Remove' : 'Bỏ ảnh'}
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        ))}
      </div>
    )}
    <form
      onSubmit={onSend}
      className="p-2 flex items-center space-x-1 w-full min-w-0 box-border overflow-hidden"
    >
      {/* Hidden input for images & videos */}
      <input
        type="file"
        ref={chatFileInputRef}
        onChange={onChatFileSelect}
        accept="image/*,video/*"
        multiple
        className="hidden"
      />

      {/* Hidden input for general documents (PDF, Word, Excel, ZIP, etc.) */}
      <input
        type="file"
        ref={chatDocInputRef}
        onChange={onChatDocSelect || onChatFileSelect}
        multiple
        className="hidden"
      />

      {/* Left tools group: when typing text, optionally collapse extra tools into a "+" button like Messenger */}
      {hasText && !showMoreTools ? (
        <button
          type="button"
          onClick={() => setShowMoreTools(true)}
          className="shrink-0 p-1.5 text-[var(--chat-accent,#1877f2)] hover:bg-gray-100 dark:hover:bg-[#3a3b3c] rounded-full transition cursor-pointer"
          title={isEn ? 'More actions' : 'Thêm tác vụ'}
        >
          <Plus className="w-4 h-4" />
        </button>
      ) : (
        <>
          {hasText && showMoreTools && (
            <button
              type="button"
              onClick={() => setShowMoreTools(false)}
              className="shrink-0 p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-full transition cursor-pointer"
              title={isEn ? 'Collapse' : 'Thu gọn'}
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Attach Image/Video button */}
          <button
            type="button"
            onClick={() => chatFileInputRef.current?.click()}
            disabled={uploading}
            className="shrink-0 p-1.5 text-gray-400 hover:text-[#1877f2] dark:hover:text-[#4599ff] hover:bg-gray-100 dark:hover:bg-[#3a3b3c] rounded-full transition cursor-pointer disabled:opacity-50"
            title={t('chat.sendPhotoVideo', isEn ? 'Send photo/video' : 'Gửi hình ảnh/video')}
          >
            {uploading ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#1877f2]" />
            ) : (
              <ImageIcon className="w-4 h-4" />
            )}
          </button>

          {/* Attach Document button */}
          <button
            type="button"
            onClick={() => (chatDocInputRef?.current ? chatDocInputRef.current.click() : chatFileInputRef.current?.click())}
            disabled={uploading}
            className="shrink-0 p-1.5 text-gray-400 hover:text-[#1877f2] dark:hover:text-[#4599ff] hover:bg-gray-100 dark:hover:bg-[#3a3b3c] rounded-full transition cursor-pointer disabled:opacity-50"
            title={t('chat.sendDocument', isEn ? 'Attach files' : 'Đính kèm tệp')}
          >
            <Paperclip className="w-4 h-4" />
          </button>

          {/* Record Voice button */}
          {onSendVoice && (
            <button
              type="button"
              onClick={() => setIsRecording(true)}
              disabled={uploading}
              className="shrink-0 p-1.5 text-gray-400 hover:text-red-500 dark:hover:text-red-400 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] rounded-full transition cursor-pointer disabled:opacity-50"
              title={isEn ? 'Record voice message' : 'Ghi âm tin nhắn thoại'}
            >
              <Mic className="w-4 h-4" />
            </button>
          )}
        </>
      )}

      {/* Main text input field - with min-w-0 to prevent flexbox overflow */}
      <div className="relative min-w-0 flex-1 flex items-center">
        {mentionOptions.length > 0 && (
          <div className="absolute bottom-full left-0 mb-1 w-56 max-w-full bg-white dark:bg-[#242526] rounded-xl shadow-lg border border-gray-100 dark:border-[#3e4042] py-1 z-30">
            {mentionOptions.map((m) => (
              <button
                key={m.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault(); // giữ con trỏ trong ô nhập
                  pickMention(m.name);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] text-left cursor-pointer"
              >
                <UserAvatar src={m.avatar} alt={m.name} size="sm" className="w-6 h-6 rounded-full shrink-0" />
                <span className="text-xs text-gray-800 dark:text-[#e4e6eb] truncate">{m.name}</span>
              </button>
            ))}
          </div>
        )}
        <input
          ref={inputRef}
          type="text"
          value={inputText}
          onChange={(e) => {
            setInputText(e.target.value);
            setCaret(e.target.selectionStart ?? e.target.value.length);
          }}
          onKeyUp={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
          onClick={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
          onPaste={(e) => {
            if (!onPasteFiles) return;
            const images = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'));
            if (images.length === 0) return; // dán chữ thì để trình duyệt xử lý như thường
            e.preventDefault();
            onPasteFiles(images);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
          }}
          placeholder={t('chat.typeMessage', isEn ? 'Type a message...' : 'Nhập tin nhắn...')}
          className="w-full min-w-0 bg-gray-100 dark:bg-[#3a3b3c] text-gray-900 dark:text-[#e4e6eb] text-xs px-3 py-1.5 pr-7 rounded-full border border-transparent focus:outline-none focus:border-[#1877f2] placeholder-gray-400 dark:placeholder-[#b0b3b8] transition"
        />

        <button
          type="button"
          className="absolute right-1.5 p-1 text-gray-400 hover:text-[#f7b125] transition cursor-pointer"
          title={t('chat.emoji', isEn ? 'Emoji' : 'Biểu tượng cảm xúc')}
        >
          <Smile className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Send button when text is present, or Quick Reaction (Like 👍) when empty like FB Messenger */}
      {canSend ? (
        <button
          type="submit"
          className="shrink-0 w-7 h-7 bg-[var(--chat-accent,#1877f2)] hover:brightness-95 active:brightness-90 text-white rounded-full flex items-center justify-center transition shadow-xs cursor-pointer"
          title={t('chat.send', isEn ? 'Send message' : 'Gửi tin nhắn')}
        >
          <Send className="w-3.5 h-3.5 ml-0.5" />
        </button>
      ) : onQuickReaction ? (
        <button
          type="button"
          onClick={onQuickReaction}
          className="shrink-0 w-7 h-7 text-[var(--chat-accent,#1877f2)] hover:brightness-90 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] rounded-full flex items-center justify-center transition cursor-pointer text-sm"
          title={isEn ? `Send ${quickEmoji}` : `Gửi biểu tượng ${quickEmoji}`}
        >
          {quickEmoji === '👍' ? (
            <ThumbsUp className="w-4 h-4 fill-current" />
          ) : (
            <span className="text-base leading-none">{quickEmoji}</span>
          )}
        </button>
      ) : (
        <button
          type="submit"
          disabled
          className="shrink-0 w-7 h-7 bg-[var(--chat-accent,#1877f2)] text-white rounded-full flex items-center justify-center opacity-40 cursor-not-allowed"
          title={t('chat.send', isEn ? 'Send message' : 'Gửi tin nhắn')}
        >
          <Send className="w-3.5 h-3.5 ml-0.5" />
        </button>
      )}
    </form>
    </div>
  );
};
