import React from 'react';
import { Sparkles, Wand2, Hash, ShieldCheck, BarChart3, PenLine, X } from 'lucide-react';
import { CreatePostAiAssistantProps, AiTab } from './types';
import { useCreatePostAi } from './useCreatePostAi';
import { AiCaptionTab } from './AiCaptionTab';
import { AiEnhanceTab } from './AiEnhanceTab';
import { AiHashtagsTab } from './AiHashtagsTab';
import { AiSafetyCheckTab } from './AiSafetyCheckTab';
import { AiPostAnalyzerTab } from './AiPostAnalyzerTab';
import { useLanguage } from '../../../../context/LanguageContext';

const TABS: { id: AiTab; icon: typeof Sparkles; vi: string; en: string }[] = [
  { id: 'suggest', icon: PenLine, vi: 'Caption', en: 'Caption' },
  { id: 'enhance', icon: Wand2, vi: 'Trau chuốt', en: 'Polish' },
  { id: 'hashtags', icon: Hash, vi: 'Hashtag', en: 'Hashtags' },
  { id: 'analyze', icon: BarChart3, vi: 'Lan tỏa', en: 'Reach' },
  { id: 'check', icon: ShieldCheck, vi: 'An toàn', en: 'Safety' },
];

export const CreatePostAiAssistant: React.FC<CreatePostAiAssistantProps> = ({
  currentContent,
  onApplyContent,
  onClose,
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const {
    tab,
    setTab,
    topic,
    setTopic,
    tone,
    setTone,
    suggestions,
    isSuggesting,
    handleSuggest,
    hashtags,
    isGeneratingHashtags,
    handleGenerateHashtags,
    style,
    setStyle,
    draftText,
    setDraftText,
    enhancedText,
    isEnhancing,
    handleEnhance,
    checkResult,
    isChecking,
    handleCheck,
    analysisResult,
    isAnalyzing,
    handleAnalyze,
    handleApply,
    handleAppendHashtags,
  } = useCreatePostAi({ currentContent, onApplyContent });

  return (
    <div className="border border-gray-200 dark:border-[#393a3b] bg-gray-50 dark:bg-[#242526] rounded-xl overflow-hidden">
      <div className="flex items-center justify-between pl-3 pr-2 py-2">
        <div className="flex items-center gap-1.5 text-[13px] font-bold text-gray-900 dark:text-[#e4e6eb]">
          <Sparkles className="w-4 h-4 text-[#1877f2] dark:text-[#4599ff]" />
          <span>{isEn ? 'AI assistant' : 'Trợ lý AI'}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 p-1 rounded-full hover:bg-gray-200 dark:hover:bg-[#3a3b3c] transition-colors cursor-pointer"
          title={isEn ? 'Close AI assistant' : 'Đóng trợ lý AI'}
          aria-label={isEn ? 'Close AI assistant' : 'Đóng trợ lý AI'}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Chia đều 5 cột để không tab nào bị đẩy ra ngoài khung */}
      <div role="tablist" className="grid grid-cols-5 border-b border-gray-200 dark:border-[#393a3b]">
        {TABS.map(({ id, icon: Icon, vi, en }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`flex flex-col items-center gap-1 px-1 py-2 border-b-2 -mb-px text-[11px] font-semibold transition-colors cursor-pointer ${
              tab === id
                ? 'border-[#1877f2] text-[#1877f2] dark:text-[#4599ff]'
                : 'border-transparent text-gray-500 dark:text-[#b0b3b8] hover:bg-gray-100 dark:hover:bg-[#3a3b3c]'
            }`}
          >
            <Icon className="w-4 h-4" />
            <span className="truncate max-w-full">{isEn ? en : vi}</span>
          </button>
        ))}
      </div>

      {/* min-height cố định để khung không giật khi đổi tab */}
      <div className="p-3 min-h-[220px]">
        {tab === 'suggest' && (
          <AiCaptionTab
            topic={topic}
            setTopic={setTopic}
            tone={tone}
            setTone={setTone}
            suggestions={suggestions}
            isSuggesting={isSuggesting}
            handleSuggest={handleSuggest}
            handleApply={handleApply}
            hasContent={Boolean(currentContent.trim())}
          />
        )}

        {tab === 'enhance' && (
          <AiEnhanceTab
            draftText={draftText}
            setDraftText={setDraftText}
            style={style}
            setStyle={setStyle}
            enhancedText={enhancedText}
            isEnhancing={isEnhancing}
            handleEnhance={handleEnhance}
            handleApply={handleApply}
          />
        )}

        {tab === 'hashtags' && (
          <AiHashtagsTab
            draftText={draftText}
            setDraftText={setDraftText}
            hashtags={hashtags}
            isGeneratingHashtags={isGeneratingHashtags}
            handleGenerateHashtags={handleGenerateHashtags}
            handleAppendHashtags={handleAppendHashtags}
          />
        )}

        {tab === 'analyze' && (
          <AiPostAnalyzerTab
            analysisResult={analysisResult}
            isAnalyzing={isAnalyzing}
            handleAnalyze={handleAnalyze}
            hasContent={Boolean(draftText.trim() || currentContent.trim())}
          />
        )}

        {tab === 'check' && (
          <AiSafetyCheckTab
            checkResult={checkResult}
            isChecking={isChecking}
            handleCheck={handleCheck}
            hasContent={Boolean(currentContent.trim())}
          />
        )}
      </div>
    </div>
  );
};

export default CreatePostAiAssistant;
