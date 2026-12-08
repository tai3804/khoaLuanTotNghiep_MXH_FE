import { InterestAction, InterestRecommendation } from '../../services/interestMapService';

const REASON_LABEL: Record<string, string> = {
  friend: 'Bài của bạn bè',
  following: 'Từ người bạn đang theo dõi',
  group: 'Từ nhóm bạn tham gia',
  interacted: 'Từ tác giả bạn hay tương tác',
  collaborative: 'Người có sở thích giống bạn cũng quan tâm',
  content: 'Giống các bài bạn từng quan tâm',
  popular: 'Đang được nhiều người quan tâm',
  recent: 'Bài mới',
};

/** Lý do một bài được bảng tin ưu tiên (đúng lý do thuật toán xếp hạng trả về), dùng chung cho sơ đồ và danh sách. */
export const recommendReason = (r: InterestRecommendation) => {
  const why = r.reason === 'search' ? `Vì bạn vừa tìm “${r.query ?? ''}”` : REASON_LABEL[r.reason] ?? 'Gợi ý cho bạn';
  const content =
    r.similarity == null
      ? ''
      : ` · giống vector sở thích ${r.similarity.toFixed(3)}${r.boost > 0 ? ` (cộng ${(r.boost * 100).toFixed(0)}% điểm nội dung)` : ''}`;
  return `${why} · hạng #${r.rank} · điểm ${r.score.toFixed(2)}${content}`;
};

export const ACTION_LABEL: Record<InterestAction, string> = {
  REACTION: 'Thích',
  COMMENT: 'Bình luận',
  SHARE: 'Chia sẻ',
  SEARCH: 'Tìm kiếm',
};

export const timeAgo = (iso: string | null | undefined) => {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return 'vừa xong';
  if (s < 3600) return `${Math.floor(s / 60)} phút trước`;
  if (s < 86400) return `${Math.floor(s / 3600)} giờ trước`;
  return `${Math.floor(s / 86400)} ngày trước`;
};
