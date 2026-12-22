// Base64 helpers for sending raw HTML to the API.
// The global request sanitizer on the backend strips tables/styles from plain
// string fields, so email template HTML travels as base64 of its UTF-8 bytes.

/** Chunk size for String.fromCharCode.apply — keeps the argument list small. */
const CHUNK_SIZE = 0x8000

/** Encodes a JS string as base64 of its UTF-8 bytes (Vietnamese-safe, large-input safe). */
export function utf8ToBase64(input: string): string {
  const bytes = new TextEncoder().encode(input)
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, i + CHUNK_SIZE)
    binary += String.fromCharCode.apply(null, chunk as unknown as number[])
  }
  return btoa(binary)
}

/** Inverse of utf8ToBase64. */
export function base64ToUtf8(input: string): string {
  const binary = atob(input)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

/**
 * Idempotency key for one user action: 16–64 chars of [A-Za-z0-9_-].
 * Generate once per confirm dialog and reuse it for retries/double clicks.
 */
export function generateIdempotencyKey(prefix = 'dr'): string {
  const c = globalThis.crypto
  let random: string
  if (c && typeof c.randomUUID === 'function') {
    random = c.randomUUID().replace(/-/g, '')
  } else if (c && typeof c.getRandomValues === 'function') {
    const buf = new Uint8Array(16)
    c.getRandomValues(buf)
    random = Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('')
  } else {
    random = `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`
  }
  return `${prefix}_${random}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)
}
