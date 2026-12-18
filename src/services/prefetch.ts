/**
 * Tải trước các trang chính ngay sau khi đăng nhập để bấm vào là hiện ngay:
 *  - nạp sẵn mã (chunk) của từng trang lazy;
 *  - gọi sẵn API đầu tiên của từng trang và lưu kết quả vào RAM.
 * Trang đọc kết quả bằng {@link peekPrefetch} để hiện tức thì, rồi vẫn gọi lại API để làm mới ngầm
 * (stale-while-revalidate) nên dữ liệu không bao giờ cũ hơn lần vào trang.
 */
import { authService } from './authService';
import { groupService } from './groupService';
import { postService } from './postService';
import { reportService } from './reportService';
import { userService } from './userService';

const store = new Map<string, unknown>();
let warmedFor: string | null = null;

export const peekPrefetch = <T>(key: string): T | undefined => store.get(key) as T | undefined;

export const rememberPrefetch = (key: string, value: unknown) => {
  store.set(key, value);
};

export const clearPrefetch = () => {
  store.clear();
  warmedFor = null;
};

const quiet = (task: () => Promise<unknown>) => task().catch(() => undefined);

const preloadChunks = () => {
  void import('../pages/WatchPage');
  void import('../pages/FriendsPage');
  void import('../pages/GroupsPage');
  void import('../pages/SavedPage');
  void import('../pages/SupportInboxPage');
  void import('../pages/SettingsPage');
  void import('../pages/CreatorDashboardPage');
};

/** Gọi một lần cho mỗi người dùng; chạy lúc rảnh để không tranh băng thông với bảng tin trang chủ. */
export const warmPages = (userId: string, opts: { professional: boolean }) => {
  if (warmedFor === userId) return;
  if (warmedFor !== null) store.clear();
  warmedFor = userId;

  preloadChunks();

  void quiet(async () => {
    // unseenOnly = true: cùng loại dữ liệu với trang Video, kẻo hiện lại video đã xem ngay khi mở trang
    const res = await postService.getWatchFeed(1, 10, null, true);
    if (res.posts.length > 0) rememberPrefetch('watch', res);
  });
  void quiet(async () => rememberPrefetch('saved', await postService.getSavedPosts(1, 15)));
  void quiet(async () => {
    const [joined, invited] = await Promise.all([
      groupService.getGroups({ scope: 'joined', page: 1, size: 50 }),
      groupService.getGroups({ scope: 'invited', page: 1, size: 1 }).catch(() => null),
    ]);
    rememberPrefetch('groups-hub', { joined, invited });
  });
  void quiet(async () => {
    const [reports, appeals] = await Promise.all([
      reportService.getMyReports(),
      postService.getMyModerationAppeals().catch(() => []),
    ]);
    rememberPrefetch('support-inbox', { reports, appeals });
  });
  void quiet(async () => {
    const [devices, mfa] = await Promise.all([authService.getDevices(), authService.getMfaStatus()]);
    rememberPrefetch('security', { devices, mfa });
  });
  // Các hàm dưới đây tự lưu vào bộ nhớ đệm của userService mà trang Bạn bè đang dùng
  void quiet(() => userService.getFriends());
  void quiet(() => userService.getPendingRequests());
  void quiet(() => userService.getSuggestedFriends());
  if (opts.professional) {
    void quiet(async () => rememberPrefetch('creator-analytics:28d', await postService.getCreatorAnalytics('28d')));
  }
};
