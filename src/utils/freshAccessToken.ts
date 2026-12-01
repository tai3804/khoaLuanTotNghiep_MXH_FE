import { store } from '../store/store';
import { authService } from '../services/authService';

const readExpiryMs = (token: string): number | null => {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
};

/**
 * Access token còn dùng được cho khung CONNECT của STOMP.
 *
 * Access token chỉ sống vài phút và redux chỉ được làm mới khi một request HTTP gặp 401. Nếu một kênh WebSocket tự nối lại
 * (rớt mạng, tắt màn hình...) mà chỉ đọc token trong store thì có thể gửi token đã hết hạn; server từ chối và vòng thử lại
 * lặp mãi cho tới khi có một request HTTP nào đó làm mới token. Hàm này tự làm mới khi token sắp hoặc đã hết hạn.
 */
export const getFreshAccessToken = async (minRemainingMs = 30_000): Promise<string | null> => {
  const current = store.getState().auth.accessToken;
  const expiresAt = current ? readExpiryMs(current) : null;
  if (current && (expiresAt === null || expiresAt - Date.now() > minRemainingMs)) return current;

  try {
    const refreshed = await authService.refreshToken();
    // refreshAccessToken (tokenRefresh.ts) đã lưu access token mới vào store
    if (refreshed) return refreshed;
  } catch {
    // Hết phiên thật sự sẽ do nơi xử lý 401 chung quyết định; ở đây để STOMP thử lại.
  }
  return current;
};
