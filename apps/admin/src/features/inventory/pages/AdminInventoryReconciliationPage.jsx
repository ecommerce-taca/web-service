import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Boxes,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Info,
  Search,
  X,
} from 'lucide-react';
import StepUpMfaModal from '../../../components/common/StepUpMfaModal';
import AdminPageGuide from '../../../components/common/AdminPageGuide';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { getInventoryReconciliation, isValidUuid } from '../../../services/admin-inventory.api';
import { getKycQueue } from '../../../services/admin-kyc.api';
import {
  getAdminUser,
  canAccessAdminPath,
  requestStepUpChallenge,
} from '../../../services/admin-auth.api';
import adminCatalogApi from '../../../services/admin-catalog.api';
import { isMockMode } from '../../../../../../shared/utils/api-client';

const FALLBACK_MOCK_SHOP_NAMES = {
  '01912f31-7a1b-7c12-9c55-8b1c34a6d921': 'Taca Apple Flagship Store',
  '01912f31-7a1b-7c12-9c55-8b1c34a6d929': 'Sony Official Store VN',
};

const FALLBACK_MOCK_SKU_NAMES = {
  '01912f33-0001-7000-8000-000000000101': {
    seller_sku: 'IP16PM-256-NAT',
    product_title: 'iPhone 16 Pro Max 256GB Titan Tự Nhiên',
  },
  '01912f33-0001-7000-8000-000000000102': {
    seller_sku: 'IP16PM-512-BLK',
    product_title: 'iPhone 16 Pro Max 512GB Titan Đen',
  },
  '01912f33-0002-7000-8000-000000000201': {
    seller_sku: 'MBA-M3-16-256',
    product_title: 'MacBook Air M3 16GB / 256GB',
  },
};

export default function AdminInventoryReconciliationPage() {
  const [stepUpToken, setStepUpToken] = useState(() => (isMockMode() ? 'mock-stepup-token' : ''));
  const [stepUpVerified, setStepUpVerified] = useState(() => isMockMode());
  const [isMfaModalOpen, setIsMfaModalOpen] = useState(false);
  const hasStepUpAccess = Boolean(stepUpToken) || stepUpVerified;

  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ page: 1, size: 20, total: 0, total_pages: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Human-readable directory for Shop Name & SKU lookup
  const [shopDirectory, setShopDirectory] = useState(() => (isMockMode() ? FALLBACK_MOCK_SHOP_NAMES : {}));
  const [skuDirectory, setSkuDirectory] = useState(() => (isMockMode() ? FALLBACK_MOCK_SKU_NAMES : {}));

  // Practical Filters (by Shop Name / SKU Name, Shop dropdown, Status, Date range)
  const [keyword, setKeyword] = useState('');
  const [selectedShopId, setSelectedShopId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [fromDateTime, setFromDateTime] = useState('');
  const [toDateTime, setToDateTime] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [refreshTick, setRefreshTick] = useState(0);

  // Kiểm tra nhanh phiên Step-Up hiện tại lúc mount để tự mở khóa nếu Admin đã xác thực 2FA trước đó
  useEffect(() => {
    if (isMockMode()) return undefined;
    let isMounted = true;
    requestStepUpChallenge()
      .then((res) => {
        if (!isMounted) return;
        if (res?.already_verified) {
          setStepUpToken(res?.step_up_token || '');
          setStepUpVerified(true);
        }
      })
      .catch(() => {
        // Bỏ qua lỗi kiểm tra ban đầu — người dùng vẫn có thể bấm nút Xác thực 2FA
      });
    return () => {
      isMounted = false;
    };
  }, []);

  // Load Shop & SKU names from KYC (APPROVED) + Catalog (chỉ gọi các endpoint mà vai trò hiện tại có quyền để tránh 403)
  useEffect(() => {
    let isMounted = true;
    const adminUser = getAdminUser();
    const canReadKyc = isMockMode() || canAccessAdminPath(adminUser, '/shops/kyc');
    const canReadProducts = isMockMode() || canAccessAdminPath(adminUser, '/products');

    Promise.allSettled([
      canReadKyc ? getKycQueue({ status: 'APPROVED', size: 100 }) : Promise.resolve(null),
      canReadProducts ? adminCatalogApi.getAdminProducts({ page: 1, size: 100 }) : Promise.resolve(null),
    ]).then(([kycRes, prodRes]) => {
      if (!isMounted) return;
      const nextShops = isMockMode() ? { ...FALLBACK_MOCK_SHOP_NAMES } : {};
      const nextSkus = isMockMode() ? { ...FALLBACK_MOCK_SKU_NAMES } : {};

      if (kycRes.status === 'fulfilled' && Array.isArray(kycRes.value?.data)) {
        kycRes.value.data.forEach((s) => {
          if (s.shop_id && s.shop_name) {
            nextShops[s.shop_id] = s.shop_name;
          }
        });
      }

      if (prodRes.status === 'fulfilled' && Array.isArray(prodRes.value?.data)) {
        prodRes.value.data.forEach((p) => {
          if (p.shop_id && p.shop_name) {
            nextShops[p.shop_id] = p.shop_name;
          }
          if (Array.isArray(p.skus)) {
            p.skus.forEach((sku) => {
              if (sku.sku_id) {
                nextSkus[sku.sku_id] = {
                  seller_sku: sku.seller_sku || sku.sku_code || sku.sku_id,
                  product_title: p.title || '',
                };
              }
            });
          }
        });
      }

      setShopDirectory(nextShops);
      setSkuDirectory(nextSkus);
    });
    return () => {
      isMounted = false;
    };
  }, []);

  const shopOptions = useMemo(() => {
    const map = new Map();
    Object.entries(shopDirectory).forEach(([id, name]) => {
      map.set(id, name);
    });
    items.forEach((row) => {
      if (row.shop_id && !map.has(row.shop_id)) {
        map.set(row.shop_id, `Shop ${row.shop_id.slice(0, 8)}...`);
      }
    });
    return Array.from(map.entries())
      .map(([shop_id, shop_name]) => ({ shop_id, shop_name }))
      .sort((a, b) => a.shop_name.localeCompare(b.shop_name, 'vi'));
  }, [shopDirectory, items]);

  const dateValidationError = useMemo(() => {
    if (fromDateTime && toDateTime && new Date(fromDateTime) > new Date(toDateTime)) {
      return 'Thời điểm bắt đầu (từ) không được lớn hơn thời điểm kết thúc (đến).';
    }
    return null;
  }, [fromDateTime, toDateTime]);

  const trimmedKeyword = keyword.trim();
  const serverSkuId = isValidUuid(trimmedKeyword) ? trimmedKeyword : '';

  const loadReconciliation = useCallback(
    async (signal) => {
      if (!hasStepUpAccess) {
        setItems([]);
        setLoading(false);
        return;
      }
      if (dateValidationError) {
        setError(dateValidationError);
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        setError(null);
        const res = await getInventoryReconciliation(
          {
            sku_id: serverSkuId || undefined,
            shop_id: selectedShopId || undefined,
            status: statusFilter || undefined,
            from: fromDateTime || undefined,
            to: toDateTime || undefined,
            page,
            size,
          },
          { stepUpToken, stepUpVerified, signal }
        );
        setItems(Array.isArray(res?.data) ? res.data : []);
        setMeta(
          res?.meta || {
            page,
            size,
            total: Array.isArray(res?.data) ? res.data.length : 0,
            total_pages: 1,
          }
        );
      } catch (err) {
        if (isCancellation(err) || err?.name === 'CanceledError' || err?.name === 'AbortError') return;
        if (err?.requiresMfa) {
          setStepUpToken('');
          setStepUpVerified(false);
        }
        setError(getSafeErrorMessage(err, 'Không thể tải báo cáo đối soát tồn kho.'));
      } finally {
        setLoading(false);
      }
    },
    [
      hasStepUpAccess,
      stepUpToken,
      stepUpVerified,
      dateValidationError,
      serverSkuId,
      selectedShopId,
      statusFilter,
      fromDateTime,
      toDateTime,
      page,
      size,
    ]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      loadReconciliation(controller.signal);
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadReconciliation, refreshTick]);

  const displayedItems = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return items;
    return items.filter((row) => {
      const shopName = (shopDirectory[row.shop_id] || '').toLowerCase();
      const skuInfo = skuDirectory[row.sku_id] || {};
      const sellerSku = (skuInfo.seller_sku || '').toLowerCase();
      const productTitle = (skuInfo.product_title || '').toLowerCase();
      return (
        shopName.includes(q) ||
        sellerSku.includes(q) ||
        productTitle.includes(q) ||
        String(row.shop_id || '').toLowerCase().includes(q) ||
        String(row.sku_id || '').toLowerCase().includes(q)
      );
    });
  }, [items, keyword, shopDirectory, skuDirectory]);

  const matchedCount = useMemo(
    () => displayedItems.filter((r) => r.reconciliation_status === 'MATCHED').length,
    [displayedItems]
  );
  const mismatchCount = useMemo(
    () => displayedItems.filter((r) => r.reconciliation_status === 'MISMATCH').length,
    [displayedItems]
  );
  const activeReservationsTotal = useMemo(
    () => displayedItems.reduce((acc, r) => acc + (Number(r.active_reservations) || 0), 0),
    [displayedItems]
  );

  const handleResetFilters = () => {
    setKeyword('');
    setSelectedShopId('');
    setStatusFilter('');
    setFromDateTime('');
    setToDateTime('');
    setPage(1);
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="p-4 rounded-2xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#0A68FF] border border-blue-100 flex items-center justify-center shrink-0">
            <Boxes className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <div className="text-[13px] font-bold text-slate-900">
              Kiểm tra khớp số liệu tồn kho toàn sàn
            </div>
            <p className="text-[11px] text-slate-500 m-0">
              Theo dõi tính toàn vẹn số lượng hàng đang bán, hàng đang giữ cho đơn và lịch sử biến động kho.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasStepUpAccess ? (
            <button
              type="button"
              onClick={() => setRefreshTick((t) => t + 1)}
              disabled={loading}
              className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-[12px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#0A68FF]' : ''}`}
                aria-hidden="true"
              />
              <span>Làm mới</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsMfaModalOpen(true)}
              className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-[12px] font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>Xác thực 2FA</span>
            </button>
          )}
        </div>
      </div>

      <AdminPageGuide
        title="Mục đích & cách đọc bảng đối soát tồn kho"
        description="Trang này giúp Admin phát hiện sớm các sản phẩm bị sai lệch tồn kho trước khi dẫn đến bán vượt số lượng thực tế hoặc kẹt đơn hàng."
        items={[
          {
            label: 'Tồn hiện tại',
            detail: 'Gồm 2 số: hàng còn có thể bán (Bán) và hàng đang giữ tạm cho đơn chưa hoàn tất (Giữ) tại thời điểm kiểm tra.',
            tone: 'default',
          },
          {
            label: 'Biến động sổ kho',
            detail: 'Tổng cộng dồn mọi lần nhập kho, bán ra, hủy đơn và điều chỉnh. Dữ liệu chuẩn luôn có Tồn hiện tại = Biến động sổ kho.',
            tone: 'positive',
          },
          {
            label: 'Khi trạng thái là Lệch số liệu',
            detail: 'Nghĩa là tồn kho hiện tại không khớp với tổng lịch sử biến động (Chênh lệch ≠ 0). Cần tạm rà soát gian hàng/đơn hàng hoặc báo kỹ thuật kiểm tra.',
            tone: 'warning',
          },
        ]}
      />

      {/* 2FA Gate */}
      {!hasStepUpAccess ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-4 shadow-2xs">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto text-amber-600">
            <ShieldCheck className="w-7 h-7" aria-hidden="true" />
          </div>
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h2 className="text-[17px] font-bold text-slate-900">
              Yêu cầu xác thực 2FA
            </h2>
            <p className="text-[13px] text-slate-500">
              Vui lòng nhập mã xác thực 2FA để mở báo cáo đối soát tồn kho toàn sàn.
            </p>
          </div>
          {error && (
            <div className="max-w-md mx-auto p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[12px] font-semibold">
              {error}
            </div>
          )}
          <button
            type="button"
            onClick={() => setIsMfaModalOpen(true)}
            className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-[13px] font-bold inline-flex items-center gap-2 cursor-pointer shadow-xs"
          >
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            <span>Nhập mã OTP 2FA để mở khóa</span>
          </button>
        </div>
      ) : (
        <>
          {/* Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
              <div className="text-[11px] font-bold uppercase text-slate-500">
                Tổng SKU đối soát
              </div>
              <div className="text-[22px] font-extrabold text-slate-900 mt-1">
                {Number(meta.total || 0).toLocaleString('vi-VN')}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Trang {meta.page || 1}/{Math.max(1, meta.total_pages || 1)}
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
              <div className="text-[11px] font-bold uppercase text-slate-500">
                Khớp sổ cái (trang này)
              </div>
              <div className="text-[22px] font-extrabold text-emerald-600 mt-1">
                {matchedCount.toLocaleString('vi-VN')}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">Chênh lệch = 0</div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
              <div className="text-[11px] font-bold uppercase text-slate-500">
                Lệch dữ liệu (trang này)
              </div>
              <div
                className={`text-[22px] font-extrabold mt-1 ${
                  mismatchCount > 0 ? 'text-rose-600' : 'text-slate-900'
                }`}
              >
                {mismatchCount.toLocaleString('vi-VN')}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">Cần kiểm tra nếu &gt; 0</div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
              <div className="text-[11px] font-bold uppercase text-slate-500">
                Đang giữ đơn (trang này)
              </div>
              <div className="text-[22px] font-extrabold text-blue-600 mt-1">
                {activeReservationsTotal.toLocaleString('vi-VN')}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">Lệnh đang giữ chỗ</div>
            </div>
          </div>

          {/* Filter Card */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
              <div className="relative lg:col-span-2">
                <Search
                  className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setKeyword(nextVal);
                    if (isValidUuid(nextVal.trim()) || isValidUuid(keyword.trim())) {
                      setPage(1);
                    }
                  }}
                  placeholder="Lọc tên shop/SKU (trang hiện tại) hoặc dán UUID SKU để tìm toàn sàn..."
                  aria-label="Lọc tên shop hoặc mã SKU trên trang hiện tại, hoặc nhập UUID SKU để tìm toàn sàn"
                  className="w-full pl-8 pr-7 py-2 border border-slate-200 rounded-xl text-[12px] text-slate-900 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-500"
                />
                {keyword && (
                  <button
                    type="button"
                    onClick={() => {
                      const wasUuid = isValidUuid(keyword.trim());
                      setKeyword('');
                      if (wasUuid) setPage(1);
                    }}
                    aria-label="Xóa từ khóa"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <select
                value={selectedShopId}
                aria-label="Chọn gian hàng"
                onChange={(e) => {
                  setSelectedShopId(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-2 border border-slate-200 rounded-xl text-[12px] font-semibold text-slate-800 bg-white focus:outline-none focus:border-blue-500"
              >
                <option value="">Tất cả gian hàng</option>
                {shopOptions.map((shop) => (
                  <option key={shop.shop_id} value={shop.shop_id}>
                    {shop.shop_name}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                aria-label="Trạng thái đối soát"
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-2 border border-slate-200 rounded-xl text-[12px] font-semibold text-slate-800 bg-white focus:outline-none focus:border-blue-500"
              >
                <option value="">Tất cả trạng thái</option>
                <option value="MATCHED">Khớp số liệu</option>
                <option value="MISMATCH">Lệch số liệu</option>
              </select>

              <input
                type="datetime-local"
                value={fromDateTime}
                onChange={(e) => {
                  setFromDateTime(e.target.value);
                  setPage(1);
                }}
                aria-label="Từ thời điểm"
                title="Từ thời điểm"
                className="px-3 py-2 border border-slate-200 rounded-xl text-[12px] text-slate-800 focus:outline-none focus:border-blue-500"
              />

              <div className="flex items-center gap-2">
                <input
                  type="datetime-local"
                  value={toDateTime}
                  onChange={(e) => {
                    setToDateTime(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Đến thời điểm"
                  title="Đến thời điểm"
                  className="flex-1 min-w-0 px-3 py-2 border border-slate-200 rounded-xl text-[12px] text-slate-800 focus:outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[12px] font-semibold cursor-pointer shrink-0"
                >
                  Đặt lại
                </button>
              </div>
            </div>

            {/* Table Body */}
            <div className="overflow-x-auto">
              {loading ? (
                <div className="p-8 space-y-3 animate-pulse">
                  {[1, 2, 3].map((row) => (
                    <div key={row} className="h-12 bg-slate-100 rounded-xl" />
                  ))}
                </div>
              ) : error ? (
                <div className="p-10 text-center space-y-3">
                  <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto" aria-hidden="true" />
                  <p className="text-[14px] font-bold text-slate-900">Lỗi truy vấn đối soát</p>
                  <p className="text-[13px] text-rose-700 max-w-lg mx-auto">{error}</p>
                  <button
                    type="button"
                    onClick={() => setRefreshTick((t) => t + 1)}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[12px] font-bold cursor-pointer"
                  >
                    Thử lại
                  </button>
                </div>
              ) : displayedItems.length === 0 ? (
                <div className="p-12 text-center space-y-2">
                  <Info className="w-9 h-9 text-slate-300 mx-auto" aria-hidden="true" />
                  <p className="text-[14px] font-bold text-slate-700">
                    Không có bản ghi đối soát nào
                  </p>
                  <p className="text-[12px] text-slate-500">
                    Thử đổi tên shop, mã SKU hoặc trạng thái Khớp / Lệch tồn kho.
                  </p>
                </div>
              ) : (
                <table className="w-full text-left border-collapse text-[12px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px] tracking-wider">
                      <th className="py-3.5 px-5">SKU / Sản phẩm</th>
                      <th className="py-3.5 px-4">Gian hàng</th>
                      <th className="py-3.5 px-4 text-right" title="Số tồn hiện có: Có thể bán / Đang giữ cho đơn">
                        Tồn hiện tại (Bán / Giữ)
                      </th>
                      <th className="py-3.5 px-4 text-right" title="Tổng cộng dồn từ lịch sử nhập, xuất, hủy và điều chỉnh kho">
                        Biến động sổ kho
                      </th>
                      <th className="py-3.5 px-4 text-right">Đơn đang giữ</th>
                      <th className="py-3.5 px-4 text-right">Chênh lệch</th>
                      <th className="py-3.5 px-4 text-center">Kết quả</th>
                      <th className="py-3.5 px-5 text-right">Cập nhật lúc</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {displayedItems.map((row) => {
                      const isMatched = row.reconciliation_status === 'MATCHED';
                      const skuInfo = skuDirectory[row.sku_id];
                      const shopName = shopDirectory[row.shop_id];
                      return (
                        <tr key={`${row.sku_id}-${row.shop_id}`} className="hover:bg-slate-50/60">
                          <td className="py-3.5 px-5">
                            <div className="font-mono font-bold text-slate-900">
                              {skuInfo?.seller_sku || row.sku_id}
                            </div>
                            {skuInfo?.product_title && (
                              <div className="text-[11px] text-slate-600 line-clamp-1">
                                {skuInfo.product_title}
                              </div>
                            )}
                            {skuInfo?.seller_sku && (
                              <div className="text-[10px] font-mono text-slate-400">
                                {row.sku_id}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-slate-800">
                              {shopName || `Shop ${row.shop_id?.slice(0, 8)}...`}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400">
                              {row.shop_id}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-right font-semibold text-slate-900">
                            {Number(row.balance?.available_qty ?? 0).toLocaleString('vi-VN')} /{' '}
                            <span className="text-slate-500">
                              {Number(row.balance?.reserved_qty ?? 0).toLocaleString('vi-VN')}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right font-semibold text-slate-700">
                            {Number(row.movement_sum?.delta_available ?? 0).toLocaleString('vi-VN')} /{' '}
                            <span className="text-slate-500">
                              {Number(row.movement_sum?.delta_reserved ?? 0).toLocaleString('vi-VN')}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right font-semibold text-blue-700">
                            {Number(row.active_reservations ?? 0).toLocaleString('vi-VN')}
                          </td>
                          <td
                            className={`py-3.5 px-4 text-right font-extrabold ${
                              Number(row.difference) === 0 ? 'text-emerald-600' : 'text-rose-600'
                            }`}
                          >
                            {Number(row.difference) > 0 ? `+${row.difference}` : row.difference}
                          </td>
                          <td className="py-3.5 px-4 text-center">
                            {isMatched ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Khớp số liệu</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Lệch số liệu</span>
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-5 text-right text-slate-500">
                            {row.as_of ? new Date(row.as_of).toLocaleString('vi-VN') : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {/* Pagination */}
            {!loading && !error && meta.total > 0 && (
              <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12px] text-slate-600">
                <div>
                  Hiển thị <strong>{displayedItems.length}</strong> / tổng{' '}
                  <strong>{Number(meta.total).toLocaleString('vi-VN')}</strong> dòng đối soát
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={size}
                    aria-label="Số dòng mỗi trang"
                    onChange={(e) => {
                      setSize(Number(e.target.value));
                      setPage(1);
                    }}
                    className="px-2 py-1 border border-slate-200 rounded-lg bg-white text-[12px] font-semibold"
                  >
                    <option value={20}>20 / trang</option>
                    <option value={50}>50 / trang</option>
                    <option value={100}>100 / trang</option>
                  </select>
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    aria-label="Trang trước"
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <span className="font-semibold px-2">
                    Trang {meta.page || page} / {Math.max(1, meta.total_pages || 1)}
                  </span>
                  <button
                    type="button"
                    disabled={page >= (meta.total_pages || 1)}
                    onClick={() => setPage((p) => p + 1)}
                    aria-label="Trang sau"
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      <StepUpMfaModal
        isOpen={isMfaModalOpen}
        onClose={() => setIsMfaModalOpen(false)}
        onSuccess={(token) => {
          setStepUpToken(token || '');
          setStepUpVerified(true);
          setError(null);
          setRefreshTick((t) => t + 1);
        }}
        title="Xác thực 2FA — Đối soát Tồn kho"
        description="Truy vấn đối soát tồn kho yêu cầu xác thực OTP 2FA."
      />
    </div>
  );
}
