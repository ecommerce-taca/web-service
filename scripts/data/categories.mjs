/**
 * Danh mục đa ngành hàng dùng để seed & test Product Catalog Service.
 * Khớp contract POST /admin/catalog/categories:
 * - Root category bắt buộc có tax_rate_bps (0..10000).
 */
export const DIVERSE_CATEGORIES = [
  {
    key: 'electronics',
    name: 'Điện tử & Công nghệ',
    slug: 'dien-tu-cong-nghe',
    sort_order: 1,
    tax_rate_bps: 1000, // 10%
  },
  {
    key: 'fashion',
    name: 'Thời trang Nam & Nữ',
    slug: 'thoi-trang-nam-nu',
    sort_order: 2,
    tax_rate_bps: 800, // 8%
  },
  {
    key: 'beauty',
    name: 'Mỹ phẩm & Làm đẹp',
    slug: 'my-pham-lam-dep',
    sort_order: 3,
    tax_rate_bps: 1000,
  },
  {
    key: 'home',
    name: 'Nhà cửa & Đời sống',
    slug: 'nha-cua-doi-song',
    sort_order: 4,
    tax_rate_bps: 800,
  },
  {
    key: 'books',
    name: 'Sách & Văn phòng phẩm',
    slug: 'sach-van-phong-pham',
    sort_order: 5,
    tax_rate_bps: 500, // 5%
  },
  {
    key: 'sports',
    name: 'Thể thao & Dã ngoại',
    slug: 'the-thao-da-ngoai',
    sort_order: 6,
    tax_rate_bps: 800,
  },
  {
    key: 'food',
    name: 'Thực phẩm & Đồ uống',
    slug: 'thuc-pham-do-uong',
    sort_order: 7,
    tax_rate_bps: 800,
  },
];
