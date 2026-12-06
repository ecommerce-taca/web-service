import apiClient, { isMockMode } from '../../../../../../shared/utils/api-client';
import { sanitizeObjectForExport } from '../../../../../../shared/utils/security';

/**
 * Tính toán mã băm SHA-256 (64 hex characters) thực tế từ File
 */
export const calculateFileSha256 = async (file) => {
  if (!file) return 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
  try {
    if (typeof window !== 'undefined' && window.crypto && window.crypto.subtle) {
      const buffer = await file.arrayBuffer();
      const hashBuffer = await window.crypto.subtle.digest('SHA-256', buffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch (err) {
    console.warn('Lỗi khi tính SHA-256 bằng Web Crypto API:', err);
  }
  return Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
};

/**
 * Mock Data danh sách sản phẩm của Seller khớp Penpot "Taca Seller / Products"
 */
let MOCK_SELLER_PRODUCTS = [
  {
    id: 'spu-1',
    productId: 'spu-1',
    title: 'iPhone 16 Pro Max',
    spu_code: 'SPU-IP16PM',
    slug: 'iphone-16-pro-max',
    brand: 'Apple',
    primary_category_id: 'dien-thoai',
    category_name: 'Điện thoại › Apple › iPhone',
    status: 'ACTIVE', // 'ACTIVE' | 'INACTIVE' | 'DRAFT' | 'ARCHIVED'
    version: 1,
    sku_count: 6,
    sku_summary: '6 SKU · 3 dung lượng × 2 màu',
    price_range: '29.490.000 – 43.990.000',
    price_summary: {
      min_price: 29490000,
      max_price: 43990000,
      currency: 'VND'
    },
    stock_display: 218,
    total_stock: 218,
    sold_count: 5200,
    attribute_definitions: [
      {
        name: 'Dung lượng',
        display_as: 'PLAIN',
        values: ['256GB', '512GB', '1TB']
      },
      {
        name: 'Màu sắc',
        display_as: 'COLOR_SWATCH',
        values: ['Titan tự nhiên', 'Titan đen'],
        value_meta: {
          'Titan tự nhiên': { swatch_hex: '#9A948C' },
          'Titan đen': { swatch_hex: '#2B2B2B' }
        }
      },
      {
        name: 'Kết nối',
        display_as: 'PLAIN',
        values: ['Wi-Fi', '5G']
      }
    ],
    skus: [
      {
        id: 'sku-1',
        sku_code: 'IP16-256-NAT-WF',
        name: '256GB / Titan tự nhiên / Wi-Fi',
        attributes: { 'Dung lượng': '256GB', 'Màu sắc': 'Titan tự nhiên', 'Kết nối': 'Wi-Fi' },
        price: { base_price: 34990000, sale_price: 29490000, currency: 'VND' },
        stock_display: 38,
        tax_rate_bps: 1000,
        status: 'ACTIVE'
      },
      {
        id: 'sku-2',
        sku_code: 'IP16-256-NAT-5G',
        name: '256GB / Titan tự nhiên / 5G',
        attributes: { 'Dung lượng': '256GB', 'Màu sắc': 'Titan tự nhiên', 'Kết nối': '5G' },
        price: { base_price: 36990000, sale_price: 31490000, currency: 'VND' },
        stock_display: 24,
        tax_rate_bps: 1000,
        status: 'ACTIVE'
      },
      {
        id: 'sku-3',
        sku_code: 'IP16-512-BLK-WF',
        name: '512GB / Titan đen / Wi-Fi',
        attributes: { 'Dung lượng': '512GB', 'Màu sắc': 'Titan đen', 'Kết nối': 'Wi-Fi' },
        price: { base_price: 39990000, sale_price: 35990000, currency: 'VND' },
        stock_display: 18,
        tax_rate_bps: 1000,
        status: 'ACTIVE'
      },
      {
        id: 'sku-4',
        sku_code: 'IP16-512-BLK-5G',
        name: '512GB / Titan đen / 5G',
        attributes: { 'Dung lượng': '512GB', 'Màu sắc': 'Titan đen', 'Kết nối': '5G' },
        price: { base_price: 41990000, sale_price: 37990000, currency: 'VND' },
        stock_display: 12,
        tax_rate_bps: 1000,
        status: 'ACTIVE'
      }
    ],
    updated_at: '2026-10-08T10:30:00Z'
  },
  {
    id: 'spu-2',
    productId: 'spu-2',
    title: 'MacBook Air M3 2024',
    spu_code: 'SPU-MBA-M3',
    slug: 'macbook-air-m3-2024',
    brand: 'Apple',
    primary_category_id: 'laptop',
    category_name: 'Laptop › Apple › MacBook',
    status: 'ACTIVE',
    version: 1,
    sku_count: 4,
    sku_summary: '4 SKU · RAM / SSD',
    price_range: '27.990.000 – 39.490.000',
    price_summary: {
      min_price: 27990000,
      max_price: 39490000,
      currency: 'VND'
    },
    stock_display: 64,
    total_stock: 64,
    sold_count: 1800,
    attribute_definitions: [
      { name: 'RAM', display_as: 'PLAIN', values: ['16GB', '24GB'] },
      { name: 'SSD', display_as: 'PLAIN', values: ['256GB', '512GB'] }
    ],
    skus: [
      {
        id: 'sku-21',
        sku_code: 'MBA-M3-16-256',
        name: '16GB / 256GB',
        attributes: { 'RAM': '16GB', 'SSD': '256GB' },
        price: { base_price: 31990000, sale_price: 27990000, currency: 'VND' },
        stock_display: 32,
        tax_rate_bps: 1000,
        status: 'ACTIVE'
      }
    ],
    updated_at: '2026-10-07T14:15:00Z'
  },
  {
    id: 'spu-3',
    productId: 'spu-3',
    title: 'Sony WH-1000XM5',
    spu_code: 'SPU-SONY-XM5',
    slug: 'sony-wh-1000xm5',
    brand: 'Sony',
    primary_category_id: 'am-thanh',
    category_name: 'Âm thanh › Tai nghe',
    status: 'INACTIVE', // Hết hàng / Tạm ẩn
    version: 1,
    sku_count: 2,
    sku_summary: '2 SKU · Đen / Bạc',
    price_range: '7.490.000',
    price_summary: {
      min_price: 7490000,
      max_price: 7490000,
      currency: 'VND'
    },
    stock_display: 0,
    total_stock: 0,
    sold_count: 936,
    attribute_definitions: [
      { name: 'Màu sắc', display_as: 'COLOR_SWATCH', values: ['Đen', 'Bạc'] }
    ],
    skus: [
      {
        id: 'sku-31',
        sku_code: 'SONY-XM5-BLK',
        name: 'Đen',
        attributes: { 'Màu sắc': 'Đen' },
        price: { base_price: 8490000, sale_price: 7490000, currency: 'VND' },
        stock_display: 0,
        tax_rate_bps: 1000,
        status: 'INACTIVE'
      }
    ],
    updated_at: '2026-10-06T09:00:00Z'
  },
  {
    id: 'spu-4',
    productId: 'spu-4',
    title: 'iPad Air M2',
    spu_code: 'SPU-IPAD-AIR-M2',
    slug: 'ipad-air-m2',
    brand: 'Apple',
    primary_category_id: 'dien-thoai',
    category_name: 'Máy tính bảng › Apple iPad',
    status: 'ACTIVE',
    version: 1,
    sku_count: 8,
    sku_summary: '8 SKU · WiFi / Cellular',
    price_range: '15.290.000 – 28.990.000',
    price_summary: {
      min_price: 15290000,
      max_price: 28990000,
      currency: 'VND'
    },
    stock_display: 42,
    total_stock: 42,
    sold_count: 624,
    attribute_definitions: [
      { name: 'Dung lượng', display_as: 'PLAIN', values: ['128GB', '256GB'] },
      { name: 'Kết nối', display_as: 'PLAIN', values: ['Wi-Fi', '5G'] }
    ],
    skus: [
      {
        id: 'sku-41',
        sku_code: 'IPAD-M2-128-WF',
        name: '128GB / Wi-Fi',
        attributes: { 'Dung lượng': '128GB', 'Kết nối': 'Wi-Fi' },
        price: { base_price: 16990000, sale_price: 15290000, currency: 'VND' },
        stock_display: 20,
        tax_rate_bps: 1000,
        status: 'ACTIVE'
      }
    ],
    updated_at: '2026-10-05T16:20:00Z'
  },
  {
    id: 'spu-5',
    productId: 'spu-5',
    title: 'Bàn phím cơ Logitech MX Mechanical Mini',
    spu_code: 'SPU-LOGI-MX-MINI',
    slug: 'ban-phim-co-logitech-mx-mechanical-mini',
    brand: 'Logitech',
    primary_category_id: 'phu-kien',
    category_name: 'Phụ kiện máy tính › Bàn phím',
    status: 'DRAFT',
    version: 1,
    sku_count: 2,
    sku_summary: '2 SKU · Tactile / Linear',
    price_range: '3.290.000 ₫',
    price_summary: {
      min_price: 3290000,
      max_price: 3290000,
      currency: 'VND'
    },
    stock_display: 50,
    total_stock: 50,
    sold_count: 0,
    attribute_definitions: [
      { name: 'Switch', display_as: 'PLAIN', values: ['Tactile Quiet', 'Linear'] }
    ],
    skus: [
      {
        id: 'sku-51',
        sku_code: 'LOGI-MX-TAC',
        name: 'Tactile Quiet',
        attributes: { 'Switch': 'Tactile Quiet' },
        price: { base_price: 3490000, sale_price: 3290000, currency: 'VND' },
        stock_display: 25,
        tax_rate_bps: 1000,
        status: 'ACTIVE'
      }
    ],
    updated_at: '2026-10-09T08:15:00Z'
  },
  {
    id: 'spu-6',
    productId: 'spu-6',
    title: 'Tai nghe Bluetooth Air-Pro 3 Copy 1:1',
    spu_code: 'SPU-COPY-AIR3',
    slug: 'tai-nghe-bluetooth-air-pro-3-copy',
    brand: 'OEM',
    primary_category_id: 'am-thanh',
    category_name: 'Âm thanh › Tai nghe',
    status: 'BLOCKED',
    block_reason: 'Vi phạm chính sách hàng giả, hàng nhái và bản quyền thương hiệu Taca',
    version: 2,
    sku_count: 1,
    sku_summary: '1 SKU · Trắng',
    price_range: '350.000 ₫',
    price_summary: {
      min_price: 350000,
      max_price: 350000,
      currency: 'VND'
    },
    stock_display: 0,
    total_stock: 0,
    sold_count: 12,
    attribute_definitions: [],
    skus: [],
    updated_at: '2026-10-10T11:20:00Z'
  }
];

export const sellerProductApi = {
  /**
   * 1. Lấy danh sách sản phẩm của Seller
   * @param {Object} params - { status, q, sort, page, size }
   */
  getProducts: async ({ status, q, sort = 'updated_at:desc', page = 1, size = 20, signal } = {}) => {
    const allowedBeSorts = [
      'updated_at:asc',
      'created_at:asc',
      'created_at:desc',
      'title:asc',
      'title:desc',
    ];
    if (!isMockMode()) {
      const response = await apiClient.get('/seller/products', {
        params: {
          ...((status && status !== 'ALL' && status !== 'OUT_OF_STOCK') ? { status } : {}),
          ...(q && q.trim() ? { q: q.trim() } : {}),
          ...(allowedBeSorts.includes(sort) ? { sort } : {}),
          page: Number(page) || 1,
          size: Number(size) || 20
        },
        signal
      });

      if (Array.isArray(response?.data)) {
        response.data = response.data.map((item) => ({
          ...item,
          id: item.product_id || item.id || item.productId,
          productId: item.product_id || item.productId || item.id,
        }));
      } else if (response?.data?.items && Array.isArray(response.data.items)) {
        response.data.items = response.data.items.map((item) => ({
          ...item,
          id: item.product_id || item.id || item.productId,
          productId: item.product_id || item.productId || item.id,
        }));
      }

      return response;
    }

    await new Promise(res => setTimeout(res, 150));
    let items = [...MOCK_SELLER_PRODUCTS];

    if (status && status !== 'ALL') {
      if (status === 'OUT_OF_STOCK') {
        items = items.filter(p => p.stock_display === 0);
      } else {
        items = items.filter(p => p.status === status);
      }
    }

    if (q) {
      const qLower = q.toLowerCase();
      items = items.filter(p => 
        p.title.toLowerCase().includes(qLower) || 
        (p.spu_code && p.spu_code.toLowerCase().includes(qLower))
      );
    }

    if (sort === 'title:asc') {
      items.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'vi'));
    } else if (sort === 'title:desc') {
      items.sort((a, b) => (b.title || '').localeCompare(a.title || '', 'vi'));
    } else if (sort === 'updated_at:asc' || sort === 'created_at:asc') {
      items.sort((a, b) => new Date(a.updated_at || 0) - new Date(b.updated_at || 0));
    } else {
      items.sort((a, b) => new Date(b.updated_at || 0) - new Date(a.updated_at || 0));
    }

    const total = items.length;
    const startIndex = (page - 1) * size;
    const paginated = items.slice(startIndex, startIndex + size);

    return {
      data: {
        items: paginated,
        total,
        page,
        size,
        total_pages: Math.ceil(total / size) || 1
      },
      meta: {
        page,
        size,
        total,
        total_pages: Math.ceil(total / size) || 1
      }
    };
  },

  /**
   * 2. Lấy chi tiết SPU + SKUs cho màn hình Editor
   */
  getProductEditorDetail: async (productId) => {
    if (!isMockMode()) {
      return apiClient.get(`/seller/products/${productId}`);
    }

    await new Promise(res => setTimeout(res, 100));
    const found = MOCK_SELLER_PRODUCTS.find(p => p.id === productId || p.productId === productId);
    return { data: found || MOCK_SELLER_PRODUCTS[0] };
  },

  /**
   * 3. Tạo mới SPU nháp
   */
  createProductDraft: async (payload) => {
    if (!isMockMode()) {
      return apiClient.post('/seller/products', payload);
    }

    await new Promise(res => setTimeout(res, 200));
    const minP = Number(payload.price_summary?.min_price) || 0;
    const maxP = Number(payload.price_summary?.max_price) || minP;
    const calculatedRange = minP > 0
      ? (minP === maxP ? `${minP.toLocaleString('vi-VN')} ₫` : `${minP.toLocaleString('vi-VN')} – ${maxP.toLocaleString('vi-VN')} ₫`)
      : '0 ₫';

    const newSpu = {
      id: `spu-${Date.now()}`,
      productId: `spu-${Date.now()}`,
      title: payload.title,
      spu_code: payload.spu_code || (payload.slug ? payload.slug.toUpperCase() : `SPU-${Date.now()}`),
      slug: payload.slug,
      brand: payload.brand,
      status: 'DRAFT',
      version: 1,
      sku_count: payload.skus ? payload.skus.length : 0,
      price_range: calculatedRange,
      price_summary: { min_price: minP, max_price: maxP, currency: 'VND' },
      stock_display: payload.skus ? payload.skus.reduce((sum, s) => sum + (Number(s.stock_display) || 0), 0) : 0,
      sold_count: 0,
      attribute_definitions: payload.attribute_definitions || [],
      skus: payload.skus || [],
      updated_at: new Date().toISOString()
    };
    MOCK_SELLER_PRODUCTS.unshift(newSpu);
    return { data: newSpu };
  },

  /**
   * 4. Cập nhật thông tin cơ bản SPU (kèm optimistic version)
   */
  updateProduct: async (productId, payload) => {
    if (!isMockMode()) {
      return apiClient.patch(`/seller/products/${productId}`, payload);
    }

    await new Promise(res => setTimeout(res, 150));
    const item = MOCK_SELLER_PRODUCTS.find(p => p.id === productId);
    if (item) {
      Object.assign(item, payload, { version: (item.version || 1) + 1 });
      if (payload.price_summary) {
        const minP = Number(
          payload.price_summary.min_price ??
            payload.price_summary.sale_price ??
            payload.price_summary.base_price ??
            0
        );
        const maxP = Number(payload.price_summary.max_price) || minP;
        if (minP > 0) {
          item.price_range = minP === maxP
            ? `${minP.toLocaleString('vi-VN')} ₫`
            : `${minP.toLocaleString('vi-VN')} – ${maxP.toLocaleString('vi-VN')} ₫`;
        }
      }
      return { data: item };
    }
    return { data: payload };
  },

  /**
   * 4b. Lấy cây danh mục công khai từ Product Catalog Service (§3.1 GET /categories)
   */
  getCategories: async () => {
    if (!isMockMode()) {
      return apiClient.get('/categories');
    }
    return {
      data: [
        {
          category_id: '01912f20-7a1b-7c12-9c55-8b1c34a6d921',
          name: 'Điện thoại & Tablet',
          slug: 'dien-thoai',
          children: [
            { category_id: '01912f20-7a1b-7c12-9c55-8b1c34a6d922', name: 'iPhone', slug: 'iphone' }
          ]
        },
        {
          category_id: '01912f30-7a1b-7c12-9c55-8b1c34a6d101',
          name: 'Laptop & Máy tính',
          slug: 'laptop',
          children: []
        },
        {
          category_id: '01912f40-7a1b-7c12-9c55-8b1c34a6d201',
          name: 'Âm thanh',
          slug: 'am-thanh',
          children: []
        },
        {
          category_id: '01912f50-7a1b-7c12-9c55-8b1c34a6d301',
          name: 'Gia dụng',
          slug: 'gia-dung',
          children: []
        },
        {
          category_id: '01912f60-7a1b-7c12-9c55-8b1c34a6d401',
          name: 'Phụ kiện',
          slug: 'phu-kien',
          children: []
        }
      ]
    };
  },

  /**
   * 5. Gán danh mục chính và danh mục phụ (kèm concurrency version theo đặc tả §3.2)
   */
  assignCategories: async (productId, { primary_category_id, secondary_category_ids = [], version = 1 }) => {
    const ver = Math.max(1, Number(version) || 1);
    if (!isMockMode()) {
      return apiClient.put(`/seller/products/${productId}/categories`, {
        version: ver,
        primary_category_id,
        secondary_category_ids
      });
    }

    const item = MOCK_SELLER_PRODUCTS.find(p => p.id === productId);
    if (item) {
      item.primary_category_id = primary_category_id;
      item.version = (item.version || 1) + 1;
    }
    return { data: { success: true, version: (item?.version || ver + 1) } };
  },

  /**
   * 6. Thay thế toàn bộ thuộc tính và ma trận SKU
   */
  replaceSkus: async (productId, { attribute_definitions, skus, version }) => {
    const UUIDV7_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const cleanAttrDefs = (attribute_definitions || []).map((def, idx) => {
      const cleanDef = {
        key: String(def.key).trim(),
        label: String(def.label || def.name || `attr_${idx + 1}`).trim(),
        type: def.type || 'ENUM',
        is_variant_dimension: Boolean(def.is_variant_dimension),
      };
      if (cleanDef.type === 'ENUM' || def.allowed_values || def.values) {
        cleanDef.type = 'ENUM';
        const vals = Array.isArray(def.allowed_values)
          ? def.allowed_values
          : (Array.isArray(def.values) ? def.values : []);
        const uniqueVals = Array.from(new Set(vals.map(v => String(v).trim()).filter(Boolean)));
        cleanDef.allowed_values = uniqueVals.length > 0 ? uniqueVals : ['Default'];
      }
      if (def.unit) cleanDef.unit = String(def.unit).trim();
      if (def.display_as) {
        cleanDef.display_as = ['PLAIN', 'COLOR_SWATCH', 'IMAGE_THUMB'].includes(def.display_as)
          ? def.display_as
          : 'PLAIN';
      }
      if (def.value_meta && typeof def.value_meta === 'object') {
        cleanDef.value_meta = def.value_meta;
      }
      if (typeof def.sort_order === 'number') {
        cleanDef.sort_order = def.sort_order;
      }
      return cleanDef;
    });

    const cleanSkus = (skus || []).map((s, idx) => {
      const item = {
        seller_sku: String(s.seller_sku || s.sku_code || s.code || `SKU-${idx + 1}`).trim(),
        attributes: {},
      };
      if (s.sku_id && UUIDV7_REGEX.test(s.sku_id)) {
        item.sku_id = s.sku_id;
      }
      if (s.attributes && typeof s.attributes === 'object') {
        Object.entries(s.attributes).forEach(([k, v]) => {
          const matched = cleanAttrDefs.find(d => d.key === k || d.label === k);
          const finalKey = matched ? matched.key : k;
          if (cleanAttrDefs.some(d => d.key === finalKey)) {
            item.attributes[finalKey] = String(v).trim();
          }
        });
      }
      if (s.price_override !== undefined && s.price_override !== null) {
        const p = Math.round(Number(s.price_override));
        if (p > 0) item.price_override = p;
      } else if (s.price !== undefined && s.price !== null) {
        const rawP = typeof s.price === 'object'
          ? (s.price.sale_price || s.price.base_price)
          : Number(String(s.price).replace(/\D/g, ''));
        const p = Math.round(Number(rawP));
        if (p > 0) item.price_override = p;
      }
      if (s.status && ['ACTIVE', 'INACTIVE', 'ARCHIVED'].includes(s.status)) {
        item.status = s.status;
      } else {
        item.status = s.enabled === false ? 'INACTIVE' : 'ACTIVE';
      }
      if (Array.isArray(s.media_ids)) {
        item.media_ids = s.media_ids;
      }
      return item;
    });

    const body = {
      attribute_definitions: cleanAttrDefs,
      skus: cleanSkus,
    };
    if (version !== undefined && version !== null) {
      body.version = Number(version);
    }

    if (!isMockMode()) {
      return apiClient.put(`/seller/products/${productId}/skus`, body);
    }

    await new Promise(res => setTimeout(res, 200));
    const item = MOCK_SELLER_PRODUCTS.find(p => p.id === productId);
    if (item) {
      item.attribute_definitions = attribute_definitions;
      item.skus = skus;
      item.sku_count = skus.length;
      item.stock_display = skus.reduce((sum, s) => sum + (Number(s.stock_display) || 0), 0);
      item.version = (item.version || 1) + 1;

      // Tự động tính toán lại giá bán theo đặc tả API Product Catalog (§3.2)
      const validPrices = skus
        .map(s => Number(s.price?.sale_price || s.price?.base_price || String(s.price).replace(/\D/g, '') || 0))
        .filter(p => p > 0);

      if (validPrices.length > 0) {
        const minP = Math.min(...validPrices);
        const maxP = Math.max(...validPrices);
        item.price_summary = { min_price: minP, max_price: maxP, currency: 'VND' };
        item.price_range = minP === maxP
          ? `${minP.toLocaleString('vi-VN')} ₫`
          : `${minP.toLocaleString('vi-VN')} – ${maxP.toLocaleString('vi-VN')} ₫`;
      }
    }
    return { data: { success: true, count: skus.length } };
  },

  /**
   * 7. Xuất bản / Tạm dừng / Lưu trữ SPU
   */
  publishProduct: async (productId, version = 1) => {
    const ver = Math.max(1, Number(version) || 1);
    if (!isMockMode()) {
      return apiClient.post(`/seller/products/${productId}/publish`, { version: ver });
    }
    const item = MOCK_SELLER_PRODUCTS.find(p => p.id === productId);
    if (item) {
      item.status = 'ACTIVE';
      item.version = (item.version || 1) + 1;
    }
    return { data: { success: true, status: 'ACTIVE', version: (item?.version || 1) } };
  },

  unpublishProduct: async (productId, version = 1, reason = '') => {
    const ver = Math.max(1, Number(version) || 1);
    if (!isMockMode()) {
      const payload = { version: ver };
      if (reason) payload.reason = reason;
      return apiClient.post(`/seller/products/${productId}/unpublish`, payload);
    }
    const item = MOCK_SELLER_PRODUCTS.find(p => p.id === productId);
    if (item) {
      item.status = 'INACTIVE';
      item.version = (item.version || 1) + 1;
    }
    return { data: { success: true, status: 'INACTIVE', version: (item?.version || 1) } };
  },

  archiveProduct: async (productId, version = 1, reason = '') => {
    const ver = Math.max(1, Number(version) || 1);
    if (!isMockMode()) {
      const payload = { version: ver };
      if (reason) payload.reason = reason;
      return apiClient.post(`/seller/products/${productId}/archive`, payload);
    }
    const item = MOCK_SELLER_PRODUCTS.find(p => p.id === productId);
    if (item) {
      item.status = 'ARCHIVED';
      item.version = (item.version || 1) + 1;
    }
    return { data: { success: true, status: 'ARCHIVED', version: (item?.version || 1) } };
  },

  /**
   * 8. Luồng Upload Media qua S3 Presigned URL (Khớp đặc tả §3.2)
   */
  getMediaUploadUrl: async (productId, {
    scope = 'SPU',
    sku_id = null,
    content_type,
    size_bytes,
    file_size,
    sha256,
    is_cover = false,
    file_name
  }) => {
    const finalSizeBytes = Number(size_bytes ?? file_size) || 0;
    const finalSha256 = sha256 && /^[a-fA-F0-9]{64}$/.test(sha256)
      ? sha256
      : 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

    if (!isMockMode()) {
      return apiClient.post(`/seller/products/${productId}/media/upload-url`, {
        scope,
        sku_id,
        content_type: content_type || 'image/jpeg',
        size_bytes: finalSizeBytes,
        sha256: finalSha256,
        is_cover: Boolean(is_cover)
      });
    }
    return {
      data: {
        media_id: `med-${Date.now()}`,
        object_key: `products/${productId}/${file_name || 'media.webp'}`,
        file_key: `products/${productId}/${file_name || 'media.webp'}`,
        upload_url: 'https://mock-s3-upload.local/presigned-url',
        status: 'UPLOADING'
      }
    };
  },

  completeMediaUpload: async (productId, payload) => {
    const finalPayload = {
      media_id: payload.media_id,
      object_key: payload.object_key || payload.upload_key || payload.file_key,
      sha256: payload.sha256 && /^[a-fA-F0-9]{64}$/.test(payload.sha256)
        ? payload.sha256
        : 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    };
    if (!isMockMode()) {
      return apiClient.post(`/seller/products/${productId}/media/complete`, finalPayload);
    }
    return { data: { success: true, status: 'READY', ...finalPayload } };
  },

  /**
   * 8b. Upload trọn vẹn tệp media lên S3 và xác nhận hoàn tất với Backend
   */
  uploadProductMedia: async (productId, file, { is_cover = false, scope = 'SPU', sku_id = null } = {}) => {
    const fileHash = await calculateFileSha256(file);
    const contentType = file.type || 'image/jpeg';
    const sizeBytes = file.size;

    // 1. Lấy presigned S3 upload URL từ Catalog Backend (§3.2 #15)
    const presignPayload = {
      scope,
      content_type: contentType,
      size_bytes: sizeBytes,
      sha256: fileHash,
      is_cover
    };
    if (sku_id) {
      presignPayload.sku_id = sku_id;
    }
    const presignRes = await sellerProductApi.getMediaUploadUrl(productId, presignPayload);
    const mediaData = presignRes?.data || presignRes;
    const uploadUrl = mediaData?.upload_url;

    // 2. Tải binary thực tế lên S3/MinIO
    if (uploadUrl && !isMockMode()) {
      const s3Res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': contentType
        },
        body: file
      });
      if (!s3Res.ok) {
        throw new Error(`Tải tệp lên bộ lưu trữ S3 thất bại (HTTP ${s3Res.status})`);
      }
    }

    // 3. Xác nhận hoàn tất tải lên qua Backend (§3.2 #16)
    const completeRes = await sellerProductApi.completeMediaUpload(productId, {
      media_id: mediaData.media_id,
      object_key: mediaData.object_key || mediaData.file_key,
      sha256: fileHash
    });
    const completeData = completeRes?.data || completeRes;

    return {
      media_id: mediaData.media_id,
      public_url: completeData?.url || completeData?.public_url || mediaData.public_url || uploadUrl,
      object_key: mediaData.object_key,
      is_cover
    };
  },

  /**
   * 9. Excel Import / Export Async Job
   */
  exportProductsExcelUrl: async (params = {}) => {
    if (!isMockMode()) {
      return apiClient.get('/seller/products/export', { params });
    }
    // Mock export với dữ liệu đã được làm sạch chống Formula Injection (CWE-1236)
    const sanitizedItems = MOCK_SELLER_PRODUCTS.map(sanitizeObjectForExport);
    return {
      data: {
        download_url: '#mock-export-url',
        preview_data: sanitizedItems
      }
    };
  },

  downloadImportTemplate: async (typeOrOptions = 'MULTI_SHEET') => {
    const options = typeof typeOrOptions === 'object' && typeOrOptions !== null
      ? typeOrOptions
      : { layout_mode: typeOrOptions || 'MULTI_SHEET' };
    const payload = {
      layout_mode: options.layout_mode || options.type || 'MULTI_SHEET',
      ...(options.row_count ? { row_count: options.row_count } : {}),
      ...(options.category_ids ? { category_ids: options.category_ids } : {}),
      ...(options.product_ids ? { product_ids: options.product_ids } : {})
    };

    if (!isMockMode()) {
      return apiClient.post('/seller/products/import/template', payload, {
        responseType: 'blob',
        headers: { Accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
      });
    }
    return { data: new Blob(['mock-excel-content'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }) };
  },

  submitImportExcel: async (file) => {
    if (!isMockMode()) {
      const formData = new FormData();
      formData.append('file', file);
      return apiClient.post('/seller/products/import', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
    }
    return {
      data: {
        job_id: `job-${Date.now()}`,
        status: 'PENDING',
        message: 'Tệp Excel đã được tải lên và đang được xếp hàng xử lý.'
      }
    };
  },

  getImportJobStatus: async (jobId) => {
    if (!isMockMode()) {
      return apiClient.get(`/seller/products/import/jobs/${jobId}`);
    }
    return {
      data: {
        job_id: jobId,
        status: 'COMPLETED',
        total_rows: 24,
        processed_rows: 24,
        success_count: 24,
        error_count: 0,
        error_summary: []
      }
    };
  },

  getImportJobResultUrl: async (jobId) => {
    if (!isMockMode()) {
      return apiClient.get(`/seller/products/import/jobs/${jobId}/result`, {
        responseType: 'blob',
        headers: { Accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
      });
    }
    return { data: { result_file_url: '#mock-job-result' } };
  },

  deleteMedia: async (productId, mediaId) => {
    if (!isMockMode()) {
      return apiClient.delete(`/seller/products/${productId}/media/${mediaId}`);
    }
    return { data: { success: true, media_id: mediaId } };
  },
};

export default sellerProductApi;
