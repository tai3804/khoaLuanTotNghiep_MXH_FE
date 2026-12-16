/** Lấy thông báo lỗi do backend trả về (ApiResponse.message); không có thì dùng câu mặc định. */
export const getApiErrorMessage = (err: unknown, fallback: string): string => {
  const e = err as { response?: { data?: { message?: unknown } }; message?: unknown } | null;
  const fromServer = e?.response?.data?.message;
  if (typeof fromServer === 'string' && fromServer.trim()) return fromServer.trim();
  return fallback;
};

/**
 * Thông báo lỗi cho luồng đăng ký/đăng nhập: ưu tiên lời của máy chủ, còn mất kết nối hoặc quá thời gian chờ thì nói rõ
 * bằng tiếng Việt (không để lộ chuỗi kỹ thuật kiểu "timeout of 10000ms exceeded" của axios).
 */
export const getAuthFlowErrorMessage = (err: unknown, fallback: string): string => {
  const { response, code, message } = (err ?? {}) as { response?: unknown; code?: string; message?: string };
  const fromServer = getApiErrorMessage(err, '');
  if (fromServer) return fromServer;
  if (!response && (code === 'ECONNABORTED' || code === 'ETIMEDOUT' || /timeout/i.test(message || ''))) {
    return 'Máy chủ phản hồi quá chậm. Vui lòng đợi một chút rồi thử lại.';
  }
  if (!response && (code === 'ERR_NETWORK' || message === 'Network Error')) {
    return 'Không kết nối được tới máy chủ. Vui lòng kiểm tra mạng rồi thử lại.';
  }
  return fallback;
};

/**
 * Thông báo lỗi của các tính năng AI, kèm mã HTTP nếu có (ví dụ "Lỗi 400: Không kết nối được tới mô hình AI...").
 * Dùng thay cho kết quả mặc định: tính năng AI lỗi thì báo lỗi, không hiển thị nội dung soạn sẵn.
 */
export const formatAiError = (err: unknown): string => {
  const { response, code } = (err ?? {}) as { response?: { status?: number }; code?: string };
  // Không có phản hồi từ máy chủ: không đưa thông báo kỹ thuật của axios ra cho người dùng
  if (!response && code === 'ECONNABORTED') return 'AI phản hồi quá lâu. Vui lòng thử lại sau ít phút.';
  if (!response && code === 'ERR_NETWORK') return 'Không kết nối được tới máy chủ. Vui lòng kiểm tra mạng rồi thử lại.';
  const status = response?.status;
  const detail = getApiErrorMessage(
    err,
    err instanceof Error && err.message ? err.message : 'Không gửi được yêu cầu tới máy chủ.'
  );
  return status ? `Lỗi ${status}: ${detail}` : `Lỗi: ${detail}`;
};
