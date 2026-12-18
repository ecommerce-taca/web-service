import apiClient, { isMockMode } from '../../../../shared/utils/api-client';

import { MOCK_ADMIN_CATEGORIES, MOCK_ADMIN_PRODUCTS } from './admin-catalog.mock';

let localProducts = [...MOCK_ADMIN_PRODUCTS];
let localCategories = [...MOCK_ADMIN_CATEGORIES];

export const adminCatalogApi = {
  // ==========================================
  // NHÓM 1: ADMIN PRODUCT MODERATION (STT 17 - 20)
  // ==========================================

  /**
   * STT 17: GET /admin/catalog/products
   * Quản trị & kiểm duyệt danh sách sản phẩm toàn sàn
   * @param {Object} params - { page, size, status, shop_id, category_id, q, updated_from, updated_to }
   */
  getAdminProducts: async (params = {}) => {
    const {
      page = 1,
      size = 20,
      status,
      shop_id,
      category_id,
      q,
      updated_from,
      updated_to,
    } = params;

    if (!isMockMode()) {
      try {
        const query = { page, size };
        if (status && status !== 'ALL') query.status = status;
        if (shop_id) query.shop_id = shop_id;
        if (category_id) query.category_id = category_id;
        if (q && q.trim()) query.q = q.trim();
        if (updated_from) query.updated_from = updated_from;
        if (updated_to) query.updated_to = updated_to;
        return await apiClient.get('/admin/catalog/products', { params: query });
      } catch (err) {
        console.error('API Gateway GET /admin/catalog/products failed:', err);
        throw err;
      }
    }

    await new Promise((res) => setTimeout(res, 120));

    let filtered = [...localProducts];

    if (status && status !== 'ALL') {
      filtered = filtered.filter((p) => p.status === status);
    }
    if (shop_id) {
      filtered = filtered.filter((p) => p.shop_id === shop_id);
    }
    if (category_id) {
      filtered = filtered.filter((p) => p.category_id === category_id);
    }
    if (q) {
      const qLower = q.toLowerCase();
      filtered = filtered.filter(
        (p) =>
          p.title?.toLowerCase().includes(qLower) ||
          p.spu_code?.toLowerCase().includes(qLower) ||
          p.shop_name?.toLowerCase().includes(qLower)
      );
    }

    const total = filtered.length;
    const startIndex = (page - 1) * size;
    const paginated = filtered.slice(startIndex, startIndex + size);

    return {
      data: paginated,
      meta: {
        page: Number(page),
        size: Number(size),
        total,
        total_pages: Math.ceil(total / size) || 1,
        request_id: `req-${Date.now()}`,
      },
    };
  },

  /**
   * STT 18: GET /admin/catalog/products/{productId}
   * Xem chi tiết sản phẩm bất kể public visibility
   * @param {string} productId
   */
  getAdminProductById: async (productId) => {
    if (!isMockMode()) {
      try {
        return await apiClient.get(`/admin/catalog/products/${productId}`);
      } catch (err) {
        console.error(`API Gateway GET /admin/catalog/products/${productId} failed:`, err);
        throw err;
      }
    }

    await new Promise((res) => setTimeout(res, 80));
    const found = localProducts.find((p) => p.product_id === productId);
    if (!found) {
      const error = new Error('PRODUCT_NOT_FOUND');
      error.response = { status: 404, data: { error: { code: 'PRODUCT_NOT_FOUND', message: 'Sản phẩm không tồn tại.' } } };
      throw error;
    }

    return {
      data: found,
      meta: { request_id: `req-${Date.now()}` },
    };
  },

  /**
   * STT 19: POST /admin/catalog/products/{productId}/block
   * Khóa sản phẩm vi phạm chính sách sau xuất bản (Post-publication block)
   * @param {string} productId
   * @param {Object} payload - { version: number, reason: string }
   */
  blockProduct: async (productId, { version = 1, reason = '' } = {}) => {
    if (!reason?.trim()) {
      throw new Error('Lý do khóa sản phẩm (reason) là bắt buộc theo quy định kiểm duyệt.');
    }

    if (!isMockMode()) {
      try {
        return await apiClient.post(`/admin/catalog/products/${productId}/block`, {
          version: Number(version),
          reason: reason.trim(),
        });
      } catch (err) {
        console.error(`API Gateway POST /admin/catalog/products/${productId}/block failed:`, err);
        throw err;
      }
    }

    await new Promise((res) => setTimeout(res, 150));
    const target = localProducts.find((p) => p.product_id === productId);
    if (target) {
      target.status = 'BLOCKED';
      target.version = (target.version || Number(version)) + 1;
      target.block_reason = reason.trim();
      target.updated_at = new Date().toISOString();
      target.audit_summary = target.audit_summary || [];
      target.audit_summary.push({
        action: 'BLOCK',
        actor: 'admin-usr-current',
        occurred_at: new Date().toISOString(),
        reason: reason.trim(),
      });
      return {
        data: {
          product_id: target.product_id,
          status: 'BLOCKED',
          blocked_at: new Date().toISOString(),
          version: target.version,
        },
        meta: { request_id: `req-${Date.now()}` },
      };
    }

    return {
      data: { product_id: productId, status: 'BLOCKED', version: Number(version) + 1 },
      meta: { request_id: `req-${Date.now()}` },
    };
  },

  /**
   * STT 20: POST /admin/catalog/products/{productId}/unblock
   * Mở khóa an toàn sản phẩm về trạng thái INACTIVE để seller kiểm tra & publish lại
   * @param {string} productId
   * @param {Object} payload - { version: number, reason: string }
   */
  unblockProduct: async (productId, { version = 1, reason = '' } = {}) => {
    if (!isMockMode()) {
      try {
        return await apiClient.post(`/admin/catalog/products/${productId}/unblock`, {
          version: Number(version),
          reason: reason ? reason.trim() : 'Đã xác minh khắc phục vi phạm',
        });
      } catch (err) {
        console.error(`API Gateway POST /admin/catalog/products/${productId}/unblock failed:`, err);
        throw err;
      }
    }

    await new Promise((res) => setTimeout(res, 150));
    const target = localProducts.find((p) => p.product_id === productId);
    if (target) {
      target.status = 'INACTIVE';
      target.version = (target.version || Number(version)) + 1;
      target.block_reason = null;
      target.updated_at = new Date().toISOString();
      target.audit_summary = target.audit_summary || [];
      target.audit_summary.push({
        action: 'UNBLOCK',
        actor: 'admin-usr-current',
        occurred_at: new Date().toISOString(),
        reason: reason || 'Mở khóa an toàn về INACTIVE',
      });
      return {
        data: {
          product_id: target.product_id,
          status: 'INACTIVE',
          next_status: 'INACTIVE',
          version: target.version,
        },
        meta: { request_id: `req-${Date.now()}` },
      };
    }

    return {
      data: { product_id: productId, status: 'INACTIVE', next_status: 'INACTIVE', version: Number(version) + 1 },
      meta: { request_id: `req-${Date.now()}` },
    };
  },

  // ==========================================
  // NHÓM 2: ADMIN CATEGORY TAXONOMY (STT 21 - 24)
  // ==========================================

  /**
   * STT 21: GET /admin/catalog/categories
   * Quản trị taxonomy, hiển thị toàn bộ cây danh mục active/inactive/archived
   * @param {Object} params - { status, parent_id, page, size }
   */
  getAdminCategories: async (params = {}) => {
    const { status, parent_id, page = 1, size = 50 } = params;

    if (!isMockMode()) {
      try {
        const query = { page, size };
        if (status && status !== 'ALL') query.status = status;
        if (parent_id) query.parent_id = parent_id;
        return await apiClient.get('/admin/catalog/categories', { params: query });
      } catch (err) {
        console.error('API Gateway GET /admin/catalog/categories failed:', err);
        throw err;
      }
    }

    await new Promise((res) => setTimeout(res, 100));

    let list = [...localCategories];
    if (status && status !== 'ALL') {
      list = list.filter((c) => c.status === status);
    }
    if (parent_id !== undefined && parent_id !== null && parent_id !== '') {
      list = list.filter((c) => c.parent_id === parent_id);
    }

    return {
      data: list,
      meta: {
        page: Number(page),
        size: Number(size),
        total: list.length,
        total_pages: Math.ceil(list.length / size) || 1,
        request_id: `req-${Date.now()}`,
      },
    };
  },

  /**
   * STT 22: POST /admin/catalog/categories
   * Tạo danh mục mới trong hệ thống
   * Ràng buộc: Root category (parent_id: null) bắt buộc có tax_rate_bps (0..10000)
   * @param {Object} payload - { parent_id, name, slug, sort_order, tax_rate_bps }
   */
  createCategory: async (payload) => {
    if (!payload.name?.trim()) {
      throw new Error('Tên danh mục là bắt buộc.');
    }
    const isRoot = !payload.parent_id;
    if (isRoot && (payload.tax_rate_bps === null || payload.tax_rate_bps === undefined)) {
      throw new Error('Danh mục gốc bắt buộc phải có thuế suất VAT (tax_rate_bps).');
    }

    if (!isMockMode()) {
      try {
        return await apiClient.post('/admin/catalog/categories', {
          parent_id: payload.parent_id || null,
          name: payload.name.trim(),
          slug: payload.slug?.trim() || payload.name.trim().toLowerCase().replace(/\s+/g, '-'),
          sort_order: Number(payload.sort_order) || 1,
          tax_rate_bps: payload.tax_rate_bps !== undefined && payload.tax_rate_bps !== null
            ? Number(payload.tax_rate_bps)
            : null,
        });
      } catch (err) {
        console.error('API Gateway POST /admin/catalog/categories failed:', err);
        throw err;
      }
    }

    await new Promise((res) => setTimeout(res, 150));

    // Tìm parent để tính path & depth
    let parentCategory = null;
    if (payload.parent_id) {
      parentCategory = localCategories.find((c) => c.category_id === payload.parent_id);
    }

    const newId = `cat-${Date.now()}`;
    const depth = parentCategory ? parentCategory.depth + 1 : 1;
    const path = parentCategory ? `${parentCategory.path}/${newId}` : `/${newId}`;

    const newCat = {
      category_id: newId,
      name: payload.name.trim(),
      slug: payload.slug?.trim() || payload.name.trim().toLowerCase().replace(/\s+/g, '-'),
      parent_id: payload.parent_id || null,
      path,
      depth,
      status: 'ACTIVE',
      tax_rate_bps: payload.tax_rate_bps !== undefined && payload.tax_rate_bps !== null
        ? Number(payload.tax_rate_bps)
        : null,
      sort_order: Number(payload.sort_order) || 1,
      version: 1,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    localCategories.push(newCat);

    return {
      data: newCat,
      meta: { request_id: `req-${Date.now()}` },
    };
  },

  /**
   * STT 23: PATCH /admin/catalog/categories/{categoryId}
   * Cập nhật thông tin danh mục, di chuyển subtree hoặc cập nhật thuế VAT
   * @param {string} categoryId
   * @param {Object} payload - { version, parent_id, name, slug, status, tax_rate_bps }
   */
  updateCategory: async (categoryId, payload) => {
    if (!isMockMode()) {
      try {
        return await apiClient.patch(`/admin/catalog/categories/${categoryId}`, payload);
      } catch (err) {
        console.error(`API Gateway PATCH /admin/catalog/categories/${categoryId} failed:`, err);
        throw err;
      }
    }

    await new Promise((res) => setTimeout(res, 120));
    const target = localCategories.find((c) => c.category_id === categoryId);
    if (!target) {
      throw new Error('CATEGORY_NOT_FOUND');
    }

    if (payload.name) target.name = payload.name.trim();
    if (payload.slug) target.slug = payload.slug.trim();
    if (payload.status) target.status = payload.status;
    if (payload.tax_rate_bps !== undefined) {
      target.tax_rate_bps = payload.tax_rate_bps === null ? null : Number(payload.tax_rate_bps);
    }
    if (payload.parent_id !== undefined && payload.parent_id !== target.parent_id) {
      target.parent_id = payload.parent_id || null;
      const parent = localCategories.find((c) => c.category_id === target.parent_id);
      target.depth = parent ? parent.depth + 1 : 1;
      target.path = parent ? `${parent.path}/${target.category_id}` : `/${target.category_id}`;
    }
    target.version = (target.version || 1) + 1;
    target.updated_at = new Date().toISOString();

    return {
      data: target,
      meta: { request_id: `req-${Date.now()}` },
    };
  },

  /**
   * STT 24: POST /admin/catalog/categories/{categoryId}/archive
   * Lưu trữ mềm danh mục (Soft archive category)
   * @param {string} categoryId
   * @param {Object} payload - { version: number, reason: string }
   */
  archiveCategory: async (categoryId, { version = 1, reason = '' } = {}) => {
    if (!isMockMode()) {
      try {
        return await apiClient.post(`/admin/catalog/categories/${categoryId}/archive`, {
          version: Number(version),
          reason: reason ? reason.trim() : 'Taxonomy mới',
        });
      } catch (err) {
        console.error(`API Gateway POST /admin/catalog/categories/${categoryId}/archive failed:`, err);
        throw err;
      }
    }

    await new Promise((res) => setTimeout(res, 120));
    const target = localCategories.find((c) => c.category_id === categoryId);
    if (target) {
      target.status = 'ARCHIVED';
      target.version = (target.version || Number(version)) + 1;
      target.updated_at = new Date().toISOString();
      return {
        data: {
          category_id: target.category_id,
          status: 'ARCHIVED',
          version: target.version,
        },
        meta: { request_id: `req-${Date.now()}` },
      };
    }

    return {
      data: { category_id: categoryId, status: 'ARCHIVED', version: Number(version) + 1 },
      meta: { request_id: `req-${Date.now()}` },
    };
  },
  /**
   * Xem lịch sử kiểm toán danh mục (Catalog Audit Logs)
   * GET /admin/catalog/audits
   */
  getCatalogAudits: async (params = {}) => {
    const query = {};
    if (params.target_id) query.target_id = String(params.target_id);
    if (params.target_type) query.target_type = String(params.target_type);
    if (params.actor_user_id) query.actor_user_id = String(params.actor_user_id);
    if (params.action) query.action = String(params.action);
    if (params.page !== undefined) query.page = Number(params.page) || 1;
    if (params.size !== undefined) query.size = Number(params.size) || 20;

    if (!isMockMode()) {
      try {
        return await apiClient.get('/admin/catalog/audits', { params: query });
      } catch (err) {
        console.error('API Gateway GET /admin/catalog/audits failed:', err);
        throw err;
      }
    }
    await new Promise((res) => setTimeout(res, 100));
    return {
      data: [
        {
          _id: 'aud-001',
          actor_user_id: 'admin-001',
          action: 'PUBLISH',
          target_type: 'PRODUCT',
          target_id: 'prod-01912f31',
          changes: { status: { from: 'DRAFT', to: 'ACTIVE' } },
          reason: null,
          occurred_at: new Date().toISOString()
        }
      ],
      meta: { page: 1, size: 20, total: 1, total_pages: 1 }
    };
  },
};

export default adminCatalogApi;
