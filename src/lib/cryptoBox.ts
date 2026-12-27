import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

// Encryption for private text before it is written to the database: AES-256-GCM, stored as
// "enc:v1:<iv>:<tag>:<ciphertext>" (base64url parts). Server-only.
//
// - Without APP_ENCRYPTION_KEY the text is stored as it is, exactly as before.
// - Text saved before encryption existed has no "enc:v1:" prefix and is returned unchanged.
// - Reading never throws: it runs on every signed-in request, so a missing or wrong key must not lock
//   anyone out. The caller is told the text could not be read and must not overwrite it with nothing.

const PATTERN = /^enc:v1:([A-Za-z0-9_-]{16}):([A-Za-z0-9_-]{22}):([A-Za-z0-9_-]+)$/;
const MIN_KEY_CHARS = 32;

let warned = false;
function warnOnce(message: string): void {
  if (warned) return;
  warned = true;
  console.error(`[crypto] ${message}`);
}

function encryptionKey(): Buffer | null {
  const raw = process.env.APP_ENCRYPTION_KEY?.trim();
  if (!raw) return null;
  if (raw.length < MIN_KEY_CHARS) {
    warnOnce(`APP_ENCRYPTION_KEY is shorter than ${MIN_KEY_CHARS} characters, so it is ignored and text is stored unencrypted.`);
    return null;
  }
  // The setting can be any long random string; hashing gives the exact 32 bytes the cipher needs.
  return createHash("sha256").update(raw).digest();
}

export function isEncryptionConfigured(): boolean {
  return encryptionKey() !== null;
}

/** The text ready to store. Empty text stays empty, so "nothing saved" can still be told apart. */
export function encryptField(plain: string): string {
  const key = encryptionKey();
  if (!key || plain === "") return plain;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `enc:v1:${iv.toString("base64url")}:${cipher.getAuthTag().toString("base64url")}:${body.toString("base64url")}`;
}

export interface DecryptedField {
  text: string;
  /** False when the stored text is encrypted but could not be opened (no key, wrong key, or damaged). */
  readable: boolean;
}

/** Opens stored text. Never throws. Older, unencrypted text comes back as it is. */
export function decryptField(stored: string): DecryptedField {
  const match = PATTERN.exec(stored);
  if (!match) return { text: stored, readable: true };
  const key = encryptionKey();
  if (!key) {
    warnOnce("Encrypted text was found but APP_ENCRYPTION_KEY is not set, so it cannot be read.");
    return { text: "", readable: false };
  }
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(match[1], "base64url"), { authTagLength: 16 });
    decipher.setAuthTag(Buffer.from(match[2], "base64url"));
    const text = Buffer.concat([decipher.update(Buffer.from(match[3], "base64url")), decipher.final()]).toString("utf8");
    return { text, readable: true };
  } catch {
    warnOnce("Encrypted text could not be opened: APP_ENCRYPTION_KEY has changed, or the text is damaged.");
    return { text: "", readable: false };
  }
}
