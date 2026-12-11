import React from 'react';
import {
  FileCode2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  X,
} from 'lucide-react';
import { ChatAttachment } from '../types';
import { formatFileSize, getExtension } from '../utils/fileUtils';

interface FileCardProps {
  attachment: ChatAttachment;
  index?: number;
  onRemove?: (id: string) => void;
}

function getTypeLabel(attachment: ChatAttachment): string {
  const ext = getExtension(attachment.name);
  if (attachment.kind === 'word' || ext === 'doc' || ext === 'docx') return 'Word';
  if (attachment.kind === 'pdf' || ext === 'pdf') return 'PDF';
  if (attachment.kind === 'image') return ext ? ext.toUpperCase() : 'Image';
  if (ext === 'csv' || ext === 'tsv') return 'Tableau';
  if (ext === 'json' || ext === 'xml') return ext.toUpperCase();

  const codeLabels: Record<string, string> = {
    py: 'Python',
    java: 'Java',
    kt: 'Kotlin',
    kts: 'Kotlin',
    sql: 'SQL',
    js: 'JS',
    jsx: 'JSX',
    ts: 'TS',
    tsx: 'TSX',
    html: 'HTML',
    htm: 'HTML',
    css: 'CSS',
    c: 'C',
    cpp: 'C++',
    sh: 'Shell',
  };
  if (codeLabels[ext]) return codeLabels[ext];
  if (ext === 'md' || ext === 'markdown') return 'Markdown';
  return 'Note';
}

const TILT_CLASSES = [
  '-rotate-2',
  'rotate-1',
  '-rotate-1',
  'rotate-2',
];

export const FileCard: React.FC<FileCardProps> = ({
  attachment,
  index = 0,
  onRemove,
}) => {
  const ext = getExtension(attachment.name);
  const typeLabel = getTypeLabel(attachment);
  const tiltClass = TILT_CLASSES[index % TILT_CLASSES.length];

  const imageSrc =
    attachment.kind === 'image' && attachment.data
      ? `data:${attachment.mimeType};base64,${attachment.data}`
      : null;

  const metaSummary =
    attachment.metaLines && attachment.metaLines.length > 0
      ? `${typeLabel} · ${attachment.metaLines[0]}`
      : `${typeLabel} · ${formatFileSize(attachment.size)}`;

  const previewSnippet = attachment.textContent
    ? attachment.textContent
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 3)
        .join(' ')
    : null;

  const TypeIcon =
    attachment.kind === 'image'
      ? ImageIcon
      : ext === 'csv' || ext === 'tsv' || ext === 'json' || ext === 'xml'
      ? FileSpreadsheet
      : ['py', 'java', 'kt', 'kts', 'sql', 'js', 'jsx', 'ts', 'tsx', 'html', 'css', 'c', 'cpp', 'sh'].includes(ext)
      ? FileCode2
      : FileText;

  return (
    <div
      title={attachment.name}
      className={`group relative flex flex-col justify-between w-[142px] h-[112px] shrink-0 rounded-2xl bg-white text-zinc-900 border border-black/10 p-3 shadow-[0_8px_24px_rgba(0,0,0,0.42)] transition-all duration-150 ease-out hover:rotate-0 hover:-translate-y-1.5 hover:z-20 ${tiltClass}`}
    >
      {/* Floating remove button */}
      {onRemove && (
        <button
          type="button"
          onClick={() => onRemove(attachment.id)}
          aria-label={`Supprimer ${attachment.name}`}
          className="absolute -top-1.5 -right-1.5 z-10 w-5 h-5 rounded-full bg-zinc-900 hover:bg-black text-white border border-white/25 shadow-md flex items-center justify-center transition-colors"
        >
          <X className="w-3 h-3" />
        </button>
      )}

      {/* Header row: title + subtitle on left, monochrome file glyph on right */}
      <div className="flex items-start justify-between gap-1.5 min-w-0">
        <div className="min-w-0 flex-1">
          <div className="text-[12px] font-semibold text-zinc-900 truncate leading-tight">
            {attachment.name}
          </div>
          <div className="mt-0.5 text-[10.5px] text-zinc-500 tabular-nums truncate">
            {metaSummary}
          </div>
        </div>
        <div className="w-5 h-5 rounded-md bg-zinc-100 border border-zinc-200/80 flex items-center justify-center shrink-0 text-zinc-600">
          <TypeIcon className="w-3 h-3" />
        </div>
      </div>

      {/* Body preview area: clean image thumbnail or minimalist paper note lines */}
      {attachment.kind === 'image' ? (
        <div className="mt-2 w-full h-[52px] rounded-lg overflow-hidden bg-zinc-100 border border-zinc-200/80 flex items-center justify-center">
          {imageSrc ? (
            <img
              src={imageSrc}
              alt={attachment.name}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <ImageIcon className="w-4 h-4 text-zinc-400" />
          )}
        </div>
      ) : previewSnippet ? (
        <p className="mt-2 text-[9.5px] leading-[1.35] text-zinc-400 line-clamp-3 break-words font-mono select-none">
          {previewSnippet}
        </p>
      ) : (
        <div className="mt-2.5 space-y-2 select-none" aria-hidden="true">
          <svg viewBox="0 0 110 10" className="w-full h-2.5 text-zinc-200" fill="none">
            <path
              d="M2 5 C18 2, 32 8, 50 5 C68 2, 85 8, 108 4"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
          <svg viewBox="0 0 110 10" className="w-4/5 h-2.5 text-zinc-200" fill="none">
            <path
              d="M2 5 C20 8, 38 2, 58 5 C76 8, 92 3, 108 5"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </div>
      )}
    </div>
  );
};
