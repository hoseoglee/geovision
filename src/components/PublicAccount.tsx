import { useEffect, useState } from 'react';
import { t, useLang } from '@/i18n/publicI18n';
import { LanguageSelect } from './PublicAbout';

/** 공개판 '내 계정' (2026-12-18) — 누구로 로그인했는지, 로그아웃, 계정 지우기 */
type Me = { name?: string; email?: string; picture?: string; provider?: string };
const PROVIDER: Record<string, string> = { google: 'Google', github: 'GitHub', kakao: '카카오', naver: '네이버', facebook: 'Facebook', discord: 'Discord' };

export default function PublicAccount() {
  const lang = useLang();
  const [me, setMe] = useState<Me | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch('/api/me', { credentials: 'same-origin' }).then((r) => r.json()).then((d) => setMe(d.user)).catch(() => setMe(null));
  }, []);

  async function remove() {
    setBusy(true);
    const r = await fetch('/api/account', { method: 'POST', credentials: 'same-origin' }).catch(() => null);
    if (r?.ok) location.href = '/';
    else { setBusy(false); alert(t('지우지 못했습니다. 잠시 뒤 다시 시도해 주세요.')); }
  }

  return (
    <div className="space-y-3 text-[12.5px] text-zinc-300">
      <LanguageSelect />
      {me ? (
        <div className="flex items-center gap-3">
          {me.picture ? <img src={me.picture} alt="" referrerPolicy="no-referrer" className="w-10 h-10 rounded-full bg-zinc-800" /> : <div className="w-10 h-10 rounded-full bg-zinc-800" aria-hidden="true" />}
          <div className="min-w-0">
            <p className="text-zinc-100 font-medium truncate">{me.name}</p>
            <p className="text-[11.5px] text-zinc-500 truncate">{t('{p} 계정', { p: t(PROVIDER[me.provider || ''] || me.provider || '') })}{me.email ? ` · ${me.email}` : ''}</p>
          </div>
        </div>
      ) : <p className="text-zinc-500">{t('불러오는 중…')}</p>}
      <a href="/api/auth/logout" className="flex items-center justify-center h-9 rounded-lg border border-white/15 text-zinc-100 hover:bg-white/[0.06] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">{t('로그아웃')}</a>
      <div className="pt-2 border-t border-white/10">
        {!confirm ? (
          <button type="button" onClick={() => setConfirm(true)} className="text-[12px] text-rose-300 hover:underline focus:outline-none focus-visible:underline">{t('계정 지우기')}</button>
        ) : (
          <div className="space-y-2">
            <p className="text-zinc-400">{t('가입 정보가 바로 지워지고 로그아웃됩니다. 다시 쓰려면 새로 가입하면 됩니다.')}</p>
            <div className="flex gap-2">
              <button type="button" onClick={remove} disabled={busy} className="h-8 px-3 rounded-lg bg-rose-600 text-white text-[12px] disabled:opacity-60">{busy ? t('지우는 중…') : t('네, 지웁니다')}</button>
              <button type="button" onClick={() => setConfirm(false)} className="h-8 px-3 rounded-lg border border-white/15 text-[12px]">{t('취소')}</button>
            </div>
          </div>
        )}
      </div>
      <p className="text-[11px] text-zinc-500"><a className="underline" href={`/privacy?lang=${lang}`}>{t('개인정보처리방침')}</a> · <a className="underline" href={`/terms?lang=${lang}`}>{t('이용약관')}</a></p>
    </div>
  );
}
