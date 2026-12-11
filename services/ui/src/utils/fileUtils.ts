import { ChatAttachment } from '../types';

export const MAX_FILE_SIZE_BYTES = 8 * 1024 * 1024; // 8 MB
export const MAX_ATTACHMENTS_PER_MESSAGE = 4;
const MAX_TEXT_CHARS = 100_000;

const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'csv',
  'tsv',
  'json',
  'py',
  'java',
  'kt',
  'kts',
  'sql',
  'html',
  'htm',
  'css',
  'js',
  'jsx',
  'ts',
  'tsx',
  'xml',
  'yaml',
  'yml',
  'log',
  'c',
  'cpp',
  'h',
  'sh',
]);

const WORD_MIME_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
]);

const IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} Ko`;
  return `${(kb / 1024).toFixed(1)} Mo`;
}

export function getExtension(filename: string): string {
  const parts = filename.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Impossible de lire « ${file.name} ».`));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      if (raw.length > MAX_TEXT_CHARS) {
        resolve(raw.slice(0, MAX_TEXT_CHARS) + '\n\n[Tronqué pour la fenêtre de contexte]');
      } else {
        resolve(raw);
      }
    };
    reader.onerror = () => reject(new Error(`Impossible de lire « ${file.name} ».`));
    reader.readAsText(file);
  });
}

export async function processUploadedFiles(
  fileList: FileList | File[],
  existingCount = 0
): Promise<{ attachments: ChatAttachment[]; errors: string[] }> {
  const files = Array.from(fileList);
  const attachments: ChatAttachment[] = [];
  const errors: string[] = [];

  for (const file of files) {
    if (existingCount + attachments.length >= MAX_ATTACHMENTS_PER_MESSAGE) {
      errors.push(`Maximum ${MAX_ATTACHMENTS_PER_MESSAGE} fichiers par message atteint.`);
      break;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      errors.push(`« ${file.name} » dépasse la limite de 8 Mo.`);
      continue;
    }

    const ext = getExtension(file.name);
    const mime = file.type.toLowerCase();

    if (IMAGE_MIME_TYPES.has(mime)) {
      const data = await readFileAsBase64(file);
      attachments.push({
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        mimeType: mime === 'image/jpg' ? 'image/jpeg' : mime,
        size: file.size,
        kind: 'image',
        metaLines: [formatFileSize(file.size)],
        data,
      });
    } else if (mime === 'application/pdf' || ext === 'pdf') {
      const data = await readFileAsBase64(file);
      attachments.push({
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        mimeType: 'application/pdf',
        size: file.size,
        kind: 'pdf',
        metaLines: [formatFileSize(file.size)],
        data,
      });
    } else if (WORD_MIME_TYPES.has(mime) || ext === 'docx' || ext === 'doc') {
      const data = await readFileAsBase64(file);
      attachments.push({
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        mimeType:
          mime ||
          (ext === 'docx'
            ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            : 'application/msword'),
        size: file.size,
        kind: 'word',
        metaLines: [formatFileSize(file.size)],
        data,
      });
    } else if (mime.startsWith('text/') || TEXT_EXTENSIONS.has(ext)) {
      const textContent = await readFileAsText(file);
      const nonEmptyLines = textContent.split(/\r?\n/);
      let metaLines: string[] = [`${nonEmptyLines.length} lignes`, formatFileSize(file.size)];
      if (ext === 'csv' || ext === 'tsv') {
        const delimiter = ext === 'tsv' ? '\t' : ',';
        const rows = nonEmptyLines.filter((l) => l.trim().length > 0);
        const colCount = rows[0] ? rows[0].split(delimiter).length : 0;
        metaLines = [`${Math.max(0, rows.length - 1)} lignes`, `${colCount} colonnes`];
      }
      attachments.push({
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        mimeType: mime || 'text/plain',
        size: file.size,
        kind: 'text',
        metaLines,
        textContent,
      });
    } else {
      errors.push(
        `« ${file.name} » n'est pas pris en charge. Importez un PDF, Word (.docx), image ou fichier texte/code (.txt, .md, .py, .java, .kt, .sql, .csv, .json).`
      );
    }
  }

  return { attachments, errors };
}
