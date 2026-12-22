import * as crypto from 'crypto';
import { InternalServerErrorException } from '@nestjs/common';

/**
 * SEC-CHN-01: mã hóa token bên thứ ba (kênh bán, mạng xã hội) trước khi lưu DB.
 *
 * Định dạng mới: `v2:<iv base64>:<tag base64>:<ciphertext base64>` — AES-256-GCM,
 * IV ngẫu nhiên 12 byte mỗi lần mã hóa (cùng token → khác ciphertext), có tag xác thực.
 *
 * Định dạng cũ (legacy, không tiền tố): hex AES-256-CBC với IV tĩnh suy từ seed.
 * Chỉ còn được GIẢI MÃ để tương thích dữ liệu đã lưu; không bao giờ mã hóa mới theo kiểu cũ.
 *
 * Khóa: SHA-256 của `ENCRYPTION_SECRET`. Production bắt buộc có biến này (≥ 16 ký tự);
 * môi trường khác dùng `devFallbackSecret` để chạy local/test.
 */
export const SECRET_CIPHER_VERSION = 'v2';
const MIN_SECRET_LENGTH = 16;

export interface LegacyCipherParams {
  /** Secret mặc định cũ được dùng khi ENCRYPTION_SECRET trống. */
  fallbackSecret: string;
  /** Seed tạo IV tĩnh (md5) của định dạng cũ. */
  ivSeed: string;
}

function resolveSecret(devFallbackSecret: string): string {
  const secret = process.env.ENCRYPTION_SECRET?.trim();
  if (secret && secret.length >= MIN_SECRET_LENGTH) return secret;
  if (process.env.NODE_ENV === 'production') {
    // Không nêu giá trị, chỉ nêu yêu cầu cấu hình.
    throw new InternalServerErrorException(
      `Thiếu cấu hình ENCRYPTION_SECRET (tối thiểu ${MIN_SECRET_LENGTH} ký tự) để mã hóa token kết nối.`,
    );
  }
  return secret || devFallbackSecret;
}

function keyFrom(secret: string): Buffer {
  return crypto.createHash('sha256').update(secret).digest();
}

export function encryptSecret(
  plain: string | undefined,
  devFallbackSecret: string,
): string | undefined {
  if (!plain) return undefined;
  const key = keyFrom(resolveSecret(devFallbackSecret));
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plain, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    SECRET_CIPHER_VERSION,
    iv.toString('base64'),
    tag.toString('base64'),
    ciphertext.toString('base64'),
  ].join(':');
}

export function isLegacySecretFormat(stored: string): boolean {
  return !stored.startsWith(`${SECRET_CIPHER_VERSION}:`);
}

/**
 * Giải mã cả định dạng v2 và legacy. Ném lỗi nếu dữ liệu bị sửa hoặc sai khóa
 * (GCM kiểm tra tag); không trả về chuỗi rác.
 */
export function decryptSecret(
  stored: string | undefined,
  devFallbackSecret: string,
  legacy: LegacyCipherParams,
): string | undefined {
  if (!stored) return undefined;
  if (!isLegacySecretFormat(stored)) {
    const parts = stored.split(':');
    if (parts.length !== 4) {
      throw new Error('Token đã mã hóa sai định dạng');
    }
    const [, ivB64, tagB64, ctB64] = parts;
    const key = keyFrom(resolveSecret(devFallbackSecret));
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivB64, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(ctB64, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  }
  // Legacy: key = sha256(ENCRYPTION_SECRET || fallback cũ), IV = md5(seed).
  const legacySecret = process.env.ENCRYPTION_SECRET || legacy.fallbackSecret;
  const iv = crypto.createHash('md5').update(legacy.ivSeed).digest();
  const decipher = crypto.createDecipheriv(
    'aes-256-cbc',
    keyFrom(legacySecret),
    iv,
  );
  let out = decipher.update(stored, 'hex', 'utf8');
  out += decipher.final('utf8');
  return out;
}
