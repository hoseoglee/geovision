import { useEffect, useMemo, useState } from 'react';
import { t, useLang, getLang } from '@/i18n/publicI18n';
import { PUBLIC } from '@/publicMode';
import { Check, ChevronDown, ExternalLink, Play, Search, Tv, Radio, Volume2, X } from 'lucide-react';
import { MenuCardItem } from './intel/SideCard';
import { useAppStore } from '@/store/useAppStore';
import { useRadioStore, countryKo, type RadioStation } from '@/store/useRadioStore';
import { useNewsTvStore, type NewsTvChannel } from '@/store/useNewsTvStore';
import { RADIO_LAYER } from '@/hooks/useNewsRadioGlobe';
import { useTrackTyping } from '@/lib/activity';

/**
 * 왼쪽 메뉴 [뉴스·라디오] (2026-12-13 사용자 요청) — 누르면 오른쪽 카드에서 위쪽 [뉴스]/[라디오] 를 고르고,
 * 나라별로 묶인 목록에서 방송을 고른다. 뉴스 = 실시간 뉴스 TV(영상), 라디오 = 실시간 뉴스·시사 라디오(소리).
 * 재생 창은 카드를 닫아도 남는다(NewsTvPlayer·NewsRadioCard).
 */
type Tab = 'news' | 'radio';
const TAB_KEY = 'gv.newsRadioTab';

// Radio Browser 의 언어 이름(영어 소문자)을 한국어로 — 흔한 것만, 나머지는 원래대로
const LANG_KO: Record<string, string> = {
  korean: '한국어', korea: '한국어', english: '영어', japanese: '일본어', chinese: '중국어', mandarin: '중국어', cantonese: '광둥어', spanish: '스페인어',
  french: '프랑스어', german: '독일어', italian: '이탈리아어', portuguese: '포르투갈어', russian: '러시아어', arabic: '아랍어',
  turkish: '튀르키예어', greek: '그리스어', dutch: '네덜란드어', polish: '폴란드어', romanian: '루마니아어', ukrainian: '우크라이나어',
  hindi: '힌디어', indonesian: '인도네시아어', vietnamese: '베트남어', thai: '태국어', swedish: '스웨덴어', norwegian: '노르웨이어',
  danish: '덴마크어', finnish: '핀란드어', czech: '체코어', hungarian: '헝가리어', hebrew: '히브리어', persian: '페르시아어',
  catalan: '카탈루냐어', serbian: '세르비아어', croatian: '크로아티아어', bulgarian: '불가리아어', tagalog: '타갈로그어', malay: '말레이어',
};
// 공개판은 한국어 화면일 때만 한국어 이름, 그 밖엔 원래 영어 이름
const langKo = (l: string) => [...new Set(l.split(/[,;/]/).map((x) => x.trim().toLowerCase()).filter(Boolean)
  .map((x) => (getLang() === 'ko' ? LANG_KO[x] : undefined) ?? x.charAt(0).toUpperCase() + x.slice(1)))].slice(0, 2).join('·');

// 맨 위에 펼칠 '내 나라' — hermes 는 한국, 공개판은 브라우저 지역(en-GB → GB) 또는 화면 언어로 짐작 (2026-12-18)
const LANG_HOME: Record<string, string> = { ko: 'KR', en: 'US', ja: 'JP', 'zh-CN': 'CN', 'zh-TW': 'TW', es: 'ES', fr: 'FR', de: 'DE', pt: 'BR', vi: 'VN' };
function homeCc(): string {
  if (!PUBLIC) return 'KR';
  const lang = getLang();
  const nav = (typeof navigator !== 'undefined' && navigator.language) || '';
  const m = nav.match(/-([A-Za-z]{2})$/);
  // 브라우저 언어가 화면 언어와 같은 말일 때만 그 지역을 믿는다(영어 화면 + en-GB → GB)
  if (m && nav.toLowerCase().startsWith(lang.split('-')[0])) return m[1].toUpperCase();
  return LANG_HOME[lang] || 'KR';
}

function norm(t: string) { return t.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, ''); }

export function NewsRadioMenu() {
  const radioCur = useRadioStore((s) => s.current);
  const tvCur = useNewsTvStore((s) => s.current);
  useLang();
  const line = tvCur ? t('지금 보는 뉴스 · {name}', { name: tvCur.n }) : radioCur ? t('지금 듣는 라디오 · {name}', { name: radioCur.n }) : t('나라별 실시간 뉴스 방송과 라디오');
  return (
    <MenuCardItem
      id="newsradio"
      title={t('뉴스·라디오')}
      badge={tvCur || radioCur ? <span className="text-red-300">{t('재생 중')}</span> : undefined}
      line={line}
    >
      <NewsRadioPanel />
    </MenuCardItem>
  );
}

interface Item { id: string; name: string; sub: string; cc: string; major: boolean; on: boolean; votes: number; ext?: string }

function NewsRadioPanel() {
  useLang();
  const [tab, setTabRaw] = useState<Tab>(() => (localStorage.getItem(TAB_KEY) === 'radio' ? 'radio' : 'news'));
  const setTab = (t: Tab) => { setTabRaw(t); setQ(''); try { localStorage.setItem(TAB_KEY, t); } catch { /* 저장 못 해도 동작 */ } };
  const [q, setQ] = useState('');
  useTrackTyping(q, 'news_radio');

  const radio = useRadioStore();
  const tv = useNewsTvStore();
  useEffect(() => { radio.load(); tv.load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const layerOn = useAppStore((s) => s.activeLayers.includes(RADIO_LAYER));
  const toggleLayer = useAppStore((s) => s.toggleLayer);
  const setCameraTarget = useAppStore((s) => s.setCameraTarget);

  const loaded = tab === 'news' ? tv.loaded : radio.loaded;
  const items: Item[] = useMemo(() => tab === 'news'
    ? tv.channels.map((c) => ({ id: c.id, name: c.n, ext: c.ext, sub: [c.ext ? t('방송사 사이트가 새 창으로 열립니다') : '', c.q, c.lb.includes('Not 24/7') ? t('종일 방송 아님') : ''].filter(Boolean).join(' · '), cc: c.cc, major: !!c.major, on: tv.current?.id === c.id, votes: 0 }))
    : radio.stations.map((s) => ({ id: s.id, name: s.n, sub: s.lang ? langKo(s.lang) : '', cc: s.cc, major: !!s.cast, on: radio.current?.id === s.id, votes: s.v })),
  [tab, tv.channels, tv.current, radio.stations, radio.current]);

  // 나라별 묶음 — 한국 먼저, 나머지는 방송 많은 순
  const groups = useMemo(() => {
    const t = norm(q.trim());
    const m = new Map<string, { cc: string; name: string; list: Item[] }>();
    for (const it of items) {
      const cname = countryKo({ cc: it.cc, cn: it.cc });
      if (t && !norm(`${it.name} ${it.sub} ${cname} ${it.cc}`).includes(t)) continue;
      const g = m.get(it.cc) || m.set(it.cc, { cc: it.cc, name: cname, list: [] }).get(it.cc)!;
      g.list.push(it);
    }
    const arr = [...m.values()];
    // 뉴스는 서버 순서 그대로(유튜브 공식 생방송 YTN·연합뉴스TV… → 주요 채널 → 이름순), 라디오는 주요 방송 → 인기순. 나라는 '내 나라' 먼저
    // 새 창으로 열리는 방송은 바로 재생되는 방송 뒤로
    if (tab === 'news') for (const g of arr) g.list.sort((a, b) => Number(!!a.ext) - Number(!!b.ext));
    if (tab === 'radio') for (const g of arr) g.list.sort((a, b) => Number(b.major) - Number(a.major) || b.votes - a.votes);
    const home = homeCc();
    return arr.sort((a, b) => (b.cc === home ? 1 : 0) - (a.cc === home ? 1 : 0) || b.list.length - a.list.length || a.name.localeCompare(b.name, 'ko'));
  }, [items, q, tab]);

  // 처음엔 '내 나라'(hermes 는 한국)만 펼친다. 검색 중엔 모두 펼침
  const [open, setOpen] = useState<Set<string>>(() => new Set([homeCc()]));
  const searching = q.trim().length > 0;
  const flip = (cc: string) => setOpen((p) => { const n = new Set(p); if (n.has(cc)) n.delete(cc); else n.add(cc); return n; });

  const choose = (it: Item) => {
    if (tab === 'news') {
      const c = tv.channels.find((x) => x.id === it.id) as NewsTvChannel;
      tv.select(tv.current?.id === c.id ? null : c);
    } else {
      const s = radio.stations.find((x) => x.id === it.id) as RadioStation;
      if (radio.current?.id === s.id) { radio.select(null); return; }
      radio.select(s);
      setCameraTarget({ latitude: s.lat, longitude: s.lng, height: s.ap ? 3_000_000 : 1_500_000 });
    }
  };

  const total = items.length;
  const shownN = groups.reduce((a, g) => a + g.list.length, 0);

  return (
    <div className="flex flex-col gap-2">
      {/* 위쪽 [뉴스] [라디오] 선택 */}
      <div role="tablist" aria-label={t('뉴스 또는 라디오 고르기')} className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/[0.05] border border-white/10">
        {([['news', '뉴스', Tv, tv.channels.length], ['radio', '라디오', Radio, radio.stations.length]] as const).map(([id, label, Icon, n]) => {
          const on = tab === id;
          return (
            <button key={id} type="button" role="tab" aria-selected={on} onClick={() => setTab(id)}
              className={`h-10 flex items-center justify-center gap-1.5 rounded-lg text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
                ${on ? 'bg-zinc-100 text-zinc-900' : 'text-zinc-300 hover:bg-white/10'}`}>
              <Icon size={15} aria-hidden="true" />
              {t(label)}
              {n > 0 && <span className={`text-[11px] tabular-nums ${on ? 'text-zinc-600' : 'text-zinc-500'}`}>{n.toLocaleString()}</span>}
            </button>
          );
        })}
      </div>
      <p className="text-[11.5px] leading-snug text-zinc-400">
        {tab === 'news'
          ? <>{t('지금 송출 중인 뉴스 TV 채널입니다. 누르면 바로 영상이 나옵니다.')}{' '}<ExternalLink size={11} aria-hidden="true" className="inline -mt-0.5" /> {t('표시는 방송사 사이트가 새 창으로 열립니다.')}</>
          : t('지금 송출 중인 뉴스·시사 라디오입니다. 누르면 바로 들을 수 있습니다.')}
      </p>

      <label className="flex items-center gap-2 h-10 px-3 rounded-lg bg-white/[0.06] border border-white/10 focus-within:border-sky-300/60">
        <Search size={15} aria-hidden="true" className="text-zinc-400 shrink-0" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder={tab === 'news' ? t('채널·나라 검색 (예: YTN, 영국)') : t('방송국·나라 검색 (예: BBC, 일본)')}
          aria-label={tab === 'news' ? t('뉴스 채널 또는 나라 이름으로 찾기') : t('라디오 방송국 또는 나라 이름으로 찾기')}
          className="flex-1 min-w-0 appearance-none bg-transparent border-0 p-0 text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none [&::-webkit-search-cancel-button]:hidden" />
        {q && <button type="button" onClick={() => setQ('')} aria-label={t('검색어 지우기')} className="w-10 h-10 -mr-3 flex items-center justify-center text-zinc-400 hover:text-zinc-100"><X size={14} aria-hidden="true" /></button>}
      </label>

      {tab === 'radio' && (
        <button type="button" role="switch" aria-checked={layerOn} onClick={() => toggleLayer(RADIO_LAYER)}
          className="flex items-center justify-between gap-2 py-1 text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300 rounded">
          <span className="text-[12px] text-zinc-300">{t('지도에 방송국 위치 점 표시')}</span>
          <span className={`relative w-8 h-4 rounded-full shrink-0 transition-colors ${layerOn ? 'bg-zinc-200' : 'bg-zinc-700'}`} aria-hidden="true">
            <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-zinc-900 transition-all ${layerOn ? 'left-[18px]' : 'left-0.5'}`} />
          </span>
        </button>
      )}

      <p className="text-[11px] text-zinc-500">
        {loaded === 'ok' ? (searching ? t('{g}개 나라 · {n}곳 찾음', { g: groups.length, n: shownN.toLocaleString() }) : t('{g}개 나라 · {n}곳 · 나라를 눌러 펼칩니다', { g: groups.length, n: total.toLocaleString() }))
          : loaded === 'error' ? t('목록을 불러오지 못했습니다 — 잠시 뒤 다시 열어 보세요')
          : tab === 'news' && loaded === 'none' ? '' : t('목록을 불러오는 중입니다…')}
      </p>
      {loaded === 'ok' && total === 0 && tab === 'news' && (
        <p className="text-[12px] text-zinc-400">{t('뉴스 채널 목록을 만드는 중입니다. 서버가 방송을 하나씩 확인하고 있어 10분쯤 걸립니다.')}</p>
      )}
      {loaded === 'ok' && searching && groups.length === 0 && (
        <p className="text-[12px] text-zinc-400">{t('찾는 방송이 없습니다. 나라 이름(예: 영국, Japan)으로도 찾아보세요.')}</p>
      )}

      <ul className="flex flex-col" aria-label={tab === 'news' ? t('나라별 뉴스 채널') : t('나라별 라디오 방송')}>
        {groups.map((g) => {
          const opened = searching || open.has(g.cc);
          const playingHere = g.list.some((i) => i.on);
          return (
            <li key={g.cc} className="border-t border-white/[0.06]">
              <button type="button" aria-expanded={opened} onClick={() => flip(g.cc)} disabled={searching}
                className="w-full min-h-[44px] flex items-center gap-2 px-1 text-left rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300 disabled:cursor-default">
                <span className="text-[13px] font-medium text-zinc-100">{g.name}</span>
                <span className="text-[11px] tabular-nums text-zinc-500">{g.list.length.toLocaleString()}</span>
                {playingHere && <span className="text-[10.5px] text-red-300">{t('재생 중')}</span>}
                {!searching && <ChevronDown size={14} aria-hidden="true" className={`ml-auto text-zinc-500 transition-transform ${opened ? 'rotate-180' : ''}`} />}
              </button>
              {opened && (
                <ul className="pb-2" aria-label={t('{name} 방송', { name: g.name })}>
                  {g.list.slice(0, searching ? 60 : 300).map((it) => (
                    <li key={it.id}>
                      {it.ext ? (
                        <a href={it.ext} target="_blank" rel="noopener noreferrer" onClick={() => tv.select(null)}
                          className="w-full min-h-[44px] flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-left border border-transparent hover:bg-white/[0.06] active:bg-white/[0.1] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
                          <ExternalLink size={14} aria-hidden="true" className="text-zinc-500 shrink-0" />
                          <span className="flex-1 min-w-0">
                            <span className="block text-[13px] text-zinc-100 break-words">{it.name}</span>
                            <span className="block text-[11px] text-zinc-500">{it.sub}</span>
                          </span>
                        </a>
                      ) : <button type="button" onClick={() => choose(it)} aria-current={it.on ? 'true' : undefined}
                        aria-label={t(it.on ? '{name} 끄기' : tab === 'news' ? '{name} 보기' : '{name} 듣기', { name: it.name })}
                        className={`w-full min-h-[44px] flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-left border focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
                          ${it.on ? 'bg-sky-400/15 border-sky-300/60' : 'border-transparent hover:bg-white/[0.06] active:bg-white/[0.1]'}`}>
                        {it.on ? <Volume2 size={15} aria-hidden="true" className="text-sky-300 shrink-0" /> : <Play size={14} aria-hidden="true" className="text-zinc-500 shrink-0" />}
                        <span className="flex-1 min-w-0">
                          <span className="flex items-center gap-1.5">
                            <span className="text-[13px] text-zinc-100 truncate">{it.name}</span>
                            {it.major && <span className="shrink-0 px-1 rounded text-[10px] bg-white/10 text-zinc-300">{t('주요')}</span>}
                          </span>
                          {it.sub && <span className="block text-[11px] text-zinc-500 truncate">{it.sub}</span>}
                        </span>
                        {it.on && <Check size={14} aria-hidden="true" className="text-sky-300 shrink-0" />}
                      </button>}
                    </li>
                  ))}
                  {g.list.length > (searching ? 60 : 300) && <li className="px-2.5 py-1 text-[11px] text-zinc-500">{t('그 밖에 {n}곳 — 검색으로 찾아 주세요', { n: g.list.length - (searching ? 60 : 300) })}</li>}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {(tv.current || radio.current) && <div aria-hidden="true" className="md:hidden shrink-0" style={{ height: tv.current ? 300 : 180 }} />}
      <p className="text-[10.5px] text-zinc-500">
        {tab === 'news' ? t('출처 iptv-org(공개 방송 목록) · 12시간마다 지금 송출 중인지 직접 확인한 채널만') : t('출처 Radio Browser(공개 방송 목록) · 12시간마다 지금 송출 중인지 직접 확인한 방송만')}
      </p>
    </div>
  );
}
