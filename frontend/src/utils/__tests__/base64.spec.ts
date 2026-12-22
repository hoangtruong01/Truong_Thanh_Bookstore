import { describe, it, expect } from 'vitest'
import { utf8ToBase64, base64ToUtf8, generateIdempotencyKey } from '../base64'

// Independent reference: the classic UTF-8 → base64 idiom (fine for tests).
const reference = (s: string) => btoa(unescape(encodeURIComponent(s)))

describe('utf8ToBase64', () => {
  it('encodes ASCII like btoa', () => {
    expect(utf8ToBase64('<table style="width:100%">')).toBe(btoa('<table style="width:100%">'))
  })

  it('encodes Vietnamese text as UTF-8 bytes (round trip + reference parity)', () => {
    const text = '<p>Kính gửi: <b>Trường THCS Mẫu A</b> – Số tiền bằng chữ: Sáu mươi hai triệu đồng ₫ 😀</p>'
    const encoded = utf8ToBase64(text)
    expect(encoded).toBe(reference(text))
    expect(base64ToUtf8(encoded)).toBe(text)
  })

  it('produces the known UTF-8 bytes for Vietnamese characters', () => {
    // "Nợ" = 4E E1 BB A3
    expect(utf8ToBase64('Nợ')).toBe(btoa(String.fromCharCode(0x4e, 0xe1, 0xbb, 0xa3)))
  })

  it('handles empty input', () => {
    expect(utf8ToBase64('')).toBe('')
  })

  it('handles large input (> 1 MB) without stack overflow', () => {
    const big = '<tr><td>Vở ô ly 96 trang – Đơn giá 8.300đ</td></tr>'.repeat(30000)
    const encoded = utf8ToBase64(big)
    expect(encoded).toBe(reference(big))
  })
})

describe('generateIdempotencyKey', () => {
  it('matches the API format (16-64 chars of [A-Za-z0-9_-]) and is unique', () => {
    const a = generateIdempotencyKey('drs')
    const b = generateIdempotencyKey('drs')
    expect(a).toMatch(/^[A-Za-z0-9_-]{16,64}$/)
    expect(a).not.toBe(b)
  })
})
