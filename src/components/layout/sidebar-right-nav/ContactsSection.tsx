import React from 'react';
import { Search, MoreHorizontal, UserX } from 'lucide-react';
import { ChatUser } from '../../../components/chat/chat-box';
import { UserAvatar } from '../../common/UserAvatar';
import { useLanguage } from '../../../context/LanguageContext';
import { ProfileLink } from '../../common/ProfileLink';

interface ContactsSectionProps {
  t: (key: string) => string;
  loading: boolean;
  showSearchInput: boolean;
  setShowSearchInput: (show: boolean | ((prev: boolean) => boolean)) => void;
  contactSearch: string;
  setContactSearch: (search: string) => void;
  filteredContacts: ChatUser[];
  onSelectChatUser?: (user: ChatUser) => void;
}

export const ContactsSection: React.FC<ContactsSectionProps> = ({
  t,
  loading,
  showSearchInput,
  setShowSearchInput,
  contactSearch,
  setContactSearch,
  filteredContacts,
  onSelectChatUser,
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5 px-1">
        <h3 className="text-gray-500 dark:text-[#b0b3b8] font-bold text-sm">
          {t('contacts') || (isEn ? 'Contacts' : 'Người liên hệ')}
        </h3>
        <div className="flex items-center space-x-1 text-gray-500 dark:text-[#b0b3b8]">
          <button
            onClick={() => setShowSearchInput((prev) => !prev)}
            className="hover:bg-gray-200 dark:hover:bg-[#3a3b3c] p-1.5 rounded-full transition cursor-pointer"
            title={isEn ? 'Search contacts' : 'Tìm người liên hệ'}
          >
            <Search className="w-4 h-4" />
          </button>
          <button className="hover:bg-gray-200 dark:hover:bg-[#3a3b3c] p-1.5 rounded-full transition cursor-pointer" title={isEn ? 'Options' : 'Tùy chọn'}>
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Contact search input */}
      {showSearchInput && (
        <div className="mb-2">
          <input
            type="text"
            value={contactSearch}
            onChange={(e) => setContactSearch(e.target.value)}
            placeholder={isEn ? 'Search friends...' : 'Tìm bạn bè...'}
            className="w-full bg-white dark:bg-[#3a3b3c] text-gray-900 dark:text-[#e4e6eb] placeholder-gray-400 dark:placeholder-[#b0b3b8] text-xs px-3 py-1.5 rounded-full border border-gray-200 dark:border-transparent focus:outline-none focus:ring-1 focus:ring-[#2d88ff]"
          />
        </div>
      )}

      {loading ? (
        <div className="text-center py-6 text-xs text-gray-400">{isEn ? 'Loading friends...' : 'Đang tải danh sách bạn bè...'}</div>
      ) : filteredContacts.length === 0 ? (
        <div className="p-4 bg-white dark:bg-[#242526] rounded-2xl border border-gray-200 dark:border-[#393a3b] text-center space-y-1.5">
          <UserX className="w-8 h-8 text-gray-300 dark:text-gray-600 mx-auto" />
          <p className="text-xs text-gray-700 dark:text-[#e4e6eb] font-semibold">{isEn ? 'No contacts yet' : 'Chưa có người liên hệ'}</p>
          <p className="text-[11px] text-gray-400 dark:text-[#b0b3b8]">
            {isEn ? 'When you become friends with other users, they will appear here.' : 'Khi bạn kết bạn với người dùng khác trong hệ thống, họ sẽ xuất hiện tại đây.'}
          </p>
        </div>
      ) : (
        <div className="space-y-0.5">
          {filteredContacts.map((contact) => (
            <div
              key={contact.id}
              onClick={() => onSelectChatUser && onSelectChatUser({
                ...contact,
                id: contact.userId || contact.id,
                userId: contact.userId || contact.id,
              })}
              className="flex items-center space-x-3 px-2 py-1.5 rounded-xl hover:bg-gray-200/60 dark:hover:bg-[#3a3b3c]/60 cursor-pointer transition group"
            >
              <div className="relative shrink-0">
                <ProfileLink userId={contact.userId || contact.id}>
                  <UserAvatar src={contact.avatar} alt={contact.name} size="sm" className="w-9 h-9 rounded-full" />
                </ProfileLink>
                {contact.online && (
                  <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-green-500 border-2 border-white dark:border-[#242526] rounded-full" />
                )}
              </div>
              <span className="text-sm font-medium text-gray-900 dark:text-[#e4e6eb] truncate">
                {contact.name}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
