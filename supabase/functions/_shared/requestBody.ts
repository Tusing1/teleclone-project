/** Bound memory even if the request uses chunked transfer or a missing length. */
export async function readSmallJson(req: Request, headers: HeadersInit) {
  const limit = 32768
  const reject = (status: number) => Response.json({
    error: status === 413 ? 'Request too large' : 'Invalid request'
  }, { status, headers })
  if (Number(req.headers.get('content-length')) > limit) return reject(413)
  if (!req.body) return reject(400)
  const reader = req.body.getReader()
  const bytes = new Uint8Array(limit)
  let length = 0
  try {
    for (;;) {
      const {done, value} = await reader.read()
      if (done) break
      if (length + value.byteLength > limit) {
        void reader.cancel().catch(() => {})
        return reject(413)
      }
      bytes.set(value, length)
      length += value.byteLength
    }
    return { value: JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes.subarray(0, length))) as unknown }
  } catch {
    return reject(400)
  } finally {
    reader.releaseLock()
  }
}
