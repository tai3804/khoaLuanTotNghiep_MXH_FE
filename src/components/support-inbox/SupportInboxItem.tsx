import React from 'react';
import { RotateCcw } from 'lucide-react';
import { SubmittedReport } from '../../services/reportService';

interface SupportInboxItemProps {
  report: SubmittedReport;
  onOpenAppeal: (reportId: string) => void;
}

const reasonLabels: Record<string, string> = {
  SPAM: 'Spam & Quảng cáo',
  HARASSMENT: 'Quấy rối / Đe dọa',
  HATE_SPEECH: 'Ngôn từ thù ghét',
  INAPPROPRIATE_CONTENT: 'Nội dung nhạy cảm / Khiêu dâm',
  VIOLENCE: 'Bạo lực nguy hiểm',
  FALSE_INFORMATION: 'Thông tin sai lệch',
  COPYRIGHT: 'Vi phạm bản quyền',
  OTHER: 'Lý do khác',
};

const targetTypeNames: Record<string, string> = {
  COMMENT: 'Bình luận',
  USER: 'Tài khoản',
  POST: 'Bài viết',
};

// Trạng thái chỉ thể hiện bằng một chấm màu và chữ, không dùng khung màu
const statusConfig: Record<SubmittedReport['status'], { label: string; dot: string; text: string; desc: string }> = {
  PENDING: {
    label: 'Đang chờ xử lý',
    dot: 'bg-amber-500',
    text: 'text-amber-600 dark:text-amber-400',
    desc: 'Báo cáo đã được tiếp nhận và đang chờ kiểm duyệt viên.',
  },
  REVIEWING: {
    label: 'Đang xem xét',
    dot: 'bg-blue-500',
    text: 'text-blue-600 dark:text-blue-400',
    desc: 'Kiểm duyệt viên đang đối chiếu nội dung với tiêu chuẩn cộng đồng.',
  },
  RESOLVED: {
    label: 'Đã xử lý vi phạm',
    dot: 'bg-emerald-500',
    text: 'text-emerald-600 dark:text-emerald-400',
    desc: 'Nội dung vi phạm đã được xử lý. Cảm ơn bạn đã góp phần giữ cộng đồng lành mạnh.',
  },
  DISMISSED: {
    label: 'Không vi phạm',
    dot: 'bg-gray-400',
    text: 'text-gray-500 dark:text-[#b0b3b8]',
    desc: 'Nội dung này chưa vi phạm tiêu chuẩn cộng đồng.',
  },
};

export const SupportInboxItem: React.FC<SupportInboxItemProps> = ({ report, onOpenAppeal }) => {
  const reasonLabel = reasonLabels[report.reason] || report.reason;
  const targetName = targetTypeNames[report.targetType] || 'Bài viết';
  const status = statusConfig[report.status] || { label: report.status, dot: 'bg-gray-400', text: 'text-gray-500', desc: '' };
  const canAppeal = (report.status === 'RESOLVED' || report.status === 'DISMISSED') && !report.appealedAt;

  return (
    <div className="bg-white dark:bg-[#242526] rounded-2xl p-4 sm:p-5 border border-gray-200 dark:border-[#393a3b] shadow-xs space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-bold text-gray-900 dark:text-[#e4e6eb]">{reasonLabel}</p>
          <p className="text-xs text-gray-500 dark:text-[#b0b3b8] mt-0.5">
            {targetName} · {new Date(report.createdAt).toLocaleString('vi-VN')}
          </p>
        </div>
        <span className={`inline-flex items-center gap-1.5 shrink-0 text-xs font-semibold ${status.text}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${status.dot}`} />
          {status.label}
        </span>
      </div>

      {report.description && (
        <p className="text-xs text-gray-700 dark:text-[#e4e6eb] border-l-2 border-gray-200 dark:border-[#4e4f50] pl-3 leading-relaxed">
          {report.description}
        </p>
      )}

      {status.desc && <p className="text-xs text-gray-500 dark:text-[#b0b3b8]">{status.desc}</p>}

      {report.appealedAt && (
        <div className="rounded-xl bg-gray-50 dark:bg-[#18191a] px-3.5 py-2.5 text-xs">
          <p className="font-semibold text-gray-700 dark:text-[#e4e6eb]">
            Bạn đã yêu cầu xem xét lại
            <span className="ml-2 font-normal text-gray-400">{new Date(report.appealedAt).toLocaleString('vi-VN')}</span>
          </p>
          {report.appealMessage && <p className="mt-1 text-gray-600 dark:text-[#b0b3b8]">{report.appealMessage}</p>}
        </div>
      )}

      {(canAppeal || report.resolvedAt) && (
        <div className="flex items-center justify-between gap-3 pt-0.5">
          <p className="text-[11px] text-gray-400">
            {report.resolvedAt ? `Hoàn tất xử lý: ${new Date(report.resolvedAt).toLocaleString('vi-VN')}` : ''}
          </p>
          {canAppeal && (
            <button
              type="button"
              onClick={() => onOpenAppeal(report.reportId)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#1877f2]/40 text-[#1877f2] hover:bg-[#1877f2]/10 text-xs font-semibold transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Yêu cầu xem xét lại
            </button>
          )}
        </div>
      )}
    </div>
  );
};
