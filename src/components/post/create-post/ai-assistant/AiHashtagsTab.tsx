import React, { useState } from 'react';
import { Hash, Plus, Copy, Check } from 'lucide-react';
import { UseCreatePostAiReturn } from './types';
import { useLanguage } from '../../../../context/LanguageContext';
import { AI_CARD_CLASS, AI_INPUT_CLASS, ActionButton, FieldLabel, SmallButton } from './ui';

type AiHashtagsTabProps = Pick<
  UseCreatePostAiReturn,
  'draftText' | 'setDraftText' | 'hashtags' | 'isGeneratingHashtags' | 'handleGenerateHashtags' | 'handleAppendHashtags'
>;

export const AiHashtagsTab: React.FC<AiHashtagsTabProps> = ({
  draftText,
  setDraftText,
  hashtags,
  isGeneratingHashtags,
  handleGenerateHashtags,
  handleAppendHashtags,
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const [copied, setCopied] = useState(false);

  const handleCopyAll = () => {
    if (hashtags.length === 0) return;
    navigator.clipboard.writeText(hashtags.join(' '));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-3">
      <div>
        <FieldLabel>{isEn ? 'Post content or topic' : 'Nội dung hoặc chủ đề'}</FieldLabel>
        <textarea
          rows={3}
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          placeholder={isEn ? 'Describe your post' : 'Nhập nội dung bài viết để gợi ý hashtag'}
          className={AI_INPUT_CLASS}
        />
      </div>

      <ActionButton
        icon={Hash}
        label={isEn ? 'Suggest 6 hashtags' : 'Gợi ý 6 hashtag'}
        loadingLabel={isEn ? 'Finding hashtags...' : 'Đang tìm hashtag...'}
        loading={isGeneratingHashtags}
        disabled={!draftText.trim()}
        onClick={handleGenerateHashtags}
      />

      {hashtags.length > 0 && (
        <div className={`${AI_CARD_CLASS} p-3 space-y-2.5`}>
          <div className="flex flex-wrap gap-1.5">
            {hashtags.map((tag, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleAppendHashtags([tag])}
                className="px-3 py-1 rounded-full border border-gray-200 dark:border-[#3e4042] text-xs font-medium text-[#1877f2] dark:text-[#4599ff] hover:bg-[#1877f2]/10 flex items-center gap-1 transition-colors cursor-pointer"
                title={isEn ? 'Add this hashtag to the post' : 'Chèn hashtag này vào bài viết'}
              >
                <span>{tag}</span>
                <Plus className="w-3 h-3 opacity-60" />
              </button>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-gray-100 dark:border-[#393a3b]">
            <SmallButton
              icon={copied ? Check : Copy}
              label={copied ? (isEn ? 'Copied' : 'Đã sao chép') : isEn ? 'Copy' : 'Sao chép'}
              onClick={handleCopyAll}
            />
            <SmallButton
              icon={Plus}
              variant="primary"
              label={isEn ? 'Add all' : 'Chèn tất cả'}
              onClick={() => handleAppendHashtags()}
            />
          </div>
        </div>
      )}
    </div>
  );
};
