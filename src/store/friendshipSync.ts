import { useEffect } from 'react';
import { userService } from '../services/userService';
import { store } from './store';
import { friendshipLoading, friendshipLoaded } from './slices/friendSlice';

let latestLoad = 0;

const loadFriendship = async () => {
  const load = ++latestLoad;
  store.dispatch(friendshipLoading());
  // shortcut: tối đa 500 bạn và 500 lời mời; nhiều hơn thì cần hỏi trạng thái theo từng id
  const [pendingRequests, friends] = await Promise.all([
    userService.getPendingRequests(0, 500, true),
    userService.getFriends(0, 500, true),
  ]);
  if (load !== latestLoad) return; // đã có lần tải mới hơn, bỏ kết quả cũ
  store.dispatch(friendshipLoaded({ pendingRequests, friendIds: friends.map((f: any) => f.userId) }));
};

/** Gọi đúng một lần ở gốc app: tải khi đăng nhập, sau đó chỉ tải lại khi quan hệ bạn bè thay đổi. */
export const useFriendshipSync = (isAuthenticated: boolean) => {
  useEffect(() => {
    if (!isAuthenticated) return;
    loadFriendship();
    window.addEventListener('friend_status_updated', loadFriendship);
    return () => {
      latestLoad++; // đăng xuất: không cho kết quả đang tải ghi vào store
      window.removeEventListener('friend_status_updated', loadFriendship);
    };
  }, [isAuthenticated]);
};
