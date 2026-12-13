import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  createJournalPreview,
  createStaticKeyProvider,
  decryptJournalEntryPayload,
  encryptJournalEntryPayload,
  envJournalKeyProvider,
  hasJournalEncryptionConfig,
  JournalDecryptionError,
  JournalEncryptionConfigError,
  parseEncryptionKey,
} from "./journal-encryption";

const TEST_HEX_KEY_V1 = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const TEST_HEX_KEY_V2 = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
const TEST_BASE64_KEY = randomBytes(32).toString("base64");

describe("journal-encryption (AES-256-GCM)", () => {
  const originalKey = process.env.JOURNAL_ENCRYPTION_KEY;
  const originalVer = process.env.JOURNAL_ENCRYPTION_KEY_VERSION;
  const originalKeyring = process.env.JOURNAL_ENCRYPTION_KEYS_JSON;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.JOURNAL_ENCRYPTION_KEY;
    else process.env.JOURNAL_ENCRYPTION_KEY = originalKey;

    if (originalVer === undefined) delete process.env.JOURNAL_ENCRYPTION_KEY_VERSION;
    else process.env.JOURNAL_ENCRYPTION_KEY_VERSION = originalVer;

    if (originalKeyring === undefined) delete process.env.JOURNAL_ENCRYPTION_KEYS_JSON;
    else process.env.JOURNAL_ENCRYPTION_KEYS_JSON = originalKeyring;
  });

  it("validates 32-byte keys in hex and base64 and rejects missing or malformed keys", () => {
    expect(parseEncryptionKey(TEST_HEX_KEY_V1)).toHaveLength(32);
    expect(parseEncryptionKey(TEST_BASE64_KEY)).toHaveLength(32);

    expect(() => parseEncryptionKey(undefined)).toThrow(JournalEncryptionConfigError);
    expect(() => parseEncryptionKey("")).toThrow(JournalEncryptionConfigError);
    expect(() => parseEncryptionKey("not-a-valid-key")).toThrow(JournalEncryptionConfigError);
    expect(() => parseEncryptionKey("a".repeat(62))).toThrow(JournalEncryptionConfigError);
    expect(() => parseEncryptionKey(Buffer.from("short").toString("base64"))).toThrow(
      JournalEncryptionConfigError,
    );

    delete process.env.JOURNAL_ENCRYPTION_KEY;
    expect(hasJournalEncryptionConfig()).toBe(false);
    process.env.JOURNAL_ENCRYPTION_KEY = "invalid-key";
    expect(hasJournalEncryptionConfig()).toBe(false);
    process.env.JOURNAL_ENCRYPTION_KEY = TEST_HEX_KEY_V1;
    expect(hasJournalEncryptionConfig()).toBe(true);
  });

  it("fails safely when env key is missing or invalid during encrypt/decrypt", async () => {
    delete process.env.JOURNAL_ENCRYPTION_KEY;
    await expect(
      encryptJournalEntryPayload({
        userId: "user-1",
        entryId: "entry-1",
        payload: { title: "Quiet evening", content: "Private thought" },
        keyProvider: envJournalKeyProvider,
      }),
    ).rejects.toThrow(JournalEncryptionConfigError);

    process.env.JOURNAL_ENCRYPTION_KEY = "too-short";
    await expect(
      envJournalKeyProvider.getActiveKey(),
    ).rejects.toThrow(JournalEncryptionConfigError);
  });

  it("encrypts title and content with random IVs and decrypts only for matching AAD context", async () => {
    const provider = createStaticKeyProvider("v1", { v1: TEST_HEX_KEY_V1 });
    const payload = { title: "Late night", content: "Today felt heavy, then eased up." };

    const encA = await encryptJournalEntryPayload({
      userId: "user-1",
      entryId: "entry-1",
      payload,
      keyProvider: provider,
    });
    const encB = await encryptJournalEntryPayload({
      userId: "user-1",
      entryId: "entry-1",
      payload,
      keyProvider: provider,
    });

    expect(encA.ciphertext).not.toContain("Late night");
    expect(encA.ciphertext).not.toContain("heavy");
    expect(encA.iv).not.toBe(encB.iv);
    expect(encA.ciphertext).not.toBe(encB.ciphertext);
    expect(encA.encryptionKeyVersion).toBe("v1");

    const decrypted = await decryptJournalEntryPayload({
      userId: "user-1",
      entryId: "entry-1",
      encrypted: encA,
      keyProvider: provider,
    });
    expect(decrypted).toEqual(payload);

    // AAD binding prevents cross-user or cross-entry ciphertext transplantation
    await expect(
      decryptJournalEntryPayload({
        userId: "user-2",
        entryId: "entry-1",
        encrypted: encA,
        keyProvider: provider,
      }),
    ).rejects.toThrow(JournalDecryptionError);

    await expect(
      decryptJournalEntryPayload({
        userId: "user-1",
        entryId: "entry-2",
        encrypted: encA,
        keyProvider: provider,
      }),
    ).rejects.toThrow(JournalDecryptionError);
  });

  it("fails authentication when ciphertext, authTag, or IV is modified", async () => {
    const provider = createStaticKeyProvider("v1", { v1: TEST_HEX_KEY_V1 });
    const enc = await encryptJournalEntryPayload({
      userId: "user-1",
      entryId: "entry-1",
      payload: { title: "Title", content: "Sensitive reflection" },
      keyProvider: provider,
    });

    const tamperedCipher = Buffer.from(enc.ciphertext, "base64");
    tamperedCipher[0] ^= 0xff;
    await expect(
      decryptJournalEntryPayload({
        userId: "user-1",
        entryId: "entry-1",
        encrypted: { ...enc, ciphertext: tamperedCipher.toString("base64") },
        keyProvider: provider,
      }),
    ).rejects.toThrow(JournalDecryptionError);

    const tamperedTag = Buffer.from(enc.authTag, "base64");
    tamperedTag[tamperedTag.length - 1] ^= 0xff;
    await expect(
      decryptJournalEntryPayload({
        userId: "user-1",
        entryId: "entry-1",
        encrypted: { ...enc, authTag: tamperedTag.toString("base64") },
        keyProvider: provider,
      }),
    ).rejects.toThrow(JournalDecryptionError);

    const tamperedIv = Buffer.from(enc.iv, "base64");
    tamperedIv[0] ^= 0xff;
    await expect(
      decryptJournalEntryPayload({
        userId: "user-1",
        entryId: "entry-1",
        encrypted: { ...enc, iv: tamperedIv.toString("base64") },
        keyProvider: provider,
      }),
    ).rejects.toThrow(JournalDecryptionError);
  });

  it("supports versioned key rotation while reading historical entries", async () => {
    process.env.JOURNAL_ENCRYPTION_KEY = TEST_HEX_KEY_V1;
    process.env.JOURNAL_ENCRYPTION_KEY_VERSION = "v1";

    const v1Encrypted = await encryptJournalEntryPayload({
      userId: "user-1",
      entryId: "entry-old",
      payload: { title: "Older", content: "Encrypted under v1" },
    });

    process.env.JOURNAL_ENCRYPTION_KEY = TEST_HEX_KEY_V2;
    process.env.JOURNAL_ENCRYPTION_KEY_VERSION = "v2";
    process.env.JOURNAL_ENCRYPTION_KEYS_JSON = JSON.stringify({ v1: TEST_HEX_KEY_V1 });

    const v2Encrypted = await encryptJournalEntryPayload({
      userId: "user-1",
      entryId: "entry-new",
      payload: { title: "Newer", content: "Encrypted under v2" },
    });

    expect(v1Encrypted.encryptionKeyVersion).toBe("v1");
    expect(v2Encrypted.encryptionKeyVersion).toBe("v2");

    const oldDecrypted = await decryptJournalEntryPayload({
      userId: "user-1",
      entryId: "entry-old",
      encrypted: v1Encrypted,
    });
    const newDecrypted = await decryptJournalEntryPayload({
      userId: "user-1",
      entryId: "entry-new",
      encrypted: v2Encrypted,
    });

    expect(oldDecrypted.content).toBe("Encrypted under v1");
    expect(newDecrypted.content).toBe("Encrypted under v2");
  });

  it("formats compact plain-text previews safely", () => {
    expect(createJournalPreview("  Line one\n\n  Line two  ", 50)).toBe("Line one Line two");
    expect(createJournalPreview("a".repeat(20), 10)).toBe("aaaaaaaaa…");
  });
});
