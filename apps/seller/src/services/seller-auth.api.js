import apiClient, { broadcastAuthLogout, isMockMode } from '../../../../shared/utils/api-client';

const DEMO_SELLER_USER = {
  id: '01912f31-7a1b-7c12-9c55-8b1c34a6d921',
  full_name: 'Nguyễn Minh Anh',
  email: 'minhanh@example.com',
  phone: '+84901234567',
  roles: ['BUYER', 'SELLER'],
  default_shop_id: '01912f49-7a1b-7c12-9c55-8b1c34a6d921',
};

export const getSellerUser = () => {
  try {
    const raw = localStorage.getItem('taca_user');
    if (raw) return JSON.parse(raw);
  } catch {
    // fallback
  }
  const token = localStorage.getItem('taca_access_token');
  if (token && isMockMode()) return DEMO_SELLER_USER;
  return null;
};

export const isAuthenticated = () => {
  return Boolean(localStorage.getItem('taca_access_token'));
};

export const signinSeller = async ({ identifier, password, remember_me = true }) => {
  if (!isMockMode()) {
    const res = await apiClient.post('/auth/signin', {
      identifier,
      password,
      remember_me,
    });

    const payload = res?.data || res;
    const user = payload?.user || res?.user || null;
    const tokens = payload?.tokens || payload;
    const accessToken = tokens?.access_token || payload?.access_token;
    const refreshToken = tokens?.refresh_token || payload?.refresh_token;

    if (accessToken) {
      localStorage.setItem('taca_access_token', accessToken);
      if (refreshToken) {
        localStorage.setItem('taca_refresh_token', refreshToken);
      }
      if (user) {
        localStorage.setItem('taca_user', JSON.stringify(user));
      }
      window.dispatchEvent(new Event('auth:login'));
    }
    return { user, tokens: { access_token: accessToken, refresh_token: refreshToken } };
  }

  // Mock signin mode
  await new Promise((r) => setTimeout(r, 350));
  const mockToken = `mock_seller_access_${Date.now()}`;
  localStorage.setItem('taca_access_token', mockToken);
  localStorage.setItem('taca_refresh_token', `mock_seller_refresh_${Date.now()}`);
  localStorage.setItem('taca_user', JSON.stringify(DEMO_SELLER_USER));
  window.dispatchEvent(new Event('auth:login'));

  return {
    user: DEMO_SELLER_USER,
    tokens: { access_token: mockToken, refresh_token: 'mock_refresh' },
  };
};

export const quickDemoLogin = () => {
  if (import.meta.env?.PROD && !isMockMode()) {
    throw new Error('Demo login is disabled in production.');
  }
  const mockToken = `mock_seller_access_${Date.now()}`;
  localStorage.setItem('taca_access_token', mockToken);
  localStorage.setItem('taca_refresh_token', `mock_seller_refresh_${Date.now()}`);
  localStorage.setItem('taca_user', JSON.stringify(DEMO_SELLER_USER));
  window.dispatchEvent(new Event('auth:login'));
  return DEMO_SELLER_USER;
};

export const signoutSeller = async () => {
  const refreshToken = localStorage.getItem('taca_refresh_token');
  try {
    if (!isMockMode()) {
      await apiClient.post('/auth/signout', refreshToken ? { refresh_token: refreshToken } : {});
    }
  } catch {
    // Vẫn xóa phiên cục bộ nếu token đã hết hạn hoặc mất mạng (không log raw Axios error chứa token)
  } finally {
    localStorage.removeItem('taca_access_token');
    localStorage.removeItem('taca_refresh_token');
    localStorage.removeItem('taca_user');
    localStorage.removeItem('taca_buyer_submitted_reviews');
    localStorage.removeItem('taca_auth_verified_event');
    try {
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith('taca_seller_')) {
          localStorage.removeItem(key);
        }
      });
    } catch {
      // Ignore storage enumeration errors
    }
    broadcastAuthLogout();
  }
};
