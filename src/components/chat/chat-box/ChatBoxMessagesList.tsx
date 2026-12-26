import React, { RefObject, useState, useEffect } from 'react';
import { ChevronDown } from 'lucide-react';
import { ChatUser } from './types';
import { Message } from './useChatBoxData';
import { UserAvatar } from '../../common/UserAvatar';
import { ChatMessageBubble } from './ChatMessageBubble';
import { useLanguage } from '../../../context/LanguageContext';
import { ProfileLink } from '../../common/ProfileLink';

interface ChatBoxMessagesListProps {
  friend: ChatUser;
  messages: Message[];
  loading: boolean;
  user: any;
  messagesEndRef: RefObject<HTMLDivElement | null>;
  messagesContainerRef: RefObject<HTMLDivElement | null>;
  firstUnreadId?: string | null;
  unreadCount?: number;
  loadingOlder: boolean;
  hasMoreMessages: boolean;
  onLoadOlder: () => void;
  onEditMessage: (messageId: string, newContent: string) => Promise<void>;
  onRecallMessage: (messageId: string) => Promise<void>;
  onDeleteForMe: (messageId: string) => Promise<void>;
  onForward?: (msg: Message) => void;
  onToggleReaction?: (messageId: string, emoji: string) => void;
  /** Tên thành viên nhóm, để tô đậm các @tên trong tin nhắn */
  mentionNames?: string[];
  scrollToBottom?: (behavior?: 'auto' | 'smooth') => void;
  isPeerTyping?: boolean;
  /** Lớp phủ trên danh sách (vd: khung tìm tin nhắn) */
  overlay?: React.ReactNode;
}

export const ChatBoxMessagesList: React.FC<ChatBoxMessagesListProps> = ({
  friend,
  messages,
  loading,
  user,
  messagesEndRef,
  isPeerTyping = false,
  messagesContainerRef,
  firstUnreadId,
  unreadCount,
  loadingOlder,
  hasMoreMessages,
  onLoadOlder,
  onEditMessage,
  onRecallMessage,
  onDeleteForMe,
  onForward,
  onToggleReaction,
  mentionNames,
  scrollToBottom,
  overlay,
}) => {
  const { t } = useLanguage();
  const [showScrollDown, setShowScrollDown] = useState(false);

  // Auto scroll to bottom whenever loading finishes or new messages are rendered
  useEffect(() => {
    if (loading) return;
    const container = messagesContainerRef.current;
    if (!container) return;

    const t1 = setTimeout(() => {
      container.scrollTop = container.scrollHeight;
    }, 15);
    const t2 = setTimeout(() => {
      container.scrollTop = container.scrollHeight;
    }, 80);
    const t3 = setTimeout(() => {
      container.scrollTop = container.scrollHeight;
    }, 250);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [loading, messages.length, messagesContainerRef]);

  const handleScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const container = event.currentTarget;
    if (container.scrollTop <= 24 && hasMoreMessages && !loadingOlder) {
      onLoadOlder();
    }
    const distFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    setShowScrollDown(distFromBottom > 70);
  };

  const handleMediaLoad = () => {
    const container = messagesContainerRef.current;
    if (!container) return;
    const distFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    if (distFromBottom < 120) {
      container.scrollTop = container.scrollHeight;
    }
  };

  const handleScrollToBottomClick = () => {
    if (scrollToBottom) {
      scrollToBottom('smooth');
    } else if (messagesContainerRef.current) {
      messagesContainerRef.current.scrollTo({
        top: messagesContainerRef.current.scrollHeight,
        behavior: 'smooth',
      });
    }
  };

  let unreadEncountered = false;

  return (
    <div className="relative flex-1 flex flex-col min-h-0">
      <div
        ref={messagesContainerRef}
        onScroll={handleScroll}
        className="min-h-0 flex-1 md:h-[350px] md:flex-none p-2.5 overflow-y-auto overflow-x-hidden space-y-2 bg-gray-50/50 dark:bg-[#18191a]"
      >
        {loadingOlder && (
          <div className="py-1 text-center text-[10px] text-gray-400">{t('chat.loadingOlder', 'Đang tải tin nhắn cũ...')}</div>
        )}
        {!hasMoreMessages && messages.length > 0 && (
          <div className="py-1 text-center text-[10px] text-gray-400">{t('chat.allLoaded', 'Đã xem toàn bộ tin nhắn')}</div>
        )}
        {loading && messages.length === 0 ? (
          <div className="p-3 space-y-3.5 animate-pulse">
            <div className="flex items-end gap-2">
              <div className="w-7 h-7 rounded-full bg-gray-200 dark:bg-[#3a3b3c] shrink-0" />
              <div className="w-36 h-8 rounded-2xl rounded-bl-none bg-gray-200 dark:bg-[#3a3b3c]" />
            </div>
            <div className="flex justify-end">
              <div className="w-48 h-8 rounded-2xl rounded-br-none bg-blue-100 dark:bg-[#1877f2]/30" />
            </div>
            <div className="flex items-end gap-2">
              <div className="w-7 h-7 rounded-full bg-gray-200 dark:bg-[#3a3b3c] shrink-0" />
              <div className="w-28 h-8 rounded-2xl rounded-bl-none bg-gray-200 dark:bg-[#3a3b3c]" />
            </div>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center p-4">
            <ProfileLink userId={friend.isGroup ? undefined : friend.userId || friend.id}>
              <UserAvatar src={friend.avatar} alt={friend.name} size="md" />
            </ProfileLink>
            <p className="text-xs font-semibold mt-2.5 text-gray-800 dark:text-[#e4e6eb]">{friend.name}</p>
            <p className="text-[11px] text-gray-400 dark:text-[#b0b3b8] mt-1">
              {t('chat.emptyConversation', 'Chưa có tin nhắn nào trong cuộc trò chuyện này.')}
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMe = msg.senderId === user?.id || msg.senderId === 'me';
            const isFirstUnread = Boolean(firstUnreadId && msg.id === firstUnreadId);
            if (isFirstUnread) {
              unreadEncountered = true;
            }

            return (
              <React.Fragment key={msg.id}>
                {isFirstUnread && (
                  <div
                    id="unread-messages-separator"
                    className="my-3 flex items-center justify-center gap-2 select-none py-1 animate-in fade-in duration-200"
                  >
                    <div className="flex-1 h-px bg-red-300 dark:bg-red-800/60" />
                    <div className="px-3 py-0.5 bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/60 rounded-full text-[10px] sm:text-[11px] font-semibold shadow-xs flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-red-500 inline-block shrink-0" />
                      <span>{t('chat.unreadMessages', 'Tin nhắn chưa đọc')}{unreadCount && unreadCount > 0 ? ` (${unreadCount})` : ''}</span>
                    </div>
                    <div className="flex-1 h-px bg-red-300 dark:bg-red-800/60" />
                  </div>
                )}
                <ChatMessageBubble
                  msg={msg}
                  isMe={isMe}
                  isGroup={friend.isGroup}
                  isUnread={unreadEncountered}
                  onEdit={onEditMessage}
                  onRecall={onRecallMessage}
                  onDeleteForMe={onDeleteForMe}
                  onForward={onForward}
                  onToggleReaction={onToggleReaction}
                  mentionNames={mentionNames}
                  onMediaLoad={handleMediaLoad}
                />
              </React.Fragment>
            );
          })
        )}
        {isPeerTyping && (
          <div className="flex items-center gap-2 px-1 pt-1 text-xs text-gray-500 dark:text-[#b0b3b8]" role="status" aria-live="polite">
            <span className="inline-flex items-center gap-0.5" aria-hidden="true">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current motion-reduce:animate-none [animation-delay:-0.3s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current motion-reduce:animate-none [animation-delay:-0.15s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current motion-reduce:animate-none" />
            </span>
            <span>{friend.name} đang nhập...</span>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Floating Scroll to Bottom Button */}
      {showScrollDown && (
        <button
          type="button"
          onClick={handleScrollToBottomClick}
          className="absolute bottom-3 right-3 p-1.5 bg-[#1877f2] hover:bg-[#166fe5] text-white rounded-full shadow-lg transition-all duration-200 cursor-pointer flex items-center gap-1 text-[10px] font-bold animate-in fade-in zoom-in-95 z-20"
          title={t('chat.scrollToBottom', 'Cuộn xuống tin nhắn mới nhất')}
        >
          <ChevronDown className="w-4 h-4" />
          {unreadCount && unreadCount > 0 ? (
            <span className="bg-red-500 text-white text-[9px] px-1.5 py-0.2 rounded-full font-extrabold mr-0.5">
              {unreadCount}
            </span>
          ) : null}
        </button>
      )}
      {overlay}
    </div>
  );
};
