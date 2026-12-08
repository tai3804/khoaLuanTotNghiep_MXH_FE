import React from 'react';
import { Wand2, Check } from 'lucide-react';
import { UseCreatePostAiReturn } from './types';
import { useLanguage } from '../../../../context/LanguageContext';
import { AI_CARD_CLASS, AI_INPUT_CLASS, ActionButton, ChipGroup, ChipOption, FieldLabel, SmallButton } from './ui';

type AiEnhanceTabProps = Pick<
  UseCreatePostAiReturn,
  'draftText' | 'setDraftText' | 'style' | 'setStyle' | 'enhancedText' | 'isEnhancing' | 'handleEnhance' | 'handleApply'
>;

const STYLES: ChipOption[] = [
  { value: 'lịch sự, rõ ràng', vi: 'Rõ ràng', en: 'Clear' },
  { value: 'hào hứng, sôi nổi', vi: 'Sôi nổi', en: 'Lively' },
  { value: 'ngắn gọn, súc tích', vi: 'Súc tích', en: 'Concise' },
  { value: 'học thuật, chuyên nghiệp', vi: 'Chuyên nghiệp', en: 'Professional' },
  { value: 'tâm sự, nhẹ nhàng', vi: 'Nhẹ nhàng', en: 'Gentle' },
];

export const AiEnhanceTab: React.FC<AiEnhanceTabProps> = ({
  draftText,
  setDraftText,
  style,
  setStyle,
  enhancedText,
  isEnhancing,
  handleEnhance,
  handleApply,
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';

  return (
    <div className="space-y-3">
      <div>
        <FieldLabel>{isEn ? 'Text to polish' : 'Nội dung cần trau chuốt'}</FieldLabel>
        <textarea
          rows={3}
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          placeholder={isEn ? 'Type or paste your post here' : 'Nhập hoặc dán nội dung bài viết'}
          className={AI_INPUT_CLASS}
        />
      </div>

      <div>
        <FieldLabel>{isEn ? 'Writing style' : 'Phong cách'}</FieldLabel>
        <ChipGroup options={STYLES} value={style} onChange={setStyle} isEn={isEn} />
      </div>

      <ActionButton
        icon={Wand2}
        label={isEn ? 'Polish text' : 'Trau chuốt'}
        loadingLabel={isEn ? 'Polishing...' : 'Đang trau chuốt...'}
        loading={isEnhancing}
        disabled={!draftText.trim()}
        onClick={handleEnhance}
      />

      {enhancedText && (
        <div className={`${AI_CARD_CLASS} p-3 space-y-2`}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-gray-600 dark:text-[#b0b3b8]">
              {isEn ? 'Polished version' : 'Bản đã trau chuốt'}
            </span>
            <SmallButton
              icon={Check}
              variant="primary"
              label={isEn ? 'Apply' : 'Áp dụng'}
              onClick={() => handleApply(enhancedText)}
            />
          </div>
          <p className="text-[13px] leading-relaxed whitespace-pre-line text-gray-800 dark:text-[#e4e6eb]">
            {enhancedText}
          </p>
        </div>
      )}
    </div>
  );
};
