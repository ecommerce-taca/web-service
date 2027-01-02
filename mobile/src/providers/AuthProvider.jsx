import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { BrandLogo } from '../components/ui/BrandLogo';
import { authApi } from '../features/auth/services/auth.api';
import { AuthGateModal } from '../features/auth/components/AuthGateModal';
import { setMobileMessageCurrentUserId } from '../features/messages/services/message.api';
import { resetMobileTelemetryState } from '../features/recommendations/services/telemetry';
import { registerAuthLogoutListener } from '../lib/api';
import { queryClient } from '../lib/query-client';
import { appStorage, STORAGE_KEYS, tokenStorage } from '../lib/storage';
import {
  evaluateAuthGate,
  getUserScopeKey,
  hydrateAuthSession,
  performAuthLogout,
  persistAuthSession,
} from './auth-session';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [lastAccount, setLastAccount] = useState(null);
  const [isHydrating, setIsHydrating] = useState(true);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [authGate, setAuthGate] = useState({ visible: false, context: null });
  const pendingActionRef = useRef(null);
  const pendingActionTimerRef = useRef(null);
  const loggingOutRef = useRef(false);
  const userRef = useRef(null);

  useEffect(() => {
    userRef.current = user;
    setMobileMessageCurrentUserId(user?.id || user?.user_id || null);
  }, [user]);

  useEffect(() => {
    let mounted = true;

    const hydrate = async () => {
      try {
        const result = await hydrateAuthSession({
          tokenStorage,
          appStorage,
          authApi,
          lastAccountKey: STORAGE_KEYS.LAST_ACCOUNT,
        });
        if (!mounted) return;
        if (result.lastAccount) {
          setLastAccount(result.lastAccount);
        }
        if (result.user) {
          userRef.current = result.user;
          setMobileMessageCurrentUserId(result.user?.id || result.user?.user_id || null);
          setUser(result.user);
        } else {
          setMobileMessageCurrentUserId(null);
        }
      } finally {
        if (mounted) {
          setIsHydrating(false);
        }
      }
    };

    hydrate();

    const unsubscribe = registerAuthLogoutListener(() => {
      authApi.clearPendingVerification();
      resetMobileTelemetryState();
      pendingActionRef.current = null;
      userRef.current = null;
      setMobileMessageCurrentUserId(null);
      setUser(null);
      appStorage.remove(STORAGE_KEYS.CHECKOUT_GROUP_RECOVERY).catch(() => {});
      queryClient.clear();
    });

    return () => {
      mounted = false;
      if (pendingActionTimerRef.current) {
        clearTimeout(pendingActionTimerRef.current);
        pendingActionTimerRef.current = null;
      }
      unsubscribe();
    };
  }, []);

  const persistSession = useCallback(async (session) => {
    const previousScopeKey = getUserScopeKey(userRef.current);
    const { user: resolvedUser, lastAccount: summary } =
      await persistAuthSession({
        session,
        tokenStorage,
        appStorage,
        authApi,
        lastAccountKey: STORAGE_KEYS.LAST_ACCOUNT,
        queryClient,
        previousScopeKey,
      });

    if (resolvedUser) {
      const nextScopeKey = getUserScopeKey(resolvedUser);
      if (previousScopeKey && nextScopeKey && previousScopeKey !== nextScopeKey) {
        resetMobileTelemetryState();
      }
      userRef.current = resolvedUser;
      setMobileMessageCurrentUserId(resolvedUser?.id || resolvedUser?.user_id || null);
      setUser(resolvedUser);
    }
    if (summary) {
      setLastAccount(summary);
    }

    // Thực thi đúng 1 lần tác vụ đang chờ sau khi đăng nhập qua Auth Gate (AUTH-01)
    const pendingAction = pendingActionRef.current;
    pendingActionRef.current = null;
    if (typeof pendingAction === 'function') {
      if (pendingActionTimerRef.current) {
        clearTimeout(pendingActionTimerRef.current);
      }
      pendingActionTimerRef.current = setTimeout(() => {
        pendingActionTimerRef.current = null;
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

  const loginWithGoogle = useCallback(
    async (idToken) => {
      const session = await authApi.signInWithGoogle(idToken);
      await persistSession(session);
      return session;
    },
    [persistSession]
  );

  const register = useCallback(
    async ({ fullName, email, phone, password }) => {
      const session = await authApi.signUp({ fullName, email, phone, password });
      if (session.accessToken && session.user?.email_verified === true) {
        await persistSession(session);
      }
      return session;
    },
    [persistSession]
  );

  const clearPendingAuthAction = useCallback(() => {
    pendingActionRef.current = null;
    if (pendingActionTimerRef.current) {
      clearTimeout(pendingActionTimerRef.current);
      pendingActionTimerRef.current = null;
    }
  }, []);

  const clearPendingAuthActionIfGuest = useCallback(() => {
    if (!userRef.current) {
      clearPendingAuthAction();
    }
  }, [clearPendingAuthAction]);

  const logout = useCallback(async () => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    setIsLoggingOut(true);
    authApi.clearPendingVerification();
    resetMobileTelemetryState();
    clearPendingAuthAction();
    userRef.current = null;
    setMobileMessageCurrentUserId(null);
    try {
      await performAuthLogout({ authApi, tokenStorage, queryClient });
    } catch {
      // Phiên cục bộ đã được dọn trong finally của performAuthLogout
    } finally {
      appStorage.remove(STORAGE_KEYS.CHECKOUT_GROUP_RECOVERY).catch(() => {});
      setUser(null);
      loggingOutRef.current = false;
      setIsLoggingOut(false);
    }
  }, [clearPendingAuthAction]);

  const clearLastAccount = useCallback(async () => {
    setLastAccount(null);
    await appStorage.remove(STORAGE_KEYS.LAST_ACCOUNT);
  }, []);

  const updateUser = useCallback(async (patch) => {
    if (!patch || typeof patch !== 'object') return null;
    const mergedUser = userRef.current ? { ...userRef.current, ...patch } : { ...patch };
    userRef.current = mergedUser;
    setMobileMessageCurrentUserId(mergedUser?.id || mergedUser?.user_id || null);
    setUser(mergedUser);
    await tokenStorage.setUser(mergedUser);
    return mergedUser;
  }, []);

  const requireAuth = useCallback(
    (action, context = null) => {
      const decision = evaluateAuthGate({ user, isHydrating, action });
      if (decision.executed) {
        return true;
      }
      if (decision.shouldOpenModal) {
        pendingActionRef.current = typeof action === 'function' ? action : null;
        setAuthGate({ visible: true, context });
      }
      return false;
    },
    [user, isHydrating]
  );

  const dismissAuthGate = useCallback(() => {
    pendingActionRef.current = null;
    setAuthGate({ visible: false, context: null });
  }, []);

  const closeAuthGateForAuth = useCallback(() => {
    setAuthGate({ visible: false, context: null });
  }, []);

  const value = useMemo(
    () => ({
      user,
      lastAccount,
      isAuthenticated: Boolean(user),
      isHydrating,
      isLoggingOut,
      setSession: persistSession,
      login,
      loginWithGoogle,
      register,
      logout,
      clearLastAccount,
      clearPendingAuthAction,
      clearPendingAuthActionIfGuest,
      updateUser,
      requireAuth,
    }),
    [
      user,
      lastAccount,
      isHydrating,
      isLoggingOut,
      persistSession,
      login,
      loginWithGoogle,
      register,
      logout,
      clearLastAccount,
      clearPendingAuthAction,
      clearPendingAuthActionIfGuest,
      updateUser,
      requireAuth,
    ]
  );

  return (
    <AuthContext.Provider value={value}>
      {isHydrating ? (
        <View className="flex-1 items-center justify-center bg-white px-6">
          <BrandLogo height={34} />
          <ActivityIndicator
            size="small"
            color="#0068A0"
            style={{ marginTop: 18 }}
          />
          <Text className="mt-3 text-xs font-medium text-taca-text-muted">
            Đang khôi phục phiên đăng nhập...
          </Text>
        </View>
      ) : (
        <>
          {children}
          <AuthGateModal
            visible={authGate.visible}
            context={authGate.context}
            onDismiss={dismissAuthGate}
            onNavigateToAuth={closeAuthGateForAuth}
          />
        </>
      )}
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
