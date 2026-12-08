import type { PlatformSettings } from '../types';

export interface ResolvedRegistrationValidationPolicy {
  fullNameValidationEnabled: boolean;
  fullNameMinLength: number;
  fullNameMaxLength: number;
  usernameValidationEnabled: boolean;
  usernameMinLength: number;
  usernameMaxLength: number;
  emailValidationEnabled: boolean;
  phoneRequired: boolean;
  phoneValidationEnabled: boolean;
  errFullNameTooShort: string;
  errFullNameTooLong: string;
  errUsernameTaken: string;
  errUsernameInvalid: string;
  errEmailInvalid: string;
  errPhoneInvalid: string;
}

export const DEFAULT_REGISTRATION_VALIDATION_POLICY: ResolvedRegistrationValidationPolicy = {
  fullNameValidationEnabled: true,
  fullNameMinLength: 2,
  fullNameMaxLength: 100,
  usernameValidationEnabled: true,
  usernameMinLength: 3,
  usernameMaxLength: 30,
  emailValidationEnabled: true,
  phoneRequired: true,
  phoneValidationEnabled: true,
  errFullNameTooShort: 'Nama lengkap minimal {min} karakter.',
  errFullNameTooLong: 'Nama lengkap maksimal {max} karakter.',
  errUsernameTaken: 'Username sudah digunakan oleh pengguna lain. Silakan pilih username lain.',
  errUsernameInvalid:
    'Username harus {min}–{max} karakter dan hanya boleh berisi huruf, angka, titik, garis bawah (_), atau tanda hubung (-).',
  errEmailInvalid: 'Format alamat email tidak valid.',
  errPhoneInvalid:
    'Format nomor telepon tidak valid. Gunakan format Indonesia (+62 / 08) atau nomor internasional yang valid.',
};

export function clampNumber(raw: unknown, min: number, max: number, fallback: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function resolveRegistrationValidationPolicy(
  settings?: Partial<PlatformSettings> | Record<string, any> | null
): ResolvedRegistrationValidationPolicy {
  const s = settings || {};
  const fullNameMin = clampNumber(s.regFullNameMinLength, 1, 50, DEFAULT_REGISTRATION_VALIDATION_POLICY.fullNameMinLength);
  const fullNameMaxRaw = clampNumber(s.regFullNameMaxLength, 2, 200, DEFAULT_REGISTRATION_VALIDATION_POLICY.fullNameMaxLength);
  const fullNameMax = Math.max(fullNameMin, fullNameMaxRaw);

  const usernameMin = clampNumber(s.regUsernameMinLength, 2, 30, DEFAULT_REGISTRATION_VALIDATION_POLICY.usernameMinLength);
  const usernameMaxRaw = clampNumber(s.regUsernameMaxLength, 3, 64, DEFAULT_REGISTRATION_VALIDATION_POLICY.usernameMaxLength);
  const usernameMax = Math.max(usernameMin, usernameMaxRaw);

  const pickMsg = (raw: unknown, fallback: string): string => {
    const str = String(raw ?? '').trim();
    return str ? str.slice(0, 240) : fallback;
  };

  return {
    fullNameValidationEnabled: s.regFullNameValidationEnabled !== false,
    fullNameMinLength: fullNameMin,
    fullNameMaxLength: fullNameMax,
    usernameValidationEnabled: s.regUsernameValidationEnabled !== false,
    usernameMinLength: usernameMin,
    usernameMaxLength: usernameMax,
    emailValidationEnabled: s.regEmailValidationEnabled !== false,
    phoneRequired: s.regPhoneRequired !== false,
    phoneValidationEnabled: s.regPhoneValidationEnabled !== false,
    errFullNameTooShort: pickMsg(s.regErrFullNameTooShort, DEFAULT_REGISTRATION_VALIDATION_POLICY.errFullNameTooShort),
    errFullNameTooLong: pickMsg(s.regErrFullNameTooLong, DEFAULT_REGISTRATION_VALIDATION_POLICY.errFullNameTooLong),
    errUsernameTaken: pickMsg(s.regErrUsernameTaken, DEFAULT_REGISTRATION_VALIDATION_POLICY.errUsernameTaken),
    errUsernameInvalid: pickMsg(s.regErrUsernameInvalid, DEFAULT_REGISTRATION_VALIDATION_POLICY.errUsernameInvalid),
    errEmailInvalid: pickMsg(s.regErrEmailInvalid, DEFAULT_REGISTRATION_VALIDATION_POLICY.errEmailInvalid),
    errPhoneInvalid: pickMsg(s.regErrPhoneInvalid, DEFAULT_REGISTRATION_VALIDATION_POLICY.errPhoneInvalid),
  };
}

export function formatPolicyTemplateMessage(
  template: string,
  tokens: { min?: number; max?: number }
): string {
  let out = String(template || '');
  if (tokens.min !== undefined) {
    out = out.replace(/\{min\}/gi, String(tokens.min));
  }
  if (tokens.max !== undefined) {
    out = out.replace(/\{max\}/gi, String(tokens.max));
  }
  return out;
}

export interface FieldValidationResult {
  valid: boolean;
  value: string;
  code?: string;
  error?: string;
}

export function validateFullNameInput(
  rawValue: unknown,
  policy: ResolvedRegistrationValidationPolicy
): FieldValidationResult {
  const clean = String(rawValue ?? '').trim();
  if (!policy.fullNameValidationEnabled) {
    if (clean.length > 200) {
      return {
        valid: false,
        value: clean,
        code: 'INVALID_FULLNAME',
        error: formatPolicyTemplateMessage(policy.errFullNameTooLong, {
          min: policy.fullNameMinLength,
          max: 200,
        }),
      };
    }
    return { valid: true, value: clean };
  }
  if (clean.length < policy.fullNameMinLength) {
    return {
      valid: false,
      value: clean,
      code: 'INVALID_FULLNAME',
      error: formatPolicyTemplateMessage(policy.errFullNameTooShort, {
        min: policy.fullNameMinLength,
        max: policy.fullNameMaxLength,
      }),
    };
  }
  if (clean.length > policy.fullNameMaxLength) {
    return {
      valid: false,
      value: clean,
      code: 'INVALID_FULLNAME',
      error: formatPolicyTemplateMessage(policy.errFullNameTooLong, {
        min: policy.fullNameMinLength,
        max: policy.fullNameMaxLength,
      }),
    };
  }
  return { valid: true, value: clean };
}

export function validateUsernameInput(
  rawValue: unknown,
  policy: ResolvedRegistrationValidationPolicy
): FieldValidationResult {
  const clean = String(rawValue ?? '').trim();
  if (!policy.usernameValidationEnabled) {
    if (!clean) {
      return {
        valid: false,
        value: clean,
        code: 'INVALID_USERNAME',
        error: 'Username wajib diisi.',
      };
    }
    if (clean.length > 64 || /\s/.test(clean)) {
      return {
        valid: false,
        value: clean,
        code: 'INVALID_USERNAME',
        error: formatPolicyTemplateMessage(policy.errUsernameInvalid, {
          min: policy.usernameMinLength,
          max: policy.usernameMaxLength,
        }),
      };
    }
    return { valid: true, value: clean };
  }
  if (
    clean.length < policy.usernameMinLength ||
    clean.length > policy.usernameMaxLength ||
    !/^[a-zA-Z0-9_.-]+$/.test(clean)
  ) {
    return {
      valid: false,
      value: clean,
      code: 'INVALID_USERNAME',
      error: formatPolicyTemplateMessage(policy.errUsernameInvalid, {
        min: policy.usernameMinLength,
        max: policy.usernameMaxLength,
      }),
    };
  }
  return { valid: true, value: clean };
}

export function validateEmailInput(
  rawValue: unknown,
  policy: ResolvedRegistrationValidationPolicy
): FieldValidationResult {
  const clean = String(rawValue ?? '').trim().toLowerCase();
  if (!clean) {
    return {
      valid: false,
      value: clean,
      code: 'INVALID_EMAIL',
      error: policy.errEmailInvalid,
    };
  }
  if (policy.emailValidationEnabled && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean)) {
    return {
      valid: false,
      value: clean,
      code: 'INVALID_EMAIL',
      error: policy.errEmailInvalid,
    };
  }
  return { valid: true, value: clean };
}

export function validatePhoneInput(
  rawValue: unknown,
  policy: ResolvedRegistrationValidationPolicy
): FieldValidationResult {
  const clean = String(rawValue ?? '').trim();
  if (!clean) {
    if (policy.phoneRequired) {
      return {
        valid: false,
        value: clean,
        code: 'INVALID_PHONE',
        error: policy.errPhoneInvalid,
      };
    }
    return { valid: true, value: '' };
  }

  if (!policy.phoneValidationEnabled) {
    return { valid: true, value: clean };
  }

  // Must only use valid phone characters (digits, +, spaces, hyphens, dots, parentheses)
  if (!/^\+?[\d\s().-]+$/.test(clean)) {
    return {
      valid: false,
      value: clean,
      code: 'INVALID_PHONE',
      error: policy.errPhoneInvalid,
    };
  }

  const normalized = clean.replace(/[\s().-]/g, '');
  const digitsOnly = normalized.replace(/\D/g, '');
  if (digitsOnly.length < 8 || digitsOnly.length > 15) {
    return {
      valid: false,
      value: clean,
      code: 'INVALID_PHONE',
      error: policy.errPhoneInvalid,
    };
  }

  // Support Indonesian (+62, 62, 08) and general international E.164 numbers (+[1-9]... or [1-9]...)
  const isValidIndoOrIntl =
    /^(?:\+?62\d{7,13}|08\d{6,13}|\+[1-9]\d{7,14}|[1-9]\d{7,14})$/.test(normalized);
  const isRepeatedDummy = /^(\d)\1+$/.test(digitsOnly);

  if (!isValidIndoOrIntl || isRepeatedDummy) {
    return {
      valid: false,
      value: clean,
      code: 'INVALID_PHONE',
      error: policy.errPhoneInvalid,
    };
  }

  return { valid: true, value: clean };
}

export function validateRegistrationFields(
  input: {
    fullName: unknown;
    username: unknown;
    email?: unknown;
    phone: unknown;
    checkEmail?: boolean;
  },
  settings?: Partial<PlatformSettings> | Record<string, any> | null
):
  | {
      ok: true;
      cleanFullName: string;
      cleanUsername: string;
      cleanEmail: string;
      cleanPhone: string;
      policy: ResolvedRegistrationValidationPolicy;
    }
  | {
      ok: false;
      field: 'fullName' | 'username' | 'email' | 'phone';
      code: 'INVALID_FULLNAME' | 'INVALID_USERNAME' | 'INVALID_EMAIL' | 'INVALID_PHONE';
      error: string;
      policy: ResolvedRegistrationValidationPolicy;
    } {
  const policy = resolveRegistrationValidationPolicy(settings);

  const fnRes = validateFullNameInput(input.fullName, policy);
  if (!fnRes.valid) {
    return {
      ok: false,
      field: 'fullName',
      code: 'INVALID_FULLNAME',
      error: fnRes.error || DEFAULT_REGISTRATION_VALIDATION_POLICY.errFullNameTooShort,
      policy,
    };
  }

  const unRes = validateUsernameInput(input.username, policy);
  if (!unRes.valid) {
    return {
      ok: false,
      field: 'username',
      code: 'INVALID_USERNAME',
      error: unRes.error || DEFAULT_REGISTRATION_VALIDATION_POLICY.errUsernameInvalid,
      policy,
    };
  }

  let cleanEmail = String(input.email ?? '').trim().toLowerCase();
  if (input.checkEmail !== false) {
    const emRes = validateEmailInput(input.email, policy);
    if (!emRes.valid) {
      return {
        ok: false,
        field: 'email',
        code: 'INVALID_EMAIL',
        error: emRes.error || DEFAULT_REGISTRATION_VALIDATION_POLICY.errEmailInvalid,
        policy,
      };
    }
    cleanEmail = emRes.value;
  }

  const phRes = validatePhoneInput(input.phone, policy);
  if (!phRes.valid) {
    return {
      ok: false,
      field: 'phone',
      code: 'INVALID_PHONE',
      error: phRes.error || DEFAULT_REGISTRATION_VALIDATION_POLICY.errPhoneInvalid,
      policy,
    };
  }

  return {
    ok: true,
    cleanFullName: fnRes.value,
    cleanUsername: unRes.value,
    cleanEmail,
    cleanPhone: phRes.value,
    policy,
  };
}
