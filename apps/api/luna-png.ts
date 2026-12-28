// One grayscale 8-bit image, filter 0, one IDAT, no metadata or trailing chunks.
const table = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
export async function inspectPng(encoded: string) {
  const raw = atob(encoded);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  if (bytes.length > 320000 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a)
    throw Error("PNG");
  let pos = 8;
  function chunk(type: number) {
    const n = view.getUint32(pos);
    if (n > 320000 || view.getUint32(pos + 4) !== type || pos + n + 12 > bytes.length)
      throw Error("chunk");
    let crc = -1;
    for (let i = pos + 4; i < pos + 8 + n; i++) crc = table[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
    if (~crc >>> 0 !== view.getUint32(pos + n + 8)) throw Error("crc");
    pos += n + 12;
    return bytes.subarray(pos - n - 4, pos - 4);
  }
  const header = chunk(0x49484452),
    w = view.getUint32(16),
    h = view.getUint32(20);
  if (
    header.length !== 13 ||
    w < 64 ||
    h < 64 ||
    Math.max(w, h) > 1280 ||
    w * h > 1200000 ||
    header[8] !== 8 ||
    header.slice(9).some(Boolean)
  )
    throw Error("dimensions");
  const data = chunk(0x49444154);
  if (!data.length || chunk(0x49454e44).length || pos !== bytes.length) throw Error("end");
  const body = new Response(data).body;
  if (!body) throw Error("empty");
  const stream = body.pipeThrough(new DecompressionStream("deflate")).getReader();
  let total = 0;
  try {
    while (true) {
      const { done, value } = await stream.read();
      if (done) break;
      if (total + value.length > (w + 1) * h) throw Error("overflow");
      for (let i = (w + 1 - (total % (w + 1))) % (w + 1); i < value.length; i += w + 1)
        if (value[i]) throw Error("filter");
      total += value.length;
    }
  } finally {
    await stream.cancel().catch(() => {});
  }
  if (total !== (w + 1) * h) throw Error("truncated");
  return bytes.length;
}
