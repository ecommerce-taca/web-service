import { useState, useMemo } from 'react';
import PropTypes from 'prop-types';
import {
  X,
  Camera,
  Sparkles,
  Search,
  Tag,
  CheckCircle2,
  Package,
  Layers,
} from 'lucide-react';

import { sanitizeMediaUrl } from '../../../../../../../../shared/utils/adapters/product.adapter';

const BRAND_PRESETS_BY_CATEGORY = {
  fashion: ['Taca Wear', 'Lumina Studio', 'Uniqlo', 'Coolmate', 'No Brand / OEM'],
  beauty: ['DermaPure', 'La Roche-Posay', 'L’Oréal', 'Cocoon', 'No Brand / OEM'],
  home: ['KitchPro', 'Lock&Lock', 'Philips', 'Sunhouse', 'No Brand / OEM'],
  books: ['NXB Tri Thức', 'Nhã Nam', 'NXB Trẻ', 'PaperCraft', 'Deli'],
  sports: ['ZenFit', 'HydroPeak', 'Decathlon', 'Nike', 'No Brand / OEM'],
  food: ['Highland Roast', 'Kyoto Leaf', 'Vinamilk', 'Trung Nguyên', 'Đặc sản địa phương'],
  electronics: ['Apple', 'Samsung', 'Sony', 'Logitech', 'Keychron'],
  default: ['No Brand / OEM', 'Taca Wear', 'KitchPro', 'DermaPure', 'Sony', 'Samsung'],
};

const SINGLE_PRICE_PRESETS = [
  '99.000 ₫',
  '199.000 ₫',
  '350.000 ₫',
  '499.000 ₫',
  '990.000 ₫',
  '1.990.000 ₫',
];

function detectCategoryGroup(categoryLabel = '') {
  const lower = categoryLabel.toLowerCase();
  if (lower.includes('thời trang') || lower.includes('quần') || lower.includes('áo') || lower.includes('giày')) {
    return 'fashion';
  }
  if (lower.includes('mỹ phẩm') || lower.includes('làm đẹp') || lower.includes('chăm sóc')) {
    return 'beauty';
  }
  if (lower.includes('nhà cửa') || lower.includes('gia dụng') || lower.includes('đời sống')) {
    return 'home';
  }
  if (lower.includes('sách') || lower.includes('văn phòng')) {
    return 'books';
  }
  if (lower.includes('thể thao') || lower.includes('dã ngoại')) {
    return 'sports';
  }
  if (lower.includes('thực phẩm') || lower.includes('đồ uống') || lower.includes('cà phê')) {
    return 'food';
  }
  if (lower.includes('điện tử') || lower.includes('điện thoại') || lower.includes('laptop') || lower.includes('công nghệ')) {
    return 'electronics';
  }
  return 'default';
}

function generateCodeFromName(name) {
  if (!name) return 'SPU-PRODUCT';
  const clean = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .replace(/[^a-zA-Z0-9\s]/g, '')
    .trim()
    .split(/\s+/)
    .slice(0, 4)
    .join('-');
  return clean ? `SPU-${clean.toUpperCase()}` : 'SPU-PRODUCT';
}

/**
 * Step 1: Thông tin cơ bản SPU & Hình ảnh sản phẩm (Đa ngành hàng, UX tối ưu)
 */
export default function BasicInfoStep({
  spuName,
  setSpuName,
  category,
  setCategory,
  categories = [],
  loadingCategories = false,
  brand,
  setBrand,
  spuCode,
  setSpuCode,
  description,
  setDescription,
  descriptionError = '',
  setDescriptionError = () => {},
  images,
  uploadingImage,
  imageInputRef,
  onUploadImage,
  onRemoveImage,
  isMultiVariant,
  setIsMultiVariant,
  skuPrefix,
  setSkuPrefix,
  singleSkuCode,
  setSingleSkuCode,
  singleSkuPrice,
  setSingleSkuPrice,
  singleSku = null,
  onUpdateSkuShipping,
}) {
  const [categorySearch, setCategorySearch] = useState('');
  const [brokenImageUrls, setBrokenImageUrls] = useState(() => new Set());

  const selectedCategoryObj = useMemo(
    () => categories.find((c) => c.category_id === category) || null,
    [categories, category]
  );

  const filteredCategories = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter(
      (c) =>
        c.name?.toLowerCase().includes(q) ||
        c.label?.toLowerCase().includes(q) ||
        c.slug?.toLowerCase().includes(q)
    );
  }, [categories, categorySearch]);

  // Chọn nhanh tối đa 6 danh mục nổi bật trực tiếp từ cây danh mục hệ thống
  const quickPickCategories = useMemo(() => {
    const roots = categories.filter((c) => !c.label?.includes('›'));
    const source = roots.length > 0 ? roots : categories;
    return source.slice(0, 6);
  }, [categories]);

  const brandPresets = useMemo(() => {
    const group = detectCategoryGroup(selectedCategoryObj?.label || selectedCategoryObj?.name || '');
    return BRAND_PRESETS_BY_CATEGORY[group] || BRAND_PRESETS_BY_CATEGORY.default;
  }, [selectedCategoryObj]);

  const descLength = (description || '').length;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-bold uppercase tracking-wider text-slate-500 block">
          THÔNG TIN CƠ BẢN (SPU)
        </span>
        {selectedCategoryObj && (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
            <span>{selectedCategoryObj.label || selectedCategoryObj.name}</span>
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Tên sản phẩm */}
        <div>
          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
            Tên sản phẩm *
          </label>
          <input
            type="text"
            value={spuName}
            placeholder="Ví dụ: Áo sơ mi Linen, Serum Vitamin C, Nồi chiên..."
            onChange={(e) => setSpuName(e.target.value)}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20 focus:border-[#4F46E5] text-xs font-medium"
          />
          <p className="text-[10px] text-slate-400 mt-1">
            Nên gồm Tên loại + Đặc điểm nổi bật + Thương hiệu để dễ tìm kiếm.
          </p>
        </div>

        {/* Danh mục sản phẩm */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-[11px] font-bold text-slate-700 uppercase">
              Danh mục chính *
            </label>
            <span className="text-[10px] text-slate-400">Chọn nhanh hoặc tìm kiếm</span>
          </div>

          {quickPickCategories.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {quickPickCategories.map((cat) => {
                const isSelected = category === cat.category_id;
                return (
                  <button
                    key={cat.category_id}
                    type="button"
                    onClick={() => setCategory(cat.category_id)}
                    className={`px-2 py-1 rounded-md border text-[11px] font-semibold flex items-center gap-1 transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[#4F46E5] bg-indigo-50 text-[#4F46E5] ring-1 ring-[#4F46E5]'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:border-slate-300'
                    }`}
                  >
                    <Tag className="w-3 h-3" aria-hidden="true" />
                    <span>{cat.name}</span>
                  </button>
                );
              })}
            </div>
          )}

          {categories.length > 8 && (
            <div className="relative mb-1.5">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                value={categorySearch}
                onChange={(e) => setCategorySearch(e.target.value)}
                placeholder="Tìm nhanh danh mục (VD: Thời trang, Mỹ phẩm, Sách...)"
                className="w-full pl-8 pr-3 py-1.5 border border-slate-200 bg-slate-50 focus:bg-white rounded-lg text-xs text-slate-800 focus:outline-none focus:border-[#4F46E5]"
              />
            </div>
          )}

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20 focus:border-[#4F46E5] text-xs font-medium bg-white"
          >
            <option value="">-- Chọn danh mục sản phẩm (bắt buộc) --</option>
            {filteredCategories.map((c) => (
              <option key={c.category_id} value={c.category_id}>
                {c.label || c.name}
              </option>
            ))}
          </select>
          {loadingCategories && (
            <p className="text-[10px] text-slate-400 mt-1">Đang tải danh mục từ máy chủ...</p>
          )}
          {!category && !loadingCategories && (
            <p className="text-[10px] text-red-500 mt-1">
              Vui lòng chọn một danh mục chính để có thể xuất bản sản phẩm.
            </p>
          )}
        </div>

        {/* Thương hiệu */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-[11px] font-bold text-slate-700 uppercase">
              Thương hiệu
            </label>
            <span className="text-[10px] text-slate-400">Gợi ý theo ngành hàng</span>
          </div>
          <input
            type="text"
            value={brand}
            placeholder="Nhập tên thương hiệu hoặc chọn gợi ý..."
            onChange={(e) => setBrand(e.target.value)}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20 focus:border-[#4F46E5] text-xs mb-1.5"
          />
          <div className="flex flex-wrap gap-1">
            {brandPresets.map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setBrand(b)}
                className={`px-2 py-0.5 rounded border text-[11px] font-medium transition-all cursor-pointer ${
                  brand === b
                    ? 'border-[#4F46E5] bg-indigo-50 text-[#4F46E5] font-bold'
                    : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600'
                }`}
              >
                {b}
              </button>
            ))}
          </div>
        </div>

        {/* Mã tham chiếu */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-[11px] font-bold text-slate-700 uppercase">
              Mã sản phẩm tham chiếu (SPU)
            </label>
            <button
              type="button"
              onClick={() => {
                const generated = generateCodeFromName(spuName);
                setSpuCode(generated);
                const cleanPrefix = generated.replace(/^SPU-/, '');
                if (setSkuPrefix) setSkuPrefix(cleanPrefix);
                if (!isMultiVariant && !singleSkuCode) {
                  setSingleSkuCode(`${cleanPrefix}-STD`);
                }
              }}
              className="text-[10px] font-bold text-[#4F46E5] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <Sparkles className="w-3 h-3" aria-hidden="true" />
              <span>Tạo mã từ tên</span>
            </button>
          </div>
          <input
            type="text"
            value={spuCode}
            onChange={(e) => {
              const val = e.target.value.toUpperCase();
              setSpuCode(val);
              if (setSkuPrefix) setSkuPrefix(val.replace(/^SPU-/, '') || 'SPU');
            }}
            placeholder="Ví dụ: SPU-AO-LINEN"
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20 focus:border-[#4F46E5] font-mono text-xs uppercase"
          />
        </div>
      </div>

      {/* Phân loại cấu hình SKU & Biến thể */}
      <div className="p-4 bg-slate-50/90 border border-slate-200 rounded-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <span className="text-[12px] font-bold uppercase tracking-wider text-slate-800 block">
              CẤU HÌNH PHÂN LOẠI BÁN HÀNG
            </span>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Chọn <strong>Sản phẩm đơn</strong> nếu chỉ có 1 mẫu, hoặc <strong>Nhiều phân loại</strong> nếu có màu/size/dung tích...
            </p>
          </div>
          <div className="flex items-center gap-1 bg-white p-1 rounded-lg border border-slate-200 shadow-sm self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setIsMultiVariant(false)}
              className={`px-3 py-1.5 rounded-md text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                !isMultiVariant
                  ? 'bg-[#4F46E5] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Package className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sản phẩm đơn (1 SKU)</span>
            </button>
            <button
              type="button"
              onClick={() => setIsMultiVariant(true)}
              className={`px-3 py-1.5 rounded-md text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                isMultiVariant
                  ? 'bg-[#4F46E5] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Nhiều phân loại</span>
            </button>
          </div>
        </div>

        {isMultiVariant ? (
          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
              Tiền tố mã SKU *
            </label>
            <input
              type="text"
              value={skuPrefix}
              placeholder="Ví dụ: AO-LINEN hoặc SERUM-VC"
              onChange={(e) => setSkuPrefix(e.target.value.toUpperCase())}
              className="w-full sm:w-1/2 px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5] font-mono text-xs uppercase"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Tiền tố này dùng để tạo tự động mã SKU ở Bước 3 (Ví dụ: <code className="text-[#4F46E5] font-semibold">{skuPrefix || 'SKU'}-DEN-M</code>).
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[11px] font-bold text-slate-700 uppercase">
                  Mã SKU sản phẩm *
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const base = (spuCode || generateCodeFromName(spuName)).replace(/^SPU-/, '');
                    setSingleSkuCode(`${base}-STD`);
                  }}
                  className="text-[10px] font-bold text-[#4F46E5] hover:underline flex items-center gap-0.5 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  <span>Tạo mã</span>
                </button>
              </div>
              <input
                type="text"
                required
                value={singleSkuCode}
                placeholder="Ví dụ: AO-LINEN-STD"
                onChange={(e) => setSingleSkuCode(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5] font-mono text-xs uppercase font-semibold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                Giá bán niêm yết (₫) *
              </label>
              <input
                type="text"
                value={singleSkuPrice}
                placeholder="Nhập giá bán (VD: 299.000)"
                onChange={(e) => setSingleSkuPrice(e.target.value)}
                onBlur={() => {
                  const clean = String(singleSkuPrice).replace(/\D/g, '');
                  if (clean) {
                    setSingleSkuPrice(Number(clean).toLocaleString('vi-VN'));
                  }
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5] font-semibold text-xs mb-1.5"
              />
              <div className="flex flex-wrap gap-1">
                {SINGLE_PRICE_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setSingleSkuPrice(p.replace(' ₫', ''))}
                    className="px-1.5 py-0.5 rounded border text-[10px] font-medium transition-all cursor-pointer border-slate-200 bg-white hover:bg-slate-50 text-slate-600"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                Tồn kho bán hàng
              </span>
              <div className="p-2.5 bg-white border border-slate-200 rounded-lg text-[11px] text-slate-600 leading-relaxed">
                Sau khi lưu sản phẩm, hệ thống sẽ tạo phân loại và bạn có thể nhập số lượng tồn kho tại mục <strong>Kho hàng</strong>.
              </div>
            </div>
            <div className="sm:col-span-3 pt-2 border-t border-slate-200">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1.5">
                <span className="text-[11px] font-bold text-slate-700 uppercase">
                  Khối lượng &amp; kích thước đóng gói ước tính / 1 đơn vị
                </span>
                <span className="text-[10px] text-slate-500">
                  Số liệu bao gồm bao bì dự kiến, dùng để ước tính phí vận chuyển. Để trống là chưa khai báo (khác với 0g).
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <label className="block">
                  <span className="block text-[10px] font-semibold text-slate-600 mb-0.5">Khối lượng (g)</span>
                  <input
                    type="number"
                    min="0"
                    max="1000000"
                    step="1"
                    value={singleSku?.weight_gram ?? ''}
                    onChange={(e) => singleSku?.id && onUpdateSkuShipping?.(singleSku.id, 'weight_gram', e.target.value)}
                    placeholder="—"
                    aria-label="Khối lượng đóng gói ước tính (gram)"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs text-slate-900 focus:outline-none focus:border-[#4F46E5] tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="block text-[10px] font-semibold text-slate-600 mb-0.5">Dài (mm)</span>
                  <input
                    type="number"
                    min="1"
                    max="10000"
                    step="1"
                    value={singleSku?.length_mm ?? ''}
                    onChange={(e) => singleSku?.id && onUpdateSkuShipping?.(singleSku.id, 'length_mm', e.target.value)}
                    placeholder="—"
                    aria-label="Chiều dài đóng gói ước tính (mm)"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs text-slate-900 focus:outline-none focus:border-[#4F46E5] tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="block text-[10px] font-semibold text-slate-600 mb-0.5">Rộng (mm)</span>
                  <input
                    type="number"
                    min="1"
                    max="10000"
                    step="1"
                    value={singleSku?.width_mm ?? ''}
                    onChange={(e) => singleSku?.id && onUpdateSkuShipping?.(singleSku.id, 'width_mm', e.target.value)}
                    placeholder="—"
                    aria-label="Chiều rộng đóng gói ước tính (mm)"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs text-slate-900 focus:outline-none focus:border-[#4F46E5] tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="block text-[10px] font-semibold text-slate-600 mb-0.5">Cao (mm)</span>
                  <input
                    type="number"
                    min="1"
                    max="10000"
                    step="1"
                    value={singleSku?.height_mm ?? ''}
                    onChange={(e) => singleSku?.id && onUpdateSkuShipping?.(singleSku.id, 'height_mm', e.target.value)}
                    placeholder="—"
                    aria-label="Chiều cao đóng gói ước tính (mm)"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs text-slate-900 focus:outline-none focus:border-[#4F46E5] tabular-nums"
                  />
                </label>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mô tả chi tiết */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <label htmlFor="product-description" className="block text-[11px] font-bold text-slate-700 uppercase">
            Mô tả chi tiết sản phẩm *
          </label>
          <span className={`text-[10px] font-medium ${descLength < 20 ? 'text-slate-400' : 'text-emerald-600'}`}>
            {descLength} / 2000 ký tự
          </span>
        </div>
        <textarea
          id="product-description"
          rows={3}
          maxLength={2000}
          value={description}
          placeholder="Mô tả chất liệu, công dụng, kích thước, hướng dẫn sử dụng hoặc bảo hành..."
          onChange={(e) => {
            setDescription(e.target.value);
            if (descriptionError && e.target.value.trim()) {
              setDescriptionError('');
            }
          }}
          className={`w-full px-3 py-2 text-xs border rounded-lg text-slate-900 focus:outline-none transition-colors ${
            descriptionError
              ? 'border-red-500 focus:border-red-500 ring-1 ring-red-500 bg-red-50/10'
              : 'border-slate-300 focus:border-[#4F46E5]'
          }`}
        />
        {descriptionError && (
          <p className="text-[10px] text-red-500 mt-1 font-medium">{descriptionError}</p>
        )}
      </div>

      {/* Media Upload Section */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="block text-[11px] font-bold text-slate-700 uppercase">
            Hình ảnh sản phẩm
          </label>
          <span className="text-[11px] text-slate-400">
            Ảnh đầu tiên làm ảnh bìa · Tối đa 8 ảnh ({images.length}/8)
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3">
          {images.map((imgUrl, idx) => {
            const safeUrl = sanitizeMediaUrl(imgUrl, { allowBlob: true });
            const showImage = Boolean(safeUrl) && !brokenImageUrls.has(safeUrl);
            return (
            <div key={`${safeUrl || 'invalid'}-${idx}`} className="relative group aspect-square rounded-xl overflow-hidden border border-slate-200 bg-slate-50 flex items-center justify-center">
              {showImage ? (
                <img
                  src={safeUrl}
                  alt={`Ảnh ${idx + 1}`}
                  width={140}
                  height={140}
                  loading="lazy"
                  decoding="async"
                  onError={() => {
                    setBrokenImageUrls((prev) => {
                      const next = new Set(prev);
                      next.add(safeUrl);
                      return next;
                    });
                  }}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-slate-400 gap-1 p-2 text-center">
                  <Package className="w-6 h-6 text-slate-300" aria-hidden="true" />
                  <span className="text-[10px] font-medium">Không tải được</span>
                </div>
              )}
              {idx === 0 && (
                <span className="absolute top-1.5 left-1.5 px-2 py-0.5 bg-[#4F46E5] text-white text-[10px] font-bold rounded shadow-xs">
                  Ảnh bìa
                </span>
              )}
              <button
                type="button"
                onClick={() => onRemoveImage(idx)}
                aria-label="Xóa ảnh"
                className="absolute top-1.5 right-1.5 w-6 h-6 bg-slate-900/70 hover:bg-rose-600 text-white rounded-full flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
            );
          })}

          {/* Nút Upload qua Presigned S3 */}
          {images.length < 8 && (
            <div
              onClick={() => imageInputRef.current?.click()}
              className="aspect-square rounded-xl border-2 border-dashed border-slate-300 hover:border-[#4F46E5] hover:bg-[#f8faff] flex flex-col items-center justify-center p-3 text-center cursor-pointer transition-all"
            >
              <input
                ref={imageInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={onUploadImage}
                className="hidden"
              />
              {uploadingImage ? (
                <span className="text-[12px] text-[#4F46E5] font-semibold animate-pulse">
                  Đang tải...
                </span>
              ) : (
                <>
                  <Camera className="w-6 h-6 text-slate-400 mb-1" aria-hidden="true" />
                  <span className="text-[11px] font-bold text-slate-700">Tải ảnh lên</span>
                  <span className="text-[10px] text-slate-400 mt-0.5">JPG, PNG, WebP · ≤20MB</span>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

BasicInfoStep.propTypes = {
  spuName: PropTypes.string.isRequired,
  setSpuName: PropTypes.func.isRequired,
  category: PropTypes.string.isRequired,
  setCategory: PropTypes.func.isRequired,
  categories: PropTypes.arrayOf(
    PropTypes.shape({
      category_id: PropTypes.string.isRequired,
      name: PropTypes.string.isRequired,
      slug: PropTypes.string,
      label: PropTypes.string,
    })
  ),
  loadingCategories: PropTypes.bool,
  brand: PropTypes.string.isRequired,
  setBrand: PropTypes.func.isRequired,
  spuCode: PropTypes.string.isRequired,
  setSpuCode: PropTypes.func.isRequired,
  description: PropTypes.string.isRequired,
  setDescription: PropTypes.func.isRequired,
  descriptionError: PropTypes.string,
  setDescriptionError: PropTypes.func,
  images: PropTypes.arrayOf(PropTypes.string).isRequired,
  uploadingImage: PropTypes.bool.isRequired,
  imageInputRef: PropTypes.object.isRequired,
  onUploadImage: PropTypes.func.isRequired,
  onRemoveImage: PropTypes.func.isRequired,
  isMultiVariant: PropTypes.bool.isRequired,
  setIsMultiVariant: PropTypes.func.isRequired,
  skuPrefix: PropTypes.string.isRequired,
  setSkuPrefix: PropTypes.func.isRequired,
  singleSkuCode: PropTypes.string.isRequired,
  setSingleSkuCode: PropTypes.func.isRequired,
  singleSkuPrice: PropTypes.string.isRequired,
  setSingleSkuPrice: PropTypes.func.isRequired,
  singleSku: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    weight_gram: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    length_mm: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    width_mm: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    height_mm: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  }),
  onUpdateSkuShipping: PropTypes.func,
};
