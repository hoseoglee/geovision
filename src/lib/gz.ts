/**
 * .json.gz 받아 풀기 (2026-12-23) — 공개판 배포 폴더가 무료 한도(100MB)에 거의 닿아 카메라 조각·색인도 gzip 으로 둔다.
 * 서버가 이미 풀어 줬으면(Content-Encoding) 그대로 읽고, 구형 브라우저(DecompressionStream 없음)는 pako 를 그때만 받아 푼다.
 */
export async function fetchGzJson<T>(url: string): Promise<T | null> {
  const r = await fetch(url);
  if (!r.ok) return null;
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf[0] !== 0x1f || buf[1] !== 0x8b) return JSON.parse(new TextDecoder().decode(buf)) as T;
  if (typeof DecompressionStream === 'undefined') {
    const { ungzip } = await import('pako');
    return JSON.parse(ungzip(buf, { to: 'string' })) as T;
  }
  return JSON.parse(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text()) as T;
}
