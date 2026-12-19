import { useState, useEffect } from 'react';
import PropTypes from 'prop-types';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  BadgePercent,
  RotateCcw,
  Star,
  ArrowRight,
  Store,
} from 'lucide-react';
import { AlertBanner, Button } from '@taca/ui-components';
import { shopApi } from '../../shops/services/shop.api';
import { extractVerifiedMallShops } from '../../shops/utils/mallShops';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const OfficialShops = ({ fetchMallShops = shopApi.getMallShops }) => {
  const [shops, setShops] = useState([]);
  const [supported, setSupported] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    let isMounted = true;
    const timer = setTimeout(() => {
      if (!isMounted) return;
      setLoading(true);
      setError('');

      Promise.resolve(fetchMallShops())
        .then((res) => {
          if (!isMounted) return;
          const isSupported = res?.supported !== false;
          const rawList = Array.isArray(res?.shops)
            ? res.shops
            : Array.isArray(res?.data)
              ? res.data
              : [];
          const verified = extractVerifiedMallShops(rawList, 6);
          setSupported(isSupported);
          setShops(verified);
          setLoading(false);
        })
        .catch((err) => {
          if (!isMounted || isCancellation(err)) return;
          setError(getSafeErrorMessage(err, 'Không thể tải danh sách gian hàng Mall lúc này.'));
          setShops([]);
          setLoading(false);
        });
    }, 0);

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [fetchMallShops, retryNonce]);

  // Nếu Backend chưa hỗ trợ API Mall hoặc chưa có shop Mall hợp lệ nào, ẩn section thay vì hiển thị dữ liệu giả
  if (!loading && !error && (!supported || shops.length === 0)) {
    return null;
  }

  return (
    <section
      className="relative rounded-panel border border-taca-border bg-white p-4 shadow-brand sm:p-6"
      aria-label="Gian hàng Mall chính hãng"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 border-b border-slate-100">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <span className="px-2.5 py-0.5 rounded-md bg-rose-600 text-white font-black text-[11px] uppercase tracking-wider shadow-xs">
              MALL
            </span>
            <h2 className="text-[18px] font-black text-slate-900 uppercase tracking-tight m-0">
              THƯƠNG HIỆU CHÍNH HÃNG 100%
            </h2>
          </div>
          <p className="text-[12px] text-slate-500 font-medium m-0 flex items-center gap-4 flex-wrap">
            <span className="flex items-center gap-1.5 font-semibold text-taca-primary">
              <ShieldCheck className="w-4 h-4 text-taca-primary shrink-0" />
              Cam kết 100% hàng thật
            </span>
            <span className="text-slate-300 hidden sm:inline">•</span>
            <span className="flex items-center gap-1.5 text-amber-700 font-semibold">
              <BadgePercent className="w-4 h-4 text-amber-500 shrink-0" />
              Hoàn tiền 111% nếu giả
            </span>
            <span className="text-slate-300 hidden sm:inline">•</span>
            <span className="flex items-center gap-1.5 text-emerald-700 font-semibold">
              <RotateCcw className="w-4 h-4 text-emerald-600 shrink-0" />
              Đổi trả miễn phí 15 ngày
            </span>
          </p>
        </div>

        <Link
          to="/search"
          className="group flex items-center gap-1 whitespace-nowrap text-[12px] font-bold text-taca-primary no-underline transition-colors hover:text-taca-primary-hover"
        >
          <span>Khám phá gian hàng</span>
          <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
        </Link>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-5">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-[88px] rounded-panel border border-taca-border bg-slate-50 animate-pulse"
            />
          ))}
        </div>
      ) : error ? (
        <div className="mt-5">
          <AlertBanner
            variant="error"
            title="Không thể tải gian hàng Mall"
            message={error}
            action={(
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRetryNonce((n) => n + 1)}
              >
                Thử lại
              </Button>
            )}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-5">
          {shops.map((shop) => (
            <Link
              key={shop.id}
              to={shop.url}
              className="group flex cursor-pointer items-center gap-3.5 rounded-panel border border-taca-border bg-white p-3.5 no-underline shadow-brand transition-all duration-300 hover:-translate-y-0.5 hover:border-taca-primary hover:bg-taca-surface hover:shadow-brand-lg"
            >
              {/* Logo thật hoặc icon mặc định */}
              {shop.logoUrl ? (
                <img
                  src={shop.logoUrl}
                  alt={shop.name}
                  width={56}
                  height={56}
                  loading="lazy"
                  decoding="async"
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.style.display = 'none';
                  }}
                  className="w-14 h-14 rounded-2xl object-cover border border-taca-border flex-shrink-0 group-hover:scale-105 transition-transform"
                />
              ) : (
                <div className="w-14 h-14 rounded-2xl bg-slate-100 flex items-center justify-center flex-shrink-0 border border-taca-border text-taca-primary">
                  <Store className="w-6 h-6" aria-hidden="true" />
                </div>
              )}

              {/* Info thật từ Backend */}
              <div className="flex flex-col flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[13px] font-extrabold text-taca-text-main transition-colors group-hover:text-taca-primary">
                    {shop.name}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[9px] font-bold uppercase shrink-0">
                    {shop.mallTypeLabel}
                  </span>
                </div>
                {shop.description && (
                  <span className="text-[11px] text-taca-text-muted line-clamp-1 mt-0.5">
                    {shop.description}
                  </span>
                )}
                {(shop.rating !== null || shop.followerCount !== null) && (
                  <div className="flex items-center gap-2 mt-1 text-[10px] text-slate-500 font-medium">
                    {shop.rating !== null && (
                      <span className="text-amber-500 font-bold flex items-center gap-0.5">
                        <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                        {shop.rating.toFixed(1)}
                      </span>
                    )}
                    {shop.rating !== null && shop.followerCount !== null && <span>•</span>}
                    {shop.followerCount !== null && (
                      <span>{shop.followerCount.toLocaleString('vi-VN')} người theo dõi</span>
                    )}
                  </div>
                )}
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
};

OfficialShops.propTypes = {
  fetchMallShops: PropTypes.func,
};

export default OfficialShops;
