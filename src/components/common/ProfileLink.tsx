import React from 'react';
import { Link } from 'react-router-dom';

interface ProfileLinkProps {
  userId?: string | null;
  /** Đóng hộp thoại/menu đang chứa ảnh đại diện trước khi chuyển trang */
  onNavigate?: () => void;
  children: React.ReactNode;
}

/** Bọc quanh ảnh đại diện: bấm vào là mở trang cá nhân, không kích hoạt hành động của dòng/thẻ chứa nó. */
export const ProfileLink: React.FC<ProfileLinkProps> = ({ userId, onNavigate, children }) => {
  if (!userId) return <>{children}</>;
  return (
    <Link
      to={userId === 'me' ? '/profile' : `/profile/${userId}`}
      onClick={(e) => {
        e.stopPropagation();
        onNavigate?.();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }}
      aria-label="Xem trang cá nhân"
      className="inline-flex shrink-0 rounded-full cursor-pointer"
    >
      {children}
    </Link>
  );
};
