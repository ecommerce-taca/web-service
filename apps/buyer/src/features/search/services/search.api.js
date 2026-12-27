import apiClient, { isMockMode, createResponseEnvelope, unwrapApiResponse } from '../../../../../../shared/utils/api-client';
import { sanitizeMediaUrl } from '../../../../../../shared/utils/adapters/product.adapter';
import { PRODUCTS_CATALOG, CATEGORIES_TREE } from '../../products/services/product.api';

/**
 * Service tìm kiếm & gợi ý tức thì (Search & Suggestion Service)
 * Khớp chuẩn tài liệu search-docs/docs/api/search.md §1.1 và §1.2
 */
export const searchApi = {
  /**
   * Gợi ý từ khóa & sản phẩm tức thì: GET /search/suggest?q=... (MISS-001)
   * @param {string} query - Từ khóa tìm kiếm (tối thiểu 2 ký tự)
   * @param {Object} options - { signal?: AbortSignal }
   * @returns {Promise<{ data: { keywords: string[], categories: Array<{ id: string, name: string }>, topProducts: Array<{ id: string|number, title: string, price: number, thumbnail: string }> } }>}
   */
  getSuggestions: async (query, options = {}) => {
    const trimmed = String(query || '').trim().slice(0, 100);
    if (!trimmed || trimmed.length < 2) {
      return createResponseEnvelope({
        keywords: [],
        categories: [],
        topProducts: []
      });
    }

    if (!isMockMode()) {
      try {
        // BE search-service SuggestQueryDto yêu cầu param `prefix` (forbidNonWhitelisted: true)
        const response = await apiClient.get('/search/suggest', {
          params: { prefix: trimmed, limit: 8 },
          signal: options.signal
        });
        const unwrapped = unwrapApiResponse(response);

        // BE trả mảng Suggestion[]: [{ text, type: 'QUERY'|'PRODUCT'|'BRAND', product_id? }]
        if (Array.isArray(unwrapped)) {
          const keywords = [];
          const brands = [];
          const categories = [];
          const topProducts = [];
          const idsToResolve = [];
          for (const item of unwrapped) {
            if (!item) continue;
            const type = String(item.type || 'QUERY').toUpperCase();
            if (type === 'PRODUCT' && item.product_id) {
              const safeThumb = sanitizeMediaUrl(item.cover_url || item.thumbnail || '');
              const rawPrice = Number(item.price || 0);
              if (!safeThumb || rawPrice <= 0) {
                idsToResolve.push(item.product_id);
              }
              topProducts.push({
                id: item.product_id,
                title: item.text || '',
                price: rawPrice,
                thumbnail: safeThumb,
              });
            } else if (type === 'BRAND' && item.text) {
              brands.push(item.text);
            } else if (item.text) {
              keywords.push(item.text);
            }
          }

          if (idsToResolve.length > 0) {
            try {
              const uniqueIds = Array.from(new Set(idsToResolve)).slice(0, 20);
              const catalogRes = await apiClient.get('/products', {
                params: {
                  product_ids: uniqueIds.join(','),
                  size: uniqueIds.length,
                },
                signal: options.signal,
              });
              const hydratedList = Array.isArray(catalogRes?.data)
                ? catalogRes.data
                : Array.isArray(catalogRes?.data?.items)
                ? catalogRes.data.items
                : [];
              const metaById = new Map();
              for (const prod of hydratedList) {
                const pid = prod?.product_id || prod?.id;
                if (!pid) continue;
                const priceObj = prod?.price;
                const resolvedPrice =
                  typeof priceObj === 'object' && priceObj !== null
                    ? Number(priceObj.sale_price ?? priceObj.base_price ?? priceObj.min_price ?? 0)
                    : Number(priceObj ?? prod?.min_price ?? 0);
                metaById.set(String(pid), {
                  thumbnail: sanitizeMediaUrl(prod?.cover_media?.url || prod?.cover_url || ''),
                  price: Number.isFinite(resolvedPrice) ? resolvedPrice : 0,
                });
              }
              for (const prod of topProducts) {
                const meta = metaById.get(String(prod.id));
                if (!meta) continue;
                if (!prod.thumbnail && meta.thumbnail) {
                  prod.thumbnail = meta.thumbnail;
                }
                if ((!prod.price || prod.price <= 0) && meta.price > 0) {
                  prod.price = meta.price;
                }
              }
            } catch (hydrateErr) {
              if (hydrateErr?.name === 'CanceledError' || hydrateErr?.code === 'ERR_CANCELED') {
                throw hydrateErr;
              }
            }
          }

          return createResponseEnvelope({
            keywords: Array.from(new Set(keywords)).slice(0, 6),
            brands: Array.from(new Set(brands)).slice(0, 5),
            categories,
            topProducts: topProducts.slice(0, 5),
          });
        }

        return createResponseEnvelope({
          keywords: unwrapped?.keywords || [],
          brands: unwrapped?.brands || [],
          categories: unwrapped?.categories || [],
          topProducts: unwrapped?.topProducts || []
        });
      } catch (err) {
        if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') {
          throw err;
        }
        console.error('API Gateway GET /search/suggest failed:', err);
        throw err;
      }
    }

    // Client-side Mock Fallback khi offline hoặc test
    const qLower = trimmed.toLowerCase();

    // 1. Tìm các category liên quan
    const matchedCategories = [];
    const traverseCategories = (list) => {
      for (const cat of list) {
        if (cat.name.toLowerCase().includes(qLower) || qLower.includes(cat.name.toLowerCase())) {
          matchedCategories.push({
            id: cat.id || cat.slug,
            name: cat.name,
            slug: cat.slug
          });
        }
        if (cat.children && Array.isArray(cat.children)) {
          traverseCategories(cat.children);
        }
      }
    };
    traverseCategories(CATEGORIES_TREE);

    // 2. Tìm các sản phẩm liên quan
    const matchedProducts = PRODUCTS_CATALOG.filter((item) => {
      const titleMatch = (item.title || item.name || '').toLowerCase().includes(qLower);
      const brandMatch = (item.brand || '').toLowerCase().includes(qLower);
      const tagMatch = Array.isArray(item.tags) && item.tags.some(t => t.toLowerCase().includes(qLower));
      return titleMatch || brandMatch || tagMatch;
    });

    // 3. Xây dựng danh sách keywords gợi ý thông minh
    const keywordSet = new Set();
    // Keyword nguyên bản
    keywordSet.add(trimmed);

    // Thêm các biến thể từ khóa từ sản phẩm khớp
    matchedProducts.slice(0, 4).forEach((p) => {
      const pTitle = p.title || p.name || '';
      if (pTitle.toLowerCase().includes(qLower)) {
        // Lấy cụm từ ngắn gọn
        const words = pTitle.split(/\s+/).slice(0, 5).join(' ');
        keywordSet.add(words.toLowerCase());
      }
    });

    if (keywordSet.size < 4 && matchedCategories.length > 0) {
      matchedCategories.slice(0, 2).forEach((c) => {
        keywordSet.add(`${trimmed} ${c.name.toLowerCase()}`);
      });
    }

    const keywords = Array.from(keywordSet).slice(0, 5);

    // 4. Chuẩn hóa topProducts theo contract spec §1.1
    const topProducts = matchedProducts.slice(0, 4).map((p) => ({
      id: p.id,
      title: p.title || p.name,
      price: p.price || (p.price_summary && p.price_summary.min_price) || 0,
      thumbnail: (p.images && p.images[0]) || p.image || 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?w=200&auto=format&fit=crop&q=80',
      rating: p.rating || 5.0
    }));

    return createResponseEnvelope({
      keywords,
      categories: matchedCategories.slice(0, 3),
      topProducts
    });
  }
};

export default searchApi;
