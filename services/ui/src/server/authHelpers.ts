import crypto from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import { createClient } from '@supabase/supabase-js';
import { validateAcademicEmail } from '../utils/academicEmail.js';
import { probeGatewayHealth } from './gatewayClient.js';

export type ApiRequest = IncomingMessage & {
  body?: unknown;
};

export type ApiResponse = ServerResponse & {
  flushHeaders?: () => void;
};

export const MODEL_NAME = 'gemini-4-hydrogen';

export function sendJson(res: ApiResponse, statusCode: number, data: unknown): void {
  if (res.writableEnded) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

export async function readJsonBody<T = Record<string, unknown>>(req: ApiRequest): Promise<T | null> {
  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body)) {
      const raw = req.body.toString('utf8').trim();
      if (!raw) return null;
      return JSON.parse(raw) as T;
    }
    if (typeof req.body === 'string') {
      const raw = req.body.trim();
      if (!raw) return null;
      return JSON.parse(raw) as T;
    }
    if (typeof req.body === 'object') {
      return req.body as T;
    }
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return null;
  return JSON.parse(raw) as T;
}

export function normalizeSupabaseUrlServer(raw: string): {
  valid: boolean;
  url: string;
  error?: string;
} {
  let cleaned = raw.trim().replace(/^["']|["']$/g, '').trim();
  if (!cleaned) return { valid: false, url: '' };
  if (/^MY_/i.test(cleaned) || cleaned.includes('<') || cleaned.includes('your-project')) {
    return { valid: false, url: '', error: 'SUPABASE_URL contains a placeholder value.' };
  }
  if (!/^https?:\/\//i.test(cleaned) && /^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  }
  try {
    const parsed = new URL(cleaned);
    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !parsed.hostname) {
      return {
        valid: false,
        url: '',
        error: 'SUPABASE_URL must be a valid https://<project-ref>.supabase.co URL.',
      };
    }
    return { valid: true, url: parsed.origin };
  } catch {
    return {
      valid: false,
      url: '',
      error: 'Invalid SUPABASE_URL: must be a valid https://<project-ref>.supabase.co URL.',
    };
  }
}

export function getSupabaseServerConfig() {
  const rawUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const rawAnonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';
  const rawServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const supabaseAnonKey = rawAnonKey.trim().replace(/^["']|["']$/g, '').trim();
  const supabaseServiceKey = rawServiceKey.trim().replace(/^["']|["']$/g, '').trim();
  const supabaseKey = supabaseServiceKey || supabaseAnonKey;
  const urlCheck = normalizeSupabaseUrlServer(rawUrl);

  const rawDomains = (
    process.env.ACADEMIC_EMAIL_DOMAINS ||
    process.env.VITE_ACADEMIC_EMAIL_DOMAINS ||
    ''
  ).trim();
  const academicDomains = rawDomains
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);

  const configured = Boolean(urlCheck.valid && supabaseKey);
  return {
    configured,
    supabaseUrl: configured ? urlCheck.url : '',
    supabaseKey: configured ? supabaseKey : '',
    academicDomains,
    configError:
      urlCheck.error ||
      (rawUrl.trim() && !supabaseKey ? 'SUPABASE_ANON_KEY is missing.' : undefined),
  };
}

export interface VerifiedStudentSession {
  id: string;
  email: string;
  fullName: string;
  programLevel: 'bachelor';
  academicYear: 3;
  exp: number;
}

function getSessionSigningSecret(supabaseKey: string): string {
  const configuredSecret = (process.env.SESSION_SECRET || '').trim();
  if (configuredSecret) return configuredSecret;
  const seed = `${supabaseKey}:${process.env.GEMINI_API_KEY || 'porma-local-fallback'}`;
  return crypto.createHash('sha256').update(seed).digest('hex');
}

export function signStudentSessionToken(
  student: Omit<VerifiedStudentSession, 'exp'>,
  supabaseKey: string
): string {
  const payload: VerifiedStudentSession = {
    ...student,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSigningSecret(supabaseKey))
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyStudentSessionToken(
  token: string,
  supabaseKey: string
): VerifiedStudentSession | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSigningSecret(supabaseKey))
    .update(encoded)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as VerifiedStudentSession;
    if (
      !parsed ||
      !parsed.id ||
      !parsed.email ||
      parsed.programLevel !== 'bachelor' ||
      parsed.academicYear !== 3 ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getBearerToken(req: ApiRequest): string {
  const header = req.headers.authorization;
  const authHeader = Array.isArray(header) ? header[0] || '' : header || '';
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
}

export async function handleHealth(_req: ApiRequest, res: ApiResponse): Promise<void> {
  const supabaseCfg = getSupabaseServerConfig();
  const health = await probeGatewayHealth();
  sendJson(res, 200, {
    ok: true,
    configured: health.gatewayReady,
    gatewayReady: health.gatewayReady,
    retrievalReady: health.retrievalReady,
    llmGatewayReady: health.llmGatewayReady,
    model: MODEL_NAME,
    supabaseAuthConfigured: supabaseCfg.configured,
  });
}

export function getVerifiedStudent(req: ApiRequest): VerifiedStudentSession | null {
  const supabaseCfg = getSupabaseServerConfig();
  if (!supabaseCfg.configured) {
    return null;
  }
  const token = getBearerToken(req);
  if (!token) {
    return null;
  }
  return verifyStudentSessionToken(token, supabaseCfg.supabaseKey);
}

export function handleAuthConfig(_req: ApiRequest, res: ApiResponse): void {
  const supabaseCfg = getSupabaseServerConfig();
  sendJson(res, 200, {
    configured: supabaseCfg.configured,
    academicDomains: supabaseCfg.academicDomains,
    configError: supabaseCfg.configError,
  });
}

export async function handleAuthLogin(req: ApiRequest, res: ApiResponse): Promise<void> {
  const supabaseCfg = getSupabaseServerConfig();
  if (!supabaseCfg.configured) {
    sendJson(res, 503, {
      error:
        supabaseCfg.configError ||
        'L\'authentification Supabase n\'est pas encore configurée.',
    });
    return;
  }

  let body: { email?: string; password?: string } | null = null;
  try {
    body = await readJsonBody<{ email?: string; password?: string }>(req);
  } catch {
    sendJson(res, 400, { error: 'Corps de requête JSON invalide.' });
    return;
  }

  const rawEmail = typeof body?.email === 'string' ? body.email : '';
  const password = typeof body?.password === 'string' ? body.password : '';

  const emailCheck = validateAcademicEmail(rawEmail, supabaseCfg.academicDomains);
  if (!emailCheck.valid) {
    sendJson(res, 400, {
      error: emailCheck.reason || 'Veuillez saisir une adresse e-mail universitaire valide.',
    });
    return;
  }

  if (!password) {
    sendJson(res, 400, { error: 'Le mot de passe est requis.' });
    return;
  }

  try {
    const supabase = createClient(supabaseCfg.supabaseUrl, supabaseCfg.supabaseKey);
    const { data, error } = await supabase.rpc('verify_third_year_student_login', {
      p_email: emailCheck.normalizedEmail,
      p_password: password,
    });

    if (error) {
      const msg = error.message || '';
      if (
        msg.includes('verify_third_year_student_login') ||
        error.code === 'PGRST202' ||
        error.code === '42883'
      ) {
        sendJson(res, 503, {
          error:
            'La fonction de vérification de la base de données n\'est pas encore installée. Exécutez supabase/students_auth.sql dans l\'éditeur SQL Supabase.',
        });
        return;
      }
      sendJson(res, 500, { error: 'Impossible de vérifier les identifiants dans la base de données.' });
      return;
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row || !row.status || row.status === 'invalid_credentials') {
      sendJson(res, 401, {
        error: 'E-mail universitaire ou mot de passe incorrect.',
        code: 'INVALID_CREDENTIALS',
      });
      return;
    }

    if (row.status === 'inactive_account') {
      sendJson(res, 403, {
        error:
          'Votre compte étudiant n\'est pas actif actuellement. Contactez l\'administrateur de votre université.',
        code: 'INACTIVE_ACCOUNT',
      });
      return;
    }

    if (
      row.status === 'ineligible_program_or_year' ||
      row.program_level !== 'bachelor' ||
      Number(row.academic_year) !== 3
    ) {
      const yearNum = Number(row.academic_year);
      const ordinalYear =
        yearNum === 1
          ? '1re année'
          : yearNum === 2
          ? '2e année'
          : Number.isFinite(yearNum)
          ? `${yearNum}e année`
          : '';

      let friendlyCohortMsg =
        'PORMA est actuellement réservé aux étudiants en 3e année de Bachelor. Si vos informations d\'inscription doivent être mises à jour, contactez votre administration.';

      if (row.program_level === 'master') {
        friendlyCohortMsg =
          'PORMA est actuellement réservé aux étudiants en 3e année de Bachelor. Votre compte est inscrit en Master.';
      } else if (row.program_level === 'doctorate') {
        friendlyCohortMsg =
          'PORMA est actuellement réservé aux étudiants en 3e année de Bachelor. Votre compte est inscrit en Doctorat.';
      } else if (row.program_level === 'bachelor' && ordinalYear) {
        friendlyCohortMsg = `PORMA est actuellement réservé aux étudiants en 3e année de Bachelor. Votre compte est inscrit en ${ordinalYear} de Bachelor.`;
      }

      sendJson(res, 403, {
        error: friendlyCohortMsg,
        code: 'INELIGIBLE_COHORT',
      });
      return;
    }

    if (row.status !== 'ok' || !row.student_id || !row.email) {
      sendJson(res, 401, { error: 'E-mail universitaire ou mot de passe incorrect.' });
      return;
    }

    const studentProfile = {
      id: String(row.student_id),
      email: String(row.email),
      fullName: String(row.full_name || row.email),
      programLevel: 'bachelor' as const,
      academicYear: 3 as const,
    };

    const token = signStudentSessionToken(studentProfile, supabaseCfg.supabaseKey);
    sendJson(res, 200, { token, student: studentProfile });
  } catch (err) {
    console.error('Login verification error:', err);
    sendJson(res, 500, { error: 'Impossible de vérifier les identifiants étudiant.' });
  }
}

export function handleAuthSession(req: ApiRequest, res: ApiResponse): void {
  const supabaseCfg = getSupabaseServerConfig();
  if (!supabaseCfg.configured) {
    sendJson(res, 401, { authenticated: false });
    return;
  }

  const token = getBearerToken(req);
  if (!token) {
    sendJson(res, 401, { authenticated: false });
    return;
  }

  const verified = verifyStudentSessionToken(token, supabaseCfg.supabaseKey);
  if (!verified) {
    sendJson(res, 401, { authenticated: false });
    return;
  }

  sendJson(res, 200, {
    authenticated: true,
    student: {
      id: verified.id,
      email: verified.email,
      fullName: verified.fullName,
      programLevel: verified.programLevel,
      academicYear: verified.academicYear,
    },
  });
}

export function authorizeChatRequest(req: ApiRequest, res: ApiResponse): boolean {
  const supabaseCfg = getSupabaseServerConfig();
  if (!supabaseCfg.configured) {
    return true;
  }

  const token = getBearerToken(req);
  if (!token) {
    sendJson(res, 401, { error: 'Connexion étudiant (3e année Bachelor) requise.' });
    return false;
  }

  const verified = verifyStudentSessionToken(token, supabaseCfg.supabaseKey);
  if (!verified) {
    sendJson(res, 401, {
      error: 'Session étudiant invalide ou expirée. Veuillez vous reconnecter.',
    });
    return false;
  }

  const emailCheck = validateAcademicEmail(verified.email, supabaseCfg.academicDomains);
  if (!emailCheck.valid) {
    sendJson(res, 403, {
      error: emailCheck.reason || 'L\'accès nécessite une adresse e-mail universitaire valide.',
    });
    return false;
  }

  return true;
}
