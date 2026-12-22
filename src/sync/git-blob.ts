const encoder = new TextEncoder()

/** Git blob SHA: SHA-1 of `blob <length>\0` followed by the content (`FR-SYNC-03`). */
export async function gitBlobSha(content: string | Uint8Array): Promise<string> {
  const payload = typeof content === 'string' ? encoder.encode(content) : content
  const header = encoder.encode(`blob ${payload.byteLength}\0`)
  const bytes = new Uint8Array(header.byteLength + payload.byteLength)
  bytes.set(header, 0)
  bytes.set(payload, header.byteLength)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', bytes))
  let hex = ''
  for (const byte of digest) hex += byte.toString(16).padStart(2, '0')
  return hex
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunk = 0x8000
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += chunk) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + chunk)))
  }
  return btoa(parts.join(''))
}
