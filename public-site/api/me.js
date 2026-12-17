// 지금 로그인한 사람 (로그인 안 했으면 user: null)
import { userFrom } from '../lib/session.js';
import { json } from '../lib/store.js';
import { enabledProviders } from '../lib/providers.js';

export async function GET(req) {
  const u = await userFrom(req);
  return json({
    user: u ? { sub: u.sub, provider: u.provider, name: u.name, email: u.email, picture: u.picture } : null,
    providers: enabledProviders(),
  });
}
