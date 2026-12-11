export interface SupabaseRuntimeConfig {
  configured: boolean;
  academicDomains: string[];
  configError?: string;
}

let cachedConfig: SupabaseRuntimeConfig | null = null;
let configPromise: Promise<SupabaseRuntimeConfig> | null = null;

export async function loadSupabaseConfig(): Promise<SupabaseRuntimeConfig> {
  if (cachedConfig) return cachedConfig;
  if (configPromise) return configPromise;

  configPromise = fetch('/api/auth/config')
    .then(async (res) => {
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        const previewText = await res.text().catch(() => '');
        const trimmed = previewText.replace(/\s+/g, ' ').trim().slice(0, 120);
        const detail = trimmed ? ` (${res.status}: ${trimmed})` : ` (HTTP ${res.status})`;
        return {
          configured: false,
          academicDomains: [],
          configError: `Le point d'accès (/api/auth/config) n'a pas renvoyé de JSON${detail}.`,
        };
      }
      const data = (await res.json()) as Partial<SupabaseRuntimeConfig>;
      const resolved: SupabaseRuntimeConfig = {
        configured: Boolean(data.configured),
        academicDomains: Array.isArray(data.academicDomains) ? data.academicDomains : [],
        configError: data.configError,
      };
      cachedConfig = resolved;
      return resolved;
    })
    .catch(() => ({
      configured: false,
      academicDomains: [],
      configError: 'Impossible de joindre /api/auth/config.',
    }))
    .finally(() => {
      configPromise = null;
    });

  return configPromise;
}
