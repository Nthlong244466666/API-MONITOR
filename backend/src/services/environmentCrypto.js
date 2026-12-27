import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';

// Independent application secret, not the session JWT signing secret.
function encryptionKey() {
  const value = process.env.ENVIRONMENT_ENCRYPTION_KEY;
  if (!value) return null;
  const raw = Buffer.from(value, 'base64');
  if (raw.length !== 32 || raw.toString('base64') !== value) return null;
  return raw;
}
export function encryptionReady() {
  return Boolean(encryptionKey());
}
export function encryptVariable(value) {
  const key = encryptionKey();
  if (!key)
    throw Object.assign(new Error('Chưa cấu hình ENVIRONMENT_ENCRYPTION_KEY (32 byte base64).'), {
      code: 'ENV_KEY_MISSING',
    });
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv.toString('base64'), cipher.getAuthTag().toString('base64'), ciphertext.toString('base64')].join(
    '.',
  );
}
export function decryptVariable(payload) {
  const key = encryptionKey();
  if (!key) throw new Error('ENVIRONMENT_ENCRYPTION_KEY missing');
  const parts = payload.split('.');
  if (parts.length !== 3) throw new Error('Invalid encrypted variable');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(parts[0], 'base64'));
  decipher.setAuthTag(Buffer.from(parts[1], 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(parts[2], 'base64')), decipher.final()]).toString('utf8');
}
