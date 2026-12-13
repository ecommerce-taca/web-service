import { apiClient, isMockMode, unwrapApiResponse } from '../../../lib/api';
import {
  MOCK_CATEGORIES,
  MOCK_FLASH_DEALS,
  MOCK_PRODUCTS,
  mockDelay,
} from '../../../lib/mock-data';
import {
  normalizeCategory,
  normalizeProductList,
} from '../../../../../shared/utils/adapters/product.adapter';

export const catalogApi = {
  getFeaturedProducts: async ({ limit = 10, page = 1 } = {}) => {
    if (isMockMode()) {
      await mockDelay(300);
      return MOCK_PRODUCTS.slice(0, limit).map((item) => ({
        ...normalizeProductList([item])[0],
        originalPrice: item.original_price,
        discountPercent: item.discount_percent,
        rating: item.rating,
        soldCount: item.sold_count,
        tag: item.tag,
        shopName: item.shop_name,
        image: item.image_url,
      }));
    }

    const response = await apiClient.get('/products', {
      params: { limit, page },
    });
    const payload = unwrapApiResponse(response);
    const items = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload?.products)
          ? payload.products
          : [];
    return normalizeProductList(items);
  },

  getCategories: async () => {
    if (isMockMode()) {
      await mockDelay(200);
      return MOCK_CATEGORIES.map((item) => normalizeCategory(item));
    }

    const response = await apiClient.get('/categories');
    const payload = unwrapApiResponse(response);
    const items = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload?.categories)
          ? payload.categories
          : [];
    return items.map((item) => normalizeCategory(item));
  },

  getFlashDeals: async () => {
    if (isMockMode()) {
      await mockDelay(250);
      return MOCK_FLASH_DEALS;
    }

    const products = await catalogApi.getFeaturedProducts({ limit: 8 });
    return products.map((p) => ({
      id: p.id,
      productId: p.id,
      name: p.name,
      price: p.price,
      originalPrice: p.originalPrice || Math.round(p.price * 1.2),
      discountLabel: '-20%',
      soldPercent: 55,
      statusText: 'Đang mở bán',
      soldOut: false,
      slot: '12:00',
      image: p.image,
    }));
  },
};
