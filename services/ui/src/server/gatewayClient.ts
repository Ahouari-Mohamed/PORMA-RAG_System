import {
  type ApiRequest,
  type ApiResponse,
  sendJson,
} from './authHelpers.js';

export interface ServiceTarget {
  baseUrl: string;
  kind: 'gateway' | 'retrieval' | 'llm-gateway';
}

export interface GatewayProviderStatus {
  id: string;
  default_model: string;
  needs_key: boolean;
  configured: boolean;
  status: 'healthy' | 'degraded' | 'open';
  failures: number;
  in_flight: number;
  retry_after_s: number;
}

export interface GatewayReadyResponse {
  status?: string;
  ready?: boolean;
  dependencies?: {
    retrieval?: { url?: string; ready?: boolean };
    llm_gateway?: { url?: string; ready?: boolean };
  };
}

let cachedWorkingTargets: Partial<Record<ServiceTarget['kind'], { target: ServiceTarget; expiresAt: number }>> = {};

function cleanBaseUrl(raw?: string): string {
  return (raw || '').trim().replace(/\/+$/, '');
}

function parsePort(envName: string, fallbackPort: number): number {
  const raw = Number(process.env[envName]);
  return Number.isInteger(raw) && raw > 0 && raw <= 65535 ? raw : fallbackPort;
}

function buildCandidatesForService(
  kind: ServiceTarget['kind'],
  envUrl: string,
  dockerHost: string,
  hostPort: number
): ServiceTarget[] {
  const isDockerHostname = Boolean(envUrl) && new RegExp(`^https?://${dockerHost}(?::\\d+)?$`, 'i').test(envUrl);
  const localCandidates: ServiceTarget[] = [
    { baseUrl: `http://localhost:${hostPort}`, kind },
    { baseUrl: `http://127.0.0.1:${hostPort}`, kind },
  ];

  // If explicitly configured to a non-Docker custom URL, honor it first with localhost port fallback.
  const ordered: ServiceTarget[] = [];
  if (envUrl && !isDockerHostname) {
    ordered.push({ baseUrl: envUrl, kind }, ...localCandidates);
  } else if (process.env.NODE_ENV === 'production') {
    ordered.push({ baseUrl: envUrl || `http://${dockerHost}:8000`, kind }, ...localCandidates);
  } else {
    ordered.push(...localCandidates, { baseUrl: envUrl || `http://${dockerHost}:8000`, kind });
  }

  const seen = new Set<string>();
  const unique = ordered.filter((c) => {
    if (seen.has(c.baseUrl)) return false;
    seen.add(c.baseUrl);
    return true;
  });

  const cached = cachedWorkingTargets[kind];
  if (cached && cached.expiresAt > Date.now()) {
    return [cached.target, ...unique.filter((c) => c.baseUrl !== cached.target.baseUrl)];
  }
  return unique;
}

export function getGatewayTargets(): ServiceTarget[] {
  const gatewayUrl = cleanBaseUrl(process.env.GATEWAY_URL);
  const gatewayPort = parsePort('GATEWAY_PORT', 8000);
  return buildCandidatesForService('gateway', gatewayUrl, 'gateway', gatewayPort);
}

export function getRetrievalTargets(): ServiceTarget[] {
  const retrievalUrl = cleanBaseUrl(process.env.RETRIEVAL_URL);
  const retrievalPort = parsePort('RETRIEVAL_PORT', 8003);
  return buildCandidatesForService('retrieval', retrievalUrl, 'retrieval', retrievalPort);
}

export function getLlmGatewayTargets(): ServiceTarget[] {
  const llmUrl = cleanBaseUrl(process.env.LLM_GATEWAY_URL);
  const llmPort = parsePort('LLM_GATEWAY_PORT', 8004);
  return buildCandidatesForService('llm-gateway', llmUrl, 'llm-gateway', llmPort);
}

function rememberTarget(target: ServiceTarget): void {
  cachedWorkingTargets[target.kind] = {
    target,
    expiresAt: Date.now() + 60_000,
  };
}

export async function fetchFromTargets(
  targets: ServiceTarget[],
  pathForTarget: (target: ServiceTarget) => string | null,
  init: RequestInit,
  timeoutMs = 5000
): Promise<{ response: Response; target: ServiceTarget } | null> {
  for (const target of targets) {
    const path = pathForTarget(target);
    if (!path) continue;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const parentSignal = init.signal;
    const onParentAbort = () => controller.abort();
    parentSignal?.addEventListener('abort', onParentAbort, { once: true });

    try {
      const response = await fetch(`${target.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
      });
      if (response.ok) {
        rememberTarget(target);
        return { response, target };
      }
      if (response.status >= 400 && response.status < 500) {
        return { response, target };
      }
    } catch {
      if (parentSignal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
    } finally {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onParentAbort);
    }
  }

  return null;
}

export async function probeGatewayHealth(): Promise<{
  gatewayReady: boolean;
  retrievalReady: boolean;
  llmGatewayReady: boolean;
}> {
  const result = await fetchFromTargets(
    getGatewayTargets(),
    () => '/ready',
    { method: 'GET', headers: { Accept: 'application/json' } },
    2000
  );

  if (!result || !result.response.ok) {
    return {
      gatewayReady: false,
      retrievalReady: false,
      llmGatewayReady: false,
    };
  }

  try {
    const data = (await result.response.json()) as GatewayReadyResponse;
    return {
      gatewayReady: true,
      retrievalReady: Boolean(data.dependencies?.retrieval?.ready ?? data.ready),
      llmGatewayReady: Boolean(data.dependencies?.llm_gateway?.ready ?? data.ready),
    };
  } catch {
    return {
      gatewayReady: true,
      retrievalReady: false,
      llmGatewayReady: false,
    };
  }
}

export async function handleProvidersRequest(
  _req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  try {
    const targets = [...getGatewayTargets(), ...getLlmGatewayTargets()];
    const result = await fetchFromTargets(
      targets,
      () => '/providers',
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
      4500
    );

    if (!result) {
      sendJson(res, 503, {
        error: 'La passerelle est indisponible.',
        providers: [],
      });
      return;
    }

    if (!result.response.ok) {
      sendJson(res, result.response.status, {
        error: `La passerelle a renvoyé le statut ${result.response.status}.`,
        providers: [],
      });
      return;
    }

    const data = (await result.response.json()) as {
      providers?: GatewayProviderStatus[];
    };
    sendJson(res, 200, {
      providers: Array.isArray(data.providers) ? data.providers : [],
    });
  } catch {
    sendJson(res, 503, {
      error: 'Impossible de récupérer l\'état des fournisseurs.',
      providers: [],
    });
  }
}

export async function handleCoursesRequest(
  _req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  try {
    const targets = [...getGatewayTargets(), ...getRetrievalTargets()];
    const result = await fetchFromTargets(
      targets,
      () => '/courses/details',
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
      8000
    );

    if (!result) {
      sendJson(res, 503, {
        error: 'Le service de recherche est indisponible.',
        courses: [],
      });
      return;
    }

    if (!result.response.ok) {
      sendJson(res, result.response.status, {
        error: `Erreur lors de la récupération des cours (HTTP ${result.response.status}).`,
        courses: [],
      });
      return;
    }

    const data = await result.response.json();
    sendJson(res, 200, data);
  } catch {
    sendJson(res, 503, {
      error: 'Impossible de charger les cours depuis Qdrant.',
      courses: [],
    });
  }
}

export async function handleCourseDetailRequest(
  _req: ApiRequest,
  res: ApiResponse,
  courseKey: string
): Promise<void> {
  const cleanKey = (courseKey || '').trim();
  if (!cleanKey) {
    sendJson(res, 400, { error: 'Clé de cours requise.' });
    return;
  }

  try {
    const targets = [...getGatewayTargets(), ...getRetrievalTargets()];
    const encodedKey = encodeURIComponent(cleanKey);
    const result = await fetchFromTargets(
      targets,
      () => `/courses/${encodedKey}`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
      8000
    );

    if (!result) {
      sendJson(res, 503, {
        error: 'Le service de recherche est indisponible.',
      });
      return;
    }

    if (!result.response.ok) {
      sendJson(res, result.response.status, {
        error: `Erreur lors de la récupération du module « ${cleanKey} » (HTTP ${result.response.status}).`,
      });
      return;
    }

    const data = await result.response.json();
    sendJson(res, 200, data);
  } catch {
    sendJson(res, 503, {
      error: `Impossible de récupérer les extraits Qdrant pour « ${cleanKey} ».`,
    });
  }
}

export interface RagChatGatewayPayload {
  question: string;
  course: string | null;
  top_k: number;
  provider: string;
  actionType: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  attachments: Array<{
    name: string;
    mimeType: string;
    kind: 'pdf' | 'word' | 'text' | 'image';
    textContent?: string;
    data?: string;
  }>;
  chat_id: string;
  student_id: string | null;
}

export async function streamRagChatViaGateway(
  payload: RagChatGatewayPayload,
  signal?: AbortSignal
): Promise<{ response: Response; target: ServiceTarget } | null> {
  return fetchFromTargets(
    getGatewayTargets(),
    () => '/ui/rag/chat',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(payload),
      signal,
    },
    140_000
  );
}
