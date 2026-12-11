import type { NotificationItem } from '../types/notification';
import { hidePostLocally, unhidePostLocally } from './hiddenPosts';

/** Sự kiện cửa sổ: một bài vừa bị kiểm duyệt (tạm ẩn / gỡ bỏ), mọi nơi đang hiển thị bài đó phải tự ẩn đi. */
export const POST_MODERATED_HIDDEN_EVENT = 'post_moderated_hidden';

// Nhận diện bằng nội dung thông báo do hệ thống kiểm duyệt gửi (AI, kiểm duyệt viên, báo cáo cộng đồng).
const HIDDEN_PATTERN = /tạm ẩn|bị ẩn|gỡ bỏ|chờ kiểm duyệt|bị xóa|bị xoá|bị gỡ/i;
// Thông báo cùng chủ đề nhưng không phải ẩn bài: bài được hiển thị lại, hoàn điểm uy tín...
const RESTORED_PATTERN = /hiển thị lại|khôi phục|thu hồi|hoàn lại|điểm uy tín/i;

export type ModerationNoticeKind = 'hidden' | 'restored' | null;

export function classifyModerationNotice(notice: Pick<NotificationItem, 'type' | 'title' | 'content' | 'targetId'>): ModerationNoticeKind {
  if (notice.type !== 'SYSTEM' || !notice.targetId) return null;
  const text = `${notice.title ?? ''} ${notice.content ?? ''}`;
  if (RESTORED_PATTERN.test(text)) return /hiển thị lại|khôi phục/i.test(text) ? 'restored' : null;
  return HIDDEN_PATTERN.test(text) ? 'hidden' : null;
}

/**
 * Áp dụng thông báo kiểm duyệt lên giao diện: bài bị ẩn thì gỡ khỏi mọi danh sách đang xem ngay lập tức
 * (và nhớ trong phiên để không hiện lại khi bảng tin tải lại); bài được khôi phục thì cho phép hiện lại.
 */
export function applyModerationNotice(notice: NotificationItem): void {
  const kind = classifyModerationNotice(notice);
  if (!kind || !notice.targetId) return;
  if (kind === 'hidden') {
    hidePostLocally(notice.targetId);
    window.dispatchEvent(new CustomEvent(POST_MODERATED_HIDDEN_EVENT, { detail: { postId: notice.targetId } }));
  } else {
    unhidePostLocally(notice.targetId);
  }
}
