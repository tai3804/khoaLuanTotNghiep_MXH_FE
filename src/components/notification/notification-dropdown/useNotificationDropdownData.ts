import React, { useState, useEffect, useRef } from 'react';
import { NotificationItem } from '../../../types/notification';
import { useNotification } from '../../../context/NotificationContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../../context/ToastContext';
import { fetchAuthorProfile, authorProfileCache, userService } from '../../../services/userService';
import { postService } from '../../../services/postService';

interface UseNotificationDropdownDataProps {
  onClose: () => void;
  onNavigateSettings?: () => void;
  onNavigateTarget?: (url: string) => void;
}

const extractCandidateIds = (item: NotificationItem): string[] => {
  let cleanUrlId = '';
  if (item.targetUrl) {
    const match = item.targetUrl.match(/\/profile\/([a-zA-Z0-9_-]+)/);
    if (match) cleanUrlId = match[1];
  }
  return [
    item.actorId,
    item.targetId,
    cleanUrlId,
    item.id,
  ].filter((id): id is string => Boolean(id && id !== 'me'));
};

export const useNotificationDropdownData = ({
  onClose,
  onNavigateSettings,
  onNavigateTarget,
}: UseNotificationDropdownDataProps) => {
  const { notifications, unreadCount, markAsRead, markAllAsRead, dismissNotification, loading } = useNotification();
  const { language } = useLanguage();
  const isEn = language === 'en';
  const toast = useToast();

  const [activeFilter, setActiveFilter] = useState<'all' | 'unread'>('all');
  const [actorProfiles, setActorProfiles] = useState<Record<string, { name: string; avatar: string }>>({});
  const [actorReactions, setActorReactions] = useState<Record<string, string>>({});
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);

  // Close menus when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setActiveMenuId(null);
        setHeaderMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Fetch actor profiles for notifications that have actorId
  useEffect(() => {
    if (!notifications || notifications.length === 0) return;

    const actorIds = notifications
      .map((n) => n.actorId)
      .filter((id): id is string => Boolean(id && id !== 'me'));

    const uniqueIds = Array.from(new Set(actorIds));
    const toFetch = uniqueIds.filter((id) => !actorProfiles[id] && !authorProfileCache[id]);

    // Prepopulate from existing cache
    const initialFromCache: Record<string, { name: string; avatar: string }> = {};
    uniqueIds.forEach((id) => {
      if (authorProfileCache[id]) {
        initialFromCache[id] = authorProfileCache[id];
      }
    });
    if (Object.keys(initialFromCache).length > 0) {
      setActorProfiles((prev) => ({ ...initialFromCache, ...prev }));
    }

    if (toFetch.length === 0) return;

    userService.getProfilesBatch(toFetch).then((batchResults) => {
      if (batchResults && Object.keys(batchResults).length > 0) {
        setActorProfiles((prev) => ({ ...prev, ...batchResults }));
      }
    });
  }, [notifications]);

  // Resolve reaction types for LIKE_POST notifications (Zero-HTTP call via Denormalization)
  useEffect(() => {
    if (!notifications || notifications.length === 0) return;

    const likeNotifs = notifications.filter(
      (n) => n.type === 'LIKE_POST' && n.targetId && n.actorId
    );

    if (likeNotifs.length === 0) return;

    const immediateMap: Record<string, string> = {};

    likeNotifs.forEach((n) => {
      let resolvedType: string | null = null;

      // 1. Chuẩn hóa: Trường reactionType đã được lưu dưới DB dạng Enum text (LOVE, LIKE, HAHA...)
      if (n.reactionType) {
        resolvedType = n.reactionType.toUpperCase();
      }

      // 2. Fallback: Query param trên targetUrl (?reaction=...)
      if (!resolvedType && n.targetUrl) {
        const match = n.targetUrl.match(/[?&]reaction=([A-Za-z]+)/i);
        if (match) {
          resolvedType = match[1].toUpperCase();
        }
      }

      // 3. Mặc định là LIKE nếu không có thông tin
      const finalType = resolvedType || 'LIKE';
      immediateMap[n.id] = finalType;
      if (n.targetId && n.actorId) {
        immediateMap[`${n.targetId}_${n.actorId}`] = finalType;
      }
    });

    if (Object.keys(immediateMap).length > 0) {
      setActorReactions((prev) => ({ ...prev, ...immediateMap }));
    }
  }, [notifications]);

  const filteredNotifications = notifications.filter((item) => {
    if (activeFilter === 'unread') return !item.isRead;
    return true;
  });

  const handleItemClick = (item: NotificationItem) => {
    if (!item.isRead) {
      markAsRead(item.id);
    }
    onClose();

    if (item.targetUrl && onNavigateTarget) {
      onNavigateTarget(item.targetUrl);
    }
  };

  const handleAcceptFriend = async (e: React.MouseEvent, item: NotificationItem) => {
    e.stopPropagation();
    const requesterId = extractCandidateIds(item)[0];
    if (!requesterId) return;
    if (!item.isRead) markAsRead(item.id);
    try {
      await userService.acceptFriendRequest(requesterId);
      toast.showSuccess(isEn ? 'Friend request accepted!' : 'Đã chấp nhận lời mời kết bạn!');
    } catch {
      toast.showError(isEn ? 'Failed to accept friend request' : 'Không thể chấp nhận lời mời kết bạn');
    }
    window.dispatchEvent(new CustomEvent('friend_status_updated'));
  };

  const handleRejectFriend = async (e: React.MouseEvent, item: NotificationItem) => {
    e.stopPropagation();
    const requesterId = extractCandidateIds(item)[0];
    if (!requesterId) return;
    if (!item.isRead) markAsRead(item.id);
    try {
      await userService.rejectFriendRequest(requesterId);
      toast.showInfo(isEn ? 'Friend request removed' : 'Đã xóa lời mời kết bạn');
    } catch {
      toast.showError(isEn ? 'Failed to remove friend request' : 'Không thể xóa lời mời kết bạn');
    }
    window.dispatchEvent(new CustomEvent('friend_status_updated'));
  };

  return {
    menuRef,
    isEn,
    notifications,
    unreadCount,
    loading,
    activeFilter,
    setActiveFilter,
    actorProfiles,
    actorReactions,
    activeMenuId,
    setActiveMenuId,
    headerMenuOpen,
    setHeaderMenuOpen,
    filteredNotifications,
    markAsRead,
    markAllAsRead,
    dismissNotification,
    handleItemClick,
    handleAcceptFriend,
    handleRejectFriend,
  };
};
