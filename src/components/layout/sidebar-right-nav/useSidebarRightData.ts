import { useState, useEffect, useMemo } from 'react';
import { useSelector } from 'react-redux';
import { RootState } from '../../../store/store';
import { useLanguage } from '../../../context/LanguageContext';
import { useAuth } from '../../../context/AuthContext';
import { useChat } from '../../../context/ChatContext';
import { ChatUser } from '../../../components/chat/chat-box';
import { userService } from '../../../services/api';
import { chatService } from '../../../services/chatService';
import { websocketService } from '../../../services/websocket';

let cachedSidebarContacts: ChatUser[] = [];
let cachedFriendKey = '';
let hasFetchedSidebarOnce = false;

export const useSidebarRightData = () => {
  const { t, language } = useLanguage();
  const isEn = language === 'en';
  const { isAuthenticated, tokens } = useAuth();
  const { conversations } = useChat();
  const groupChats = useMemo(() => conversations.filter((c) => c.isGroup), [conversations]);

  const [contacts, setContacts] = useState<ChatUser[]>(() => cachedSidebarContacts);
  const pendingRequests = useSelector((state: RootState) => state.friend.pendingRequests);
  const friendKey = useSelector((state: RootState) => state.friend.friendIds.join());
  const [loading, setLoading] = useState(!hasFetchedSidebarOnce && cachedSidebarContacts.length === 0);
  const [contactSearch, setContactSearch] = useState('');
  const [showSearchInput, setShowSearchInput] = useState(false);
  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);

  useEffect(() => {
    if (isAuthenticated && tokens?.accessToken) {
      websocketService.connect();
    }
  }, [isAuthenticated, tokens?.accessToken]);

  useEffect(() => {
    if (!isAuthenticated) {
      setContacts((prev) => (prev.length > 0 ? [] : prev));
      return;
    }

    const fetchData = async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const friends = await userService.getFriends().catch(() => []);

        const friendsList = Array.isArray(friends) ? friends : [];
        const friendIds = friendsList.map((f: any) => f.userId || f.id).filter(Boolean);

        let presenceMap: Record<string, any> = {};
        if (friendIds.length > 0) {
          try {
            presenceMap = await chatService.getBatchPresence(friendIds);
          } catch {}
        }

        const mappedContacts: ChatUser[] = friendsList.map((f: any) => {
          const fId = f.userId || f.id;
          const presence = fId ? presenceMap[fId] : null;
          return {
            ...f,
            id: fId,
            userId: fId,
            online: presence ? Boolean(presence.online) : false,
            lastActiveAt: presence?.lastActiveAt || null,
          };
        });

        cachedSidebarContacts = mappedContacts;
        setContacts(mappedContacts);
      } catch {
        if (!silent) setContacts([]);
      } finally {
        if (!silent) setLoading(false);
      }
    };



    if (!hasFetchedSidebarOnce || cachedSidebarContacts.length === 0 || cachedFriendKey !== friendKey) {
      const silent = hasFetchedSidebarOnce;
      hasFetchedSidebarOnce = true;
      cachedFriendKey = friendKey;
      fetchData(silent);
    }

    const handlePresence = (e: any) => {
      const detail = e.detail;
      if (!detail || !detail.userId) return;
      setContacts((prev) =>
        prev.map((c) => {
          const cId = c.userId || c.id;
          if (cId && String(cId).toLowerCase() === String(detail.userId).toLowerCase()) {
            return {
              ...c,
              online: Boolean(detail.online),
              lastActiveAt: detail.lastActiveAt || c.lastActiveAt,
            };
          }
          return c;
        })
      );
    };
    window.addEventListener('user_presence_updated', handlePresence);

    return () => {
      window.removeEventListener('user_presence_updated', handlePresence);
    };
  }, [isAuthenticated, tokens?.accessToken, friendKey]);

  const handleAccept = async (requestId: string) => {
    try {
      await userService.acceptFriendRequest(requestId);
      window.dispatchEvent(new Event('friend_status_updated'));
    } catch {}
  };

  const handleReject = async (requestId: string) => {
    try {
      await userService.rejectFriendRequest(requestId);
      window.dispatchEvent(new Event('friend_status_updated'));
    } catch {}
  };

  const filteredContacts = contactSearch.trim()
    ? contacts.filter((c) => c.name?.toLowerCase().includes(contactSearch.toLowerCase()))
    : contacts;

  return {
    t,
    isEn,
    contacts,
    groupChats,
    pendingRequests,
    loading,
    contactSearch,
    setContactSearch,
    showSearchInput,
    setShowSearchInput,
    showCreateGroupModal,
    setShowCreateGroupModal,
    filteredContacts,
    handleAccept,
    handleReject,
  };
};
