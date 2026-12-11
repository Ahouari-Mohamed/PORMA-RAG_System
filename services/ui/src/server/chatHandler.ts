import type { ProviderId } from '../types.js';
import {
  type ApiRequest,
  type ApiResponse,
  authorizeChatRequest,
  getVerifiedStudent,
  readJsonBody,
  sendJson,
} from './authHelpers.js';
import {
  type RagChatGatewayPayload,
  streamRagChatViaGateway,
} from './gatewayClient.js';

const VALID_PROVIDERS = new Set<ProviderId>(['ollama', 'groq', 'gemini', 'openrouter']);
const VALID_ACTIONS = new Set([
  'chat',
  'summarize',
  'key_terms',
  'check_understanding',
  'qcm',
  'flashcards',
]);

interface IncomingAttachment {
  name: string;
  mimeType: string;
  kind: 'image' | 'pdf' | 'word' | 'text';
  data?: string;
  textContent?: string;
}

interface IncomingHistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface ChatRequestBody {
  question?: string;
  course?: string | null;
  top_k?: number;
  provider?: ProviderId;
  actionType?: 'summarize' | 'key_terms' | 'check_understanding' | 'qcm' | 'flashcards' | 'chat';
  history?: IncomingHistoryMessage[];
  attachments?: IncomingAttachment[];
  chat_id?: string | null;
  student_id?: string | null;
}

export async function handleChatRequest(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (!authorizeChatRequest(req, res)) {
    return;
  }

  let body: ChatRequestBody | null = null;
  try {
    body = await readJsonBody<ChatRequestBody>(req);
  } catch {
    sendJson(res, 400, { error: 'Corps de requête JSON invalide.' });
    return;
  }

  const question = typeof body?.question === 'string' ? body.question.trim() : '';
  if (!body || !question) {
    sendJson(res, 400, { error: 'Le champ « question » est requis.' });
    return;
  }

  const rawProvider =
    typeof body.provider === 'string' && body.provider.trim()
      ? body.provider.trim().toLowerCase()
      : 'ollama';

  if (!VALID_PROVIDERS.has(rawProvider as ProviderId)) {
    sendJson(res, 400, {
      error: `Fournisseur non pris en charge « ${rawProvider} ». Choisissez parmi : ollama, groq, gemini, openrouter.`,
    });
    return;
  }

  const actionType =
    typeof body.actionType === 'string' && VALID_ACTIONS.has(body.actionType)
      ? body.actionType
      : 'chat';

  const topK =
    typeof body.top_k === 'number' && Number.isInteger(body.top_k) && body.top_k >= 1 && body.top_k <= 10
      ? body.top_k
      : 3;

  const course =
    typeof body.course === 'string' && body.course.trim() ? body.course.trim() : null;

  const history = Array.isArray(body.history)
    ? body.history
        .filter(
          (m) =>
            m &&
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.content === 'string' &&
            m.content.trim().length > 0
        )
        .map((m) => ({
          role: m.role,
          content: m.content.trim(),
        }))
    : [];

  const rawAttachments = Array.isArray(body.attachments) ? body.attachments : [];
  const preparedAttachments: RagChatGatewayPayload['attachments'] = [];

  for (const att of rawAttachments) {
    if (!att || typeof att.name !== 'string' || !att.kind) continue;
    if (att.kind === 'word' && att.data && !att.textContent) {
      try {
        const mammoth = await import('mammoth');
        const buffer = Buffer.from(att.data, 'base64');
        const extracted = await mammoth.extractRawText({ buffer });
        const docText = extracted.value?.trim();
        preparedAttachments.push({
          name: att.name,
          mimeType: att.mimeType || '',
          kind: att.kind,
          ...(docText ? { textContent: docText.slice(0, 100_000) } : {}),
        });
      } catch {
        preparedAttachments.push({
          name: att.name,
          mimeType: att.mimeType || '',
          kind: att.kind,
        });
      }
      continue;
    }

    preparedAttachments.push({
      name: att.name,
      mimeType: att.mimeType || '',
      kind: att.kind,
      ...(att.textContent !== undefined ? { textContent: att.textContent } : {}),
      ...(att.data !== undefined ? { data: att.data } : {}),
    });
  }

  const verifiedStudent = getVerifiedStudent(req);
  const studentId = verifiedStudent?.id ?? (typeof body.student_id === 'string' ? body.student_id : null);
  const chatId =
    typeof body.chat_id === 'string' && body.chat_id.trim()
      ? body.chat_id.trim()
      : crypto.randomUUID();

  const gatewayPayload: RagChatGatewayPayload = {
    question,
    course,
    top_k: topK,
    provider: rawProvider,
    actionType,
    history,
    attachments: preparedAttachments,
    chat_id: chatId,
    student_id: studentId,
  };

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  res.write(': connected\n\n');

  let clientClosed = false;
  let activeReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  const upstreamAbort = new AbortController();

  req.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
      upstreamAbort.abort();
      void activeReader?.cancel().catch(() => {});
    }
  });

  const emitEvent = (payload: Record<string, unknown>) => {
    if (!clientClosed && !res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    const gatewayResult = await streamRagChatViaGateway(gatewayPayload, upstreamAbort.signal);

    if (!gatewayResult) {
      const msg = 'La passerelle PORMA (gateway) est injoignable. Vérifiez les ports dans .env et démarrez les services.';
      emitEvent({ type: 'step', step: 'receiving_question', status: 'error', detail: msg });
      emitEvent({ type: 'error', error: msg });
      if (!clientClosed) res.end();
      return;
    }

    if (!gatewayResult.response.ok || !gatewayResult.response.body) {
      const msg = `La passerelle a renvoyé le code HTTP ${gatewayResult.response.status}.`;
      emitEvent({ type: 'step', step: 'preparing_request', status: 'error', detail: msg });
      emitEvent({ type: 'error', error: msg });
      if (!clientClosed) res.end();
      return;
    }

    const reader = gatewayResult.response.body.getReader();
    activeReader = reader;
    const decoder = new TextDecoder();
    let sseBuffer = '';

    while (true) {
      if (clientClosed) break;
      const { done, value } = await reader.read();
      if (done) break;

      sseBuffer += decoder.decode(value, { stream: true });
      const lines = sseBuffer.split('\n');
      sseBuffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;

        try {
          const evt = JSON.parse(jsonStr) as Record<string, unknown>;
          emitEvent(evt);
          if (evt.type === 'done' || evt.type === 'error') {
            if (!clientClosed) res.end();
            return;
          }
        } catch {
          // Ignore partial SSE chunk
        }
      }
    }

    if (!clientClosed && !res.writableEnded) {
      res.end();
    }
  } catch (unexpectedErr) {
    if (unexpectedErr instanceof DOMException && unexpectedErr.name === 'AbortError') {
      if (!res.writableEnded) res.end();
      return;
    }
    console.error('Unexpected error in /api/chat:', unexpectedErr);
    if (!clientClosed && !res.writableEnded) {
      const msg =
        unexpectedErr instanceof Error ? unexpectedErr.message : 'Échec de la requête vers la passerelle.';
      emitEvent({ type: 'error', error: msg });
      res.end();
    }
  }
}
