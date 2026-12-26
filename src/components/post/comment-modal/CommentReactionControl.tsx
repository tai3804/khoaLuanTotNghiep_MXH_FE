import React from 'react';
import { Comment } from '../../../types';

const REACTION_EMOJIS = ['👍', '❤️', '😆', '😮', '😢', '😡'];

interface Props {
  comment: Comment;
  onReact?: (commentId: string, emoji: string) => void;
  likeLabel: string;
}

/** Nút "Thích" của bình luận: bấm để thích/bỏ thích, rê chuột vào để chọn cảm xúc khác. */
export const CommentReactionButton: React.FC<Props> = ({ comment, onReact, likeLabel }) => {
  const mine = comment.myReaction || null;
  if (!onReact) {
    return <button className="hover:underline hover:text-[#2d88ff] cursor-pointer">{likeLabel}</button>;
  }
  return (
    <span className="relative group/react inline-flex">
      <button
        type="button"
        onClick={() => onReact(comment.id, mine || '👍')}
        className={`hover:underline cursor-pointer ${mine ? 'text-[#2d88ff]' : 'hover:text-[#2d88ff]'}`}
      >
        {mine ? `${mine} ${likeLabel}` : likeLabel}
      </button>
      {/* Khoảng đệm pb-1 giữ cho popup không tắt khi chuột đi từ nút lên thanh cảm xúc */}
      <span className="absolute bottom-full left-0 hidden group-hover/react:flex pb-1 z-20">
        <span className="flex gap-0.5 bg-white dark:bg-[#242526] rounded-full shadow-lg border border-gray-100 dark:border-[#3e4042] px-1.5 py-1">
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onReact(comment.id, emoji)}
              className={`text-base leading-none px-0.5 rounded-full hover:scale-125 transition cursor-pointer ${mine === emoji ? 'bg-blue-100 dark:bg-blue-500/20' : ''}`}
            >
              {emoji}
            </button>
          ))}
        </span>
      </span>
    </span>
  );
};

/** Các cảm xúc đã thả kèm tổng số, hiện cạnh thời gian của bình luận. */
export const CommentReactionSummary: React.FC<{ comment: Comment }> = ({ comment }) => {
  const entries = Object.entries(comment.reactions || {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return null;
  const total = entries.reduce((sum, [, n]) => sum + n, 0);
  return (
    <span className="inline-flex items-center gap-0.5 rounded-full bg-white dark:bg-[#3a3b3c] border border-gray-200 dark:border-[#4e4f50] px-1.5 py-0.5 shadow-xs">
      {entries.slice(0, 3).map(([emoji]) => (
        <span key={emoji} className="text-[11px] leading-none">{emoji}</span>
      ))}
      <span className="text-[10px] font-semibold text-gray-600 dark:text-[#e4e6eb] ml-0.5">{total}</span>
    </span>
  );
};
