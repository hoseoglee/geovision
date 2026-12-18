// 나라 표기 맞추기 — 출처마다 'US'·'United States'·'England' 처럼 제각각이라 2글자 코드로 모은다(server/extcams.mjs ccOf 와 같은 규칙)
import { PUBLIC } from '@/publicMode';
import { getLang, regionName } from '@/i18n/publicI18n';

const OLD_CC = new Set(['DD', 'FX', 'YU', 'ZR', 'TP', 'BU', 'CS', 'SU', 'NT', 'AN', 'EU', 'EZ', 'UN', 'QO', 'XA', 'XB', 'ZZ', 'UK', 'DY', 'HV', 'NH', 'RH', 'VD', 'YD', 'AC', 'CP', 'DG', 'EA', 'IC', 'TA', 'CQ', 'XK']);
let byName: Map<string, string> | null = null;
function names(): Map<string, string> {
  if (byName) return byName;
  const m = new Map<string, string>([['england', 'GB'], ['scotland', 'GB'], ['wales', 'GB'], ['northern ireland', 'GB'], ['uk', 'GB'], ['great britain', 'GB'],
    ['usa', 'US'], ['south korea', 'KR'], ['korea', 'KR'], ['대한민국', 'KR'], ['한국', 'KR'], ['russia', 'RU'], ['russian federation', 'RU'], ['turkey', 'TR'], ['turkiye', 'TR'],
    ['czech republic', 'CZ'], ['hong kong', 'HK'], ['macau', 'MO'], ['vietnam', 'VN'], ['holland', 'NL'], ['canary islands', 'ES'], ['myanmar', 'MM']]);
  try {
    const en = new Intl.DisplayNames(['en'], { type: 'region' });
    const ko = new Intl.DisplayNames(['ko'], { type: 'region' });
    for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
      const cc = String.fromCharCode(a, b);
      if (OLD_CC.has(cc)) continue;
      for (const dn of [en, ko]) {
        try { const n = dn.of(cc)?.toLowerCase(); if (n && n !== cc.toLowerCase() && !m.has(n)) m.set(n, cc); } catch { /* 없는 코드 */ }
      }
    }
  } catch { /* Intl 없음 — 위 목록만 */ }
  byName = m;
  return m;
}

/** 'United States'·'us'·'England' → 'US'·'US'·'GB'. 모르면 원래 값 */
export function ccOf(country: string | undefined): string {
  const c = (country || '').trim();
  if (/^[A-Za-z]{2}$/.test(c)) return c.toUpperCase();
  return names().get(c.toLowerCase()) || c || '??';
}

const koDn = (() => { try { return new Intl.DisplayNames(['ko'], { type: 'region' }); } catch { return null; } })();
/** 2글자 코드 → 한국어 나라 이름(미국·프랑스). 코드가 아니면 그대로 */
export function countryKo(cc: string): string {
  if (!/^[A-Z]{2}$/.test(cc)) return cc;
  // 공개판은 고른 언어로(Intl.DisplayNames)
  if (PUBLIC && getLang() !== 'ko') return regionName(cc) ?? cc;
  if (cc === 'AQ') return '남극';
  try { return koDn?.of(cc) ?? cc; } catch { return cc; }
}
