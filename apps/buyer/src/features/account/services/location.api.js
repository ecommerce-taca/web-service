import apiClient from '../../../../../../shared/utils/api-client';
import {
  ALL_PROVINCES,
  getWardsByProvince as getLocalWardsByProvince,
  findProvinceByCode,
  findWardByCode,
  findProvinceByName,
  findWardByName,
} from '../../../../../../shared/utils/location';

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 1 ngày theo chuẩn Cache-Control của BE

export {
  ALL_PROVINCES,
  getLocalWardsByProvince,
  findProvinceByCode,
  findWardByCode,
  findProvinceByName,
  findWardByName,
};

/**
 * Định dạng chuỗi hiển thị địa chỉ đầy đủ (gồm cả fallback tên tỉnh/xã từ mã code)
 */
export const formatAddressSummary = (address) => {
  if (!address) return '';
  if (address.detail_address) return address.detail_address;

  let wardName = address.ward;
  let provName = address.province;

  if (!provName && address.province_code) {
    const p = findProvinceByCode(address.province_code);
    if (p) provName = p.name;
  }

  if (!wardName && address.province_code && address.ward_code) {
    const w = findWardByCode(address.province_code, address.ward_code);
    if (w) wardName = w.name;
  }

  return [
    address.line1,
    address.line2,
    wardName,
    address.district, // Hiển thị district nếu có từ dữ liệu cũ
    provName,
    address.country_code === 'VN' ? 'Việt Nam' : (address.country || 'Việt Nam')
  ]
    .filter(Boolean)
    .join(', ');
};

const getCache = (key) => {
  try {
    const item = sessionStorage.getItem(key);
    if (!item) return null;
    const { data, timestamp } = JSON.parse(item);
    if (Date.now() - timestamp < CACHE_TTL_MS) {
      return data;
    }
    sessionStorage.removeItem(key);
  } catch {
    // Bỏ qua lỗi truy cập storage
  }
  return null;
};

const setCache = (key, data) => {
  try {
    sessionStorage.setItem(key, JSON.stringify({ data, timestamp: Date.now() }));
  } catch {
    // Bỏ qua lỗi bộ nhớ
  }
};

export const locationApi = {
  /**
   * Lấy danh sách Tỉnh / Thành phố: GET /locations/vn/provinces
   * Caching 1 ngày theo chuẩn Cache-Control của Backend.
   * Đọc fallback trực tiếp từ file vietnam-address.json.
   * @returns {Promise<Array<{ code: string, name: string, short_name: string, place_type: string }>>}
   */
  getProvinces: async (options = {}) => {
    const cacheKey = 'taca_vn_provinces_v4';

    // Xóa cache cũ nếu có
    try {
      sessionStorage.removeItem('taca_vn_provinces');
      sessionStorage.removeItem('taca_vn_provinces_v1');
      sessionStorage.removeItem('taca_vn_provinces_v2');
      sessionStorage.removeItem('taca_vn_provinces_v3');
    } catch {
      // ignore
    }

    const cached = getCache(cacheKey);
    if (cached && Array.isArray(cached) && cached.length > 0) {
      return cached;
    }

    try {
      const response = await apiClient.get(
        '/locations/vn/provinces',
        options?.signal ? { signal: options.signal } : undefined
      );
      const list = Array.isArray(response)
        ? response
        : Array.isArray(response?.data)
        ? response.data
        : [];
      if (list.length > 0) {
        const normalized = list.map((p) => ({
          code: String(p.code || p.province_code).padStart(2, '0'),
          name: p.name,
          short_name: p.short_name || p.name,
          place_type: p.place_type || 'Tỉnh'
        }));
        setCache(cacheKey, normalized);
        return normalized;
      }
    } catch (err) {
      console.warn('Backend /locations/vn/provinces chưa phản hồi, sử dụng dữ liệu từ vietnam-address.json:', err?.message);
    }

    setCache(cacheKey, ALL_PROVINCES);
    return ALL_PROVINCES;
  },

  /**
   * Lấy danh sách Phường / Xã của một Tỉnh / Thành phố: GET /locations/vn/provinces/{provinceCode}/wards
   * Caching 1 ngày theo chuẩn Cache-Control của Backend.
   * Đọc fallback trực tiếp từ file vietnam-address.json.
   * @param {string} provinceCode Mã tỉnh/thành
   * @returns {Promise<Array<{ code: string, name: string, province_code: string }>>}
   */
  getWards: async (provinceCode, options = {}) => {
    if (!provinceCode) return [];
    const normalized = String(provinceCode).trim();
    const provCode = normalized.padStart(2, '0');

    const cacheKey = `taca_vn_wards_v4_${provCode}`;
    const cached = getCache(cacheKey);
    if (cached && Array.isArray(cached) && cached.length > 0) {
      return cached;
    }

    try {
      const response = await apiClient.get(
        `/locations/vn/provinces/${provCode}/wards`,
        options?.signal ? { signal: options.signal } : undefined
      );
      const list = Array.isArray(response)
        ? response
        : Array.isArray(response?.data)
        ? response.data
        : [];
      if (list.length > 0) {
        const normalized = list.map((w) => ({
          code: String(w.code || w.ward_code).padStart(5, '0'),
          name: w.name,
          province_code: String(w.province_code || provCode).padStart(2, '0')
        }));
        setCache(cacheKey, normalized);
        return normalized;
      }
    } catch (err) {
      console.warn(`Backend /locations/vn/provinces/${provCode}/wards chưa phản hồi, sử dụng dữ liệu từ vietnam-address.json:`, err?.message);
    }

    const fallbackWards = getLocalWardsByProvince(provCode);
    if (fallbackWards.length > 0) {
      setCache(cacheKey, fallbackWards);
    }
    return fallbackWards;
  },

  findProvinceByCode,
  findWardByCode,
  findProvinceByName,
  findWardByName,
  formatAddressSummary
};
