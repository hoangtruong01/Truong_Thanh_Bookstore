import * as crypto from 'crypto';
import {
  decryptSecret,
  encryptSecret,
  isLegacySecretFormat,
} from './secret-cipher';

const DEV = 'dev_fallback_secret_xyz';
const LEGACY = { fallbackSecret: DEV, ivSeed: 'test_iv_seed' };

/** Bản sao thuật toán cũ (CBC + IV tĩnh) để kiểm tra tương thích ngược. */
function legacyEncrypt(token: string, secret: string, seed: string): string {
  const key = crypto.createHash('sha256').update(secret).digest();
  const iv = crypto.createHash('md5').update(seed).digest();
  const c = crypto.createCipheriv('aes-256-cbc', key, iv);
  return c.update(token, 'utf8', 'hex') + c.final('hex');
}

describe('secret-cipher (SEC-CHN-01)', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  it('mã hóa v2: round-trip, IV ngẫu nhiên nên cùng token cho kết quả khác nhau', () => {
    process.env.ENCRYPTION_SECRET = 'a_strong_secret_value_123';
    const a = encryptSecret('tok_abc', DEV)!;
    const b = encryptSecret('tok_abc', DEV)!;
    expect(a.startsWith('v2:')).toBe(true);
    expect(a).not.toBe(b);
    expect(a).not.toContain('tok_abc');
    expect(decryptSecret(a, DEV, LEGACY)).toBe('tok_abc');
    expect(decryptSecret(b, DEV, LEGACY)).toBe('tok_abc');
  });

  it('trả undefined cho token rỗng', () => {
    expect(encryptSecret(undefined, DEV)).toBeUndefined();
    expect(encryptSecret('', DEV)).toBeUndefined();
    expect(decryptSecret(undefined, DEV, LEGACY)).toBeUndefined();
  });

  it('phát hiện dữ liệu bị sửa (GCM tag) và sai khóa', () => {
    process.env.ENCRYPTION_SECRET = 'a_strong_secret_value_123';
    const enc = encryptSecret('tok_abc', DEV)!;
    const parts = enc.split(':');
    const ct = Buffer.from(parts[3], 'base64');
    ct[0] ^= 0xff;
    parts[3] = ct.toString('base64');
    expect(() => decryptSecret(parts.join(':'), DEV, LEGACY)).toThrow();
    process.env.ENCRYPTION_SECRET = 'another_strong_secret_456';
    expect(() => decryptSecret(enc, DEV, LEGACY)).toThrow();
    expect(() => decryptSecret('v2:bad', DEV, LEGACY)).toThrow();
  });

  it('production: thiếu hoặc quá ngắn ENCRYPTION_SECRET → từ chối mã hóa, không lộ giá trị', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.ENCRYPTION_SECRET;
    expect(() => encryptSecret('tok_abc', DEV)).toThrow(/ENCRYPTION_SECRET/);
    process.env.ENCRYPTION_SECRET = 'short';
    let msg = '';
    try {
      encryptSecret('tok_abc', DEV);
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toMatch(/ENCRYPTION_SECRET/);
    expect(msg).not.toContain('short');
    expect(msg).not.toContain(DEV);
  });

  it('ngoài production: dùng secret dự phòng khi thiếu ENCRYPTION_SECRET', () => {
    process.env.NODE_ENV = 'test';
    delete process.env.ENCRYPTION_SECRET;
    const enc = encryptSecret('tok_abc', DEV)!;
    expect(decryptSecret(enc, DEV, LEGACY)).toBe('tok_abc');
  });

  it('giải mã token định dạng cũ (CBC, IV tĩnh) với secret cấu hình và secret dự phòng cũ', () => {
    process.env.ENCRYPTION_SECRET = 'configured_secret_value';
    const withEnv = legacyEncrypt(
      'old_tok',
      'configured_secret_value',
      LEGACY.ivSeed,
    );
    expect(isLegacySecretFormat(withEnv)).toBe(true);
    expect(decryptSecret(withEnv, DEV, LEGACY)).toBe('old_tok');

    delete process.env.ENCRYPTION_SECRET;
    const withFallback = legacyEncrypt('old_tok2', DEV, LEGACY.ivSeed);
    expect(decryptSecret(withFallback, DEV, LEGACY)).toBe('old_tok2');
  });
});
