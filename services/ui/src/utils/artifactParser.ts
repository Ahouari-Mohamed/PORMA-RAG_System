import {
  ArtifactType,
  ChatMessage,
  PormaArtifact,
  QcmQuestion,
  FlashcardItem,
  StudySheetSection,
} from '../types';

export type MessageSegment =
  | { kind: 'text'; content: string }
  | { kind: 'artifact'; artifact: PormaArtifact }
  | { kind: 'artifact-loading'; artifactType: ArtifactType; title: string };

function parseAttributes(attrString: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /(\w+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(attrString)) !== null) {
    attrs[match[1].toLowerCase()] = match[2] ?? match[3] ?? '';
  }
  return attrs;
}

function normalizeArtifactType(raw?: string): ArtifactType {
  const val = (raw || '').toLowerCase().trim();
  if (val === 'qcm' || val === 'quiz' || val === 'mcq') return 'qcm';
  if (val === 'flashcards' || val === 'flashcard') return 'flashcards';
  if (val === 'study_sheet' || val === 'cheatsheet' || val === 'sheet' || val === 'summary') {
    return 'study_sheet';
  }
  if (val === 'code') return 'code';
  return 'qcm';
}

function cleanJsonPayload(raw: string): string {
  let trimmed = raw.trim();
  // Strip optional markdown code fences inside the artifact tag
  if (trimmed.startsWith('```')) {
    trimmed = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }
  return trimmed;
}

function normalizeArtifactObject(
  parsed: Record<string, unknown>,
  fallbackId: string,
  attrType?: string,
  attrTitle?: string
): PormaArtifact | null {
  const type = normalizeArtifactType((parsed.type as string) || attrType);
  const title =
    (typeof parsed.title === 'string' && parsed.title.trim()) ||
    attrTitle?.trim() ||
    (type === 'qcm'
      ? 'Practice QCM'
      : type === 'flashcards'
      ? 'Study Flashcards'
      : type === 'study_sheet'
      ? 'Study Sheet'
      : 'Code Artifact');
  const subtitle =
    typeof parsed.subtitle === 'string' && parsed.subtitle.trim()
      ? parsed.subtitle.trim()
      : undefined;

  if (type === 'qcm' && Array.isArray(parsed.questions)) {
    const questions: QcmQuestion[] = parsed.questions
      .map((item, idx): QcmQuestion | null => {
        if (!item || typeof item !== 'object') return null;
        const q = item as Record<string, unknown>;
        const questionText = typeof q.question === 'string' ? q.question.trim() : '';
        const options = Array.isArray(q.options)
          ? q.options.map((o) => String(o).trim()).filter(Boolean)
          : [];
        if (!questionText || options.length < 2) return null;

        let correctIndices: number[] = [];
        if (Array.isArray(q.correctIndices)) {
          correctIndices = q.correctIndices
            .map((n) => Number(n))
            .filter((n) => Number.isInteger(n) && n >= 0 && n < options.length);
        } else if (typeof q.correctIndex === 'number' && Number.isInteger(q.correctIndex)) {
          if (q.correctIndex >= 0 && q.correctIndex < options.length) {
            correctIndices = [q.correctIndex];
          }
        } else if (typeof q.answerIndex === 'number' && Number.isInteger(q.answerIndex)) {
          if (q.answerIndex >= 0 && q.answerIndex < options.length) {
            correctIndices = [q.answerIndex];
          }
        }
        if (correctIndices.length === 0) correctIndices = [0];

        const explanation =
          typeof q.explanation === 'string' && q.explanation.trim()
            ? q.explanation.trim()
            : 'Review the core lecture definition for this concept.';

        return {
          id: typeof q.id === 'string' && q.id.trim() ? q.id.trim() : `q-${idx + 1}`,
          question: questionText,
          options,
          correctIndices,
          explanation,
        };
      })
      .filter((q): q is QcmQuestion => q !== null);

    if (questions.length === 0) return null;
    return {
      id: fallbackId,
      type: 'qcm',
      title,
      subtitle,
      questions,
    };
  }

  if (type === 'flashcards' && Array.isArray(parsed.cards)) {
    const cards: FlashcardItem[] = parsed.cards
      .map((item, idx): FlashcardItem | null => {
        if (!item || typeof item !== 'object') return null;
        const c = item as Record<string, unknown>;
        const front = typeof c.front === 'string' ? c.front.trim() : '';
        const back = typeof c.back === 'string' ? c.back.trim() : '';
        if (!front || !back) return null;
        const hint = typeof c.hint === 'string' && c.hint.trim() ? c.hint.trim() : undefined;
        return {
          id: typeof c.id === 'string' && c.id.trim() ? c.id.trim() : `c-${idx + 1}`,
          front,
          back,
          hint,
        };
      })
      .filter((c): c is FlashcardItem => c !== null);

    if (cards.length === 0) return null;
    return {
      id: fallbackId,
      type: 'flashcards',
      title,
      subtitle,
      cards,
    };
  }

  if (type === 'study_sheet' && Array.isArray(parsed.sections)) {
    const sections: StudySheetSection[] = parsed.sections
      .map((item): StudySheetSection | null => {
        if (!item || typeof item !== 'object') return null;
        const s = item as Record<string, unknown>;
        const heading = typeof s.heading === 'string' ? s.heading.trim() : '';
        const bullets = Array.isArray(s.bullets)
          ? s.bullets.map((b) => String(b).trim()).filter(Boolean)
          : [];
        const code = typeof s.code === 'string' && s.code.trim() ? s.code.trim() : undefined;
        if (!heading && bullets.length === 0 && !code) return null;
        return {
          heading: heading || 'Section',
          bullets,
          code,
        };
      })
      .filter((s): s is StudySheetSection => s !== null);

    if (sections.length === 0) return null;
    return {
      id: fallbackId,
      type: 'study_sheet',
      title,
      subtitle,
      sections,
    };
  }

  if (type === 'code' && typeof parsed.code === 'string') {
    return {
      id: fallbackId,
      type: 'code',
      title,
      subtitle,
      language:
        typeof parsed.language === 'string' && parsed.language.trim()
          ? parsed.language.trim()
          : 'text',
      code: parsed.code,
    };
  }

  return null;
}

export function parseMessageSegments(messageId: string, rawContent: string): MessageSegment[] {
  if (!rawContent) return [];

  const segments: MessageSegment[] = [];
  const openTagRegex = /<porma-artifact\b([^>]*)>/gi;

  let cursor = 0;
  let artifactIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = openTagRegex.exec(rawContent)) !== null) {
    const startIdx = match.index;
    const afterOpenIdx = startIdx + match[0].length;
    const attrs = parseAttributes(match[1] || '');

    if (startIdx > cursor) {
      const textBefore = rawContent.slice(cursor, startIdx).trim();
      if (textBefore) {
        segments.push({ kind: 'text', content: textBefore });
      }
    }

    const closeIdx = rawContent.indexOf('</porma-artifact>', afterOpenIdx);
    if (closeIdx === -1) {
      // Artifact is still streaming
      segments.push({
        kind: 'artifact-loading',
        artifactType: normalizeArtifactType(attrs.type),
        title: attrs.title?.trim() || 'Préparation de l\'artefact interactif',
      });
      cursor = rawContent.length;
      break;
    }

    const innerRaw = rawContent.slice(afterOpenIdx, closeIdx);
    const cleanedJson = cleanJsonPayload(innerRaw);
    const artifactId = `${messageId}-art-${artifactIdx++}`;

    let parsedArtifact: PormaArtifact | null = null;
    try {
      const jsonObj = JSON.parse(cleanedJson) as Record<string, unknown>;
      parsedArtifact = normalizeArtifactObject(jsonObj, artifactId, attrs.type, attrs.title);
    } catch {
      // If JSON failed to parse, fall back to showing inner text as code/markdown so nothing is lost
      parsedArtifact = null;
    }

    if (parsedArtifact) {
      segments.push({ kind: 'artifact', artifact: parsedArtifact });
    } else if (innerRaw.trim()) {
      segments.push({ kind: 'text', content: innerRaw.trim() });
    }

    cursor = closeIdx + '</porma-artifact>'.length;
    openTagRegex.lastIndex = cursor;
  }

  if (cursor < rawContent.length) {
    const remaining = rawContent.slice(cursor).trim();
    if (remaining) {
      segments.push({ kind: 'text', content: remaining });
    }
  }

  return segments;
}

export function extractArtifactsFromMessages(messages: ChatMessage[]): PormaArtifact[] {
  const artifacts: PormaArtifact[] = [];
  for (const msg of messages) {
    if (msg.role !== 'assistant' || !msg.content) continue;
    const segments = parseMessageSegments(msg.id, msg.content);
    for (const seg of segments) {
      if (seg.kind === 'artifact') {
        artifacts.push(seg.artifact);
      }
    }
  }
  return artifacts;
}

export function getArtifactMetaLabel(artifact: PormaArtifact): string {
  switch (artifact.type) {
    case 'qcm':
      return `QCM · ${artifact.questions.length} question${artifact.questions.length === 1 ? '' : 's'}`;
    case 'flashcards':
      return `Flashcards · ${artifact.cards.length} carte${artifact.cards.length === 1 ? '' : 's'}`;
    case 'study_sheet':
      return `Fiche de révision · ${artifact.sections.length} section${artifact.sections.length === 1 ? '' : 's'}`;
    case 'code':
      return `Code · ${artifact.language}`;
  }
}

export function artifactToMarkdown(artifact: PormaArtifact): string {
  if (artifact.type === 'qcm') {
    const lines = [`# ${artifact.title}`, ''];
    if (artifact.subtitle) lines.push(artifact.subtitle, '');
    artifact.questions.forEach((q, idx) => {
      lines.push(`## ${idx + 1}. ${q.question}`);
      q.options.forEach((opt, oIdx) => {
        const letter = String.fromCharCode(65 + oIdx);
        const mark = q.correctIndices.includes(oIdx) ? ' (Exact)' : '';
        lines.push(`- **${letter}.** ${opt}${mark}`);
      });
      lines.push('', `> ${q.explanation}`, '');
    });
    return lines.join('\n');
  }

  if (artifact.type === 'flashcards') {
    const lines = [`# ${artifact.title}`, ''];
    artifact.cards.forEach((c, idx) => {
      lines.push(`## Carte ${idx + 1} : ${c.front}`);
      lines.push(c.back);
      if (c.hint) lines.push(`*Indice : ${c.hint}*`);
      lines.push('');
    });
    return lines.join('\n');
  }

  if (artifact.type === 'study_sheet') {
    const lines = [`# ${artifact.title}`, ''];
    artifact.sections.forEach((sec) => {
      lines.push(`## ${sec.heading}`);
      sec.bullets.forEach((b) => lines.push(`- ${b}`));
      if (sec.code) {
        lines.push('', '```', sec.code, '```');
      }
      lines.push('');
    });
    return lines.join('\n');
  }

  return `# ${artifact.title}\n\n\`\`\`${artifact.language}\n${artifact.code}\n\`\`\``;
}
