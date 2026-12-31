// AES-256-GCM Field Encryption with Key Versioning, Exact 32-Byte Validation & Strict AAD Binding
// Uses standard Web Crypto API (Cloudflare Workers compatible).

export interface AesKeyRing {
  activeKid: string;
  keys: ReadonlyMap<string, CryptoKey>;
}

const AES_PREFIX = "enc:";

function decodeKeyMaterial(raw: string): Uint8Array {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    const bytes = new Uint8Array(32);
    for (let i = 0; i < 32; i++) {
      bytes[i] = Number.parseInt(trimmed.slice(i * 2, i * 2 + 2), 16);
    }
    return bytes;
  }
  const normalized = trimmed.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  if (bytes.byteLength !== 32) {
    throw new Error(`ERR_INVALID_AES_256_KEY_BYTES:${bytes.byteLength}`);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export async function parseAesKeyRing(
  activeKidRaw: string | undefined,
  keysJsonRaw: string | undefined,
): Promise<AesKeyRing> {
  const activeKid = String(activeKidRaw || "").trim();
  if (!activeKid || !/^[a-zA-Z0-9_-]{1,24}$/.test(activeKid)) {
    throw new Error("ERR_INVALID_ACTIVE_KID");
  }

  let parsedMap: Record<string, string>;
  try {
    parsedMap = JSON.parse(String(keysJsonRaw || "{}")) as Record<string, string>;
  } catch {
    throw new Error("ERR_INVALID_AES_KEY_RING_JSON");
  }

  const keys = new Map<string, CryptoKey>();
  for (const [kid, secretMaterial] of Object.entries(parsedMap)) {
    if (!/^[a-zA-Z0-9_-]{1,24}$/.test(kid)) {
      throw new Error(`ERR_INVALID_KEY_ID:${kid}`);
    }
    const rawBytes = decodeKeyMaterial(String(secretMaterial));
    if (rawBytes.byteLength !== 32) {
      throw new Error(`ERR_INVALID_AES_256_KEY_BYTES:${kid}:${rawBytes.byteLength}`);
    }
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      rawBytes.buffer as ArrayBuffer,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    keys.set(kid, cryptoKey);
  }

  if (!keys.has(activeKid)) {
    throw new Error(`ERR_ACTIVE_KID_MISSING_IN_KEYRING:${activeKid}`);
  }

  return { activeKid, keys };
}

export function buildFieldAad(table: string, pk: string | number, column: string): string {
  return `shortlinku:cdc:v1|${table}|${String(pk)}|${column}`;
}

export function isEncryptedEnvelope(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith(AES_PREFIX);
}

export async function encryptSensitiveField(
  plaintext: string,
  aad: string,
  ring: AesKeyRing,
): Promise<string> {
  const key = ring.keys.get(ring.activeKid);
  if (!key) {
    throw new Error(`ERR_MISSING_ENCRYPTION_KEY:${ring.activeKid}`);
  }
  if (!aad) {
    throw new Error("ERR_EMPTY_AES_AAD");
  }

  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const aadBytes = new TextEncoder().encode(aad);

  const cipherBuf = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: iv.buffer as ArrayBuffer,
      additionalData: aadBytes.buffer as ArrayBuffer,
      tagLength: 128,
    },
    key,
    encoded.buffer as ArrayBuffer,
  );

  return `${AES_PREFIX}${ring.activeKid}:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(cipherBuf))}`;
}

export async function decryptSensitiveField(
  envelope: string,
  aad: string,
  ring: AesKeyRing,
  opts: { allowPlaintextLegacy?: boolean } = {},
): Promise<string> {
  if (!isEncryptedEnvelope(envelope)) {
    if (opts.allowPlaintextLegacy) return envelope;
    throw new Error("ERR_UNENCRYPTED_SENSITIVE_VALUE");
  }

  const rest = envelope.slice(AES_PREFIX.length);
  const parts = rest.split(":");
  if (parts.length !== 3) {
    throw new Error("ERR_MALFORMED_ENCRYPTED_ENVELOPE");
  }

  const [kid, ivB64, ctB64] = parts;
  const key = ring.keys.get(kid);
  if (!key) {
    throw new Error(`ERR_UNKNOWN_ENCRYPTION_KID:${kid}`);
  }

  const iv = base64ToBytes(ivB64);
  if (iv.byteLength !== 12) {
    throw new Error("ERR_INVALID_AES_GCM_IV_LENGTH");
  }
  const ct = base64ToBytes(ctB64);
  const aadBytes = new TextEncoder().encode(aad);

  try {
    const plainBuf = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: iv.buffer as ArrayBuffer,
        additionalData: aadBytes.buffer as ArrayBuffer,
        tagLength: 128,
      },
      key,
      ct.buffer as ArrayBuffer,
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    throw new Error("ERR_AES_GCM_AUTH_FAILED");
  }
}

const SENSITIVE_KEY_RE =
  /password|secret|token|api[_-]?key|nik|ktp|selfie|account_number|phone|authorization|cookie|private_key/i;

export function redactSensitiveForLog<T>(input: T, depth = 0): T {
  if (depth > 8 || input === null || input === undefined) return input;
  if (typeof input === "string") {
    if (isEncryptedEnvelope(input)) return "[REDACTED_ENC]" as T;
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => redactSensitiveForLog(item, depth + 1)) as unknown as T;
  }
  if (typeof input === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactSensitiveForLog(v, depth + 1);
      }
    }
    return out as T;
  }
  return input;
}
