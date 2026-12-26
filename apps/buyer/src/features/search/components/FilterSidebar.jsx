import { useState, useEffect, useId, useMemo } from 'react';
import PropTypes from 'prop-types';
import {
  SlidersHorizontal,
  ShieldCheck,
  Star,
  Check,
  Layers,
  Smartphone,
  Laptop,
  Utensils,
  Tv,
  BookOpen,
  Shirt,
  Sparkles,
} from 'lucide-react';
import { productApi } from '../../products/services/product.api';
import { isMockMode } from '../../../../../../shared/utils/api-client';

const CATEGORY_ICON_MAP = {
  all: Layers,
  'dien-thoai': Smartphone,
  'dien-thoai-tablet': Smartphone,
  laptop: Laptop,
  'laptop-may-tinh': Laptop,
  'gia-dung': Utensils,
  'nha-cua-doi-song': Utensils,
  'tv-loa': Tv,
  'tv-dien-may': Tv,
  'nha-sach': BookOpen,
  'nha-sach-taca': BookOpen,
  'thoi-trang': Shirt,
  'lam-dep': Sparkles,
  'lam-dep-suc-khoe': Sparkles,
};

const DEFAULT_CATEGORIES = [
  { id: 'all', label: 'Tất cả danh mục' },
  { id: 'dien-thoai', slug: 'dien-thoai-tablet', label: 'Điện thoại & Tablet' },
  { id: 'laptop', slug: 'laptop-may-tinh', label: 'Máy tính & Laptop' },
  { id: 'gia-dung', slug: 'nha-cua-doi-song', label: 'Đồ gia dụng & Đời sống' },
  { id: 'tv-loa', slug: 'tv-dien-may', label: 'TV & Điện máy' },
  { id: 'nha-sach', slug: 'nha-sach-taca', label: 'Nhà sách Taca' },
  { id: 'thoi-trang', slug: 'thoi-trang', label: 'Thời trang' },
  { id: 'lam-dep', slug: 'lam-dep-suc-khoe', label: 'Làm đẹp & Sức khỏe' },
];

const BRANDS = ['Apple', 'Samsung', 'Sony', 'Xiaomi', 'Logitech', 'Anker', 'Lock&Lock'];

const PRICE_RANGES = [
  { id: 'all', label: 'Tất cả mức giá' },
  { id: 'under-5m', label: 'Dưới 5 triệu' },
  { id: '5m-15m', label: '5 - 15 triệu' },
  { id: 'over-15m', label: 'Trên 15 triệu' },
];

const FilterSidebar = ({
  selectedCategory = 'all',
  onCategoryChange,
  selectedBrand = '',
  onBrandChange,
  selectedPriceRange = 'all',
  onPriceRangeChange,
  isOfficialOnly = false,
  onOfficialChange,
  minRating = 0,
  onRatingChange,
  onResetFilters,
  facets = null,
  selectedAttributes = {},
  onAttributeChange,
  showUnsupportedSearchFilters = true,
}) => {
  const instanceId = useId();
  const isMock = isMockMode();
  const [categories, setCategories] = useState(() =>
    isMock ? DEFAULT_CATEGORIES : [{ id: 'all', label: 'Tất cả danh mục' }]
  );

  const brandOptions = useMemo(() => {
    const facetBrands = Array.isArray(facets?.brand) ? facets.brand : [];
    if (facetBrands.length > 0) {
      const mapped = facetBrands
        .filter((b) => b && b.value)
        .map((b) => ({ value: String(b.value), count: Number(b.count) || 0 }));
      if (selectedBrand && !mapped.some((b) => b.value.toLowerCase() === selectedBrand.toLowerCase())) {
        mapped.unshift({ value: selectedBrand, count: 0 });
      }
      return mapped;
    }
    if (isMock) {
      return BRANDS.map((b) => ({ value: b, count: null }));
    }
    return selectedBrand ? [{ value: selectedBrand, count: 0 }] : [];
  }, [facets, selectedBrand, isMock]);

  const attributeFacetGroups = useMemo(() => {
    const rawAttrs = facets?.attributes;
    if (!rawAttrs) return [];
    if (Array.isArray(rawAttrs)) {
      return rawAttrs
        .map((group) => ({
          key: String(group?.key || group?.name || '').trim(),
          label: String(group?.label || group?.name || group?.key || '').trim(),
          options: (Array.isArray(group?.values || group?.buckets) ? (group.values || group.buckets) : [])
            .map((opt) => ({
              value: String(opt?.value ?? opt ?? '').trim(),
              count: Number(opt?.count ?? 0),
            }))
            .filter((opt) => opt.value),
        }))
        .filter((g) => g.key && g.options.length > 0);
    }
    if (typeof rawAttrs === 'object') {
      return Object.entries(rawAttrs)
        .map(([key, buckets]) => ({
          key: String(key).trim(),
          label: String(key).trim(),
          options: (Array.isArray(buckets) ? buckets : [])
            .map((opt) => ({
              value: String(opt?.value ?? opt ?? '').trim(),
              count: Number(opt?.count ?? 0),
            }))
            .filter((opt) => opt.value),
        }))
        .filter((g) => g.key && g.options.length > 0);
    }
    return [];
  }, [facets]);

  useEffect(() => {
    let isMounted = true;
    productApi.getCategories()
      .then(res => {
        if (!isMounted) return;
        const tree = res?.data || [];
        if (Array.isArray(tree) && tree.length > 0) {
          const dynamicCats = [{ id: 'all', label: 'Tất cả danh mục' }];
          tree.forEach(node => {
            dynamicCats.push({
              id: node.id || node.category_id || node.slug,
              slug: node.slug || node.id,
              label: node.name || node.title || node.label,
            });
          });
          setCategories(dynamicCats);
        }
      })
      .catch(err => {
        console.warn('[FilterSidebar] Lỗi tải danh mục từ API:', err);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const hasSelectedAttributes = Boolean(
    selectedAttributes && Object.values(selectedAttributes).some((val) => Boolean(val))
  );

  const hasActiveFilters = Boolean(
    (selectedCategory && selectedCategory !== 'all') ||
    selectedBrand ||
    (selectedPriceRange && selectedPriceRange !== 'all') ||
    hasSelectedAttributes ||
    (showUnsupportedSearchFilters && isOfficialOnly) ||
    (showUnsupportedSearchFilters && Number(minRating) > 0)
  );

  return (
    <aside className="w-full lg:w-[260px] flex flex-col gap-5 bg-white p-4 sm:p-5 rounded-[12px] border border-taca-border lg:sticky lg:top-24">
      {/* Header with Reset */}
      <div className="flex items-center justify-between pb-3 border-b border-taca-border">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-taca-primary" />
          <h3 className="text-[14px] font-black text-taca-text-main m-0 uppercase tracking-tight">
            BỘ LỌC TÌM KIẾM
          </h3>
        </div>
        {hasActiveFilters && onResetFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="text-[11px] font-bold text-taca-sale hover:underline cursor-pointer transition-colors bg-transparent border-none p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30 rounded"
          >
            Xóa bộ lọc
          </button>
        )}
      </div>

      {/* DANH MỤC */}
      <div className="flex flex-col gap-2.5">
        <h4 className="text-[12px] font-extrabold text-taca-text-main m-0 uppercase tracking-wider">
          DANH MỤC SẢN PHẨM
        </h4>
        <div className="grid grid-cols-1 min-[480px]:grid-cols-2 lg:grid-cols-1 gap-1 max-h-[220px] overflow-y-auto pr-1">
          {categories.map(cat => {
            const isActive = selectedCategory === cat.id || 
              (cat.slug && selectedCategory === cat.slug) || 
              (cat.id === 'all' && (!selectedCategory || selectedCategory === 'all'));
            const IconComponent = CATEGORY_ICON_MAP[cat.id] || CATEGORY_ICON_MAP[cat.slug] || Layers;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onCategoryChange && onCategoryChange(cat.id)}
                className={`text-left text-[12px] py-2 px-2.5 rounded-[8px] transition-colors cursor-pointer flex items-center justify-between border-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30 ${
                  isActive 
                    ? 'font-bold text-white bg-taca-primary shadow-xs' 
                    : 'bg-transparent text-taca-text-main hover:text-taca-primary hover:bg-taca-primary/5'
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <IconComponent className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white' : 'text-taca-text-muted'}`} />
                  <span className="truncate">{cat.label}</span>
                </span>
                {isActive && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>

      <hr className="border-taca-border m-0" />

      {/* THƯƠNG HIỆU */}
      <div className="flex flex-col gap-2.5">
        <h4 className="text-[12px] font-extrabold text-taca-text-main m-0 uppercase tracking-wider">
          THƯƠNG HIỆU
        </h4>
        <div className="grid grid-cols-1 min-[480px]:grid-cols-2 lg:grid-cols-1 gap-1 max-h-[160px] overflow-y-auto pr-1">
          {brandOptions.map(({ value: brand, count }) => {
            const checked = Boolean(selectedBrand && selectedBrand.toLowerCase() === brand.toLowerCase());
            return (
              <label
                key={brand}
                className={`flex items-center justify-between p-2 rounded-[8px] cursor-pointer transition-colors select-none border ${
                  checked ? 'bg-taca-primary/5 border-taca-primary/30 text-taca-primary font-bold' : 'border-transparent hover:bg-taca-surface text-taca-text-main'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onBrandChange && onBrandChange(checked ? '' : brand)}
                    className="w-4 h-4 rounded text-taca-primary border-taca-border focus:ring-taca-primary cursor-pointer accent-taca-primary shrink-0"
                  />
                  <span className="text-[12px] truncate">{brand}</span>
                </div>
                {count !== null && (
                  <span className="text-[11px] text-taca-text-muted ml-2 shrink-0">({count})</span>
                )}
              </label>
            );
          })}
        </div>
      </div>

      <hr className="border-taca-border m-0" />

      {/* KHOẢNG GIÁ */}
      <div className="flex flex-col gap-2.5">
        <h4 className="text-[12px] font-extrabold text-taca-text-main m-0 uppercase tracking-wider">
          KHOẢNG GIÁ
        </h4>
        <div className="grid grid-cols-1 min-[480px]:grid-cols-2 lg:grid-cols-1 gap-1.5">
          {PRICE_RANGES.map(range => {
            const checked = selectedPriceRange === range.id;
            return (
              <label
                key={range.id}
                onClick={(e) => {
                  if (checked && range.id !== 'all') {
                    e.preventDefault();
                    onPriceRangeChange && onPriceRangeChange('all');
                  }
                }}
                className={`flex items-center gap-2 p-2 rounded-[8px] cursor-pointer transition-colors select-none border ${
                  checked ? 'bg-taca-primary/5 border-taca-primary/30 text-taca-primary font-bold' : 'border-transparent hover:bg-taca-surface text-taca-text-main'
                }`}
              >
                <input
                  type="radio"
                  name={`priceRange-${instanceId}`}
                  checked={checked}
                  onChange={() => onPriceRangeChange && onPriceRangeChange(range.id)}
                  className="w-4 h-4 text-taca-primary border-taca-border focus:ring-taca-primary cursor-pointer accent-taca-primary"
                />
                <span className="text-[12px]">{range.label}</span>
              </label>
            );
          })}
        </div>
      </div>

      {showUnsupportedSearchFilters && (
        <>
          <hr className="border-taca-border m-0" />

          {/* DỊCH VỤ & CAM KẾT */}
          <div className="flex flex-col gap-2.5">
            <h4 className="text-[12px] font-extrabold text-taca-text-main m-0 uppercase tracking-wider">
              DỊCH VỤ & CAM KẾT
            </h4>
            <label
              className={`flex items-center gap-2.5 p-2 rounded-xl cursor-pointer border transition-all select-none ${
                isOfficialOnly
                  ? 'bg-rose-50 border-taca-sale/40 text-taca-sale font-bold'
                  : 'border-taca-border hover:bg-taca-surface text-taca-text-main'
              }`}
            >
              <input
                type="checkbox"
                checked={Boolean(isOfficialOnly)}
                onChange={(e) => onOfficialChange && onOfficialChange(e.target.checked)}
                className="w-4 h-4 rounded text-taca-primary focus:ring-taca-primary cursor-pointer accent-taca-primary"
              />
              <div className="flex items-center gap-1.5 text-[12px]">
                <ShieldCheck className="w-4 h-4 text-taca-sale shrink-0" />
                <span>Chính hãng 100% (Mall)</span>
              </div>
            </label>
          </div>

          <hr className="border-taca-border m-0" />

          {/* ĐÁNH GIÁ */}
          <div className="flex flex-col gap-2.5">
            <h4 className="text-[12px] font-extrabold text-taca-text-main m-0 uppercase tracking-wider">
              ĐÁNH GIÁ SẢN PHẨM
            </h4>
            <div className="flex flex-col gap-1.5">
              {[4.5, 4.0].map(star => {
                const checked = Number(minRating) === star;
                return (
                  <label
                    key={star}
                    onClick={(e) => {
                      if (checked) {
                        e.preventDefault();
                        onRatingChange && onRatingChange(0);
                      }
                    }}
                    className={`flex items-center gap-2 p-2 rounded-lg cursor-pointer transition-colors select-none ${
                      checked ? 'bg-amber-50 text-amber-900 font-bold' : 'hover:bg-taca-surface text-taca-text-main'
                    }`}
                  >
                    <input
                      type="radio"
                      name={`minRating-${instanceId}`}
                      checked={checked}
                      onChange={() => onRatingChange && onRatingChange(star)}
                      className="w-4 h-4 text-amber-500 focus:ring-amber-400 cursor-pointer accent-taca-primary"
                    />
                    <span className="text-[12px] flex items-center gap-2">
                      <span className="flex items-center gap-0.5">
                        {[...Array(5)].map((_, i) => (
                          <Star
                            key={i}
                            className={`w-3.5 h-3.5 ${
                              i < Math.floor(star)
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-taca-border'
                            }`}
                          />
                        ))}
                      </span>
                      <span>Từ {star} sao</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* THUỘC TÍNH ĐỘNG TỪ SEARCH-SERVICE (facets.attributes -> attribute[k]) */}
      {attributeFacetGroups.length > 0 && onAttributeChange && (
        <>
          <hr className="border-taca-border m-0" />
          <div className="flex flex-col gap-4">
            {attributeFacetGroups.map((group) => {
              const currentVal = selectedAttributes?.[group.key] || '';
              return (
                <div key={group.key} className="flex flex-col gap-2">
                  <h4 className="text-[12px] font-extrabold text-taca-text-main m-0 uppercase tracking-wider">
                    {group.label}
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {group.options.slice(0, 12).map((opt) => {
                      const active = currentVal.toLowerCase() === opt.value.toLowerCase();
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => onAttributeChange(group.key, active ? '' : opt.value)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-taca-primary-light text-taca-primary border-taca-primary'
                              : 'bg-white text-taca-text-main border-taca-border hover:border-taca-primary/50'
                          }`}
                        >
                          {opt.value}
                          {opt.count > 0 ? ` (${opt.count})` : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </aside>
  );
};

FilterSidebar.propTypes = {
  selectedCategory: PropTypes.string,
  onCategoryChange: PropTypes.func,
  selectedBrand: PropTypes.string,
  onBrandChange: PropTypes.func,
  selectedPriceRange: PropTypes.string,
  onPriceRangeChange: PropTypes.func,
  isOfficialOnly: PropTypes.bool,
  onOfficialChange: PropTypes.func,
  minRating: PropTypes.number,
  onRatingChange: PropTypes.func,
  onResetFilters: PropTypes.func,
  facets: PropTypes.object,
  selectedAttributes: PropTypes.object,
  onAttributeChange: PropTypes.func,
  showUnsupportedSearchFilters: PropTypes.bool,
};

export default FilterSidebar;
