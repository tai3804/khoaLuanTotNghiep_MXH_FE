import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Forward, Loader2, Search, Send, X } from 'lucide-react';
import { chatService } from '../../../services/api';
import { UserAvatar } from '../../common/UserAvatar';
import { GroupAvatar } from '../../common/GroupAvatar';
import { useToast } from '../../../context/ToastContext';
import { useLanguage } from '../../../context/LanguageContext';
import { Message } from './useChatBoxData';
import { useChat } from '../../../context/ChatContext';
import { attachmentName, classifyAttachment, fileExt } from './chatAttachment';
import { FileTypeIcon } from './ChatFileAttachment';

interface ForwardMessageModalProps {
  message: Message | null;
  onClose: () => void;
}

const KIND_TO_TYPE = { image: 'IMAGE', video: 'VIDEO', audio: 'AUDIO', file: 'FILE' } as const;

/** Chọn cuộc trò chuyện để chuyển tiếp một tin nhắn (chữ, ảnh, video, âm thanh hoặc tập tin). */
export const ForwardMessageModal: React.FC<ForwardMessageModalProps> = ({ message, onClose }) => {
  const toast = useToast();
  const { language } = useLanguage();
  const isEn = language === 'en';
  // Danh sách đã được ChatContext dựng sẵn (tên và ảnh của bạn bè đã tra từ hồ sơ), nên không phải gọi lại API
  const { conversations, loadingConversations: loading } = useChat();
  const [query, setQuery] = useState('');
  const [sending, setSending] = useState<Record<string, boolean>>({});
  const [sent, setSent] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!message) return;
    setQuery('');
    setSending({});
    setSent({});
  }, [message]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conversations.filter((c) => !q || String(c.name || '').toLowerCase().includes(q));
  }, [conversations, query]);

  if (!message) return null;

  const kind = classifyAttachment(message);
  const fileName = attachmentName(message);
  const mediaUrl = message.mediaUrl || message.text;

  const handleForward = async (conv: any) => {
    const convId = String(conv.conversationId || conv.id);
    if (sending[convId] || sent[convId]) return;
    setSending((p) => ({ ...p, [convId]: true }));
    try {
      if (kind) {
        await chatService.sendFileMessage(convId, mediaUrl, fileName, KIND_TO_TYPE[kind]);
      } else {
        await chatService.sendMessage(convId, message.text);
      }
      setSent((p) => ({ ...p, [convId]: true }));
      toast.showSuccess(
        isEn
          ? `Forwarded to ${conv.name || 'conversation'}`
          : `Đã chuyển tiếp đến ${conv.name || 'cuộc trò chuyện'}`
      );
    } catch (err: any) {
      toast.showError(
        (isEn ? 'Could not forward: ' : 'Không thể chuyển tiếp: ') + (err?.response?.data?.message || err?.message || '')
      );
    } finally {
      setSending((p) => ({ ...p, [convId]: false }));
    }
  };

  const preview = kind ? (
    <div className="flex items-center gap-2 min-w-0">
      {kind === 'image' ? (
        <img src={message.previewUrl || mediaUrl} alt="" className="w-9 h-9 rounded-lg object-cover shrink-0" />
      ) : (
        <FileTypeIcon ext={fileExt(fileName) || (kind === 'video' ? 'mp4' : kind === 'audio' ? 'mp3' : '')} className="w-9 h-9" />
      )}
      <span className="truncate text-xs text-gray-700 dark:text-[#e4e6eb]">
        {kind === 'audio' && !fileName.includes('.') ? (isEn ? 'Voice message' : 'Tin nhắn thoại') : fileName || (isEn ? 'Attachment' : 'Tệp đính kèm')}
      </span>
    </div>
  ) : (
    <p className="text-xs text-gray-700 dark:text-[#e4e6eb] line-clamp-3 break-words whitespace-pre-wrap">{message.text}</p>
  );

  return createPortal(
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="w-full max-w-sm bg-white dark:bg-[#242526] rounded-2xl shadow-2xl border border-gray-200 dark:border-[#393a3b] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 dark:border-[#393a3b]">
          <h3 className="flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-[#e4e6eb]">
            <Forward className="w-4 h-4 text-[#1877f2]" />
            {isEn ? 'Forward message' : 'Chuyển tiếp tin nhắn'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] cursor-pointer"
            aria-label={isEn ? 'Close' : 'Đóng'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 pt-3">
          <div className="rounded-xl bg-gray-50 dark:bg-[#18191a] border border-gray-200 dark:border-[#393a3b] px-3 py-2">{preview}</div>

          <div className="relative mt-3">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isEn ? 'Search friends or groups...' : 'Tìm bạn bè hoặc nhóm trò chuyện...'}
              className="w-full pl-9 pr-3 py-2 bg-gray-100 dark:bg-[#3a3b3c] text-gray-900 dark:text-[#e4e6eb] rounded-xl text-xs outline-none border border-transparent focus:border-[#1877f2] transition"
            />
          </div>
        </div>

        <div className="p-3 max-h-72 overflow-y-auto space-y-1">
          {loading ? (
            <div className="flex items-center justify-center py-8 text-xs text-gray-400 gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#1877f2]" />
              {isEn ? 'Loading conversations...' : 'Đang tải danh sách cuộc trò chuyện...'}
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-8 text-xs text-gray-400 dark:text-[#b0b3b8]">
              {query
                ? isEn ? 'No matching conversations.' : 'Không tìm thấy cuộc trò chuyện phù hợp.'
                : isEn ? 'No conversations yet.' : 'Chưa có cuộc trò chuyện nào.'}
            </div>
          ) : (
            filtered.map((conv) => {
              const convId = String(conv.conversationId || conv.id);
              const name = conv.name || (isEn ? 'Conversation' : 'Cuộc trò chuyện');
              const isSending = Boolean(sending[convId]);
              const isSent = Boolean(sent[convId]);
              return (
                <div key={convId} className="flex items-center justify-between p-2 rounded-xl hover:bg-gray-100 dark:hover:bg-[#3a3b3c] transition">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1 mr-2">
                    {conv.isGroup ? (
                      <GroupAvatar name={name} size="sm" shape="circle" />
                    ) : (
                      <UserAvatar src={conv.avatar} alt={name} size="sm" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-gray-900 dark:text-[#e4e6eb] truncate leading-tight">{name}</p>
                      <span className="text-[10px] text-gray-500 dark:text-[#b0b3b8]">
                        {conv.isGroup ? (isEn ? 'Group' : 'Nhóm trò chuyện') : isEn ? 'Friend' : 'Bạn bè'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isSending || isSent}
                    onClick={() => handleForward(conv)}
                    className={`shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer disabled:cursor-default ${
                      isSent
                        ? 'bg-green-50 dark:bg-green-500/10 text-green-600 dark:text-green-400'
                        : 'bg-[#1877f2] hover:bg-[#166fe5] text-white disabled:opacity-60'
                    }`}
                  >
                    {isSending ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : isSent ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    {isSent ? (isEn ? 'Sent' : 'Đã gửi') : isEn ? 'Send' : 'Gửi'}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
