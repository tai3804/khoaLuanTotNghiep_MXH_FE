/** Thời gian chờ mặc định cho mọi request API. */
export const API_TIMEOUT_MS = 10_000;

/**
 * Thời gian chờ cho các bước đăng ký (gửi OTP, xác thực OTP, tạo tài khoản): các bước này chạm Redis, cơ sở dữ liệu và
 * hàng đợi sự kiện nên chậm hơn request thường, nhất là khi máy chủ vừa khởi động hoặc mạng yếu.
 */
export const AUTH_FLOW_TIMEOUT_MS = 20_000;

/** Thời gian chờ cho request đính kèm file (ảnh, video, tệp chat): 5 phút. */
export const UPLOAD_TIMEOUT_MS = 300_000;
/** Thời gian chờ cho request AI: server có thể thử lần lượt 2 model Gemini, mỗi model tới 15 giây. */
export const AI_TIMEOUT_MS = 60_000;
