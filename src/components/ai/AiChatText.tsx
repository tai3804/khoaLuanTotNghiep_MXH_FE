import React from 'react';

/**
 * Hiển thị chữ trong khung chat của trợ lý AI.
 *
 * - `rich` (câu trả lời của AI): dựng đoạn văn, danh sách gạch đầu dòng / đánh số, khối mã, tiêu đề; nối lại những chỗ
 *   mô hình xuống dòng giữa câu; số nguồn [1], [2] thành nhãn không bị ngắt đôi.
 * - `plain` (tin của người dùng, thông báo lỗi): giữ nguyên xuống dòng, chỉ định dạng **đậm**, *nghiêng*, `mã`.
 */

type Block =
  | { kind: 'p'; lines: string[] }
  | { kind: 'h'; text: string }
  | { kind: 'ul' | 'ol'; items: string[] }
  | { kind: 'code'; text: string };

const HEADING = /^#{1,6}\s+(.*)$/;
const BULLET = /^[-*•–]\s+(.*)$/;
const ORDERED = /^\d{1,2}[.)]\s+(.*)$/;
/** Dòng kết thúc một câu hoặc một ý: dòng kế tiếp là ý mới, không phải phần nối của cùng câu. */
const SENTENCE_END = /[.!?:;…)\]"”’]$/;
/** Dòng bắt đầu bằng chữ thường hoặc chữ số thì gần như chắc chắn là phần nối của câu trước ("...Task" xuống dòng "2 chủ đề"). */
const STARTS_LOWERCASE = /^[\p{Ll}\d]/u;

/** Tách văn bản thành các khối. */
function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] | null = null;
  let list: { kind: 'ul' | 'ol'; items: string[] } | null = null;
  let code: string[] | null = null;

  const flush = () => {
    if (para) blocks.push({ kind: 'p', lines: para });
    if (list) blocks.push(list);
    para = null;
    list = null;
  };

  // Số nguồn bị ngắt dòng ngay trong dấu ngoặc ("[\n1]") thì dán lại trước khi tách dòng
  const normalised = text
    .replace(/\r\n?/g, '\n')
    .replace(/\[[ \t]*\n[ \t]*(?=\d)/g, '[')
    .replace(/(\d)[ \t]*\n[ \t]*\]/g, '$1]');

  for (const raw of normalised.split('\n')) {
    if (code) {
      if (raw.trim().startsWith('```')) {
        blocks.push({ kind: 'code', text: code.join('\n') });
        code = null;
      } else {
        code.push(raw);
      }
      continue;
    }

    const line = raw.trim();
    if (line.startsWith('```')) {
      flush();
      code = [];
      continue;
    }
    if (!line) {
      flush();
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: 'h', text: heading[1] });
      continue;
    }

    const bullet = BULLET.exec(line);
    const ordered = bullet ? null : ORDERED.exec(line);
    const item = bullet ?? ordered;
    if (item) {
      const kind = bullet ? 'ul' : 'ol';
      if (para) {
        blocks.push({ kind: 'p', lines: para });
        para = null;
      }
      if (!list || list.kind !== kind) {
        if (list) blocks.push(list);
        list = { kind, items: [] };
      }
      list.items.push(item[1]);
      continue;
    }

    // Dòng thường: phần nối của mục danh sách đang mở, hoặc của đoạn văn
    if (list) {
      const last = list.items[list.items.length - 1];
      const indented = /^\s/.test(raw);
      if (indented || (!SENTENCE_END.test(last) && STARTS_LOWERCASE.test(line))) {
        list.items[list.items.length - 1] = `${last} ${line}`;
        continue;
      }
      blocks.push(list);
      list = null;
    }
    if (!para) {
      para = [line];
    } else {
      const prev = para[para.length - 1];
      // Mô hình hay xuống dòng giữa câu ("liên quan đến\nhọc tập"): dòng trước chưa kết thúc và dòng sau viết thường thì nối lại
      if (!SENTENCE_END.test(prev) && STARTS_LOWERCASE.test(line)) para[para.length - 1] = `${prev} ${line}`;
      else para.push(line);
    }
  }

  if (code) blocks.push({ kind: 'code', text: (code as string[]).join('\n') });
  flush();
  return blocks;
}

const INLINE =
  /(\*\*[^*\n]+\*\*|\*[^\s*](?:[^*\n]*[^\s*])?\*|`[^`\n]+`|\[\s*\d{1,2}(?:\s*,\s*\d{1,2})*\s*\])/g;
const CITATION = /^\[\s*(\d{1,2}(?:\s*,\s*\d{1,2})*)\s*\]$/;

function renderInline(text: string, citations: boolean): React.ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (!part) return null;
    if (part.length >= 4 && part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-blue-600 dark:text-blue-400">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.length >= 3 && part.startsWith('*') && part.endsWith('*')) {
      return (
        <em key={i} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.length >= 3 && part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={i}
          className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-mono text-[11px] text-blue-600 dark:border-blue-800 dark:bg-blue-900/40 dark:text-blue-300"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    const citation = citations ? CITATION.exec(part) : null;
    if (citation) {
      const label = citation[1].replace(/\s+/g, '').replace(/,/g, ', ');
      return (
        <span
          key={i}
          title={`Nguồn ${label}`}
          className="ml-0.5 inline-block whitespace-nowrap rounded bg-blue-50 px-1 align-baseline text-[11px] font-semibold leading-[18px] text-blue-600 dark:bg-blue-900/40 dark:text-blue-300"
        >
          [{label}]
        </span>
      );
    }
    return part;
  });
}

interface AiChatTextProps {
  text: string;
  variant?: 'rich' | 'plain';
}

export const AiChatText: React.FC<AiChatTextProps> = ({ text, variant = 'rich' }) => {
  if (variant === 'plain') {
    return <span className="whitespace-pre-wrap break-words">{renderInline(text, false)}</span>;
  }

  const blocks = parseBlocks(text);
  return (
    <div className="space-y-2 break-words">
      {blocks.map((block, index) => {
        switch (block.kind) {
          case 'h':
            return (
              <p key={index} className="font-semibold">
                {renderInline(block.text, true)}
              </p>
            );
          case 'ul':
          case 'ol': {
            const List = block.kind === 'ul' ? 'ul' : 'ol';
            return (
              <List
                key={index}
                className={`ml-4 space-y-1 pl-1 ${block.kind === 'ul' ? 'list-disc' : 'list-decimal'} marker:text-gray-400`}
              >
                {block.items.map((item, i) => (
                  <li key={i}>{renderInline(item, true)}</li>
                ))}
              </List>
            );
          }
          case 'code':
            return (
              <pre
                key={index}
                className="overflow-x-auto rounded-lg bg-gray-100 p-2 font-mono text-[11px] leading-snug text-gray-800 dark:bg-[#18191a] dark:text-gray-200"
              >
                <code>{block.text}</code>
              </pre>
            );
          default:
            return (
              <p key={index}>
                {block.lines.map((line, i) => (
                  <React.Fragment key={i}>
                    {i > 0 && <br />}
                    {renderInline(line, true)}
                  </React.Fragment>
                ))}
              </p>
            );
        }
      })}
    </div>
  );
};
