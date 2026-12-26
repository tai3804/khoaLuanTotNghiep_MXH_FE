import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal, Undo2, Edit2, Trash2, Check, CheckCheck, Forward, SmilePlus } from 'lucide-react';
import { UserAvatar } from '../../common/UserAvatar';
import { Message } from './useChatBoxData';
import { ChatFileAttachment } from './ChatFileAttachment';
import { UploadIndicator } from './UploadIndicator';
import { ChatInlineEditor } from './ChatInlineEditor';
import { ChatSharedPostCard } from './ChatSharedPostCard';
import { VoiceMessagePlayer } from './VoiceMessagePlayer';
import { MediaLightboxModal } from './chat-details/MediaLightboxModal';
import { mediaService } from '../../../services/mediaService';
import { useLanguage } from '../../../context/LanguageContext';
import { attachmentName, classifyAttachment } from './chatAttachment';
import { ProfileLink } from '../../common/ProfileLink';

interface ChatMessageBubbleProps {
  msg: Message;
  isMe: boolean;
  isGroup?: boolean;
  isUnread?: boolean;
  onEdit: (messageId: string, newContent: string) => Promise<void>;
  onRecall: (messageId: string) => Promise<void>;
  onDeleteForMe: (messageId: string) => Promise<void>;
  onForward?: (msg: Message) => void;
  onToggleReaction?: (messageId: string, emoji: string) => void;
  mentionNames?: string[];
  onMediaLoad?: () => void;
}

const REACTION_EMOJIS = ['👍', '❤️', '😆', '😮', '😢', '😡'];

const POST_URL_REGEX = /(?:https?:\/\/[^\s/]+)?\/posts?\/([a-zA-Z0-9_-]+)/;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Tách một đoạn chữ thường thành các phần, tô đậm "@Tên" khớp với tên thành viên nhóm. */
const renderWithMentions = (text: string, isMe: boolean, mentionNames?: string[]): React.ReactNode => {
  const names = (mentionNames || []).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!text || names.length === 0) return text;
  const re = new RegExp(`(@(?:${names.map(escapeRegExp).join('|')}))`, 'g');
  return text.split(re).map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className={`font-bold ${isMe ? 'text-white underline decoration-white/60' : 'text-[#1877f2] dark:text-[#4599ff]'}`}>{part}</span>
    ) : (
      <span key={i}>{part}</span>
    )
  );
};

const renderOnlyText = (text: string, isMe: boolean, mentionNames?: string[]) => {
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const parts = text ? text.split(urlRegex) : [];

  return (
    <div className="whitespace-pre-wrap">
      {parts.map((part, i) => {
        if (part.match(urlRegex)) {
          return (
            <a
              key={i}
              href={part}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className={`underline font-medium break-all hover:opacity-80 transition ${
                isMe ? 'text-white' : 'text-[#1877f2] dark:text-[#4599ff]'
              }`}
            >
              {part}
            </a>
          );
        }
        return <span key={i}>{renderWithMentions(part, isMe, mentionNames)}</span>;
      })}
    </div>
  );
};

export const ChatMessageBubble: React.FC<ChatMessageBubbleProps> = ({
  msg,
  isMe,
  isGroup,
  isUnread: _isUnread,
  onEdit,
  onRecall,
  onDeleteForMe,
  onForward,
  onToggleReaction,
  mentionNames,
  onMediaLoad,
}) => {
  const { t, language } = useLanguage();
  const isEn = language === 'en';

  const [isEditing, setIsEditing] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top?: number; bottom?: number; left: number }>({ left: 8 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [imageError, setImageError] = useState(false);
  const [showReactPicker, setShowReactPicker] = useState(false);
  const [showLightbox, setShowLightbox] = useState(false);
  const reactionEntries = Object.entries(msg.reactions || {}).filter(([, n]) => n > 0);

  const isRecalled = Boolean(msg.deleted || (msg as any).isDeleted || (msg as any).type === 'MESSAGE_RECALLED');
  const rawText = msg.text || '';
  const isUrl = rawText.startsWith('http://') || rawText.startsWith('https://');
  const rawMediaUrl = msg.mediaUrl || (isUrl ? rawText : '');
  const mediaUrl = mediaService.getMediaUrl(rawMediaUrl);

  // Detect shared post link
  const postMatch = rawText ? rawText.match(POST_URL_REGEX) : null;
  const sharedPostId = postMatch ? postMatch[1] : null;
  const textWithoutPostUrl = postMatch ? rawText.replace(postMatch[0], '').trim() : rawText;
  const isSolelyPostUrl = Boolean(sharedPostId && !textWithoutPostUrl);

  // Phân loại theo loại tin nhắn từ server + phần mở rộng tên tệp (ảnh gửi qua nút đính kèm vẫn là ảnh)
  const kind = isRecalled ? null : classifyAttachment(msg);
  const isAudio = kind === 'audio';
  const isVideo = kind === 'video';
  const isImage = kind === 'image' && !imageError;
  const isFile = kind === 'file' || (kind === 'image' && imageError);
  const fileName = attachmentName(msg);
  // Đang tải lên: hiển thị ngay bản xem trước trên máy, kèm tiến độ "Đang xử lý"
  const displayUrl = msg.previewUrl || mediaUrl;
  const processing = Boolean(msg.uploadId);

  // Menu hiển thị bằng position: fixed trong portal để không bị khung cuộn của danh sách tin nhắn cắt mất
  const MENU_WIDTH = 176;
  const toggleMenu = () => {
    if (showMenu) {
      setShowMenu(false);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const preferred = isMe ? rect.right - MENU_WIDTH : rect.left;
      const left = Math.min(Math.max(8, preferred), window.innerWidth - MENU_WIDTH - 8);
      const openUp = rect.top > 190;
      setMenuPos(
        openUp
          ? { left, bottom: window.innerHeight - rect.top + 4 }
          : { left, top: Math.min(rect.bottom + 4, window.innerHeight - 190) }
      );
    }
    setShowMenu(true);
  };

  const handleSaveEdit = async (newContent: string) => {
    await onEdit(msg.id, newContent);
    setIsEditing(false);
  };

  const renderStatus = () => {
    if (!isMe) return null;
    switch (msg.status) {
      case 'SEEN':
        return (
          <span className="flex items-center text-[9px] text-[#1877f2] font-semibold gap-0.5">
            <CheckCheck className="w-3 h-3" /> {t('chat.seen', isEn ? 'Seen' : 'Đã xem')}
          </span>
        );
      case 'DELIVERED':
        return (
          <span className="flex items-center text-[9px] text-gray-400 gap-0.5">
            <CheckCheck className="w-3 h-3" /> {t('chat.delivered', isEn ? 'Delivered' : 'Đã nhận')}
          </span>
        );
      case 'SENT':
        return (
          <span className="flex items-center text-[9px] text-gray-400 gap-0.5">
            <Check className="w-3 h-3" /> {t('chat.sent', isEn ? 'Sent' : 'Đã gửi')}
          </span>
        );
      case 'SENDING':
        return <span className="text-[9px] text-gray-400">{t('chat.sending', isEn ? 'Sending...' : 'Đang gửi...')}</span>;
      default:
        return null;
    }
  };

  return (
    <div
      data-message-id={msg.id}
      className={`group relative flex flex-col ${isMe ? 'items-end' : 'items-start'} my-0.5 rounded-xl transition-colors duration-500`}
    >
      {/* Group Member Name */}
      {isGroup && !isMe && msg.senderName && (
        <span className="text-[10px] font-semibold text-gray-500 dark:text-[#b0b3b8] mb-0.5 ml-7 truncate max-w-[180px]">
          {msg.senderName}
        </span>
      )}

      <div className={`flex items-end gap-1.5 max-w-[85%] ${isMe ? 'flex-row-reverse' : 'flex-row'}`}>
        {/* Avatar */}
        {isGroup && !isMe && (
          <ProfileLink userId={msg.senderId}>
            <UserAvatar
              src={msg.senderAvatar}
              alt={msg.senderName || 'Thành viên'}
              size="sm"
              className="w-6 h-6 rounded-full shrink-0 mb-0.5"
            />
          </ProfileLink>
        )}

        {/* Bubble Content or Editor */}
        {isEditing ? (
          <ChatInlineEditor
            initialContent={msg.text}
            onSave={handleSaveEdit}
            onCancel={() => setIsEditing(false)}
          />
        ) : isRecalled ? (
          /* Recalled Message State (Facebook Messenger Style) */
          <div className="flex items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs italic text-gray-400 dark:text-gray-500 bg-gray-100/70 dark:bg-[#2b2d2f]/50 border border-dashed border-gray-300 dark:border-gray-700 select-none">
            <Undo2 className="w-3.5 h-3.5 text-gray-400" />
            <span>{t('chat.messageRecalled', isEn ? 'Message has been recalled' : 'Tin nhắn đã được thu hồi')}</span>
          </div>
        ) : isAudio ? (
          /* Voice Audio Message Player */
          <div className="flex flex-col min-w-0">
            <VoiceMessagePlayer audioUrl={displayUrl || msg.text} isMe={isMe} />
            {processing && <UploadIndicator uploadId={msg.uploadId!} variant="bar" />}
          </div>
        ) : isImage ? (
          <div className="relative overflow-hidden rounded-2xl border border-gray-200/70 dark:border-gray-700/70 shadow-xs max-w-full my-0.5 bg-black/5 dark:bg-white/5">
            <img
              src={displayUrl}
              alt={fileName || (isEn ? 'Photo' : 'Ảnh')}
              onError={() => setImageError(true)}
              onLoad={onMediaLoad}
              className={`max-w-full max-h-48 sm:max-h-52 object-contain rounded-2xl block transition ${
                processing ? 'opacity-70' : 'cursor-pointer hover:opacity-95'
              }`}
              onClick={() => !processing && setShowLightbox(true)}
              title={processing ? undefined : isEn ? 'Click to view image' : 'Bấm để xem ảnh'}
            />
            {processing && <UploadIndicator uploadId={msg.uploadId!} variant="overlay" />}
          </div>
        ) : isVideo ? (
          <div className="relative my-0.5">
            <video
              src={displayUrl}
              controls={!processing}
              muted={processing}
              onLoadedData={onMediaLoad}
              className="max-w-full max-h-52 rounded-2xl border border-gray-200 dark:border-[#393a3b] shadow-xs block"
            />
            {processing && <UploadIndicator uploadId={msg.uploadId!} variant="overlay" />}
          </div>
        ) : isFile ? (
          <ChatFileAttachment
            fileUrl={mediaUrl}
            fileName={fileName}
            fileSize={msg.fileSize}
            isMe={isMe}
            uploadId={msg.uploadId}
          />
        ) : isSolelyPostUrl ? (
          /* Pure Shared Post (No outer speech bubble, direct rich card) */
          <ChatSharedPostCard postId={sharedPostId!} isMe={isMe} />
        ) : sharedPostId ? (
          /* Message with text + Shared Post Card attached */
          <div className={`flex flex-col gap-1.5 ${isMe ? 'items-end' : 'items-start'}`}>
            <div
              className={`rounded-2xl px-3.5 py-2 text-xs leading-relaxed shadow-xs break-words break-all ${
                isMe
                  ? 'bg-[var(--chat-accent,#1877f2)] text-white rounded-br-none'
                  : 'bg-white dark:bg-[#3a3b3c] text-gray-900 dark:text-[#e4e6eb] border border-gray-200 dark:border-[#4e4f50] rounded-bl-none'
              }`}
            >
              {renderOnlyText(textWithoutPostUrl, isMe, mentionNames)}
            </div>
            <ChatSharedPostCard postId={sharedPostId} isMe={isMe} />
          </div>
        ) : (
          /* Standard Text Message */
          <div
            className={`rounded-2xl px-3.5 py-2 text-xs leading-relaxed shadow-xs break-words break-all ${
              isMe
                ? 'bg-[var(--chat-accent,#1877f2)] text-white rounded-br-none'
                : 'bg-white dark:bg-[#3a3b3c] text-gray-900 dark:text-[#e4e6eb] border border-gray-200 dark:border-[#4e4f50] rounded-bl-none'
            }`}
          >
            {renderOnlyText(msg.text, isMe, mentionNames)}
          </div>
        )}

        {/* Thả cảm xúc */}
        {onToggleReaction && !isEditing && !isRecalled && !msg.id.startsWith('msg-') && (
          <div className={`relative self-center transition-opacity ${showReactPicker ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
            <button
              type="button"
              onClick={() => setShowReactPicker((v) => !v)}
              className="p-1 rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] transition cursor-pointer"
              title={isEn ? 'React' : 'Thả cảm xúc'}
            >
              <SmilePlus className="w-3.5 h-3.5" />
            </button>
            {showReactPicker && (
              <>
                <div className="fixed inset-0 z-[40]" onClick={() => setShowReactPicker(false)} />
                <div className={`absolute bottom-full mb-1 z-[41] flex gap-0.5 bg-white dark:bg-[#242526] rounded-full shadow-lg border border-gray-100 dark:border-[#3e4042] px-1.5 py-1 ${isMe ? 'right-0' : 'left-0'}`}>
                  {REACTION_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => {
                        setShowReactPicker(false);
                        onToggleReaction(msg.id, emoji);
                      }}
                      className={`text-base leading-none px-1 py-0.5 rounded-full hover:scale-125 transition cursor-pointer ${msg.myReaction === emoji ? 'bg-blue-100 dark:bg-blue-500/20' : ''}`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* Hover Action Menu Trigger (Only if not editing & not recalled) */}
        {!isEditing && !isRecalled && !msg.id.startsWith('msg-') && (
          <div className={`relative transition-opacity self-center ${showMenu ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
            <button
              ref={triggerRef}
              type="button"
              onClick={toggleMenu}
              className="p-1 rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] transition cursor-pointer"
              title={t('chat.messageOptions', isEn ? 'Message options' : 'Tùy chọn tin nhắn')}
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>

            {/* Action Popup Menu */}
            {showMenu &&
              createPortal(
                <>
                  <div className="fixed inset-0 z-[9998]" onClick={() => setShowMenu(false)} onContextMenu={(e) => { e.preventDefault(); setShowMenu(false); }} />
                  <div
                    style={{ position: 'fixed', top: menuPos.top, bottom: menuPos.bottom, left: menuPos.left, width: MENU_WIDTH }}
                    className="z-[9999] bg-white dark:bg-[#242526] rounded-xl shadow-xl border border-gray-100 dark:border-[#3e4042] py-1 text-xs text-gray-700 dark:text-[#e4e6eb]"
                  >
                    {/* Forward */}
                    {onForward && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowMenu(false);
                          onForward(msg);
                        }}
                        className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] transition text-left cursor-pointer"
                      >
                        <Forward className="w-3.5 h-3.5 text-[#1877f2]" />
                        <span>{isEn ? 'Forward' : 'Chuyển tiếp'}</span>
                      </button>
                    )}

                    {/* Edit (only own text messages) */}
                    {isMe && !isFile && !isVideo && !isImage && !isSolelyPostUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowMenu(false);
                          setIsEditing(true);
                        }}
                        className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] transition text-left cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5 text-blue-500" />
                        <span>{t('chat.edit', isEn ? 'Edit' : 'Chỉnh sửa')}</span>
                      </button>
                    )}

                    {/* Recall for everyone (only sender) */}
                    {isMe && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowMenu(false);
                          onRecall(msg.id);
                        }}
                        className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] transition text-left text-amber-600 dark:text-amber-400 cursor-pointer"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        <span>{t('chat.unsendForEveryone', isEn ? 'Unsend for everyone' : 'Thu hồi với mọi người')}</span>
                      </button>
                    )}

                    {/* Delete for me */}
                    <button
                      type="button"
                      onClick={() => {
                        setShowMenu(false);
                        onDeleteForMe(msg.id);
                      }}
                      className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] transition text-left text-red-600 dark:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t('chat.deleteForYou', isEn ? 'Delete for you' : 'Xóa ở phía bạn')}</span>
                    </button>
                  </div>
                </>,
                document.body
              )}
          </div>
        )}
      </div>

      {/* Xem ảnh ngay trong trang (cửa sổ phủ), không mở tab mới */}
      {showLightbox &&
        createPortal(
          <MediaLightboxModal
            media={{ id: msg.id, url: mediaUrl, type: 'IMAGE', time: msg.time, senderName: isMe ? undefined : msg.senderName, fileName }}
            onClose={() => setShowLightbox(false)}
          />,
          document.body
        )}

      {/* Cảm xúc đã thả */}
      {!isRecalled && reactionEntries.length > 0 && (
        <div className={`flex flex-wrap gap-1 -mt-1 mb-0.5 px-1 ${isMe ? 'justify-end' : 'justify-start ml-7'}`}>
          {reactionEntries.map(([emoji, count]) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onToggleReaction?.(msg.id, emoji)}
              className={`flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] border shadow-xs cursor-pointer transition ${
                msg.myReaction === emoji
                  ? 'bg-blue-50 dark:bg-blue-500/20 border-blue-300 dark:border-blue-500/50 text-blue-700 dark:text-blue-300'
                  : 'bg-white dark:bg-[#3a3b3c] border-gray-200 dark:border-[#4e4f50] text-gray-600 dark:text-[#e4e6eb]'
              }`}
            >
              <span className="text-xs leading-none">{emoji}</span>
              <span className="font-semibold">{count}</span>
            </button>
          ))}
        </div>
      )}

      {/* Timestamp, Edited Badge & Delivery Status */}
      <div
        className={`flex items-center gap-1.5 text-[9px] text-gray-400 dark:text-[#b0b3b8] mt-0.5 px-1 ${
          isMe ? 'flex-row-reverse' : 'flex-row'
        }`}
      >
        <span>{msg.time}</span>
        {msg.edited && !isRecalled && (
          <span className="text-[9px] text-gray-400 font-normal italic">
            {t('chat.edited', isEn ? '(Edited)' : '(Đã chỉnh sửa)')}
          </span>
        )}
        {renderStatus()}
      </div>
    </div>
  );
};
