import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import { chatService } from '../../../services/api';
import { useLanguage } from '../../../context/LanguageContext';
import { formatMessageTime } from './useChatBoxData';
import { fileExt } from './chatAttachment';
import { FileTypeIcon } from './ChatFileAttachment';

interface SearchHit {
  id: string;
  senderId: string;
  content: string;
  time: string;
  isMedia: boolean;
}

interface ChatSearchPanelProps {
  conversationId: string | null;
  currentUserId?: string;
  /** Tên hiển thị của người gửi (theo id) */
  senderName: (senderId: string) => string;
  onJump: (messageId: string) => void;
  onClose: () => void;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const Highlight: React.FC<{ text: string; query: string }> = ({ text, query }) => {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const parts = text.split(new RegExp(`(${escapeRegExp(q)})`, 'ig'));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === q.toLowerCase() ? (
          <mark key={i} className="bg-yellow-200 dark:bg-yellow-500/40 text-inherit rounded-sm px-0.5">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
};

/** Thanh tìm tin nhắn trong cuộc trò chuyện: gõ từ khóa, bấm kết quả để nhảy tới tin nhắn đó. */
export const ChatSearchPanel: React.FC<ChatSearchPanelProps> = ({ conversationId, currentUserId, senderName, onJump, onClose }) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (!conversationId || !q) {
      setHits([]);
      setSearched(false);
      setLoading(false);
      return;
    }
    const current = ++seq.current;
    setLoading(true);
    const timer = setTimeout(async () => {
      const raw = await chatService.searchMessages(conversationId, q, 0, 30);
      if (current !== seq.current) return;
      setHits(
        raw.map((m: any) => ({
          id: String(m.messageId || m.id),
          senderId: String(m.senderId),
          content: m.content || '',
          time: formatMessageTime(m.createdAt),
          isMedia: Boolean(m.mediaUrl) || ['IMAGE', 'VIDEO', 'AUDIO', 'FILE'].includes(String(m.type || '').toUpperCase()),
        }))
      );
      setSearched(true);
      setLoading(false);
    }, 350);
    return () => clearTimeout(timer);
  }, [query, conversationId]);

  return (
    <div className="absolute inset-x-0 top-0 bottom-0 z-30 flex flex-col bg-white dark:bg-[#242526]">
      <div className="flex items-center gap-2 px-2.5 py-2 border-b border-gray-200 dark:border-[#393a3b]">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
            placeholder={isEn ? 'Search in conversation...' : 'Tìm trong cuộc trò chuyện...'}
            className="w-full pl-8 pr-7 py-1.5 bg-gray-100 dark:bg-[#3a3b3c] text-gray-900 dark:text-[#e4e6eb] rounded-full text-xs outline-none border border-transparent focus:border-[#1877f2] transition"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer"
              aria-label={isEn ? 'Clear' : 'Xóa'}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-xs font-semibold text-[#1877f2] dark:text-[#4599ff] hover:underline cursor-pointer shrink-0"
        >
          {isEn ? 'Close' : 'Đóng'}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="flex items-center justify-center py-8 gap-2 text-xs text-gray-400">
            <Loader2 className="w-4 h-4 animate-spin text-[#1877f2]" />
            {isEn ? 'Searching...' : 'Đang tìm...'}
          </div>
        ) : !query.trim() ? (
          <p className="text-center text-xs text-gray-400 dark:text-[#b0b3b8] px-6 py-8">
            {isEn ? 'Type a keyword or file name to find messages.' : 'Nhập từ khóa hoặc tên tệp để tìm tin nhắn.'}
          </p>
        ) : searched && hits.length === 0 ? (
          <p className="text-center text-xs text-gray-400 dark:text-[#b0b3b8] px-6 py-8">
            {isEn ? 'No messages found.' : 'Không tìm thấy tin nhắn nào.'}
          </p>
        ) : (
          <ul>
            {hits.map((hit) => {
              const isMe = hit.senderId === String(currentUserId);
              return (
                <li key={hit.id}>
                  <button
                    type="button"
                    onClick={() => onJump(hit.id)}
                    className="w-full text-left px-3 py-2 flex items-start gap-2.5 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] transition cursor-pointer border-b border-gray-100 dark:border-[#2f3031]"
                  >
                    {hit.isMedia && <FileTypeIcon ext={fileExt(hit.content)} className="w-8 h-8 mt-0.5" />}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-gray-800 dark:text-[#e4e6eb] truncate">
                          {isMe ? (isEn ? 'You' : 'Bạn') : senderName(hit.senderId)}
                        </span>
                        <span className="text-[10px] text-gray-400 shrink-0">{hit.time}</span>
                      </div>
                      <p className="text-xs text-gray-600 dark:text-[#b0b3b8] line-clamp-2 break-words">
                        <Highlight text={hit.content} query={query} />
                      </p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
