/**
 * Pure session lifecycle orchestration helpers for AuthProvider.
 * Separated from React Native JSX so hydrate, login, logout, and Auth Gate
 * flows can be unit-tested directly in Node (TEST-01).
 */

export const getUserScopeKey = (user) =>
  user?.id || user?.user_id || user?.email || 'anon';

export async function hydrateAuthSession({
  tokenStorage,
  appStorage,
  authApi,
  lastAccountKey,
}) {
  const [accessToken, savedUser, savedLastAccount] = await Promise.all([
    tokenStorage.getAccessToken(),
    tokenStorage.getUser(),
    appStorage.getJSON(lastAccountKey, null),
  ]);

  let user = null;

  if (accessToken) {
    user = savedUser || null;
    try {
      const freshUser = await authApi.getCurrentUser();
      if (freshUser) {
        user = freshUser;
        await tokenStorage.setUser(freshUser);
      }
    } catch {
      // Giữ savedUser nếu chỉ mất mạng tạm thời; nếu refresh token thất bại thì
      // apiClient đã gọi clearSession() xóa trắng SecureStore -> không hồi sinh user.
      const stillHasToken = await tokenStorage.getAccessToken();
      if (!stillHasToken) {
        user = null;
      }
    }
  }

  return {
    user,
    lastAccount: savedLastAccount || null,
  };
}

export async function persistAuthSession({
  session,
  tokenStorage,
  appStorage,
  authApi,
  lastAccountKey,
  queryClient,
  previousScopeKey,
}) {
  const { user: nextUser, accessToken, refreshToken } = session || {};
  await tokenStorage.setTokens({
    accessToken,
    refreshToken: refreshToken || null,
  });

  let resolvedUser = nextUser || null;
  if (accessToken && typeof authApi?.getCurrentUser === 'function') {
    try {
      const freshProfile = await authApi.getCurrentUser();
      if (freshProfile && typeof freshProfile === 'object') {
        resolvedUser = resolvedUser
          ? { ...resolvedUser, ...freshProfile }
          : freshProfile;
      }
    } catch {
      // Giữ nextUser từ /auth/signin nếu /users/me lỗi tạm thời
    }
  }

  let lastAccount = null;
  if (resolvedUser) {
    const nextScopeKey = getUserScopeKey(resolvedUser);
    const isAccountSwitch =
      Boolean(previousScopeKey) &&
      previousScopeKey !== 'anon' &&
      previousScopeKey !== nextScopeKey;
    if (!previousScopeKey || previousScopeKey === 'anon' || isAccountSwitch) {
      queryClient?.clear?.();
      if (isAccountSwitch) {
        await tokenStorage.clearAccountCaches?.();
      }
    }
    await tokenStorage.setUser(resolvedUser);
    lastAccount = {
      full_name: resolvedUser.full_name || resolvedUser.name || '',
      email: resolvedUser.email || '',
      phone: resolvedUser.phone || '',
    };
    await appStorage.setJSON(lastAccountKey, lastAccount);
  }

  return {
    user: resolvedUser,
    lastAccount,
  };
}

export async function performAuthLogout({
  authApi,
  tokenStorage,
  queryClient,
  signOutTimeoutMs = 4000,
}) {
  let timeoutId = null;
  try {
    const signOutPromise = Promise.resolve().then(() => authApi.signOut());
    if (signOutTimeoutMs > 0) {
      await Promise.race([
        signOutPromise,
        new Promise((resolve) => {
          timeoutId = setTimeout(resolve, signOutTimeoutMs);
        }),
      ]);
    } else {
      await signOutPromise;
    }
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
    await tokenStorage.clearSession();
    queryClient?.clear?.();
  }
}

export function evaluateAuthGate({ user, isHydrating, action }) {
  if (isHydrating) {
    return { status: 'hydrating', shouldOpenModal: false, executed: false };
  }
  if (user) {
    action?.();
    return { status: 'authenticated', shouldOpenModal: false, executed: true };
  }
  return { status: 'guest', shouldOpenModal: true, executed: false };
}
