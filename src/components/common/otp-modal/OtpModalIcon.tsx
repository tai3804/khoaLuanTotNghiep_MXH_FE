import React from 'react';
import { KeyRound } from 'lucide-react';

export const OtpModalIcon: React.FC = () => {
  return (
    <div className="w-12 h-12 rounded-2xl bg-[#1877f2]/10 text-[#1877f2] dark:text-[#4599ff] flex items-center justify-center mb-4">
      <KeyRound className="w-6 h-6" />
    </div>
  );
};
