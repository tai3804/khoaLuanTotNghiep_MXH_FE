import React from 'react';
import { UserAvatar } from '../../common/UserAvatar';
import { useLanguage } from '../../../context/LanguageContext';
import { PendingFriendRequestItem } from './types';
import { ProfileLink } from '../../common/ProfileLink';

interface PendingFriendRequestsWidgetProps {
  requests: PendingFriendRequestItem[];
  onAccept: (id: string) => void;
  onReject: (id: string) => void;
}

export const PendingFriendRequestsWidget: React.FC<PendingFriendRequestsWidgetProps> = ({
  requests,
  onAccept,
  onReject,
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  if (!requests || requests.length === 0) return null;

  return (
    <div>
      <div className="flex items-center justify-between mb-2 px-1">
        <h3 className="text-gray-500 dark:text-[#b0b3b8] font-bold text-sm">
          {isEn ? 'Friend requests' : 'Lời mời kết bạn'} ({requests.length})
        </h3>
      </div>

      <div className="space-y-2">
        {requests.map((req) => (
          <div
            key={req.id}
            className="p-2.5 rounded-xl bg-white dark:bg-[#242526] border border-gray-200 dark:border-[#393a3b] shadow-xs flex items-start space-x-3 transition hover:border-gray-300 dark:hover:border-gray-600"
          >
            <ProfileLink userId={req.requesterId || req.userId}>
              <UserAvatar
                src={req.senderAvatar || req.avatar}
                alt={req.name || req.senderName || req.fullName}
                size="lg"
                className="w-11 h-11 rounded-full shrink-0"
              />
            </ProfileLink>
            <div className="flex-1 min-w-0">
              <h5 className="text-sm font-semibold text-gray-900 dark:text-[#e4e6eb] truncate">
                {req.name || req.senderName || req.fullName || (isEn ? 'KLTN Member' : 'Thành viên KLTN')}
              </h5>
              <div className="flex items-center space-x-2 mt-2">
                <button
                  type="button"
                  onClick={() => onAccept(req.id)}
                  className="flex-1 bg-[#1877f2] hover:bg-[#166fe5] text-white py-1.5 px-3 rounded-md text-xs font-semibold transition cursor-pointer shadow-xs active:scale-95"
                >
                  {isEn ? 'Confirm' : 'Xác nhận'}
                </button>
                <button
                  type="button"
                  onClick={() => onReject(req.id)}
                  className="flex-1 bg-gray-200 dark:bg-[#3a3b3c] hover:bg-gray-300 dark:hover:bg-[#4e4f50] text-gray-800 dark:text-[#e4e6eb] py-1.5 px-3 rounded-md text-xs font-semibold transition cursor-pointer active:scale-95"
                >
                  {isEn ? 'Delete' : 'Xóa'}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
      <hr className="border-gray-200 dark:border-[#393a3b] mt-4" />
    </div>
  );
};
