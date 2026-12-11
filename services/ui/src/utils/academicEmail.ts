const PERSONAL_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.fr',
  'yahoo.co.uk',
  'yahoo.ca',
  'hotmail.com',
  'hotmail.fr',
  'hotmail.co.uk',
  'outlook.com',
  'outlook.fr',
  'live.com',
  'live.fr',
  'msn.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'proton.me',
  'protonmail.com',
  'pm.me',
  'aol.com',
  'gmx.com',
  'gmx.fr',
  'mail.com',
  'yandex.com',
  'yandex.ru',
  'zoho.com',
  'tutanota.com',
  'tuta.io',
  'hey.com',
]);

const ACADEMIC_TLD_REGEX = /(?:^|\.)(?:edu|edu\.[a-z]{2,3}|ac\.[a-z]{2,3})$/i;

const ACADEMIC_HOST_KEYWORDS = [
  'etu',
  'etudiant',
  'student',
  'students',
  'alumni',
  'univ',
  'university',
  'universite',
  'college',
  'school',
  'ecole',
  'academy',
  'academie',
  'campus',
  'institut',
  'institute',
  'faculty',
  'faculte',
  'polytech',
  'ensias',
  'ensam',
  'ens',
  'emi',
  'inpt',
  'insea',
  'enim',
  'encg',
  'est',
  'fst',
  'ofppt',
  'uca',
  'um5',
  'um6p',
  'uh2c',
  'usmba',
  'uit',
  'uae',
  'ump',
  'uiz',
  'ucd',
  'usms',
];

export interface AcademicEmailValidationResult {
  valid: boolean;
  normalizedEmail: string;
  domain: string;
  reason?: string;
}

export function validateAcademicEmail(
  rawEmail: string,
  extraAllowedDomains: string[] = []
): AcademicEmailValidationResult {
  const normalizedEmail = rawEmail.trim().toLowerCase();
  const basicFormat = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  if (!normalizedEmail || !basicFormat.test(normalizedEmail)) {
    return {
      valid: false,
      normalizedEmail,
      domain: '',
      reason: 'Enter a valid academic email address.',
    };
  }

  const parts = normalizedEmail.split('@');
  const domain = parts[1] || '';

  if (PERSONAL_EMAIL_DOMAINS.has(domain)) {
    return {
      valid: false,
      normalizedEmail,
      domain,
      reason:
        'Personal email providers are not accepted. Please use your academic or university email (e.g. name@etu.univ.ac.ma or name@university.edu).',
    };
  }

  const normalizedExtras = extraAllowedDomains
    .map((d) => d.trim().toLowerCase().replace(/^[@.]+/, ''))
    .filter(Boolean);

  if (normalizedExtras.length > 0) {
    const matchesExtra = normalizedExtras.some(
      (allowed) => domain === allowed || domain.endsWith(`.${allowed}`)
    );
    if (matchesExtra) {
      return {
        valid: true,
        normalizedEmail,
        domain,
      };
    }
  }

  if (ACADEMIC_TLD_REGEX.test(domain)) {
    return {
      valid: true,
      normalizedEmail,
      domain,
    };
  }

  const domainLabels = domain.split('.');
  const hasAcademicKeyword = domainLabels.some((label) =>
    ACADEMIC_HOST_KEYWORDS.some(
      (kw) => label === kw || label.startsWith(`${kw}-`) || label.endsWith(`-${kw}`)
    )
  );

  if (hasAcademicKeyword) {
    return {
      valid: true,
      normalizedEmail,
      domain,
    };
  }

  return {
    valid: false,
    normalizedEmail,
    domain,
    reason:
      'Please use a recognized academic email domain (.edu, .ac.*, .edu.*, or an institutional university domain).',
  };
}
