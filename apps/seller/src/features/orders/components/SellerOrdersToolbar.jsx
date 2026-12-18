import { Search, X } from 'lucide-react';
import { SELLER_ORDER_TABS } from '../utils/sellerOrderAdapter';

export default function SellerOrdersToolbar({
  activeTab,
  onSelectTab,
  searchQuery,
  setSearchQuery,
  sort,
  setSort,
  sortOptions,
  ordersData,
}) {
  return (
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {SELLER_ORDER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-[#4F46E5] text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                type="text"
                placeholder="Tìm nhanh mã đơn / khách hàng trên trang này..."
                aria-label="Tìm nhanh trên trang hiện tại"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-8 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-[12px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#4F46E5] focus:bg-white transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Xóa từ khóa tìm nhanh"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <span className="text-[11px] text-slate-400 hidden md:inline">
              (Lọc trên {ordersData.items?.length || 0} đơn trang hiện tại)
            </span>
          </div>

          <select
            value={sort}
            aria-label="Sắp xếp trang hiện tại"
            onChange={(e) => setSort(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-[12px] font-semibold text-slate-700 focus:outline-none focus:border-[#4F46E5]"
          >
            {sortOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>
  );
}
