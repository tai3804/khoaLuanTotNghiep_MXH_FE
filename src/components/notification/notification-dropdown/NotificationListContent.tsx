import React from 'react';
import { Inbox } from 'lucide-react';
import { NotificationItem } from '../../../types/notification';
import { NotificationItemCard } from './NotificationItemCard';
import { myFriendIdsMemoryCache } from '../../../services/userService';

interface NotificationListContentProps {
  loading: boolean;
  notifications: NotificationItem[];
  filteredNotifications: NotificationItem[];
  activeFilter: 'all' | 'unread';
  actorProfiles: Record<string, { name: string; avatar: string }>;
  actorReactions?: Record<string, string>;
  activeMenuId: string | null;
  friendActionStatus: Record<string, 'accepted' | 'rejected'>;
  isEn: boolean;
  onItemClick: (item: NotificationItem) => void;
  onAcceptFriend: (e: React.MouseEvent, item: NotificationItem) => void;
  onRejectFriend: (e: React.MouseEvent, item: NotificationItem) => void;
  onToggleMenu: (e: React.MouseEvent, itemId: string) => void;
  onMarkAsRead: (itemId: string) => void;
  onDismiss: (itemId: string) => void;
}

export const NotificationListContent: React.FC<NotificationListContentProps> = ({
  loading,
  notifications,
  filteredNotifications,
  activeFilter,
  actorProfiles,
  actorReactions,
  activeMenuId,
  friendActionStatus,
  isEn,
  onItemClick,
  onAcceptFriend,
  onRejectFriend,
  onToggleMenu,
  onMarkAsRead,
  onDismiss,
}) => {
  const renderItem = (item: NotificationItem) => {
          const profile = item.actorId ? actorProfiles[item.actorId] : undefined;
          const isMenuOpen = activeMenuId === item.id;
          let cleanUrlId = '';
          if (item.targetUrl) {
            const match = item.targetUrl.match(/\/profile\/([a-zA-Z0-9_-]+)/);
            if (match) cleanUrlId = match[1];
          }
          const candidateIds = [
            item.id,
            item.actorId,
            item.targetId,
            cleanUrlId || undefined,
          ].filter(Boolean) as string[];

          const isAcceptedInCache = candidateIds.some((id) => myFriendIdsMemoryCache.has(id.toLowerCase()));

          const friendStatus =
            (isAcceptedInCache ? 'accepted' : undefined) ||
            friendActionStatus[item.id] ||
            (item.actorId ? friendActionStatus[item.actorId] : undefined) ||
            (item.targetId ? friendActionStatus[item.targetId] : undefined) ||
            (cleanUrlId ? friendActionStatus[cleanUrlId] : undefined);
          const detectedReaction =
            actorReactions?.[item.id] ||
            (item.targetId && item.actorId ? actorReactions?.[`${item.targetId}_${item.actorId}`] : undefined);

          return (
            <NotificationItemCard
              key={item.id}
              item={item}
              profile={profile}
              detectedReaction={detectedReaction}
              isEn={isEn}
              isMenuOpen={isMenuOpen}
              friendStatus={friendStatus}
              onItemClick={onItemClick}
              onAcceptFriend={onAcceptFriend}
              onRejectFriend={onRejectFriend}
              onToggleMenu={onToggleMenu}
              onMarkAsRead={onMarkAsRead}
              onDismiss={onDismiss}
            />
          );
        };

  // Giống Facebook: "Mới" = trong 24 giờ gần nhất, "Trước đó" = cũ hơn. Tab "Chưa đọc" chỉ có một nhóm.
  const DAY_MS = 24 * 60 * 60 * 1000;
  const now = Date.now();
  const sections: { key: string; title: string; items: NotificationItem[] }[] =
    activeFilter === 'unread'
      ? [{ key: 'unread', title: isEn ? 'Unread' : 'Chưa đọc', items: filteredNotifications }]
      : [
          {
            key: 'new',
            title: isEn ? 'New' : 'Mới',
            items: filteredNotifications.filter((n) => now - new Date(n.createdAt).getTime() < DAY_MS),
          },
          {
            key: 'earlier',
            title: isEn ? 'Earlier' : 'Trước đó',
            items: filteredNotifications.filter((n) => !(now - new Date(n.createdAt).getTime() < DAY_MS)),
          },
        ].filter((section) => section.items.length > 0);

  return (
    <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-1">
      {loading && notifications.length === 0 ? (
        <div className="py-16 text-center text-xs text-gray-400 space-y-3">
          <div className="w-7 h-7 border-2 border-[#1877f2] border-t-transparent rounded-full animate-spin mx-auto" />
          <p>{isEn ? 'Loading notifications...' : 'Đang tải thông báo...'}</p>
        </div>
      ) : filteredNotifications.length === 0 ? (
        <div className="py-14 px-6 text-center space-y-3">
          <div className="w-14 h-14 rounded-full bg-gray-100 dark:bg-[#3a3b3c] flex items-center justify-center mx-auto text-gray-400">
            <Inbox className="w-7 h-7" />
          </div>
          <p className="text-base font-bold text-gray-700 dark:text-[#e4e6eb]">
            {activeFilter === 'unread'
              ? isEn
                ? 'No unread notifications'
                : 'Không có thông báo chưa đọc'
              : isEn
              ? 'No notifications yet'
              : 'Chưa có thông báo nào'}
          </p>
          <p className="text-xs text-gray-500 dark:text-[#b0b3b8] max-w-xs mx-auto">
            {isEn
              ? 'You will receive notifications here when friends interact with your posts or profile.'
              : 'Bạn sẽ nhận được thông báo tại đây khi có người tương tác với bài viết hoặc gửi lời mời kết bạn.'}
          </p>
        </div>
      ) : (
        <>
          {sections.map((section) => (
            <div key={section.key}>
              <div className="px-2 pt-2 pb-1 flex items-center justify-between">
                <h3 className="text-[15px] font-bold text-gray-900 dark:text-[#e4e6eb]">{section.title}</h3>
              </div>
              <div className="space-y-0.5">{section.items.map(renderItem)}</div>
            </div>
          ))}
        </>
      )}
    </div>
  );
};
