import React from 'react';
import { ShieldCheck, AlertTriangle, CheckCircle } from 'lucide-react';
import { UseCreatePostAiReturn } from './types';
import { useLanguage } from '../../../../context/LanguageContext';
import { AI_CARD_CLASS, ActionButton, Hint } from './ui';

type AiSafetyCheckTabProps = Pick<
  UseCreatePostAiReturn,
  'checkResult' | 'isChecking' | 'handleCheck'
> & {
  hasContent: boolean;
};

const SEVERITY_LABELS: Record<string, { vi: string; en: string }> = {
  LOW: { vi: 'Thấp', en: 'Low' },
  MEDIUM: { vi: 'Trung bình', en: 'Medium' },
  HIGH: { vi: 'Cao', en: 'High' },
  CRITICAL: { vi: 'Nghiêm trọng', en: 'Critical' },
};

export const AiSafetyCheckTab: React.FC<AiSafetyCheckTabProps> = ({
  checkResult,
  isChecking,
  handleCheck,
  hasContent,
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const severity = SEVERITY_LABELS[checkResult?.severity || 'LOW'] ?? SEVERITY_LABELS.LOW;

  return (
    <div className="space-y-3">
      <Hint>
        {isEn
          ? 'Check for offensive, harassing or hateful language before you post.'
          : 'Kiểm tra từ ngữ xúc phạm, quấy rối hoặc thù ghét trước khi đăng.'}
        {!hasContent && (isEn ? ' Write something first.' : ' Hãy nhập nội dung bài viết trước.')}
      </Hint>

      <ActionButton
        icon={ShieldCheck}
        label={isEn ? 'Check safety' : 'Kiểm tra an toàn'}
        loadingLabel={isEn ? 'Checking...' : 'Đang kiểm tra...'}
        loading={isChecking}
        disabled={!hasContent}
        onClick={handleCheck}
      />

      {checkResult && (
        <div className={`${AI_CARD_CLASS} p-3 space-y-2`}>
          <div className="flex items-start gap-2">
            {checkResult.isToxic ? (
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-500" />
            ) : (
              <CheckCircle className="w-4 h-4 mt-0.5 shrink-0 text-green-500" />
            )}
            <div className="space-y-1">
              <p className="text-[13px] font-semibold text-gray-900 dark:text-[#e4e6eb]">
                {checkResult.isToxic
                  ? isEn ? 'This may break community standards' : 'Nội dung có thể vi phạm chuẩn mực'
                  : isEn ? 'No problems found' : 'Không phát hiện vi phạm'}
              </p>
              {checkResult.reason && <Hint>{checkResult.reason}</Hint>}
              {checkResult.isToxic && (
                <Hint>
                  {isEn ? 'Severity' : 'Mức độ'}: <span className="font-semibold">{isEn ? severity.en : severity.vi}</span>
                </Hint>
              )}
            </div>
          </div>

          {checkResult.extractedKeywords?.length > 0 && (
            <div className="pt-2 border-t border-gray-100 dark:border-[#393a3b] flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-gray-500 dark:text-[#b0b3b8]">
                {isEn ? 'Words to review:' : 'Từ ngữ cần xem lại:'}
              </span>
              {checkResult.extractedKeywords.map((keyword, i) => (
                <span key={i} className="px-2 py-0.5 rounded-md text-xs bg-red-500/10 text-red-600 dark:text-red-400">
                  {keyword}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
