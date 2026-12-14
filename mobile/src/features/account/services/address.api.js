import {
  ALL_PROVINCES,
  findProvinceByCode,
  findWardByCode,
  getWardsByProvince,
} from '../../../../../shared/utils/location';
import { apiClient, isMockMode, unwrapApiResponse } from '../../../lib/api';
import { mockDelay } from '../../../lib/mock-data';
import { appStorage, STORAGE_KEYS } from '../../../lib/storage';
import { buildAddressPayload, normalizeAddress } from './account-mapper';

const LOCATION_RESOLVERS = { findProvinceByCode, findWardByCode };
const mapAddress = (raw) => normalizeAddress(raw, LOCATION_RESOLVERS);

const DEFAULT_MOCK_ADDRESSES = [
  {
    id: '01912f4b-7a1b-7c12-9c55-8b1c34a6d001',
    recipient: 'Nguyễn Minh Anh',
    phone: '+84909123456',
    line1: '268 Lý Thường Kiệt',
    line2: 'Chung cư Rivera Park',
    country_code: 'VN',
    province_code: '79',
    province: 'Thành phố Hồ Chí Minh',
    ward_code: '27187',
    ward: 'Phường 14',
    postal_code: '700000',
    is_default: true,
    created_at: '2026-10-01T08:00:00Z',
    updated_at: '2026-10-01T08:00:00Z',
  },
];

const readMockAddresses = async () => {
  const stored = await appStorage.getJSON(STORAGE_KEYS.MOCK_ADDRESSES, null);
  if (Array.isArray(stored)) return stored;
  await appStorage.setJSON(STORAGE_KEYS.MOCK_ADDRESSES, DEFAULT_MOCK_ADDRESSES);
  return DEFAULT_MOCK_ADDRESSES;
};

const writeMockAddresses = async (list) => {
  await appStorage.setJSON(STORAGE_KEYS.MOCK_ADDRESSES, list);
  return list;
};

export const addressApi = {
  getAddresses: async () => {
    if (isMockMode()) {
      await mockDelay(180);
      const list = await readMockAddresses();
      return list.map(mapAddress);
    }

    const response = await apiClient.get('/users/me/addresses', {
      params: { page: 1, size: 50 },
    });
    const payload = unwrapApiResponse(response);
    const items = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload?.items)
          ? payload.items
          : [];
    return items.map(mapAddress);
  },

  addAddress: async (input) => {
    const body = buildAddressPayload(input);

    if (isMockMode()) {
      await mockDelay(250);
      const current = await readMockAddresses();
      const updatedList = body.is_default
        ? current.map((a) => ({ ...a, is_default: false }))
        : [...current];

      const created = mapAddress({
        ...body,
        id: `addr-${Date.now()}`,
        is_default: updatedList.length === 0 ? true : body.is_default,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      await writeMockAddresses([created, ...updatedList]);
      return created;
    }

    const response = await apiClient.post('/users/me/addresses', body);
    const payload = unwrapApiResponse(response);
    return mapAddress(payload);
  },

  updateAddress: async (addressId, input) => {
    const body = buildAddressPayload(input);

    if (isMockMode()) {
      await mockDelay(250);
      const current = await readMockAddresses();
      const next = current.map((a) => {
        if (String(a.id) === String(addressId)) {
          return mapAddress({
            ...a,
            ...body,
            id: a.id,
            updated_at: new Date().toISOString(),
          });
        }
        return body.is_default ? { ...a, is_default: false } : a;
      });
      await writeMockAddresses(next);
      return next.find((a) => String(a.id) === String(addressId)) || null;
    }

    const response = await apiClient.put(
      `/users/me/addresses/${encodeURIComponent(addressId)}`,
      body
    );
    const payload = unwrapApiResponse(response);
    return mapAddress(payload);
  },

  deleteAddress: async (addressId) => {
    if (isMockMode()) {
      await mockDelay(200);
      const current = await readMockAddresses();
      const target = current.find((a) => String(a.id) === String(addressId));
      const remaining = current.filter((a) => String(a.id) !== String(addressId));
      if (target?.is_default && remaining.length > 0) {
        remaining[0] = { ...remaining[0], is_default: true };
      }
      await writeMockAddresses(remaining);
      return { success: true };
    }

    await apiClient.delete(`/users/me/addresses/${encodeURIComponent(addressId)}`);
    return { success: true };
  },

  getProvinces: async () => {
    if (isMockMode()) {
      return ALL_PROVINCES;
    }
    try {
      const response = await apiClient.get('/locations/vn/provinces');
      const payload = unwrapApiResponse(response);
      if (Array.isArray(payload) && payload.length > 0) {
        return payload.map((p) => ({
          code: String(p.code || p.province_code).padStart(2, '0'),
          name: p.name,
          short_name: p.short_name || p.name,
          place_type: p.place_type || 'Tỉnh',
        }));
      }
    } catch {
      // Fallback sang dữ liệu hành chính VN chuẩn trong shared/
    }
    return ALL_PROVINCES;
  },

  getWards: async (provinceCode) => {
    if (!provinceCode) return [];
    const code = String(provinceCode).trim().padStart(2, '0');
    if (isMockMode()) {
      return getWardsByProvince(code);
    }
    try {
      const response = await apiClient.get(`/locations/vn/provinces/${code}/wards`);
      const payload = unwrapApiResponse(response);
      if (Array.isArray(payload) && payload.length > 0) {
        return payload.map((w) => ({
          code: String(w.code || w.ward_code).padStart(5, '0'),
          name: w.name,
          province_code: String(w.province_code || code).padStart(2, '0'),
        }));
      }
    } catch {
      // Fallback sang dữ liệu hành chính VN chuẩn trong shared/
    }
    return getWardsByProvince(code);
  },
};
