import { useReducer, useEffect, useCallback, useMemo } from 'react';
import PropTypes from 'prop-types';
import { AuthContext } from './AuthContext';
import { authApi } from '../services/auth.api';
import { clearCheckoutGroupRecovery } from '../../checkout/utils/checkoutIntent';
import { broadcastAuthLogout, isMockMode } from '../../../../../../shared/utils/api-client';

const getInitialUser = () => {
  try {
    const savedUser = localStorage.getItem('taca_user');
    if (!savedUser) return null;
    if (!isMockMode() && !localStorage.getItem('taca_access_token')) {
      return null;
    }
    return JSON.parse(savedUser);
  } catch {
    return null;
  }
};

const createInitialState = () => {
  const initialUser = getInitialUser();
  return {
    user: initialUser,
    isAuthenticated: Boolean(initialUser),
    isAuthModalOpen: false,
  };
};

const isValidTokenString = (value) => {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed !== 'undefined' && trimmed !== 'null';
};

function authReducer(state, action) {
  switch (action.type) {
    case 'LOGIN': {
      if (action.payload?.user && typeof action.payload.user === 'object') {
        localStorage.setItem('taca_user', JSON.stringify(action.payload.user));
      }
      const tokens = action.payload?.tokens;
      if (tokens && typeof tokens === 'object') {
        if (isValidTokenString(tokens.access_token)) {
          localStorage.setItem('taca_access_token', tokens.access_token.trim());
        }
        if (isValidTokenString(tokens.refresh_token)) {
          localStorage.setItem('taca_refresh_token', tokens.refresh_token.trim());
        }
      }
      return {
        ...state,
        user: action.payload?.user ?? state.user,
        isAuthenticated: Boolean(action.payload?.user ?? state.user),
      };
    }
    case 'UPDATE_USER': {
      const updatedUser = { ...(state.user || {}), ...(action.payload || {}) };
      localStorage.setItem('taca_user', JSON.stringify(updatedUser));
      return {
        ...state,
        user: updatedUser,
        isAuthenticated: true,
      };
    }
    case 'LOGOUT':
      localStorage.removeItem('taca_user');
      localStorage.removeItem('taca_access_token');
      localStorage.removeItem('taca_refresh_token');
      localStorage.removeItem('taca_buyer_submitted_reviews');
      try {
        Object.keys(localStorage).forEach((key) => {
          if (key.startsWith('taca_seller_')) {
            localStorage.removeItem(key);
          }
        });
      } catch {
        // Ignore storage enumeration errors
      }
      return {
        ...state,
        user: null,
        isAuthenticated: false,
      };
    case 'SYNC_FROM_STORAGE':
      // Tab khác đăng nhập/đăng xuất/cập nhật hồ sơ → chỉ đồng bộ state, localStorage đã được tab kia ghi
      return {
        ...state,
        user: action.payload,
        isAuthenticated: !!action.payload,
      };
    case 'OPEN_MODAL':
      return { ...state, isAuthModalOpen: true };
    case 'CLOSE_MODAL':
      return { ...state, isAuthModalOpen: false };
    default:
      return state;
  }
}

export const AuthProvider = ({ children }) => {
  const [state, dispatch] = useReducer(authReducer, undefined, createInitialState);

  const login = useCallback((userData, tokens) => {
    dispatch({ type: 'LOGIN', payload: { user: userData, tokens } });
  }, []);

  const updateUser = useCallback((userData) => {
    dispatch({ type: 'UPDATE_USER', payload: userData });
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Đảm bảo vẫn đăng xuất cục bộ ngay cả khi BE signout thất bại
    } finally {
      broadcastAuthLogout();
      try {
        clearCheckoutGroupRecovery(state.user?.id ?? state.user?.user_id ?? null);
      } catch {
        // Không để lỗi cleanup chặn luồng đăng xuất
      }
      dispatch({ type: 'LOGOUT' });
    }
  }, [state.user?.id, state.user?.user_id]);

  useEffect(() => {
    const handleAuthLogout = () => {
      try {
        clearCheckoutGroupRecovery();
      } catch {
        // Không để lỗi cleanup chặn luồng đăng xuất
      }
      dispatch({ type: 'LOGOUT' });
    };
    
    window.addEventListener('auth:logout', handleAuthLogout);
    return () => window.removeEventListener('auth:logout', handleAuthLogout);
  }, []);

  // Đồng bộ trạng thái đăng nhập giữa các tab (sự kiện storage chỉ bắn ở các tab khác)
  useEffect(() => {
    const handleStorage = (e) => {
      if (e.key !== 'taca_user' && e.key !== null) return; // null = localStorage.clear()
      let nextUser;
      try {
        nextUser = e.key === null ? null : (e.newValue ? JSON.parse(e.newValue) : null);
      } catch {
        nextUser = null;
      }
      dispatch({ type: 'SYNC_FROM_STORAGE', payload: nextUser });
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const openAuthModal = useCallback(() => dispatch({ type: 'OPEN_MODAL' }), []);
  const closeAuthModal = useCallback(() => dispatch({ type: 'CLOSE_MODAL' }), []);

  const contextValue = useMemo(() => ({
    user: state.user,
    isAuthenticated: state.isAuthenticated,
    isAuthModalOpen: state.isAuthModalOpen,
    login,
    updateUser,
    logout,
    openAuthModal,
    closeAuthModal
  }), [state.user, state.isAuthenticated, state.isAuthModalOpen, login, updateUser, logout, openAuthModal, closeAuthModal]);

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
};

AuthProvider.propTypes = {
  children: PropTypes.node.isRequired,
};
