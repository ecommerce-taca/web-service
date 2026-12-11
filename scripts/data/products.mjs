/**
 * Tập dữ liệu sản phẩm tổng hợp đa ngành hàng (7 ngành hàng, 14 SPU, đa dạng SKU).
 * Mỗi phần tử tương thích với luồng tạo SPU + gán danh mục + tạo SKU matrix trên Seller Product API.
 */
export const DIVERSE_PRODUCTS = [
  // 1. Điện tử & Công nghệ
  {
    categoryKey: 'electronics',
    title: 'Tai nghe Bluetooth chống ồn Sony WH-1000XM5',
    slug: 'tai-nghe-sony-wh-1000xm5',
    brand: 'Sony',
    spu_code: 'SPU-ELEC-XM5',
    description:
      'Tai nghe chụp tai không dây chống ồn chủ động thế hệ mới với 8 micro, pin 30 giờ, hỗ trợ LDAC Hi-Res Audio.',
    base_price: 7490000,
    attribute_definitions: [
      { key: 'mau_sac', label: 'Màu sắc', values: ['Đen Carbon', 'Bạc Platinum'] },
    ],
    skus: [
      { sku_code: 'ELEC-XM5-BLK', attributes: { mau_sac: 'Đen Carbon' }, price_override: 7490000, stock: 25 },
      { sku_code: 'ELEC-XM5-SLV', attributes: { mau_sac: 'Bạc Platinum' }, price_override: 7690000, stock: 18 },
    ],
  },
  {
    categoryKey: 'electronics',
    title: 'Bàn phím cơ không dây Keychron K2 Pro QMK/VIA',
    slug: 'ban-phim-co-keychron-k2-pro',
    brand: 'Keychron',
    spu_code: 'SPU-ELEC-K2PRO',
    description:
      'Bàn phím cơ layout 75%, hỗ trợ QMK/VIA, kết nối Bluetooth 5.1 và Type-C, hotswap PCB.',
    base_price: 2190000,
    attribute_definitions: [
      { key: 'switch', label: 'Loại Switch', values: ['Red Switch', 'Brown Switch'] },
    ],
    skus: [
      { sku_code: 'ELEC-K2P-RED', attributes: { switch: 'Red Switch' }, price_override: 2190000, stock: 30 },
      { sku_code: 'ELEC-K2P-BRN', attributes: { switch: 'Brown Switch' }, price_override: 2250000, stock: 22 },
    ],
  },

  // 2. Thời trang Nam & Nữ
  {
    categoryKey: 'fashion',
    title: 'Áo sơ mi Linen nam dài tay form Regular thoáng mát',
    slug: 'ao-so-mi-linen-nam-dai-tay',
    brand: 'Taca Wear',
    spu_code: 'SPU-FASH-LINEN01',
    description:
      'Chất liệu vải Linen tự nhiên pha Cotton thấm hút mồ hôi tốt, ít nhăn, phù hợp đi làm và dạo phố.',
    base_price: 420000,
    attribute_definitions: [
      { key: 'mau_sac', label: 'Màu sắc', values: ['Trắng kem', 'Xanh navy'] },
      { key: 'kich_co', label: 'Kích cỡ', values: ['M', 'L', 'XL'] },
    ],
    skus: [
      { sku_code: 'FASH-LN-CRM-M', attributes: { mau_sac: 'Trắng kem', kich_co: 'M' }, price_override: 420000, stock: 40 },
      { sku_code: 'FASH-LN-CRM-L', attributes: { mau_sac: 'Trắng kem', kich_co: 'L' }, price_override: 420000, stock: 35 },
      { sku_code: 'FASH-LN-NVY-L', attributes: { mau_sac: 'Xanh navy', kich_co: 'L' }, price_override: 435000, stock: 28 },
      { sku_code: 'FASH-LN-NVY-XL', attributes: { mau_sac: 'Xanh navy', kich_co: 'XL' }, price_override: 435000, stock: 20 },
    ],
  },
  {
    categoryKey: 'fashion',
    title: 'Váy Midi hoa nhí cổ vuông dáng xòe thanh lịch',
    slug: 'vay-midi-hoa-nhi-co-vuong',
    brand: 'Lumina Studio',
    spu_code: 'SPU-FASH-MIDI02',
    description:
      'Váy thiết kế dáng chữ A tôn dáng, chất liệu voan tơ mềm mại có lớp lót lụa bên trong.',
    base_price: 580000,
    attribute_definitions: [
      { key: 'mau_sac', label: 'Màu sắc', values: ['Vàng bơ', 'Xanh pastel'] },
      { key: 'kich_co', label: 'Kích cỡ', values: ['S', 'M'] },
    ],
    skus: [
      { sku_code: 'FASH-MD-YLW-S', attributes: { mau_sac: 'Vàng bơ', kich_co: 'S' }, price_override: 580000, stock: 24 },
      { sku_code: 'FASH-MD-PST-M', attributes: { mau_sac: 'Xanh pastel', kich_co: 'M' }, price_override: 580000, stock: 30 },
    ],
  },
  {
    categoryKey: 'fashion',
    title: 'Giày Sneaker Unisex Classic Canvas đế cao su lưu hóa',
    slug: 'giay-sneaker-unisex-classic-canvas',
    brand: 'MoveFree',
    spu_code: 'SPU-FASH-SNK03',
    description:
      'Giày vải Canvas 12oz bền chắc, lót đệm EVA êm ái, dễ phối đồ hằng ngày.',
    base_price: 650000,
    attribute_definitions: [
      { key: 'size', label: 'Size giày', values: ['39', '41', '42'] },
    ],
    skus: [
      { sku_code: 'FASH-SNK-39', attributes: { size: '39' }, price_override: 650000, stock: 25 },
      { sku_code: 'FASH-SNK-41', attributes: { size: '41' }, price_override: 650000, stock: 30 },
      { sku_code: 'FASH-SNK-42', attributes: { size: '42' }, price_override: 650000, stock: 18 },
    ],
  },

  // 3. Mỹ phẩm & Làm đẹp
  {
    categoryKey: 'beauty',
    title: 'Serum Vitamin C 15% sáng da mờ thâm Ferulic Acid',
    slug: 'serum-vitamin-c-15-sang-da',
    brand: 'DermaPure',
    spu_code: 'SPU-BTTY-VITC',
    description:
      'Tinh chất dưỡng sáng da chứa 15% L-Ascorbic Acid kết hợp Vitamin E và Ferulic Acid chống oxy hóa.',
    base_price: 490000,
    attribute_definitions: [
      { key: 'dung_tich', label: 'Dung tích', values: ['30ml', '50ml'] },
    ],
    skus: [
      { sku_code: 'BTTY-VC-30', attributes: { dung_tich: '30ml' }, price_override: 490000, stock: 60 },
      { sku_code: 'BTTY-VC-50', attributes: { dung_tich: '50ml' }, price_override: 720000, stock: 40 },
    ],
  },
  {
    categoryKey: 'beauty',
    title: 'Kem chống nắng kiềm dầu phổ rộng SPF50+ PA++++',
    slug: 'kem-chong-nang-kiem-dau-spf50',
    brand: 'SunShield Lab',
    spu_code: 'SPU-BTTY-SUN50',
    description:
      'Kết cấu sữa mỏng nhẹ, không nâng tông lố, kiềm dầu đến 8 giờ, phù hợp da dầu mụn.',
    base_price: 345000,
    attribute_definitions: [
      { key: 'dung_tich', label: 'Dung tích', values: ['50ml'] },
    ],
    skus: [
      { sku_code: 'BTTY-SUN-50', attributes: { dung_tich: '50ml' }, price_override: 345000, stock: 80 },
    ],
  },

  // 4. Nhà cửa & Đời sống
  {
    categoryKey: 'home',
    title: 'Nồi chiên không dầu 6.5L điều khiển cảm ứng LED',
    slug: 'noi-chien-khong-dau-6-5l',
    brand: 'KitchPro',
    spu_code: 'SPU-HOME-AF65',
    description:
      'Công suất 1700W làm nóng đối lưu 360 độ, lòng nồi phủ chống dính Ceramic an toàn sức khỏe.',
    base_price: 1890000,
    attribute_definitions: [
      { key: 'mau_sac', label: 'Màu sắc', values: ['Đen nhám', 'Kem sữa'] },
    ],
    skus: [
      { sku_code: 'HOME-AF65-BLK', attributes: { mau_sac: 'Đen nhám' }, price_override: 1890000, stock: 22 },
      { sku_code: 'HOME-AF65-CRM', attributes: { mau_sac: 'Kem sữa' }, price_override: 1950000, stock: 16 },
    ],
  },
  {
    categoryKey: 'home',
    title: 'Bộ chăn ga gối Cotton Tencel 4 món cao cấp',
    slug: 'bo-chan-ga-goi-cotton-tencel-4-mon',
    brand: 'SleepWell',
    spu_code: 'SPU-HOME-BED4',
    description:
      'Sợi Tencel 60s mát mịn, kháng khuẩn tự nhiên, gồm 1 vỏ chăn, 1 ga chun và 2 vỏ gối nằm.',
    base_price: 1250000,
    attribute_definitions: [
      { key: 'kich_thuoc', label: 'Kích thước', values: ['1m6 x 2m', '1m8 x 2m'] },
    ],
    skus: [
      { sku_code: 'HOME-BED-160', attributes: { kich_thuoc: '1m6 x 2m' }, price_override: 1250000, stock: 20 },
      { sku_code: 'HOME-BED-180', attributes: { kich_thuoc: '1m8 x 2m' }, price_override: 1350000, stock: 18 },
    ],
  },

  // 5. Sách & Văn phòng phẩm
  {
    categoryKey: 'books',
    title: 'Combo Sách Tư Duy Phản Biện & Tâm Lý Học Hành Vi',
    slug: 'combo-sach-tu-duy-phan-bien',
    brand: 'NXB Tri Thức',
    spu_code: 'SPU-BOOK-TDPB',
    description:
      'Bộ đôi sách bán chạy giúp rèn luyện tư duy logic, nhận diện thiên kiến nhận thức và ra quyết định hiệu quả.',
    base_price: 268000,
    attribute_definitions: [
      { key: 'phien_ban', label: 'Phiên bản', values: ['Bìa mềm', 'Bìa cứng Boxset'] },
    ],
    skus: [
      { sku_code: 'BOOK-TDPB-SOFT', attributes: { phien_ban: 'Bìa mềm' }, price_override: 268000, stock: 95 },
      { sku_code: 'BOOK-TDPB-HARD', attributes: { phien_ban: 'Bìa cứng Boxset' }, price_override: 389000, stock: 45 },
    ],
  },
  {
    categoryKey: 'books',
    title: 'Sổ tay bìa da A5 giấy Cream 100gsm kèm bút ký kim loại',
    slug: 'so-tay-bia-da-a5-kem-but-ky',
    brand: 'PaperCraft',
    spu_code: 'SPU-BOOK-NOTE',
    description:
      '200 trang giấy chống thấm mực, phù hợp ghi chép công việc, học tập hoặc làm quà tặng doanh nghiệp.',
    base_price: 185000,
    attribute_definitions: [
      { key: 'mau_bia', label: 'Màu bìa', values: ['Nâu Vintage', 'Xanh Rêu'] },
    ],
    skus: [
      { sku_code: 'BOOK-NT-BRN', attributes: { mau_bia: 'Nâu Vintage' }, price_override: 185000, stock: 70 },
      { sku_code: 'BOOK-NT-GRN', attributes: { mau_bia: 'Xanh Rêu' }, price_override: 185000, stock: 55 },
    ],
  },

  // 6. Thể thao & Dã ngoại
  {
    categoryKey: 'sports',
    title: 'Thảm tập Yoga TPE 2 lớp chống trượt định tuyến 8mm',
    slug: 'tham-tap-yoga-tpe-8mm',
    brand: 'ZenFit',
    spu_code: 'SPU-SPRT-YOGA',
    description:
      'Chất liệu TPE nguyên sinh thân thiện môi trường, có vạch định tuyến chuẩn tư thế, tặng kèm túi đựng.',
    base_price: 390000,
    attribute_definitions: [
      { key: 'mau_sac', label: 'Màu sắc', values: ['Xanh Cổ Vịt', 'Tím Than'] },
    ],
    skus: [
      { sku_code: 'SPRT-YG-TEAL', attributes: { mau_sac: 'Xanh Cổ Vịt' }, price_override: 390000, stock: 50 },
      { sku_code: 'SPRT-YG-PLUM', attributes: { mau_sac: 'Tím Than' }, price_override: 390000, stock: 42 },
    ],
  },
  {
    categoryKey: 'sports',
    title: 'Bình giữ nhiệt thể thao Inox 304 dung tích 750ml',
    slug: 'binh-giu-nhiet-inox-304-750ml',
    brand: 'HydroPeak',
    spu_code: 'SPU-SPRT-BTL750',
    description:
      'Giữ lạnh 24 giờ, giữ nóng 12 giờ, lớp sơn tĩnh điện chống trầy xước khi mang đi leo núi, gym.',
    base_price: 295000,
    attribute_definitions: [
      { key: 'mau_sac', label: 'Màu sắc', values: ['Đen Matte', 'Cam Đất'] },
    ],
    skus: [
      { sku_code: 'SPRT-BTL-BLK', attributes: { mau_sac: 'Đen Matte' }, price_override: 295000, stock: 65 },
      { sku_code: 'SPRT-BTL-ORG', attributes: { mau_sac: 'Cam Đất' }, price_override: 295000, stock: 48 },
    ],
  },

  // 7. Thực phẩm & Đồ uống
  {
    categoryKey: 'food',
    title: 'Cà phê Arabica Cầu Đất rang mộc nguyên hạt 500g',
    slug: 'ca-phe-arabica-cau-dat-500g',
    brand: 'Highland Roast',
    spu_code: 'SPU-FOOD-ARABICA',
    description:
      'Hạt Arabica tuyển chọn từ độ cao 1.500m Cầu Đất Đà Lạt, hương hoa quả chín và hậu vị ngọt thanh.',
    base_price: 245000,
    attribute_definitions: [
      { key: 'quy_cach', label: 'Quy cách xay', values: ['Nguyên hạt', 'Xay pha máy', 'Xay pha phin'] },
    ],
    skus: [
      { sku_code: 'FOOD-CF-BEAN', attributes: { quy_cach: 'Nguyên hạt' }, price_override: 245000, stock: 90 },
      { sku_code: 'FOOD-CF-ESP', attributes: { quy_cach: 'Xay pha máy' }, price_override: 245000, stock: 75 },
      { sku_code: 'FOOD-CF-PHIN', attributes: { quy_cach: 'Xay pha phin' }, price_override: 245000, stock: 80 },
    ],
  },
  {
    categoryKey: 'food',
    title: 'Bột trà xanh Matcha Uji Nhật Bản nguyên chất 100g',
    slug: 'bot-tra-xanh-matcha-uji-100g',
    brand: 'Kyoto Leaf',
    spu_code: 'SPU-FOOD-MATCHA',
    description:
      'Matcha thu hoạch vụ xuân tại vùng Uji Kyoto, màu xanh ngọc bích, dùng pha Latte hoặc làm bánh.',
    base_price: 320000,
    attribute_definitions: [
      { key: 'trong_luong', label: 'Trọng lượng', values: ['100g', '200g'] },
    ],
    skus: [
      { sku_code: 'FOOD-MT-100', attributes: { trong_luong: '100g' }, price_override: 320000, stock: 60 },
      { sku_code: 'FOOD-MT-200', attributes: { trong_luong: '200g' }, price_override: 590000, stock: 35 },
    ],
  },
];
