/**
 * Mock Data danh sách sản phẩm của Seller khớp Penpot "Taca Seller / Products"
 */
export const MOCK_SELLER_PRODUCTS = [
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
