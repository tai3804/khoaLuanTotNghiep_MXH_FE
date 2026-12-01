import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

export const NotFoundPage: React.FC = () => {
  const navigate = useNavigate();
  const { language } = useLanguage();
  const isEn = language === 'en';

  return (
    <main className="flex min-h-[70vh] flex-col items-center justify-center px-4 text-center">
      <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-[#3a3b3c] dark:text-[#b0b3b8]">
        <Compass className="h-10 w-10" aria-hidden="true" />
      </div>
      <h1 className="text-2xl font-extrabold text-gray-900 dark:text-[#e4e6eb]">
        {isEn ? 'Page not found' : 'Không tìm thấy trang'}
      </h1>
      <p className="mt-2 max-w-md text-sm text-gray-600 dark:text-[#b0b3b8]">
        {isEn
          ? 'The page you are looking for does not exist or was moved.'
          : 'Trang bạn tìm không tồn tại hoặc đã được di chuyển.'}
      </p>
      <button
        type="button"
        onClick={() => navigate('/')}
        className="mt-6 min-h-[44px] cursor-pointer rounded-lg bg-[#1877f2] px-6 text-sm font-bold text-white transition hover:bg-[#166fe5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1877f2]"
      >
        {isEn ? 'Back to home' : 'Về trang chủ'}
      </button>
    </main>
  );
};
