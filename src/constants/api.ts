/** Thời gian chờ mặc định cho mọi request API. */
export const API_TIMEOUT_MS = 10_000;

/** Thời gian chờ cho request đính kèm file (ảnh, video, tệp chat): 5 phút. */
export const UPLOAD_TIMEOUT_MS = 300_000;
/** Thời gian chờ cho request AI: server có thể thử lần lượt 2 model Gemini, mỗi model tới 15 giây. */
export const AI_TIMEOUT_MS = 60_000;
