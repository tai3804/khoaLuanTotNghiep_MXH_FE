import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Phone, Video, Minus, X, Sparkles, Search, User, Users, Tag, Bell, BellOff, Image as ImageIcon, Palette } from 'lucide-react';
import { ChatUser } from './types';
import { UserAvatar } from '../../common/UserAvatar';
import { GroupAvatar } from '../../common/GroupAvatar';
import { useCall } from '../../../context/CallContext';
import { useLanguage } from '../../../context/LanguageContext';
import { chatPrefId, useChatPref } from './chatPrefs';
import type { ChatDetailsTab } from './chat-details/types';

interface ChatBoxHeaderProps {
  friend: ChatUser;
  memberCount?: number;
  groupMemberIds?: string[];
  conversationId?: string | null;
  onMinimize: () => void;
  onClose: () => void;
  /** Bấm ảnh đại diện: 1-1 mở trang cá nhân, nhóm mở thông tin nhóm */
  onViewProfile?: () => void;
  onOpenDetails?: (tab: ChatDetailsTab) => void;
  onEditNickname?: () => void;
  nickname?: string;
  onTriggerSummary?: () => void;
  isSummarizing?: boolean;
  isSummaryOpen?: boolean;
  unreadCount?: number;
  onToggleSearch?: () => void;
  isSearchOpen?: boolean;
}

interface MenuItemProps {
  icon: React.ReactNode;
  label: string;
  hint?: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

const MenuItem: React.FC<MenuItemProps> = ({ icon, label, hint, active, disabled, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className={`w-full px-3 py-2 flex items-center gap-3 text-left text-[13px] transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
      active ? 'bg-[#1877f2]/10' : 'hover:bg-gray-100 dark:hover:bg-[#3a3b3c]'
    }`}
  >
    <span className="w-7 h-7 rounded-full bg-gray-100 dark:bg-[#3a3b3c] flex items-center justify-center shrink-0 text-gray-700 dark:text-[#e4e6eb]">
      {icon}
    </span>
    <span className="min-w-0 flex-1">
      <span className="block font-semibold text-gray-900 dark:text-[#e4e6eb] truncate">{label}</span>
      {hint && <span className="block text-[11px] text-gray-500 dark:text-[#b0b3b8] truncate">{hint}</span>}
    </span>
  </button>
);

export const ChatBoxHeader: React.FC<ChatBoxHeaderProps> = ({
  friend,
  memberCount,
  groupMemberIds = [],
  conversationId,
  onMinimize,
  onClose,
  onViewProfile,
  onOpenDetails,
  onEditNickname,
  nickname,
  onTriggerSummary,
  isSummarizing,
  isSummaryOpen,
  unreadCount,
  onToggleSearch,
  isSearchOpen,
}) => {
  const { startCall, startGroupCall } = useCall();
  const { t, language } = useLanguage();
  const isEn = language === 'en';
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [muted, setMuted] = useChatPref('muted', chatPrefId(friend), '0');
  const isMuted = muted === '1';

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const targetUserId = friend.userId || (!friend.isGroup && friend.id !== conversationId ? friend.id : undefined);

  const handleAudioCall = () => {
    if (targetUserId) {
      startCall({ id: targetUserId, name: friend.name, avatar: friend.avatar || '' }, 'AUDIO', conversationId || undefined);
    }
  };

  const handleVideoCall = () => {
    if (targetUserId) {
      startCall({ id: targetUserId, name: friend.name, avatar: friend.avatar || '' }, 'VIDEO', conversationId || undefined);
    }
  };

  const handleGroupCall = (type: 'AUDIO' | 'VIDEO') => {
    if (!conversationId) return;
    startGroupCall(friend.name, groupMemberIds, type, conversationId);
  };

  const run = (action?: () => void) => () => {
    setMenuOpen(false);
    action?.();
  };

  const statusText = friend.isGroup
    ? `${memberCount ? `${memberCount} ${t('chat.members', isEn ? 'members' : 'thành viên')}` : isEn ? 'Group chat' : 'Nhóm chat'}`
    : friend.online
    ? t('chat.activeNow', isEn ? 'Active now' : 'Đang hoạt động')
    : t('chat.offline', isEn ? 'Offline' : 'Ngoại tuyến');

  const callBtn = 'p-1.5 max-md:p-2.5 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] rounded-full transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <div className="relative z-40 flex items-center justify-between px-3 py-2.5 bg-white dark:bg-[#242526] border-b border-gray-200 dark:border-[#393a3b] shadow-sm">
      <div ref={menuRef} className="flex items-center space-x-2.5 min-w-0">
        {/* Điện thoại: cửa sổ chat chiếm cả màn hình, nút quay lại thay cho thu nhỏ/đóng */}
        <button
          type="button"
          data-back-target
          onClick={onClose}
          aria-label={isEn ? 'Back' : 'Quay lại'}
          className="md:hidden -ml-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#1877f2] dark:text-[#4599ff] hover:bg-gray-100 dark:hover:bg-[#3a3b3c] transition cursor-pointer"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        {/* Ảnh đại diện: vào thẳng trang cá nhân (nhóm: thông tin nhóm) */}
        <button
          type="button"
          onClick={onViewProfile}
          className="relative shrink-0 rounded-full cursor-pointer"
          title={friend.isGroup ? (isEn ? 'Group info' : 'Thông tin nhóm') : isEn ? 'View profile' : 'Xem trang cá nhân'}
        >
          {friend.isGroup ? (
            <GroupAvatar name={friend.name} size="sm" shape="circle" className="shadow-xs" />
          ) : (
            <>
              <UserAvatar src={friend.avatar} alt={friend.name} size="sm" />
              {friend.online && (
                <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-green-500 border-2 border-white dark:border-[#242526] rounded-full" />
              )}
            </>
          )}
        </button>

        {/* Tên: mở menu thao tác của cuộc trò chuyện */}
        <button
          type="button"
          onClick={() => setMenuOpen((open) => !open)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          className="min-w-0 text-left rounded-lg px-1 -mx-1 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] transition cursor-pointer"
        >
          <h4 className="text-xs font-bold text-gray-900 dark:text-[#e4e6eb] leading-tight truncate max-w-[145px] sm:max-w-[155px]">
            {friend.name}
          </h4>
          <span className="text-[10px] text-gray-500 dark:text-[#b0b3b8] block">{statusText}</span>
        </button>

        {menuOpen && (
          <div
            role="menu"
            className="absolute left-2 top-full mt-1 w-64 bg-white dark:bg-[#242526] border border-gray-200 dark:border-[#393a3b] rounded-xl shadow-2xl py-1.5 z-50 animate-scaleIn"
          >
            <MenuItem
              icon={friend.isGroup ? <Users className="w-4 h-4" /> : <User className="w-4 h-4" />}
              label={friend.isGroup ? (isEn ? 'Group info' : 'Thông tin nhóm') : isEn ? 'View profile' : 'Xem trang cá nhân'}
              onClick={run(onViewProfile)}
            />
            {onTriggerSummary && (
              <MenuItem
                icon={<Sparkles className={`w-4 h-4 ${isSummarizing ? 'animate-spin' : ''}`} />}
                label={isSummaryOpen ? (isEn ? 'Close AI summary' : 'Đóng tóm tắt AI') : isEn ? 'Summarize with AI' : 'Tóm tắt bằng AI'}
                hint={
                  unreadCount && unreadCount > 0
                    ? isEn ? `${unreadCount} unread messages` : `${unreadCount} tin nhắn chưa đọc`
                    : undefined
                }
                active={isSummaryOpen}
                disabled={isSummarizing}
                onClick={run(onTriggerSummary)}
              />
            )}
            {onToggleSearch && (
              <MenuItem
                icon={<Search className="w-4 h-4" />}
                label={isEn ? 'Search messages' : 'Tìm kiếm tin nhắn'}
                active={isSearchOpen}
                onClick={run(onToggleSearch)}
              />
            )}
            {!friend.isGroup && onEditNickname && (
              <MenuItem
                icon={<Tag className="w-4 h-4" />}
                label={isEn ? 'Nicknames' : 'Biệt danh'}
                hint={nickname || (isEn ? 'Set a nickname' : 'Đặt biệt danh')}
                onClick={run(onEditNickname)}
              />
            )}
            <MenuItem
              icon={isMuted ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
              label={isMuted ? (isEn ? 'Turn on notifications' : 'Bật thông báo') : isEn ? 'Mute notifications' : 'Tắt thông báo'}
              onClick={run(() => setMuted(isMuted ? '0' : '1'))}
            />
            {onOpenDetails && (
              <>
                <div className="my-1 h-px bg-gray-100 dark:bg-[#393a3b]" />
                <MenuItem
                  icon={<ImageIcon className="w-4 h-4" />}
                  label={isEn ? 'Media, files & links' : 'Ảnh, file & liên kết'}
                  onClick={run(() => onOpenDetails('MEDIA'))}
                />
                <MenuItem
                  icon={<Palette className="w-4 h-4" />}
                  label={isEn ? 'Customize chat' : 'Tùy chỉnh đoạn chat'}
                  hint={isEn ? 'Theme color, quick emoji' : 'Màu chủ đề, emoji nhanh'}
                  onClick={run(() => onOpenDetails('CUSTOMIZE'))}
                />
              </>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center space-x-0.5 max-md:space-x-1 text-[#1877f2] dark:text-[#4599ff] shrink-0">
        {friend.isGroup ? (
          <>
            <button
              onClick={() => handleGroupCall('AUDIO')}
              disabled={!conversationId || groupMemberIds.length < 2}
              className={callBtn}
              title={isEn ? 'Start group voice call' : 'Bắt đầu cuộc gọi thoại nhóm'}
            >
              <Phone className="w-4 h-4 max-md:w-5 max-md:h-5" />
            </button>
            <button
              onClick={() => handleGroupCall('VIDEO')}
              disabled={!conversationId || groupMemberIds.length < 2}
              className={callBtn}
              title={isEn ? 'Start group video call' : 'Bắt đầu cuộc gọi video nhóm'}
            >
              <Video className="w-4 h-4 max-md:w-5 max-md:h-5" />
            </button>
          </>
        ) : (
          <>
            <button onClick={handleAudioCall} className={callBtn} title={isEn ? 'Voice call' : 'Cuộc gọi thoại'}>
              <Phone className="w-4 h-4 max-md:w-5 max-md:h-5" />
            </button>
            <button onClick={handleVideoCall} className={callBtn} title={isEn ? 'Video call' : 'Cuộc gọi video'}>
              <Video className="w-4 h-4 max-md:w-5 max-md:h-5" />
            </button>
          </>
        )}

        <button
          onClick={onMinimize}
          className="max-md:hidden p-1.5 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-[#e4e6eb] transition cursor-pointer"
          title={isEn ? 'Minimize' : 'Thu nhỏ'}
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          onClick={onClose}
          className="max-md:hidden p-1.5 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-[#e4e6eb] transition cursor-pointer"
          title={isEn ? 'Close chat' : 'Đóng chat'}
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
