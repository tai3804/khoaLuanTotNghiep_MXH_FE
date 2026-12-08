import React from 'react';
import { BarChart3 } from 'lucide-react';
import { UseCreatePostAiReturn } from './types';
import { useLanguage } from '../../../../context/LanguageContext';
import { AI_CARD_CLASS, ActionButton, FieldLabel, Hint } from './ui';

type AiPostAnalyzerTabProps = Pick<
  UseCreatePostAiReturn,
  'analysisResult' | 'isAnalyzing' | 'handleAnalyze'
> & {
  hasContent: boolean;
};

export const AiPostAnalyzerTab: React.FC<AiPostAnalyzerTabProps> = ({
  analysisResult,
  isAnalyzing,
  handleAnalyze,
  hasContent,
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';

  const score = analysisResult?.engagementScore ?? 0;
  const scoreLabel =
    score >= 80 ? (isEn ? 'Very high' : 'Rất cao') : score >= 65 ? (isEn ? 'Good' : 'Khá tốt') : isEn ? 'Average' : 'Trung bình';
  const sentimentLabel =
    analysisResult?.sentiment === 'POSITIVE'
      ? isEn ? 'Positive' : 'Tích cực'
      : analysisResult?.sentiment === 'NEGATIVE'
      ? isEn ? 'Negative' : 'Tiêu cực'
      : isEn ? 'Neutral' : 'Trung tính';

  return (
    <div className="space-y-3">
      <Hint>
        {isEn
          ? 'AI reads the mood of your post, estimates its engagement and suggests improvements.'
          : 'AI nhận định cảm xúc của bài viết, ước tính mức độ tương tác và gợi ý cách cải thiện.'}
        {!hasContent && (isEn ? ' Write something first.' : ' Hãy nhập nội dung bài viết trước.')}
      </Hint>

      <ActionButton
        icon={BarChart3}
        label={isEn ? 'Analyze post' : 'Phân tích bài viết'}
        loadingLabel={isEn ? 'Analyzing...' : 'Đang phân tích...'}
        loading={isAnalyzing}
        disabled={!hasContent}
        onClick={handleAnalyze}
      />

      {analysisResult && (
        <div className={`${AI_CARD_CLASS} p-3 space-y-3`}>
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-gray-600 dark:text-[#b0b3b8]">
                {isEn ? 'Estimated engagement' : 'Mức tương tác dự kiến'}
              </span>
              <span className="text-[13px] font-bold text-gray-900 dark:text-[#e4e6eb]">
                {score}/100 · {scoreLabel}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 rounded-full bg-gray-100 dark:bg-[#3a3b3c] overflow-hidden">
              <div className="h-full rounded-full bg-[#1877f2]" style={{ width: `${Math.min(100, Math.max(0, score))}%` }} />
            </div>
          </div>

          <dl className="text-[13px] space-y-1">
            <div className="flex justify-between gap-3">
              <dt className="text-gray-500 dark:text-[#b0b3b8]">{isEn ? 'Sentiment' : 'Cảm xúc'}</dt>
              <dd className="font-semibold text-gray-800 dark:text-[#e4e6eb] text-right">{sentimentLabel}</dd>
            </div>
            {analysisResult.vibe && (
              <div className="flex justify-between gap-3">
                <dt className="text-gray-500 dark:text-[#b0b3b8]">{isEn ? 'Vibe' : 'Sắc thái'}</dt>
                <dd className="font-semibold text-gray-800 dark:text-[#e4e6eb] text-right">{analysisResult.vibe}</dd>
              </div>
            )}
          </dl>

          {analysisResult.suggestions?.length > 0 && (
            <div className="pt-2 border-t border-gray-100 dark:border-[#393a3b]">
              <FieldLabel>{isEn ? 'How to improve' : 'Gợi ý cải thiện'}</FieldLabel>
              <ul className="list-disc pl-4 space-y-1 text-xs leading-relaxed text-gray-700 dark:text-[#d0d3d8]">
                {analysisResult.suggestions.map((suggestion, i) => (
                  <li key={i}>{suggestion}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
