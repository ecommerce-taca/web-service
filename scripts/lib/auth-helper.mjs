import { CONFIG } from './config.mjs';

function extractAccessToken(res) {
  return (
    res?.data?.tokens?.access_token ||
    res?.data?.access_token ||
    res?.raw?.tokens?.access_token ||
    res?.raw?.access_token ||
    null
  );
}

/**
 * Sign in (or sign up if buyer/seller account does not exist yet) and cache token on client & state.
 */
export async function ensureRoleToken(client, state, role, { allowSignup = false } = {}) {
  if (client.getToken(role)) return client.getToken(role);
  if (state?.tokens?.[role] && !String(state.tokens[role]).startsWith('dry-run-')) {
    client.setToken(role, state.tokens[role]);
    return state.tokens[role];
  }

  const creds = CONFIG.accounts[role];
  if (!creds?.identifier || !creds?.password) return null;

  let res = await client.post('/auth/signin', {
    identifier: creds.identifier,
    password: creds.password,
    remember_me: true,
  });

  if (!res.ok && allowSignup && (res.status === 401 || res.status === 404)) {
    await client.post('/auth/signup', {
      full_name: creds.full_name,
      email: creds.identifier,
      password: creds.password,
      ...(creds.phone ? { phone: creds.phone } : {}),
    });
    res = await client.post('/auth/signin', {
      identifier: creds.identifier,
      password: creds.password,
      remember_me: true,
    });
  }

  if (CONFIG.dryRun) {
    const dryToken = `dry-run-${role}-token`;
    client.setToken(role, dryToken);
    state.tokens[role] = dryToken;
    return dryToken;
  }

  if (!res.ok) return null;

  const token = extractAccessToken(res);
  if (token) {
    client.setToken(role, token);
    state.tokens[role] = token;
    const user = res.data?.user || res.raw?.user;
    if (user) {
      state.users[role] = user;
    }
  }
  return token;
}
