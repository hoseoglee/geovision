/**
 * 공개판 국내 카메라 중계(hermes 서버 max) — 주소에 공개판이 로그인한 사람에게 주는 출입증(/api/relay, 6시간)을 붙인다.
 * hermes 판은 자체 중계(api/kr/hls)를 쓰므로 이 주소가 아니면 그대로 돌려준다.
 */
export const RELAY_BASE = 'https://anima-hermes.duckdns.org/geovision/api/pub/hls';
let cached: { ticket: string; exp: number } | null = null;
let inflight: Promise<string> | null = null;

async function ticket(): Promise<string> {
  if (cached && cached.exp * 1000 - Date.now() > 10 * 60_000) return cached.ticket;
  inflight ??= fetch('/api/relay', { credentials: 'same-origin' })
    .then((r) => { if (!r.ok) throw new Error(`relay ${r.status}`); return r.json(); })
    .then((j: { ticket: string; exp: number }) => { cached = j; return j.ticket; })
    .finally(() => { inflight = null; });
  return inflight;
}

export async function withTicket(src: string): Promise<string> {
  if (!src.startsWith(RELAY_BASE)) return src;
  return `${src}&t=${encodeURIComponent(await ticket())}`;
}
