import React, { RefObject, useState } from 'react';
import { Search, History, Hash, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Logo } from '../../common/Logo';

interface HeaderBrandSearchProps {
  searchRef: RefObject<HTMLDivElement | null>;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  showSearchResults: boolean;
  setShowSearchResults: (show: boolean) => void;
  searching?: boolean;
  /** Dữ liệu dùng để tạo gợi ý (tên người, tên nhóm khớp với chữ đang gõ) */
  searchResults: { users: any[]; posts?: any[]; groups?: any[] };
  language: string;
  t: (key: string) => string;
  onNavClick: (tab: string) => void;
  onNavigateProfile?: (userId?: string) => void;
  onTabChange?: (tab: string) => void;
}

const personName = (u: any, fallback: string) =>
  [u.lastName, u.middleName, u.firstName].filter(Boolean).join(' ').trim() || u.fullName || u.username || fallback;

export const HeaderBrandSearch: React.FC<HeaderBrandSearchProps> = ({
  searchRef,
  searchQuery,
  setSearchQuery,
  showSearchResults,
  setShowSearchResults,
  searchResults,
  language,
  t,
  onNavClick,
}) => {
  const navigate = useNavigate();
  const isEn = language === 'en';

  // Lịch sử tìm kiếm dùng chung với trang kết quả (SearchPage ghi vào cùng khóa 'search_history')
  const readHistory = (): string[] => {
    try {
      const raw = JSON.parse(localStorage.getItem('search_history') || '[]');
      return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  };
  const [history, setHistory] = useState<string[]>(readHistory);

  const removeHistoryItem = (keyword: string) => {
    const next = readHistory().filter((item) => item !== keyword);
    localStorage.setItem('search_history', JSON.stringify(next));
    setHistory(next);
  };

  const clearHistory = () => {
    localStorage.setItem('search_history', '[]');
    setHistory([]);
  };

  const goSearch = (keyword: string) => {
    const k = keyword.trim();
    if (!k) return;
    setSearchQuery(k);
    setShowSearchResults(false);
    navigate(`/search?q=${encodeURIComponent(k)}`);
  };

  const typed = searchQuery.trim();
  const typedLower = typed.toLocaleLowerCase();

  // Gợi ý 1: các lần tìm trước có chứa chuỗi đang gõ
  const historyHits = typed
    ? history.filter((h) => h.toLocaleLowerCase().includes(typedLower) && h.toLocaleLowerCase() !== typedLower).slice(0, 4)
    : [];

  // Gợi ý 2: tên người và nhóm khớp với chuỗi đang gõ (chỉ là chữ gợi ý, bấm vào mới tìm)
  const taken = new Set([typedLower, ...historyHits.map((h) => h.toLocaleLowerCase())]);
  const nameHits: { text: string; kind: 'person' | 'group' }[] = [];
  const pushName = (text: string, kind: 'person' | 'group') => {
    const key = text.toLocaleLowerCase();
    if (!text || taken.has(key)) return;
    taken.add(key);
    nameHits.push({ text, kind });
  };
  if (typed) {
    (searchResults.users || []).slice(0, 5).forEach((u) => pushName(personName(u, ''), 'person'));
    (searchResults.groups || []).slice(0, 3).forEach((g) => pushName(String(g.name || '').trim(), 'group'));
  }

  const handleSearchSubmit = () => goSearch(searchQuery);

  return (
    <div className="flex items-center space-x-2 sm:space-x-3 shrink-0">
      <Logo onClick={() => onNavClick('home')} size="sm" className="max-sm:[&>*:nth-child(2)]:hidden" />

      <div ref={searchRef} className="relative">
        <Search className="absolute left-3 top-2.5 w-4 h-4 text-gray-500 dark:text-[#b0b3b8]" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setShowSearchResults(true);
          }}
          onFocus={() => {
            setHistory(readHistory());
            setShowSearchResults(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleSearchSubmit();
            }
            if (e.key === 'Escape') setShowSearchResults(false);
          }}
          placeholder={t('nav.search') || 'Tìm kiếm...'}
          className="w-20 xs:w-28 sm:w-36 md:w-36 lg:w-56 xl:w-60 pl-8 sm:pl-9 pr-3 py-1.5 sm:py-2 text-xs sm:text-sm bg-gray-100 dark:bg-[#3a3b3c] text-gray-900 dark:text-[#e4e6eb] placeholder-gray-500 dark:placeholder-[#b0b3b8] rounded-full focus:outline-none focus:ring-1 focus:ring-[#2d88ff] focus:w-36 sm:focus:w-44 md:focus:w-48 lg:focus:w-64 transition-all duration-200"
        />

        {/* Khung gợi ý tìm kiếm (không hiện kết quả; kết quả đầy đủ nằm ở trang /search) */}
        {showSearchResults && (
          <div className="absolute top-12 left-0 w-72 sm:w-80 md:w-96 max-w-[calc(100vw-2rem)] bg-white dark:bg-[#242526] border border-gray-200 dark:border-[#393a3b] rounded-2xl shadow-xl z-50 overflow-hidden max-h-96 overflow-y-auto py-1.5">
            {!typed ? (
              <>
                <div className="px-3 pt-1 pb-1 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-gray-500 dark:text-[#b0b3b8]">
                    <History className="w-3.5 h-3.5" />
                    {isEn ? 'Recent searches' : 'Tìm kiếm gần đây'}
                  </span>
                  {history.length > 0 && (
                    <button onClick={clearHistory} className="text-xs font-semibold text-[#1877f2] dark:text-[#2d88ff] hover:underline cursor-pointer">
                      {isEn ? 'Clear all' : 'Xóa tất cả'}
                    </button>
                  )}
                </div>
                {history.length === 0 ? (
                  <p className="px-3 py-5 text-center text-xs text-gray-400 dark:text-[#b0b3b8]">
                    {isEn ? 'No search history yet. Type to get suggestions.' : 'Chưa có lịch sử tìm kiếm. Hãy nhập để nhận gợi ý.'}
                  </p>
                ) : (
                  history.slice(0, 8).map((item) => (
                    <div key={item} className="group flex items-center gap-2 px-2 mx-1 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] rounded-lg">
                      <button onClick={() => goSearch(item)} className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left cursor-pointer">
                        <span className="w-8 h-8 rounded-full bg-gray-100 dark:bg-[#3a3b3c] group-hover:bg-white dark:group-hover:bg-[#4e4f50] flex items-center justify-center shrink-0 text-gray-500">
                          {item.startsWith('#') ? <Hash className="w-4 h-4 text-blue-500" /> : <History className="w-4 h-4" />}
                        </span>
                        <span className="truncate text-sm text-gray-800 dark:text-[#e4e6eb]">{item}</span>
                      </button>
                      <button
                        onClick={() => removeHistoryItem(item)}
                        aria-label={isEn ? `Remove ${item}` : `Xóa ${item}`}
                        className="p-1 rounded-full text-gray-400 hover:text-red-500 hover:bg-gray-200 dark:hover:bg-[#4e4f50] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </>
            ) : (
              <div className="mx-1 space-y-0.5">
                {/* Tìm đúng chữ đang gõ */}
                <button
                  onClick={handleSearchSubmit}
                  className="w-full flex items-center gap-3 px-2 py-2 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] rounded-lg text-left cursor-pointer"
                >
                  <span className="w-8 h-8 rounded-full bg-[#1877f2] flex items-center justify-center shrink-0 text-white">
                    <Search className="w-4 h-4" />
                  </span>
                  <span className="truncate text-sm font-semibold text-[#1877f2] dark:text-[#2d88ff]">
                    {isEn ? `Search for "${typed}"` : `Tìm kiếm "${typed}"`}
                  </span>
                </button>

                {historyHits.map((item) => (
                  <button
                    key={`h-${item}`}
                    onClick={() => goSearch(item)}
                    className="w-full flex items-center gap-3 px-2 py-2 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] rounded-lg text-left cursor-pointer"
                  >
                    <span className="w-8 h-8 rounded-full bg-gray-100 dark:bg-[#3a3b3c] flex items-center justify-center shrink-0 text-gray-500">
                      <History className="w-4 h-4" />
                    </span>
                    <span className="truncate text-sm text-gray-800 dark:text-[#e4e6eb]">{item}</span>
                  </button>
                ))}

                {nameHits.map((hit) => (
                  <button
                    key={`${hit.kind}-${hit.text}`}
                    onClick={() => goSearch(hit.text)}
                    className="w-full flex items-center gap-3 px-2 py-2 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] rounded-lg text-left cursor-pointer"
                  >
                    <span className="w-8 h-8 rounded-full bg-gray-100 dark:bg-[#3a3b3c] flex items-center justify-center shrink-0 text-gray-500">
                      <Search className="w-4 h-4" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm text-gray-800 dark:text-[#e4e6eb]">{hit.text}</span>
                    <span className="shrink-0 text-[10px] font-semibold text-gray-400 dark:text-[#b0b3b8]">
                      {hit.kind === 'person' ? (isEn ? 'Person' : 'Người') : isEn ? 'Group' : 'Nhóm'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
