import React from 'react';
import { Sparkles, Check } from 'lucide-react';
import { UseCreatePostAiReturn } from './types';
import { useLanguage } from '../../../../context/LanguageContext';
import { AI_CARD_CLASS, AI_INPUT_CLASS, ActionButton, ChipGroup, ChipOption, FieldLabel, SmallButton } from './ui';

type AiCaptionTabProps = Pick<
  UseCreatePostAiReturn,
  'topic' | 'setTopic' | 'tone' | 'setTone' | 'suggestions' | 'isSuggesting' | 'handleSuggest' | 'handleApply'
> & {
  /** Bài viết đã có nội dung: có thể gợi ý dù chưa nhập chủ đề */
  hasContent: boolean;
};

const TONES: ChipOption[] = [
  { value: 'tự nhiên, gần gũi', vi: 'Tự nhiên', en: 'Natural' },
  { value: 'hài hước, dí dỏm', vi: 'Hài hước', en: 'Humorous' },
  { value: 'truyền cảm hứng, tích cực', vi: 'Truyền cảm hứng', en: 'Inspiring' },
  { value: 'chuyên nghiệp, trang trọng', vi: 'Trang trọng', en: 'Formal' },
  { value: 'ngắn gọn, ấn tượng', vi: 'Ngắn gọn', en: 'Short' },
];

export const AiCaptionTab: React.FC<AiCaptionTabProps> = ({
  topic,
  setTopic,
  tone,
  setTone,
  suggestions,
  isSuggesting,
  handleSuggest,
  handleApply,
  hasContent,
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';

  return (
    <div className="space-y-3">
      <div>
        <FieldLabel>{isEn ? 'Topic or idea' : 'Chủ đề hoặc ý tưởng'}</FieldLabel>
        <input
          type="text"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder={isEn ? 'e.g. Finishing my graduation project' : 'Ví dụ: Hoàn thành đồ án tốt nghiệp'}
          className={AI_INPUT_CLASS}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleSuggest();
            }
          }}
        />
      </div>

      <div>
        <FieldLabel>{isEn ? 'Tone' : 'Giọng điệu'}</FieldLabel>
        <ChipGroup options={TONES} value={tone} onChange={setTone} isEn={isEn} />
      </div>

      <ActionButton
        icon={Sparkles}
        label={isEn ? 'Suggest 3 captions' : 'Tạo 3 gợi ý'}
        loadingLabel={isEn ? 'Writing suggestions...' : 'Đang tạo gợi ý...'}
        loading={isSuggesting}
        disabled={!topic.trim() && !hasContent}
        onClick={handleSuggest}
      />

      {suggestions.length > 0 && (
        <div className="space-y-2">
          <FieldLabel>{isEn ? 'Suggestions' : 'Gợi ý'}</FieldLabel>
          {suggestions.map((suggestion, idx) => (
            <div key={idx} className={`${AI_CARD_CLASS} p-3 flex items-start gap-2`}>
              <p className="flex-1 text-[13px] leading-relaxed whitespace-pre-line text-gray-800 dark:text-[#e4e6eb]">
                {suggestion}
              </p>
              <SmallButton icon={Check} label={isEn ? 'Use' : 'Dùng'} onClick={() => handleApply(suggestion)} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
