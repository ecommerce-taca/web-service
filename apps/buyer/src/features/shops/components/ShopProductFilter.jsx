import PropTypes from 'prop-types';

const ShopProductFilter = ({
  categories = [],
  totalCount = null,
  showCategoryCounts = false,
  selectedCategoryId = 'ALL',
  onSelectCategory,
  loading = false,
}) => {
  if (loading) {
    return (
      <div className="flex items-center gap-2 mb-5 overflow-x-auto pb-2 scrollbar-hide">
        {[1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="h-9 w-24 rounded-pill bg-slate-100 border border-taca-border animate-pulse shrink-0"
          />
        ))}
      </div>
    );
  }

  if (!Array.isArray(categories) || categories.length === 0) {
    return null;
  }

  const normalizedTotal =
    typeof totalCount === 'number' && Number.isFinite(totalCount) && totalCount >= 0
      ? totalCount
      : null;

  const options = [
    { id: 'ALL', name: 'Tất cả', count: normalizedTotal },
    ...categories.map((cat) => ({
      ...cat,
      count:
        showCategoryCounts && typeof cat.count === 'number' && Number.isFinite(cat.count)
          ? cat.count
          : null,
    })),
  ];

  return (
    <div
      className="flex items-center gap-2 mb-5 overflow-x-auto pb-2 scrollbar-hide"
      role="tablist"
      aria-label="Lọc sản phẩm theo danh mục"
    >
      {options.map((cat) => {
        const isSelected = String(selectedCategoryId) === String(cat.id);
        return (
          <button
            key={cat.id}
            type="button"
            role="tab"
            aria-selected={isSelected}
            onClick={() => onSelectCategory?.(cat.id)}
            className={`flex-shrink-0 px-4 sm:px-5 py-2 rounded-pill text-[13px] sm:text-[14px] font-bold border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30 flex items-center gap-1.5 ${
              isSelected
                ? 'bg-taca-primary text-white border-taca-primary'
                : 'bg-white text-taca-text-main border-taca-border hover:border-taca-primary hover:text-taca-primary'
            }`}
          >
            <span>{cat.name}</span>
            {cat.count !== null && (
              <span
                className={`text-[11px] font-semibold ${
                  isSelected ? 'text-white/85' : 'text-taca-text-muted'
                }`}
              >
                ({cat.count})
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};

ShopProductFilter.propTypes = {
  categories: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.string.isRequired,
      name: PropTypes.string.isRequired,
      count: PropTypes.number,
    })
  ),
  totalCount: PropTypes.number,
  showCategoryCounts: PropTypes.bool,
  selectedCategoryId: PropTypes.string,
  onSelectCategory: PropTypes.func,
  loading: PropTypes.bool,
};

export default ShopProductFilter;
