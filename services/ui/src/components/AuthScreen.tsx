import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  Loader2,
  Lock,
  Mail,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { validateAcademicEmail } from '../utils/academicEmail';

export const AuthScreen: React.FC = () => {
  const {
    configured,
    configError,
    academicDomains,
    signIn,
    enterGuestPreview,
  } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorState, setErrorState] = useState<{ message: string; code?: string } | null>(null);

  const emailCheck =
    email.trim().length > 0 ? validateAcademicEmail(email, academicDomains) : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorState(null);

    const validation = validateAcademicEmail(email, academicDomains);
    if (!validation.valid) {
      setErrorState({
        message: validation.reason || 'Veuillez saisir une adresse e-mail universitaire valide.',
      });
      return;
    }

    if (!password) {
      setErrorState({
        message: 'Veuillez saisir le mot de passe attribué par votre administrateur universitaire.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await signIn(email, password);
      if (!res.ok) {
        setErrorState({
          message: res.error || 'Connexion impossible. Veuillez vérifier vos identifiants et réessayer.',
          code: res.code,
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-full w-full bg-dot-matrix text-[#F4F4F5] flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-[420px]">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center mb-7">
          <div className="w-11 h-11 rounded-2xl bg-[#16171C] border border-white/[0.12] flex items-center justify-center shadow-[0_8px_24px_rgba(0,0,0,0.45)] mb-3.5">
            <GraduationCap className="w-5 h-5 text-white" />
          </div>
          <h1 className="text-[24px] font-semibold tracking-tight text-white [text-wrap:balance]">
            Connexion à PORMA
          </h1>
          <p className="mt-1.5 text-[13.5px] text-zinc-400 max-w-[350px] leading-relaxed">
            Connectez-vous avec l&apos;e-mail universitaire et le mot de passe attribués par votre administrateur. Réservé aux étudiants en 3e année de Bachelor.
          </p>
        </div>

        {/* Sign-In Only Card */}
        <div className="rounded-2xl bg-[#14151A]/95 border border-white/[0.1] p-6 shadow-[0_18px_48px_rgba(0,0,0,0.65)]">
          {!configured && (
            <div className="mb-4 rounded-xl bg-amber-500/10 border border-amber-500/25 px-3.5 py-2.5 text-[12px] text-amber-200 leading-relaxed">
              {configError ? (
                <span>{configError}</span>
              ) : (
                <>
                  Les identifiants du projet Supabase (<code className="text-amber-100">SUPABASE_URL</code> et{' '}
                  <code className="text-amber-100">SUPABASE_ANON_KEY</code>) ne sont pas encore configurés dans les variables d&apos;environnement.
                </>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="auth-email"
                className="block text-[12px] font-medium text-zinc-300 mb-1.5"
              >
                E-mail universitaire
              </label>
              <div className="relative flex items-center">
                <Mail className="w-4 h-4 text-zinc-500 absolute left-3 pointer-events-none" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (errorState) setErrorState(null);
                  }}
                  placeholder="nom@etu.univ.ac.ma"
                  autoComplete="email"
                  className="w-full rounded-xl bg-[#0E0F13] border border-white/[0.1] focus:border-[#2589FF] pl-9 pr-9 py-2.5 text-[13.5px] text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
                />
                {emailCheck && (
                  <span className="absolute right-3">
                    {emailCheck.valid ? (
                      <CheckCircle2
                        className="w-4 h-4 text-emerald-400"
                        aria-label="E-mail académique valide"
                      />
                    ) : (
                      <AlertCircle
                        className="w-4 h-4 text-amber-400"
                        aria-label="E-mail non académique"
                      />
                    )}
                  </span>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-[12px] font-medium text-zinc-300 mb-1.5"
              >
                Mot de passe
              </label>
              <div className="relative flex items-center">
                <Lock className="w-4 h-4 text-zinc-500 absolute left-3 pointer-events-none" />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errorState) setErrorState(null);
                  }}
                  placeholder="Saisissez le mot de passe attribué"
                  autoComplete="current-password"
                  className="w-full rounded-xl bg-[#0E0F13] border border-white/[0.1] focus:border-[#2589FF] pl-9 pr-10 py-2.5 text-[13.5px] text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                  className="absolute right-2.5 p-1 text-zinc-500 hover:text-zinc-200 transition-colors"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {errorState && (
              <div
                role="alert"
                className={`rounded-xl px-3.5 py-3 flex items-start gap-2.5 text-[12.5px] leading-relaxed border ${
                  errorState.code === 'INELIGIBLE_COHORT' ||
                  errorState.code === 'INACTIVE_ACCOUNT'
                    ? 'bg-amber-500/[0.08] border-amber-400/25 text-amber-100'
                    : 'bg-red-500/[0.08] border-red-400/25 text-red-100'
                }`}
              >
                <AlertCircle
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    errorState.code === 'INELIGIBLE_COHORT' ||
                    errorState.code === 'INACTIVE_ACCOUNT'
                      ? 'text-amber-300'
                      : 'text-red-300'
                  }`}
                />
                <div className="space-y-1">
                  <p className="font-medium text-white text-[12.5px]">
                    {errorState.code === 'INELIGIBLE_COHORT'
                      ? 'Accès réservé à la 3e année de Bachelor'
                      : errorState.code === 'INACTIVE_ACCOUNT'
                      ? 'Compte inactif'
                      : 'Connexion impossible'}
                  </p>
                  <p className="text-[12px] opacity-90">{errorState.message}</p>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !configured}
              className="w-full rounded-xl bg-[#2589FF] hover:bg-[#1D78EB] disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium text-[13.5px] py-2.5 px-4 flex items-center justify-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2589FF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#14151A]"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Vérification du compte étudiant...</span>
                </>
              ) : (
                <>
                  <span>Se connecter</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-4 pt-4 border-t border-white/[0.08] text-center space-y-2">
            <p className="text-[11.5px] text-zinc-500">
              Les comptes et mots de passe sont fournis par l&apos;administration universitaire.
            </p>
            {!configured && (
              <button
                type="button"
                onClick={enterGuestPreview}
                className="text-[12.5px] text-zinc-400 hover:text-white transition-colors"
              >
                Continuer vers l&apos;aperçu de l&apos;espace de travail
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
