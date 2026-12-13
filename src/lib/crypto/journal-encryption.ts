import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { getRuntimeEnv } from "@/lib/runtime-env";

const ALGORITHM = "aes-256-gcm" as const;
const KEY_BYTES = 32;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const DEFAULT_KEY_VERSION = "v1";
const KEY_VERSION_RE = /^[a-zA-Z0-9_-]{1,32}$/;

export class JournalEncryptionConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JournalEncryptionConfigError";
  }
}

export class JournalDecryptionError extends Error {
  constructor(message = "Unable to decrypt journal entry.") {
    super(message);
    this.name = "JournalDecryptionError";
  }
}

export type JournalPlaintextPayload = {
  title: string;
  content: string;
};

export type JournalEncryptedPayload = {
  ciphertext: string;
  iv: string;
  authTag: string;
  encryptionKeyVersion: string;
};

export interface JournalKeyProvider {
  getActiveKey(): Promise<{ version: string; key: Buffer }>;
  getKeyByVersion(version: string): Promise<Buffer>;
}

/**
 * Parses a strictly 32-byte key from either 64-char hex or canonical 44-char base64 / 43-char base64url.
 * Rejects short passphrases, arbitrary strings, and invalid byte lengths.
 */
export function parseEncryptionKey(raw: string | undefined): Buffer {
  if (typeof raw !== "string") {
    throw new JournalEncryptionConfigError("Journal encryption key is missing.");
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new JournalEncryptionConfigError("Journal encryption key is missing.");
  }

  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    const key = Buffer.from(trimmed, "hex");
    if (key.length !== KEY_BYTES) {
      throw new JournalEncryptionConfigError("Journal encryption key must decode to 32 bytes.");
    }
    return key;
  }

  if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(trimmed)) {
    const standardBase64 = trimmed.replace(/-/g, "+").replace(/_/g, "/");
    const padLen = (4 - (standardBase64.length % 4)) % 4;
    const padded = standardBase64 + "=".repeat(padLen);
    if (padded.length === 44) {
      const key = Buffer.from(padded, "base64");
      if (key.length === KEY_BYTES && key.toString("base64") === padded) {
        return key;
      }
    }
  }

  throw new JournalEncryptionConfigError(
    "Journal encryption key is invalid. Expected a 32-byte key in 64-char hex or base64 encoding.",
  );
}

function validateKeyVersion(version: string | undefined): string {
  const resolved = (version ?? DEFAULT_KEY_VERSION).trim();
  if (!KEY_VERSION_RE.test(resolved)) {
    throw new JournalEncryptionConfigError("Journal encryption key version format is invalid.");
  }
  return resolved;
}

function loadVersionedKeyMap(): { activeVersion: string; keys: Map<string, Buffer> } {
  const activeVersion = validateKeyVersion(getRuntimeEnv("JOURNAL_ENCRYPTION_KEY_VERSION"));
  const primaryKey = parseEncryptionKey(getRuntimeEnv("JOURNAL_ENCRYPTION_KEY"));

  const keys = new Map<string, Buffer>();
  keys.set(activeVersion, primaryKey);

  const extraJson = getRuntimeEnv("JOURNAL_ENCRYPTION_KEYS_JSON");
  if (extraJson && extraJson.trim().length > 0) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(extraJson);
    } catch {
      throw new JournalEncryptionConfigError("Journal encryption keyring configuration is invalid JSON.");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new JournalEncryptionConfigError("Journal encryption keyring configuration must be a JSON object.");
    }
    for (const [ver, encoded] of Object.entries(parsed)) {
      const safeVer = validateKeyVersion(ver);
      if (typeof encoded !== "string") {
        throw new JournalEncryptionConfigError("Journal encryption keyring entry must be a string.");
      }
      if (!keys.has(safeVer)) {
        keys.set(safeVer, parseEncryptionKey(encoded));
      }
    }
  }

  return { activeVersion, keys };
}

/**
 * Default environment-backed key provider.
 * Structured behind JournalKeyProvider so a managed KMS or envelope-encryption provider
 * can be swapped in later without altering journal API routes or schemas.
 */
export const envJournalKeyProvider: JournalKeyProvider = {
  async getActiveKey() {
    const { activeVersion, keys } = loadVersionedKeyMap();
    const key = keys.get(activeVersion);
    if (!key) {
      throw new JournalEncryptionConfigError("Active journal encryption key could not be resolved.");
    }
    return { version: activeVersion, key };
  },
  async getKeyByVersion(version: string) {
    const safeVersion = validateKeyVersion(version);
    const { keys } = loadVersionedKeyMap();
    const key = keys.get(safeVersion);
    if (!key) {
      throw new JournalDecryptionError("Encryption key version is unavailable for this entry.");
    }
    return key;
  },
};

export function hasJournalEncryptionConfig(): boolean {
  try {
    loadVersionedKeyMap();
    return true;
  } catch {
    return false;
  }
}

export function createStaticKeyProvider(
  activeVersion: string,
  keysByVersion: Record<string, string>,
): JournalKeyProvider {
  const safeActive = validateKeyVersion(activeVersion);
  const parsed = new Map<string, Buffer>();
  for (const [ver, encoded] of Object.entries(keysByVersion)) {
    parsed.set(validateKeyVersion(ver), parseEncryptionKey(encoded));
  }
  if (!parsed.has(safeActive)) {
    throw new JournalEncryptionConfigError("Active journal encryption key version is missing from keyring.");
  }
  return {
    async getActiveKey() {
      return { version: safeActive, key: parsed.get(safeActive)! };
    },
    async getKeyByVersion(version: string) {
      const key = parsed.get(validateKeyVersion(version));
      if (!key) throw new JournalDecryptionError("Encryption key version is unavailable.");
      return key;
    },
  };
}

export function generateJournalEntryId(): string {
  return randomUUID();
}

function buildJournalAad(userId: string, entryId: string, keyVersion: string): Buffer {
  if (!userId || !entryId || !keyVersion) {
    throw new JournalDecryptionError("Missing encryption authentication context.");
  }
  return Buffer.from(JSON.stringify(["kalma-journal-entry", 1, userId, entryId, keyVersion]), "utf8");
}

function decodeStrictBase64(value: string, expectedLength?: number): Buffer {
  if (typeof value !== "string" || !value || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new JournalDecryptionError("Encrypted payload metadata is malformed.");
  }
  const buf = Buffer.from(value, "base64");
  if (buf.length === 0 || (expectedLength !== undefined && buf.length !== expectedLength)) {
    throw new JournalDecryptionError("Encrypted payload metadata length is invalid.");
  }
  if (buf.toString("base64") !== value) {
    throw new JournalDecryptionError("Encrypted payload metadata encoding is non-canonical.");
  }
  return buf;
}

export async function encryptJournalEntryPayload(params: {
  userId: string;
  entryId: string;
  payload: JournalPlaintextPayload;
  keyProvider?: JournalKeyProvider;
}): Promise<JournalEncryptedPayload> {
  const provider = params.keyProvider ?? envJournalKeyProvider;
  const { version, key } = await provider.getActiveKey();
  const iv = randomBytes(IV_BYTES);
  const aad = buildJournalAad(params.userId, params.entryId, version);

  const serialized = JSON.stringify({
    title: params.payload.title,
    content: params.payload.content,
  });

  const cipher = createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(aad);
  const encrypted = Buffer.concat([cipher.update(serialized, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    encryptionKeyVersion: version,
  };
}

export async function decryptJournalEntryPayload(params: {
  userId: string;
  entryId: string;
  encrypted: JournalEncryptedPayload;
  keyProvider?: JournalKeyProvider;
}): Promise<JournalPlaintextPayload> {
  const provider = params.keyProvider ?? envJournalKeyProvider;
  const { ciphertext, iv, authTag, encryptionKeyVersion } = params.encrypted;

  if (!KEY_VERSION_RE.test(encryptionKeyVersion ?? "")) {
    throw new JournalDecryptionError("Invalid key version metadata.");
  }

  const ivBuf = decodeStrictBase64(iv, IV_BYTES);
  const authTagBuf = decodeStrictBase64(authTag, AUTH_TAG_BYTES);
  const cipherBuf = decodeStrictBase64(ciphertext);
  const key = await provider.getKeyByVersion(encryptionKeyVersion);
  const aad = buildJournalAad(params.userId, params.entryId, encryptionKeyVersion);

  try {
    const decipher = createDecipheriv(ALGORITHM, key, ivBuf);
    decipher.setAuthTag(authTagBuf);
    decipher.setAAD(aad);
    const decrypted = Buffer.concat([decipher.update(cipherBuf), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(decrypted) as { title?: unknown; content?: unknown };

    if (!parsed || typeof parsed.title !== "string" || typeof parsed.content !== "string") {
      throw new JournalDecryptionError("Decrypted journal payload has invalid structure.");
    }
    return {
      title: parsed.title,
      content: parsed.content,
    };
  } catch (err) {
    if (err instanceof JournalEncryptionConfigError || err instanceof JournalDecryptionError) {
      throw err;
    }
    throw new JournalDecryptionError("Unable to decrypt journal entry.");
  }
}

export function createJournalPreview(content: string, maxLength = 160): string {
  const normalized = content.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}
