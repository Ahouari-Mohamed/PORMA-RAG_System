import { COURSE_DATA } from '../data/courseData.js';
import type {
  RagCompletionMeta,
  RagPipelineStepId,
  RagSourceCitation,
  RagStepStatus,
} from '../types.js';
import {
  type ApiRequest,
  type ApiResponse,
  authorizeChatRequest,
  MODEL_NAME,
  readJsonBody,
  sendJson,
} from './authHelpers.js';

const FALLBACK_MODEL_NAME = 'gemini-3.1-flash-lite';
const EMBEDDING_MODEL_NAME = 'gemini-embedding-2';

interface IncomingAttachment {
  name: string;
  mimeType: string;
  kind: 'image' | 'pdf' | 'word' | 'text';
  data?: string;
  textContent?: string;
}

interface IncomingMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: IncomingAttachment[];
}

interface ChatRequestBody {
  messages: IncomingMessage[];
  courseTitle?: string;
  studyMode?: 'standard' | 'concise' | 'deep_dive' | 'exam_prep';
  lecture?: {
    code: string;
    title: string;
    overview: string;
    topics: string[];
    keyTerms: string[];
  } | null;
  actionType?: 'summarize' | 'key_terms' | 'check_understanding' | 'qcm' | 'flashcards' | 'chat';
}

let cachedGenAI: {
  ai: InstanceType<typeof import('@google/genai').GoogleGenAI>;
  ThinkingLevel: typeof import('@google/genai').ThinkingLevel;
} | null = null;

async function getGenAIModule() {
  if (cachedGenAI) return cachedGenAI;
  const { GoogleGenAI, ThinkingLevel } = await import('@google/genai');
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  cachedGenAI = { ai, ThinkingLevel };
  return cachedGenAI;
}

function buildSystemInstruction(body: ChatRequestBody): string {
  const courseTitle = body.courseTitle || 'Bachelor of Excellence';
  const lecture = body.lecture;

  const lectureContext = lecture
    ? [
        `Active Module: ${lecture.code} ${lecture.title}`,
        lecture.overview ? `Module Overview: ${lecture.overview}` : '',
        Array.isArray(lecture.topics) && lecture.topics.length > 0
          ? `Core Topics: ${lecture.topics.join('; ')}`
          : '',
        Array.isArray(lecture.keyTerms) && lecture.keyTerms.length > 0
          ? `Key Terms: ${lecture.keyTerms.join(', ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    : 'No single module is pinned; answer in the context of the 13-module "Bachelor of Excellence" curriculum: Time Series, Computer Networks, Machine Learning, Kotlin, Java OOP, J2EE, Internet of Things, Cybersecurity, Entrepreneurial Culture, Content Management Systems, DataBase, Machine Learning, and Technical English.';

  let modeGuidance =
    'Respond as PORMA (Prompt-based Retrieval and Organized Material Assistant), a sharp, encouraging, domain-expert academic tutor for the Bachelor of Excellence program. Match the language of the student\'s question (English or French) naturally. Be concise, well-structured, and pedagogical. Use Markdown headings, bullet lists, and clean code/SQL snippets when helpful.';

  if (body.actionType === 'summarize') {
    modeGuidance =
      'Provide a crisp, structured lecture or document summary in Markdown (Core Takeaway, Key Concepts & Methods, Practical Workflow), and end your message with a matching `study_sheet` or `qcm` artifact.';
  } else if (body.actionType === 'key_terms') {
    modeGuidance =
      'Explain the essential key terms clearly in Markdown (definition, why it matters, and formula/snippet), and end your message with a `flashcards` artifact for those terms.';
  } else if (body.actionType === 'check_understanding') {
    modeGuidance =
      'Give a brief pedagogical framing and end your message with an interactive `qcm` artifact (3–5 questions) to check the student\'s understanding.';
  } else if (body.actionType === 'qcm') {
    modeGuidance =
      'Write a short 1–2 sentence intro and end your message with a 5-question interactive `qcm` artifact grounded in the course module or attached files.';
  } else if (body.actionType === 'flashcards') {
    modeGuidance =
      'Write a short 1–2 sentence intro and end your message with a 6-card interactive `flashcards` artifact grounded in the course module or attached files.';
  }

  let styleNote = '';
  if (body.studyMode === 'concise') {
    styleNote = 'Response style: Concise. Keep answers short, punchy, and bulleted with minimal prose.';
  } else if (body.studyMode === 'deep_dive') {
    styleNote =
      'Response style: Deep Dive. Give a thorough conceptual walkthrough, edge cases, and step-by-step worked examples.';
  } else if (body.studyMode === 'exam_prep') {
    styleNote =
      'Response style: Exam Prep. Highlight common exam pitfalls, key definitions/formulas, and test readiness.';
  }

  const artifactProtocol = [
    'INTERACTIVE ARTIFACTS PROTOCOL (CLAUDE-STYLE TRAILING ARTIFACTS):',
    'Whenever you answer a substantive question about the course modules OR about an attached PDF, Word document, image, or notes:',
    '1) Write your full, clear Markdown explanation FIRST.',
    '2) At the VERY END of your response, append ONE helpful interactive artifact using this exact tag syntax:',
    '<porma-artifact type="qcm" title="Short Clear Title">',
    '{ valid JSON matching one of the schemas below }',
    '</porma-artifact>',
    'How to choose the trailing artifact automatically:',
    '- Explaining a concept, PDF section, or course topic -> include a 3 to 4 question `qcm` artifact grounded directly in what you just explained (or a `study_sheet` if the user asked for a summary/fiche de révision).',
    '- Explaining definitions / vocabulary / key terms -> include a `flashcards` artifact.',
    '- Explaining code, SQL, Kotlin, Java, or algorithms -> include either a runnable/complete `code` artifact or a `qcm` artifact testing edge cases.',
    '- If the user explicitly asks for a QCM / quiz / flashcards / study sheet / code artifact, always use that exact requested type.',
    '- Only omit the trailing artifact for trivial 1-line greetings or confirmations (e.g., "hi", "thanks", "ok").',
    'Strict JSON rules for <porma-artifact>:',
    '- Always place <porma-artifact>...</porma-artifact> at the very end of your reply (never before the main explanation).',
    '- Output raw valid JSON directly inside <porma-artifact>...</porma-artifact> (do NOT wrap it in ```json fences).',
    '- Schemas:',
    '  1) type="qcm": {"type":"qcm","title":"...","subtitle":"N questions · Topic","questions":[{"id":"q1","question":"...","options":["...","...","...","..."],"correctIndices":[0],"explanation":"Why the correct option(s) work."}]} (4 options per question; correctIndices is an array of 0-based indices).',
    '  2) type="flashcards": {"type":"flashcards","title":"...","subtitle":"N cards","cards":[{"id":"c1","front":"Prompt or term","back":"Concise answer","hint":"Optional hint"}]}',
    '  3) type="study_sheet": {"type":"study_sheet","title":"...","subtitle":"Revision summary","sections":[{"heading":"...","bullets":["..."],"code":"optional code or formula"}]}',
    '  4) type="code": {"type":"code","title":"...","subtitle":"...","language":"python","code":"..."}',
  ].join('\n');

  return [
    `You are PORMA (Prompt-based Retrieval and Organized Material Assistant), the course learning assistant for "${courseTitle}".`,
    lectureContext,
    modeGuidance,
    styleNote,
    artifactProtocol,
    'If the student attaches PDFs, images, code files, or lecture notes, inspect them carefully and ground both your explanation and your trailing artifact in the uploaded material.',
    'Keep formatting clean and scannable. Never fabricate fake course grades or external links.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

interface VectorChunk {
  id: string;
  lectureId: string;
  lectureCode: string;
  documentTitle: string;
  courseName: string;
  page: string;
  text: string;
  embedding?: number[];
}

let cachedCurriculumChunks: VectorChunk[] | null = null;
let curriculumEmbedPromise: Promise<VectorChunk[]> | null = null;

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function buildCurriculumBaseChunks(): VectorChunk[] {
  const chunks: VectorChunk[] = [];
  for (const lec of COURSE_DATA.lectures) {
    const courseLabel = `${lec.code} ${lec.title}`;
    chunks.push({
      id: `lec-${lec.id}-p1`,
      lectureId: lec.id,
      lectureCode: lec.code,
      documentTitle: `${lec.code}_${lec.title}_Lecture_Notes.pdf`,
      courseName: courseLabel,
      page: 'p. 1',
      text: `${courseLabel}: ${lec.overview} Core topics: ${lec.topics.join('; ')}.`,
    });
    chunks.push({
      id: `lec-${lec.id}-p2`,
      lectureId: lec.id,
      lectureCode: lec.code,
      documentTitle: `${lec.code}_${lec.title}_Key_Concepts.pdf`,
      courseName: courseLabel,
      page: 'p. 2',
      text: `${courseLabel} key terminology and exam focus: ${lec.keyTerms.join(', ')}. ${lec.overview}`,
    });
  }
  return chunks;
}

async function embedTextsIndividually(
  genAI: Awaited<ReturnType<typeof getGenAIModule>>,
  texts: string[],
  concurrency = 6
): Promise<number[][]> {
  const results: number[][] = new Array(texts.length);
  let nextIndex = 0;

  const worker = async () => {
    while (nextIndex < texts.length) {
      const idx = nextIndex++;
      const res = await genAI.ai.models.embedContent({
        model: EMBEDDING_MODEL_NAME,
        contents: texts[idx],
      });
      results[idx] = res.embeddings?.[0]?.values || [];
    }
  };

  const workers = Array.from({ length: Math.min(concurrency, texts.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

async function getCurriculumVectors(
  genAI: Awaited<ReturnType<typeof getGenAIModule>>
): Promise<VectorChunk[]> {
  if (cachedCurriculumChunks) return cachedCurriculumChunks;
  if (curriculumEmbedPromise) return curriculumEmbedPromise;

  curriculumEmbedPromise = (async () => {
    const baseChunks = buildCurriculumBaseChunks();
    const vectors = await embedTextsIndividually(
      genAI,
      baseChunks.map((c) => c.text),
      6
    );
    const hydrated = baseChunks.map((chunk, idx) => ({
      ...chunk,
      embedding: vectors[idx] || [],
    }));
    if (hydrated.every((c) => c.embedding && c.embedding.length > 0)) {
      cachedCurriculumChunks = hydrated;
    }
    return hydrated;
  })().finally(() => {
    curriculumEmbedPromise = null;
  });

  return curriculumEmbedPromise;
}

async function searchQdrant(
  queryVector: number[],
  lecture: ChatRequestBody['lecture'],
  courseTitle: string
): Promise<RagSourceCitation[]> {
  const qdrantUrl = (process.env.QDRANT_URL || '').replace(/\/+$/, '');
  const collection = process.env.QDRANT_COLLECTION || 'porma_courses';
  const apiKey = process.env.QDRANT_API_KEY;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers['api-key'] = apiKey;
  }

  const filter = lecture
    ? {
        must: [
          {
            key: 'course',
            match: { value: `${lecture.code} ${lecture.title}` },
          },
        ],
      }
    : undefined;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(
      `${qdrantUrl}/collections/${encodeURIComponent(collection)}/points/search`,
      {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          vector: queryVector,
          limit: 4,
          with_payload: true,
          ...(filter ? { filter } : {}),
        }),
      }
    );

    if (!response.ok) {
      throw new Error(`Qdrant search failed (${response.status})`);
    }

    const json = (await response.json()) as {
      result?: Array<{
        id: string | number;
        score?: number;
        payload?: Record<string, unknown>;
      }>;
    };

    const hits = Array.isArray(json.result) ? json.result : [];
    return hits.map((hit, idx) => {
      const payload = hit.payload || {};
      return {
        id: String(hit.id ?? `qdrant-${idx}`),
        documentTitle: String(
          payload.document || payload.title || payload.source || `Chunk ${idx + 1}`
        ),
        courseName: String(payload.course || courseTitle),
        page: payload.page !== undefined ? `p. ${payload.page}` : `Chunk #${idx + 1}`,
        relevanceScore: Number((hit.score ?? 0).toFixed(3)),
        snippet: String(payload.text || payload.content || payload.snippet || '').slice(0, 260),
        sourceType: 'qdrant',
      };
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function handleChatRequest(req: ApiRequest, res: ApiResponse): Promise<void> {
  const requestStartedAt = Date.now();
  if (!authorizeChatRequest(req, res)) {
    return;
  }

  let body: ChatRequestBody | null = null;
  try {
    body = await readJsonBody<ChatRequestBody>(req);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON request body.' });
    return;
  }

  if (!body || !Array.isArray(body.messages) || body.messages.length === 0) {
    sendJson(res, 400, { error: 'Messages array is required.' });
    return;
  }

  let genAI: Awaited<ReturnType<typeof getGenAIModule>>;
  try {
    genAI = await getGenAIModule();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gemini API key is missing.';
    sendJson(res, 503, { error: message });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  res.write(': connected\n\n');

  let clientClosed = false;
  req.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  const emitEvent = (payload: Record<string, unknown>) => {
    if (!clientClosed && !res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  const emitStep = (step: RagPipelineStepId, status: RagStepStatus, detail?: string) => {
    emitEvent({ type: 'step', step, status, ...(detail !== undefined ? { detail } : {}) });
  };

  const withTimeout = <T,>(
    promise: Promise<T>,
    ms: number,
    label = 'Upstream request'
  ): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`TIMEOUT: ${label} took too long to respond.`)),
          ms
        );
      }),
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });
  };

  const formatFriendlyError = (err: unknown): string => {
    const rawMessage = err instanceof Error ? err.message : 'Failed to generate response.';
    if (
      rawMessage.includes('API_KEY_INVALID') ||
      rawMessage.includes('403') ||
      rawMessage.includes('PERMISSION_DENIED')
    ) {
      return 'Gemini API key is invalid or unauthorized. Please check Settings > Secrets.';
    }
    if (rawMessage.includes('429') || rawMessage.includes('RESOURCE_EXHAUSTED')) {
      return 'Rate limit reached on Gemini API. Please wait a moment and try again.';
    }
    if (
      rawMessage.includes('503') ||
      rawMessage.includes('UNAVAILABLE') ||
      rawMessage.includes('high demand') ||
      rawMessage.includes('TIMEOUT')
    ) {
      return 'The AI model is temporarily experiencing high demand. Please click Retry in a few seconds.';
    }
    try {
      const parsed = JSON.parse(rawMessage) as { error?: { message?: string } };
      if (parsed?.error?.message) {
        try {
          const inner = JSON.parse(parsed.error.message) as { error?: { message?: string } };
          if (inner?.error?.message) return inner.error.message;
        } catch {
          return parsed.error.message;
        }
      }
    } catch {
      // Not JSON
    }
    return rawMessage;
  };

  try {
    // Step 1: Receiving question
    const lastUserMessage = [...body.messages].reverse().find((m) => m.role === 'user');
    const attachmentCount = lastUserMessage?.attachments?.length || 0;
    emitStep(
      'receiving_question',
      'completed',
      attachmentCount > 0
        ? `Captured question + ${attachmentCount} attachment${attachmentCount === 1 ? '' : 's'}`
        : 'Captured user prompt'
    );

    // Step 2: Preparing request
    const courseScopeLabel = body.lecture
      ? `${body.lecture.code} ${body.lecture.title}`
      : 'All 13 modules';
    emitStep(
      'preparing_request',
      'completed',
      `${courseScopeLabel} · Google Gemini (${MODEL_NAME}) · ${body.messages.length} msg${body.messages.length === 1 ? '' : 's'}`
    );

    // Extract/prepare attachment contents alongside message parts
    const extractedAttachmentDocs: Array<{
      name: string;
      text: string;
      kind: 'word' | 'text' | 'image' | 'pdf';
    }> = [];

    const contents = await Promise.all(
      body.messages.map(async (msg, msgIdx) => {
        const isLastMsg = msgIdx === body.messages.length - 1;
        const parts: Array<
          { text: string } | { inlineData: { mimeType: string; data: string } }
        > = [];

        const textSections: string[] = [];
        if (msg.content && msg.content.trim()) {
          textSections.push(msg.content.trim());
        }

        if (Array.isArray(msg.attachments)) {
          for (const att of msg.attachments) {
            if (att.kind === 'text' && att.textContent) {
              textSections.push(
                `[Attached file: ${att.name}]\n\`\`\`\n${att.textContent}\n\`\`\``
              );
              if (isLastMsg) {
                extractedAttachmentDocs.push({
                  name: att.name,
                  text: att.textContent,
                  kind: 'text',
                });
              }
            } else if (att.kind === 'word' && att.data) {
              try {
                const mammoth = await import('mammoth');
                const buffer = Buffer.from(att.data, 'base64');
                const extracted = await mammoth.extractRawText({ buffer });
                const docText = extracted.value?.trim();
                if (docText) {
                  textSections.push(
                    `[Attached Word Document: ${att.name}]\n${docText.slice(0, 100_000)}`
                  );
                  if (isLastMsg) {
                    extractedAttachmentDocs.push({
                      name: att.name,
                      text: docText.slice(0, 12_000),
                      kind: 'word',
                    });
                  }
                } else {
                  textSections.push(`[Attached Word Document: ${att.name} (empty)]`);
                }
              } catch {
                textSections.push(
                  `[Attached Word Document: ${att.name} — unable to parse binary .doc; ask user to export as .docx or .pdf if needed]`
                );
              }
            } else if ((att.kind === 'image' || att.kind === 'pdf') && att.data) {
              parts.push({
                inlineData: {
                  mimeType: att.mimeType,
                  data: att.data,
                },
              });
              if (isLastMsg) {
                extractedAttachmentDocs.push({
                  name: att.name,
                  text: `Uploaded ${att.kind.toUpperCase()} document: ${att.name}`,
                  kind: att.kind,
                });
              }
            } else {
              textSections.push(`[Previously attached file: ${att.name}]`);
            }
          }
        }

        if (textSections.length > 0) {
          parts.push({ text: textSections.join('\n\n') });
        } else if (parts.length === 0) {
          parts.push({ text: 'Please analyze the attached material.' });
        }

        return {
          role: msg.role === 'assistant' ? 'model' : 'user',
          parts,
        };
      })
    );

    // Step 3: Searching documents (convert question to embedding)
    const rawQueryText =
      (lastUserMessage?.content || '').trim() ||
      (extractedAttachmentDocs.length > 0
        ? `Analyze ${extractedAttachmentDocs.map((d) => d.name).join(', ')}`
        : 'Bachelor of Excellence course inquiry');

    emitStep(
      'searching_documents',
      'active',
      `Converting question to embedding (${EMBEDDING_MODEL_NAME})`
    );

    let queryVector: number[] = [];
    try {
      const embedRes = await withTimeout(
        genAI.ai.models.embedContent({
          model: EMBEDDING_MODEL_NAME,
          contents: rawQueryText,
        }),
        6000,
        'Embedding generation'
      );
      queryVector = embedRes.embeddings?.[0]?.values || [];
      if (queryVector.length === 0) {
        throw new Error('Empty embedding vector returned.');
      }
      emitStep(
        'searching_documents',
        'completed',
        `Embedded query (${EMBEDDING_MODEL_NAME} · ${queryVector.length}d)`
      );
    } catch (err) {
      const friendly = formatFriendlyError(err);
      emitStep('searching_documents', 'error', friendly);
      emitEvent({ type: 'error', error: `Retrieval embedding failed: ${friendly}` });
      if (!clientClosed) res.end();
      return;
    }

    if (clientClosed) {
      res.end();
      return;
    }

    // Step 4: Retrieving context (Qdrant or vector store filtered by course)
    const courseFilterText = body.lecture
      ? `filtered by ${body.lecture.code} ${body.lecture.title}`
      : 'across all modules';
    const usingQdrant = Boolean(process.env.QDRANT_URL);
    emitStep(
      'retrieving_context',
      'active',
      usingQdrant
        ? `Searching Qdrant ${courseFilterText}`
        : `Searching vector index (${courseFilterText})`
    );

    let retrievedSources: RagSourceCitation[] = [];
    try {
      if (usingQdrant) {
        retrievedSources = await searchQdrant(
          queryVector,
          body.lecture,
          body.courseTitle || 'Bachelor of Excellence'
        );
      } else {
        const curriculumChunks = await withTimeout(
          getCurriculumVectors(genAI),
          7000,
          'Curriculum vector index'
        );

        const filteredCurriculum = body.lecture
          ? curriculumChunks.filter(
              (c) =>
                c.lectureCode === body.lecture?.code ||
                c.courseName.toLowerCase().includes(body.lecture?.title.toLowerCase() || '')
            )
          : curriculumChunks;

        const candidateChunks: Array<VectorChunk & { sourceType: 'lecture' | 'file' }> =
          filteredCurriculum.map((c) => ({ ...c, sourceType: 'lecture' as const }));

        if (extractedAttachmentDocs.length > 0) {
          const docChunkList: Array<VectorChunk & { sourceType: 'file' }> = [];
          for (const doc of extractedAttachmentDocs) {
            const pageSize = 700;
            const cleanText = doc.text.trim();
            if (cleanText.length <= pageSize) {
              docChunkList.push({
                id: `file-${doc.name}-p1`,
                lectureId: body.lecture?.code || 'uploaded',
                lectureCode: body.lecture?.code || 'DOC',
                documentTitle: doc.name,
                courseName: body.lecture
                  ? `${body.lecture.code} ${body.lecture.title}`
                  : 'Uploaded Material',
                page: 'p. 1',
                text: cleanText,
                sourceType: 'file',
              });
            } else {
              const maxPages = Math.min(4, Math.ceil(cleanText.length / pageSize));
              for (let p = 0; p < maxPages; p++) {
                docChunkList.push({
                  id: `file-${doc.name}-p${p + 1}`,
                  lectureId: body.lecture?.code || 'uploaded',
                  lectureCode: body.lecture?.code || 'DOC',
                  documentTitle: doc.name,
                  courseName: body.lecture
                    ? `${body.lecture.code} ${body.lecture.title}`
                    : 'Uploaded Material',
                  page: `p. ${p + 1}`,
                  text: cleanText.slice(p * pageSize, (p + 1) * pageSize),
                  sourceType: 'file',
                });
              }
            }
          }

          if (docChunkList.length > 0) {
            const docVectors = await withTimeout(
              embedTextsIndividually(
                genAI,
                docChunkList.map((d) => d.text),
                4
              ),
              6000,
              'Uploaded document embeddings'
            );
            docChunkList.forEach((d, idx) => {
              d.embedding = docVectors[idx] || [];
              candidateChunks.push(d);
            });
          }
        }

        const scored = candidateChunks
          .map((chunk) => ({
            chunk,
            score: cosineSimilarity(queryVector, chunk.embedding || []),
          }))
          .sort((a, b) => b.score - a.score)
          .slice(0, 3);

        retrievedSources = scored.map(({ chunk, score }) => ({
          id: chunk.id,
          documentTitle: chunk.documentTitle,
          courseName: chunk.courseName,
          page: chunk.page,
          relevanceScore: Number(Math.max(0, Math.min(1, score)).toFixed(3)),
          snippet: chunk.text.slice(0, 220),
          sourceType: chunk.sourceType,
        }));
      }

      emitStep(
        'retrieving_context',
        'completed',
        `${retrievedSources.length} relevant chunk${retrievedSources.length === 1 ? '' : 's'} retrieved (${courseFilterText})`
      );
    } catch (err) {
      const friendly = formatFriendlyError(err);
      emitStep('retrieving_context', 'error', friendly);
      emitEvent({ type: 'error', error: `Context retrieval failed: ${friendly}` });
      if (!clientClosed) res.end();
      return;
    }

    if (clientClosed) {
      res.end();
      return;
    }

    // Step 5: Preparing prompt
    emitStep(
      'preparing_prompt',
      'active',
      'Combining retrieved passages, history, and question'
    );

    const retrievedContextBlock =
      retrievedSources.length > 0
        ? [
            'RETRIEVED VECTOR CONTEXT PASSAGES:',
            ...retrievedSources.map(
              (src, i) =>
                `[${i + 1}] ${src.documentTitle} (${src.courseName}, ${src.page}, score ${src.relevanceScore.toFixed(2)}): ${src.snippet}`
            ),
          ].join('\n')
        : '';

    const systemInstruction = [buildSystemInstruction(body), retrievedContextBlock]
      .filter(Boolean)
      .join('\n\n');

    emitStep(
      'preparing_prompt',
      'completed',
      `Combined ${retrievedSources.length} passages + ${body.messages.length} history turns`
    );

    // Step 6: Generating answer
    emitStep(
      'generating_answer',
      'active',
      `Sending prompt to Google Gemini (${MODEL_NAME})`
    );

    const isRateLimitError = (err: unknown): boolean => {
      const msg = err instanceof Error ? err.message : String(err ?? '');
      return (
        msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.toLowerCase().includes('rate limit')
      );
    };

    const isTransientError = (err: unknown): boolean => {
      const msg = err instanceof Error ? err.message : String(err ?? '');
      return (
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('high demand') ||
        msg.includes('TIMEOUT') ||
        msg.includes('500') ||
        msg.includes('502') ||
        msg.includes('504') ||
        msg.includes('ECONNRESET') ||
        msg.includes('ETIMEDOUT')
      );
    };

    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    const hasBinaryAttachment = body.messages.some((m) =>
      m.attachments?.some((a) => a.kind === 'pdf' || a.kind === 'image')
    );
    const primaryTimeoutMs = hasBinaryAttachment ? 9500 : 4500;

    const attemptConfigs: Array<{
      model: string;
      delayMs: number;
      useThinkingLow: boolean;
      connectTimeoutMs: number;
      isFallback: boolean;
    }> = [
      {
        model: MODEL_NAME,
        delayMs: 0,
        useThinkingLow: true,
        connectTimeoutMs: primaryTimeoutMs,
        isFallback: false,
      },
      {
        model: FALLBACK_MODEL_NAME,
        delayMs: 0,
        useThinkingLow: false,
        connectTimeoutMs: 10000,
        isFallback: true,
      },
      {
        model: FALLBACK_MODEL_NAME,
        delayMs: 400,
        useThinkingLow: false,
        connectTimeoutMs: 12000,
        isFallback: true,
      },
    ];

    let lastError: unknown = null;
    let streamedAnyChunk = false;
    let usedModel = MODEL_NAME;
    let fallbackUsed = false;
    let failureReasonDetail = 'Primary model busy';

    for (let i = 0; i < attemptConfigs.length; i++) {
      if (clientClosed) {
        res.end();
        return;
      }

      const attempt = attemptConfigs[i];
      if (attempt.delayMs > 0) {
        await sleep(attempt.delayMs);
        if (clientClosed) {
          res.end();
          return;
        }
      }

      if (attempt.isFallback) {
        fallbackUsed = true;
        usedModel = attempt.model;
        emitStep(
          'generating_answer',
          'active',
          `${failureReasonDetail} — failing over to ${attempt.model}`
        );
      }

      try {
        const deadline = Date.now() + attempt.connectTimeoutMs;
        const stream = await withTimeout(
          genAI.ai.models.generateContentStream({
            model: attempt.model,
            contents,
            config: {
              systemInstruction,
              ...(attempt.useThinkingLow
                ? { thinkingConfig: { thinkingLevel: genAI.ThinkingLevel.LOW } }
                : {}),
            },
          }),
          attempt.connectTimeoutMs,
          'AI stream open'
        );

        const iterator = stream[Symbol.asyncIterator]();
        while (true) {
          if (clientClosed) break;
          const stepPromise = iterator.next();
          const step = streamedAnyChunk
            ? await stepPromise
            : await withTimeout(
                stepPromise,
                Math.max(500, deadline - Date.now()),
                'First token'
              );
          if (step.done) break;
          const text = step.value?.text;
          if (text) {
            if (!streamedAnyChunk) {
              usedModel = attempt.model;
              emitStep(
                'generating_answer',
                'completed',
                fallbackUsed
                  ? `Fallback model ${usedModel} responding`
                  : `Google Gemini (${usedModel}) responding`
              );
              emitStep('streaming_response', 'active', 'Streaming tokens...');
            }
            streamedAnyChunk = true;
            emitEvent({ type: 'delta', text });
          }
        }

        if (!clientClosed) {
          if (!streamedAnyChunk) {
            emitStep('generating_answer', 'completed', `Google Gemini (${usedModel})`);
          }
          emitStep('streaming_response', 'completed', 'All tokens received');

          // Step 8: Displaying sources
          emitStep('displaying_sources', 'active', 'Attaching cited chunks');
          emitEvent({ type: 'sources', sources: retrievedSources });
          emitStep(
            'displaying_sources',
            'completed',
            `${retrievedSources.length} source${retrievedSources.length === 1 ? '' : 's'} cited`
          );

          // Step 9: Completed
          const responseTimeMs = Date.now() - requestStartedAt;
          const completionMeta: RagCompletionMeta = {
            provider: 'Google Gemini',
            model: usedModel,
            primaryModel: MODEL_NAME,
            responseTimeMs,
            fallbackUsed,
          };
          emitEvent({ type: 'meta', meta: completionMeta });
          emitStep(
            'completed',
            'completed',
            `${completionMeta.provider} · ${usedModel} · ${(responseTimeMs / 1000).toFixed(2)}s${fallbackUsed ? ' (fallback)' : ''}`
          );
          emitEvent({ type: 'done' });
          res.end();
        }
        return;
      } catch (err) {
        lastError = err;
        const canFailoverFromPrimaryRateLimit = !attempt.isFallback && isRateLimitError(err);
        if (canFailoverFromPrimaryRateLimit) {
          failureReasonDetail = 'Primary model rate-limited';
          continue;
        }
        if (streamedAnyChunk || !isTransientError(err)) {
          break;
        }
        failureReasonDetail = 'Primary model busy';
      }
    }

    if (!clientClosed) {
      const friendlyMessage = formatFriendlyError(lastError);
      emitStep(
        streamedAnyChunk ? 'streaming_response' : 'generating_answer',
        'error',
        friendlyMessage
      );
      emitEvent({ type: 'error', error: friendlyMessage });
      res.end();
    }
  } catch (unexpectedErr) {
    console.error('Unexpected error in /api/chat:', unexpectedErr);
    if (!clientClosed && !res.writableEnded) {
      const msg = formatFriendlyError(unexpectedErr);
      emitEvent({ type: 'error', error: msg });
      res.end();
    }
  }
}
