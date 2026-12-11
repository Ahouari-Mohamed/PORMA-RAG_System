import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { loadSupabaseConfig } from '../lib/supabase';
import { validateAcademicEmail } from '../utils/academicEmail';

const SESSION_TOKEN_STORAGE_KEY = 'porma_student_session_v1';

export interface AuthenticatedStudent {
  id: string;
  email: string;
  fullName: string;
  programLevel: 'bachelor';
  academicYear: 3;
}

interface SignInResult {
  ok: boolean;
  error?: string;
  code?: string;
}

interface AuthContextValue {
  student: AuthenticatedStudent | null;
  token: string | null;
  loading: boolean;
  configured: boolean;
  configError: string | null;
  academicDomains: string[];
  guestPreview: boolean;
  enterGuestPreview: () => void;
  exitGuestPreview: () => void;
  signIn: (email: string, password: string) => Promise<SignInResult>;
  signOut: () => void;
  getAccessToken: () => string | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readStoredToken(): string | null {
  try {
    return localStorage.getItem(SESSION_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveStoredToken(token: string | null) {
  try {
    if (token) {
      localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [student, setStudent] = useState<AuthenticatedStudent | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);
  const [academicDomains, setAcademicDomains] = useState<string[]>([]);
  const [guestPreview, setGuestPreview] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function init() {
      try {
        const cfg = await loadSupabaseConfig();
        if (!mounted) return;

        setConfigured(cfg.configured);
        setConfigError(cfg.configError || null);
        setAcademicDomains(cfg.academicDomains);

        if (!cfg.configured) {
          saveStoredToken(null);
          return;
        }

        const existingToken = readStoredToken();
        if (!existingToken) {
          return;
        }

        const res = await fetch('/api/auth/session', {
          headers: {
            Authorization: `Bearer ${existingToken}`,
          },
        });

        if (!mounted) return;

        if (!res.ok) {
          saveStoredToken(null);
          setToken(null);
          setStudent(null);
          return;
        }

        const payload = (await res.json()) as {
          authenticated?: boolean;
          student?: AuthenticatedStudent;
        };

        if (payload.authenticated && payload.student) {
          setToken(existingToken);
          setStudent(payload.student);
        } else {
          saveStoredToken(null);
          setToken(null);
          setStudent(null);
        }
      } catch (err) {
        console.error('Auth initialization error:', err);
        if (mounted) {
          saveStoredToken(null);
          setToken(null);
          setStudent(null);
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    void init();

    return () => {
      mounted = false;
    };
  }, []);

  const signIn = useCallback(
    async (email: string, password: string): Promise<SignInResult> => {
      const emailCheck = validateAcademicEmail(email, academicDomains);
      if (!emailCheck.valid) {
        return {
          ok: false,
          error: emailCheck.reason || 'Veuillez saisir une adresse e-mail universitaire valide.',
        };
      }

      if (!password) {
        return {
          ok: false,
          error: 'Veuillez saisir le mot de passe attribué par votre administrateur universitaire.',
        };
      }

      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: emailCheck.normalizedEmail,
            password,
          }),
        });

        const payload = (await res.json()) as {
          token?: string;
          student?: AuthenticatedStudent;
          error?: string;
          code?: string;
        };

        if (!res.ok || !payload.token || !payload.student) {
          return {
            ok: false,
            error: payload.error || 'Connexion impossible pour le moment. Veuillez réessayer.',
            code: payload.code,
          };
        }

        saveStoredToken(payload.token);
        setToken(payload.token);
        setStudent(payload.student);
        setGuestPreview(false);
        return { ok: true };
      } catch {
        return {
          ok: false,
          error: 'Impossible de joindre le serveur d\'authentification. Veuillez réessayer.',
        };
      }
    },
    [academicDomains]
  );

  const signOut = useCallback(() => {
    saveStoredToken(null);
    setToken(null);
    setStudent(null);
    setGuestPreview(false);
  }, []);

  const getAccessToken = useCallback(() => token, [token]);

  return (
    <AuthContext.Provider
      value={{
        student,
        token,
        loading,
        configured,
        configError,
        academicDomains,
        guestPreview,
        enterGuestPreview: () => setGuestPreview(true),
        exitGuestPreview: () => setGuestPreview(false),
        signIn,
        signOut,
        getAccessToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
