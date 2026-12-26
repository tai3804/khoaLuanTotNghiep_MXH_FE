import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useChatBoxData, Message } from './useChatBoxData';
import { ChatBoxHeader } from './ChatBoxHeader';
import { ChatBoxMessagesList } from './ChatBoxMessagesList';
import { ChatBoxInputFooter } from './ChatBoxInputFooter';
import { ChatBoxMinimized } from './ChatBoxMinimized';
import { ChatAiSummaryBanner } from './ChatAiSummaryBanner';
import { ChatDetailsPanel } from './chat-details';
import { GroupInfoModal } from '../GroupInfoModal';
import { ChatUser } from './types';
import { chatPrefId, DEFAULT_EMOJI, DEFAULT_THEME, rememberDirectConversation, themeColor, useChatPref } from './chatPrefs';
import { aiService, SummarizeMessagesResponse, ChatMessageItemDto } from '../../../services/aiService';
import { useToast } from '../../../context/ToastContext';
import { useLanguage } from '../../../context/LanguageContext';
import { formatAiError } from '../../../utils/apiError';
import { classifyAttachment } from './chatAttachment';
import { ChatSearchPanel } from './ChatSearchPanel';
import { ForwardMessageModal } from './ForwardMessageModal';
import { NicknameDialog } from './NicknameDialog';
import type { ChatDetailsTab } from './chat-details/types';

export type { ChatUser };
export { ChatVoiceRecorder } from './ChatVoiceRecorder';

export interface ChatBoxProps {
  friend: ChatUser;
  onClose: () => void;
  onNavigateProfile?: (userId?: string) => void;
  offsetRight?: number;
}

export const ChatBox: React.FC<ChatBoxProps> = ({ friend, onClose, onNavigateProfile, offsetRight }) => {
  const toast = useToast();
  const isEnUi = useLanguage().language === 'en';
  const [showGroupInfo, setShowGroupInfo] = useState(false);
  const navigate = useNavigate();
  const [showDetails, setShowDetails] = useState(false);
  const [detailsTab, setDetailsTab] = useState<ChatDetailsTab>('MEDIA');
  const [showNickname, setShowNickname] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [forwardMsg, setForwardMsg] = useState<Message | null>(null);
  const [currentFriend, setCurrentFriend] = useState<ChatUser>(friend);

  useEffect(() => {
    setCurrentFriend(friend);
  }, [friend]);

  const [summaryData, setSummaryData] = useState<SummarizeMessagesResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [isUnreadSummary, setIsUnreadSummary] = useState(false);

  const {
    user,
    messages,
    inputText,
    peerTyping,
    setInputText,
    isMinimized,
    setIsMinimized,
    loading,
    uploading,
    conversationId,
    groupDetail,
    partnerProfile,
    reloadGroupDetail,
    messagesEndRef,
    messagesContainerRef,
    firstUnreadId,
    unreadCount,
    clearUnread,
    scrollToBottom,
    loadingOlder,
    hasMoreMessages,
    loadOlderMessages,
    chatFileInputRef,
    chatDocInputRef,
    handleChatFileSelect,
    handlePasteFiles,
    pendingImages,
    removePendingImage,
    handleEditMessage,
    handleRecallMessage,
    handleDeleteForMe,
    handleToggleReaction,
    mentionMembers,
    handleSend,
    handleSendVoice,
  } = useChatBoxData({ friend: currentFriend });

  // Emoji gửi nhanh và màu chủ đề riêng từng cuộc trò chuyện (chỉnh trong Thông tin cuộc trò chuyện > Tùy chỉnh)
  const prefId = chatPrefId(friend);
  useEffect(() => {
    if (conversationId && !friend.isGroup) rememberDirectConversation(conversationId, friend.userId || friend.id);
  }, [conversationId, friend.isGroup, friend.userId, friend.id]);
  const [quickEmoji] = useChatPref('emoji', prefId, DEFAULT_EMOJI);
  const [themeId] = useChatPref('theme', prefId, DEFAULT_THEME.id);
  // Biệt danh chỉ áp dụng cho chat 1-1 và chỉ lưu trên trình duyệt này
  const [nickname, setNickname] = useChatPref('nickname', prefId, '');

  const isSendingQuickEmojiRef = React.useRef(false);
  const handleQuickReaction = () => {
    if (isSendingQuickEmojiRef.current) return;
    isSendingQuickEmojiRef.current = true;
    handleSend(undefined, quickEmoji);
    setTimeout(() => {
      isSendingQuickEmojiRef.current = false;
    }, 400);
  };

  const effectiveFriend: ChatUser = {
    ...friend,
    ...currentFriend,
    id: partnerProfile?.userId || currentFriend.userId || friend.userId || currentFriend.id,
    userId: partnerProfile?.userId || currentFriend.userId || friend.userId || (!currentFriend.isGroup ? currentFriend.id : undefined),
    name: (!currentFriend.isGroup && nickname) || partnerProfile?.name || currentFriend.name || friend.name,
    avatar: partnerProfile?.avatar || currentFriend.avatar || friend.avatar,
    online: friend.online !== undefined ? friend.online : currentFriend.online,
    lastActiveAt: friend.lastActiveAt !== undefined ? friend.lastActiveAt : currentFriend.lastActiveAt,
    unreadCount,
  };

  if (isMinimized) {
    return (
      <ChatBoxMinimized
        friend={effectiveFriend}
        onRestore={() => setIsMinimized(false)}
        onClose={onClose}
        offsetRight={offsetRight}
        unreadCount={unreadCount}
      />
    );
  }

  const handleTriggerSummary = async () => {
    if (messages.length === 0) {
      toast.showInfo('Chưa có tin nhắn nào để tóm tắt');
      return;
    }
    setShowSummary(true);
    setSummaryLoading(true);
    try {
      let targetMessages = messages;
      let summarizingUnread = false;

      if (firstUnreadId) {
        const unreadIdx = messages.findIndex((m) => m.id === firstUnreadId);
        if (unreadIdx >= 0) {
          const contextStart = Math.max(0, unreadIdx - 3);
          targetMessages = messages.slice(contextStart);
          summarizingUnread = true;
        }
      } else if (unreadCount > 0) {
        targetMessages = messages.slice(-Math.min(messages.length, Math.max(unreadCount + 3, 10)));
        summarizingUnread = true;
      }

      if (!summarizingUnread) {
        targetMessages = messages.slice(-30);
      }
      setIsUnreadSummary(summarizingUnread);

      const messageItems: ChatMessageItemDto[] = targetMessages.map((m) => {
        const isMe = m.senderId === user?.id || m.senderId === 'me';
        const senderName = isMe ? (user?.fullName || 'Bạn') : (m.senderName || effectiveFriend.name);

        const isUrl = m.text?.startsWith('http://') || m.text?.startsWith('https://');
        const mediaUrl = m.mediaUrl || (isUrl ? m.text : undefined);
        const isImage = classifyAttachment(m) === 'image';

        let textContent = m.text;
        if (isImage) {
          if (!textContent || textContent.startsWith('http')) {
            textContent = '[Đã gửi 1 hình ảnh đính kèm]';
          } else {
            textContent = `[Hình ảnh: ${textContent}]`;
          }
        }

        return {
          senderName,
          text: textContent,
          time: m.time,
          mediaUrl: isImage ? mediaUrl : undefined,
        };
      });

      const res = await aiService.summarizeMessages({
        conversationName: `${effectiveFriend.name}${summarizingUnread ? ' (Các tin nhắn chưa đọc)' : ''}`,
        isGroup: effectiveFriend.isGroup,
        messages: messageItems,
      });

      setSummaryData(res);
    } catch (err) {
      toast.showError(formatAiError(err));
      setShowSummary(false);
    } finally {
      setSummaryLoading(false);
    }
  };

  // Nút AI trên header: bấm lần nữa khi bảng tóm tắt đang mở thì đóng lại, không gọi AI thêm
  const handleToggleSummary = () => {
    if (showSummary) {
      setShowSummary(false);
      return;
    }
    handleTriggerSummary();
  };

  const realName = partnerProfile?.name || currentFriend.name || friend.name;

  const openDetails = (tab: ChatDetailsTab) => {
    setDetailsTab(tab);
    setShowDetails(true);
  };

  // Bấm ảnh đại diện: chat 1-1 vào trang cá nhân, nhóm mở thông tin nhóm
  const handleViewProfile = () => {
    if (currentFriend.isGroup) {
      setShowGroupInfo(true);
      return;
    }
    const uid = effectiveFriend.userId || effectiveFriend.id;
    if (onNavigateProfile) onNavigateProfile(uid);
    else navigate(`/profile/${uid}`);
  };

  const senderNameOf = (senderId: string) =>
    messages.find((m) => m.senderId === senderId && m.senderName)?.senderName || effectiveFriend.name;

  // Nhảy tới tin nhắn trong kết quả tìm kiếm; tin cũ chưa tải thì tải thêm từng trang cho tới khi gặp
  const handleJumpToMessage = async (messageId: string) => {
    const find = () =>
      messagesContainerRef.current?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(messageId)}"]`) || null;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    let el = find();
    for (let i = 0; !el && i < 15; i++) {
      const loaded = await loadOlderMessages();
      if (!loaded) break;
      await wait(350);
      el = find();
    }
    if (!el) {
      toast.showInfo(isEnUi ? 'Could not find this message in the loaded history.' : 'Không tìm thấy tin nhắn này trong lịch sử đã tải.');
      return;
    }
    setShowSearch(false);
    await wait(60);
    el = find();
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('bg-yellow-100', 'dark:bg-yellow-500/20');
    setTimeout(() => el?.classList.remove('bg-yellow-100', 'dark:bg-yellow-500/20'), 1800);
  };

  const customStyle = {
    ...(offsetRight !== undefined ? { right: `${offsetRight}px` } : {}),
    '--chat-accent': themeColor(themeId),
  } as React.CSSProperties;
  // Bảng tóm tắt nằm ngoài khung chat nên phải nổi trên các khung chat bên cạnh
  const positionClass = `${offsetRight !== undefined ? 'fixed bottom-0' : 'relative'} ${showSummary ? 'z-[60]' : 'z-50'}`;

  return (
    <>
      <div style={customStyle} className={`${positionClass} shrink-0 h-full w-full md:h-auto md:w-auto flex flex-col`}>
        {showSummary && (
          <ChatAiSummaryBanner
            summaryData={summaryData}
            loading={summaryLoading}
            onClose={() => setShowSummary(false)}
            onRefresh={handleTriggerSummary}
            isUnreadSummary={isUnreadSummary}
          />
        )}

      <div onMouseDown={clearUnread} onFocusCapture={clearUnread} className="w-full flex-1 min-h-0 md:flex-none md:h-auto md:w-[338px] bg-white dark:bg-[#242526] border border-gray-200 dark:border-[#393a3b] shadow-2xl md:rounded-t-2xl flex flex-col overflow-hidden transition-all duration-200">
        <ChatBoxHeader
          friend={effectiveFriend}
          memberCount={groupDetail?.members?.length}
          groupMemberIds={(groupDetail?.members || []).map((member: any) => String(member.userId))}
          conversationId={conversationId}
          onMinimize={() => setIsMinimized(true)}
          onClose={onClose}
          onViewProfile={handleViewProfile}
          onOpenDetails={openDetails}
          onEditNickname={() => setShowNickname(true)}
          nickname={nickname}
          onTriggerSummary={handleToggleSummary}
          isSummarizing={summaryLoading}
          isSummaryOpen={showSummary}
          unreadCount={unreadCount}
          onToggleSearch={() => setShowSearch((prev) => !prev)}
          isSearchOpen={showSearch}
        />

        <ChatBoxMessagesList
          friend={effectiveFriend}
          messages={messages}
          loading={loading}
          user={user}
          messagesEndRef={messagesEndRef}
          messagesContainerRef={messagesContainerRef}
          firstUnreadId={firstUnreadId}
          unreadCount={unreadCount}
          loadingOlder={loadingOlder}
          hasMoreMessages={hasMoreMessages}
          onLoadOlder={loadOlderMessages}
          onEditMessage={handleEditMessage}
          onRecallMessage={handleRecallMessage}
          onDeleteForMe={handleDeleteForMe}
          onForward={setForwardMsg}
          onToggleReaction={handleToggleReaction}
          mentionNames={currentFriend.isGroup ? mentionMembers.map((m) => m.name) : undefined}
          scrollToBottom={scrollToBottom}
          isPeerTyping={peerTyping}
          overlay={
            showSearch ? (
              <ChatSearchPanel
                conversationId={conversationId}
                currentUserId={user?.id ? String(user.id) : undefined}
                senderName={senderNameOf}
                onJump={handleJumpToMessage}
                onClose={() => setShowSearch(false)}
              />
            ) : null
          }
        />

        <ChatBoxInputFooter
          inputText={inputText}
          setInputText={setInputText}
          uploading={uploading}
          chatFileInputRef={chatFileInputRef}
          chatDocInputRef={chatDocInputRef}
          onChatFileSelect={handleChatFileSelect}
          onChatDocSelect={handleChatFileSelect}
          onPasteFiles={handlePasteFiles}
          pendingImages={pendingImages}
          onRemovePendingImage={removePendingImage}
          mentionCandidates={currentFriend.isGroup ? mentionMembers : undefined}
          onSend={handleSend}
          onSendVoice={handleSendVoice}
          onQuickReaction={handleQuickReaction}
          quickEmoji={quickEmoji}
        />
      </div>
      </div>

      {/* Full screen modal overlay for Chat Details, Media & Files */}
      <ChatDetailsPanel
        isOpen={showDetails}
        onClose={() => setShowDetails(false)}
        friend={effectiveFriend}
        messages={messages}
        conversationId={conversationId}
        memberCount={groupDetail?.members?.length}
        onNavigateProfile={onNavigateProfile}
        initialTab={detailsTab}
      />

      <NicknameDialog
        open={showNickname}
        realName={realName}
        current={nickname}
        onSave={setNickname}
        onClose={() => setShowNickname(false)}
      />

      <ForwardMessageModal message={forwardMsg} onClose={() => setForwardMsg(null)} />

      {showGroupInfo && conversationId && (
        <GroupInfoModal
          isOpen={showGroupInfo}
          conversationId={conversationId}
          initialName={currentFriend.name}
          onClose={() => setShowGroupInfo(false)}
          onGroupUpdated={(updated) => {
            if (updated?.name) {
              setCurrentFriend((prev) => ({ ...prev, name: updated.name }));
            }
            reloadGroupDetail();
          }}
          onLeaveGroup={onClose}
        />
      )}
    </>
  );
};

