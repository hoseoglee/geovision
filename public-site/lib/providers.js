// 소셜 로그인 제공자 — 환경변수에 키가 있는 것만 켜진다(GV_<NAME>_ID / GV_<NAME>_SECRET).
// 새 제공자를 켜려면 그 회사 개발자 화면에서 앱을 만들고 콜백 주소
//   https://<도메인>/api/auth/<name>/callback
// 을 등록한 뒤 Vercel 환경변수 두 개만 넣으면 된다(코드 수정 없음).
// Instagram 은 2024-12 개인 계정용 로그인 API 가 폐지되어 없다 — 같은 Meta 계정인 Facebook 로그인으로 대신한다.
export const PROVIDERS = {
  google: {
    label: 'Google',
    auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'openid email profile',
    pkce: true,
    extra: { prompt: 'select_account' },
    async profile(t) {
      const u = await getJson('https://openidconnect.googleapis.com/v1/userinfo', t);
      return { id: u.sub, name: u.name || u.email, email: u.email_verified ? u.email : u.email || '', picture: u.picture || '' };
    },
  },
  github: {
    label: 'GitHub',
    auth: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    scope: 'read:user user:email',
    pkce: true,
    async profile(t) {
      const u = await getJson('https://api.github.com/user', t);
      let email = u.email || '';
      if (!email) {
        const es = await getJson('https://api.github.com/user/emails', t).catch(() => []);
        email = (es.find?.((e) => e.primary && e.verified) || {}).email || '';
      }
      return { id: String(u.id), name: u.name || u.login, email, picture: u.avatar_url || '' };
    },
  },
  kakao: {
    label: '카카오',
    auth: 'https://kauth.kakao.com/oauth/authorize',
    token: 'https://kauth.kakao.com/oauth/token',
    scope: 'profile_nickname profile_image',
    async profile(t) {
      const u = await getJson('https://kapi.kakao.com/v2/user/me', t);
      const p = u.kakao_account?.profile || {};
      return { id: String(u.id), name: p.nickname || '카카오 사용자', email: u.kakao_account?.email || '', picture: p.profile_image_url || '' };
    },
  },
  naver: {
    label: '네이버',
    auth: 'https://nid.naver.com/oauth2.0/authorize',
    token: 'https://nid.naver.com/oauth2.0/token',
    scope: '',
    stateInToken: true,
    async profile(t) {
      const u = (await getJson('https://openapi.naver.com/v1/nid/me', t)).response || {};
      return { id: String(u.id), name: u.nickname || u.name || '네이버 사용자', email: u.email || '', picture: u.profile_image || '' };
    },
  },
  facebook: {
    label: 'Facebook',
    auth: 'https://www.facebook.com/v21.0/dialog/oauth',
    token: 'https://graph.facebook.com/v21.0/oauth/access_token',
    scope: 'public_profile,email',
    async profile(t) {
      const u = await getJson('https://graph.facebook.com/me?fields=id,name,email,picture.width(96)', t);
      return { id: String(u.id), name: u.name, email: u.email || '', picture: u.picture?.data?.url || '' };
    },
  },
  discord: {
    label: 'Discord',
    auth: 'https://discord.com/oauth2/authorize',
    token: 'https://discord.com/api/oauth2/token',
    scope: 'identify email',
    async profile(t) {
      const u = await getJson('https://discord.com/api/users/@me', t);
      return { id: String(u.id), name: u.global_name || u.username, email: u.verified ? u.email || '' : '', picture: u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png` : '' };
    },
  },
};

async function getJson(url, token) {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'User-Agent': 'GeoVision' } });
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
  return r.json();
}

export function creds(name) {
  const up = name.toUpperCase();
  const id = process.env[`GV_${up}_ID`];
  const secret = process.env[`GV_${up}_SECRET`];
  return id && secret ? { id, secret } : null;
}

export function enabledProviders() {
  return Object.entries(PROVIDERS).filter(([n]) => creds(n)).map(([n, p]) => ({ name: n, label: p.label }));
}
