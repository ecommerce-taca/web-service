import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { authApi } from '../features/auth/services/auth.api';
import { AuthGateModal } from '../features/auth/components/AuthGateModal';
import { registerAuthLogoutListener } from '../lib/api';
import { queryClient } from '../lib/query-client';
import { appStorage, STORAGE_KEYS, tokenStorage } from '../lib/storage';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [lastAccount, setLastAccount] = useState(null);
  const [isHydrating, setIsHydrating] = useState(true);
  const [authGate, setAuthGate] = useState({ visible: false, context: null });
  const pendingActionRef = useRef(null);

  useEffect(() => {
    let mounted = true;

    const hydrate = async () => {
      try {
        const [accessToken, savedUser, savedLastAccount] = await Promise.all([
          tokenStorage.getAccessToken(),
          tokenStorage.getUser(),
          appStorage.getJSON(STORAGE_KEYS.LAST_ACCOUNT, null),
        ]);

        if (mounted && savedLastAccount) {
          setLastAccount(savedLastAccount);
        }

        if (mounted && accessToken) {
          if (savedUser) {
            setUser(savedUser);
          }
          // Đồng bộ thông tin user mới nhất từ Backend (không chặn khởi động nếu mất mạng)
          try {
            const freshUser = await authApi.getCurrentUser();
            if (mounted && freshUser) {
              setUser(freshUser);
              await tokenStorage.setUser(freshUser);
            }
          } catch {
            // Nếu token hết hạn mà refresh thất bại, apiClient sẽ tự kích hoạt logoutListener
          }
        }
      } finally {
        if (mounted) {
          setIsHydrating(false);
        }
      }
    };

    hydrate();

    const unsubscribe = registerAuthLogoutListener(() => {
      pendingActionRef.current = null;
      setUser(null);
      queryClient.clear();
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const persistSession = useCallback(async ({ user: nextUser, accessToken, refreshToken }) => {
    await tokenStorage.setTokens({ accessToken, refreshToken });

    let resolvedUser = nextUser;
    if (!resolvedUser && accessToken) {
      try {
        resolvedUser = await authApi.getCurrentUser();
      } catch {
        resolvedUser = null;
      }
    }

    if (resolvedUser) {
      await tokenStorage.setUser(resolvedUser);
      setUser(resolvedUser);

      const summary = {
        full_name: resolvedUser.full_name || resolvedUser.name || '',
        email: resolvedUser.email || '',
        phone: resolvedUser.phone || '',
      };
      setLastAccount(summary);
      await appStorage.setJSON(STORAGE_KEYS.LAST_ACCOUNT, summary);
    }

    // Thực thi đúng 1 lần tác vụ đang chờ sau khi đăng nhập qua Auth Gate (AUTH-01)
    const pendingAction = pendingActionRef.current;
    pendingActionRef.current = null;
    if (typeof pendingAction === 'function') {
      setTimeout(() => {
        try {
          pendingAction();
        } catch {
          // Bỏ qua lỗi callback bên ngoài
        }
      }, 100);
    }

    return resolvedUser;
  }, []);

  const login = useCallback(
    async ({ identifier, password, rememberMe = true }) => {
      const session = await authApi.signIn({ identifier, password, rememberMe });
      await persistSession(session);
      return session;
    },
    [persistSession]
  );

  const register = useCallback(
    async ({ fullName, email, phone, password }) => {
      const session = await authApi.signUp({ fullName, email, phone, password });
      if (session.accessToken && session.user?.email_verified !== false) {
        await persistSession(session);
      }
      return session;
    },
    [persistSession]
  );

  const logout = useCallback(async () => {
    pendingActionRef.current = null;
    await authApi.signOut();
    await tokenStorage.clearSession();
    setUser(null);
    queryClient.clear();
  }, []);

  const clearLastAccount = useCallback(async () => {
    setLastAccount(null);
    await appStorage.remove(STORAGE_KEYS.LAST_ACCOUNT);
  }, []);

  const requireAuth = useCallback(
    (action, context = null) => {
      if (user) {
        action?.();
        return true;
      }
      pendingActionRef.current = typeof action === 'function' ? action : null;
      setAuthGate({ visible: true, context });
      return false;
    },
    [user]
  );

  const closeAuthGate = useCallback(() => {
    setAuthGate({ visible: false, context: null });
  }, []);

  const value = useMemo(
    () => ({
      user,
      lastAccount,
      isAuthenticated: Boolean(user),
      isHydrating,
      setSession: persistSession,
      login,
      register,
      logout,
      clearLastAccount,
      requireAuth,
    }),
    [user, lastAccount, isHydrating, persistSession, login, register, logout, clearLastAccount, requireAuth]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      <AuthGateModal
        visible={authGate.visible}
        context={authGate.context}
        onClose={closeAuthGate}
      />
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
