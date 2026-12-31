import { useState, useEffect } from 'react';
import PropTypes from 'prop-types';
import { Copy, Check, Ticket } from 'lucide-react';
import { useToast } from '@taca/ui-components';
import { voucherApi } from '../../account/services/voucher.api';
import { isCancellation } from '../../../../../../shared/utils/error-normalizer';

const formatVoucherTitle = (v) => {
  if (v.title) return v.title;
  if (v.discount_type === 'PERCENT') {
    const cap = Number(v.max_discount ?? v.max_discount_amount ?? 0);
    const capText = cap > 0 ? ` tối đa ${cap.toLocaleString('vi-VN')} ₫` : '';
    return `Giảm ${v.value || 0}%${capText}${v.min_order ? ` · Đơn từ ${Number(v.min_order).toLocaleString('vi-VN')} ₫` : ''}`;
  }
  const amount = Number(v.value ?? v.discount_amount ?? 0);
  if (amount > 0) {
    return `Giảm ${amount.toLocaleString('vi-VN')} ₫${v.min_order ? ` · Đơn từ ${Number(v.min_order).toLocaleString('vi-VN')} ₫` : ''}`;
  }
  return v.code || 'Voucher cửa hàng';
};

const ShopVouchers = ({ shopId = '' }) => {
  const { toast } = useToast();
  const [vouchers, setVouchers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState(null);

  useEffect(() => {
    if (!shopId) {
      return;
    }
    let isMounted = true;
    const timer = setTimeout(() => {
      if (!isMounted) return;
      setLoading(true);
      voucherApi
        .getVouchers({ scope: 'SHOP', shop_id: shopId, status: 'AVAILABLE' })
        .then((res) => {
          if (!isMounted) return;
          const list = Array.isArray(res?.data?.data)
            ? res.data.data
            : Array.isArray(res?.data?.items)
              ? res.data.items
              : Array.isArray(res?.data)
                ? res.data
                : [];
          setVouchers(list);
        })
        .catch((err) => {
          if (!isMounted || isCancellation(err)) return;
          setVouchers([]);
        })
        .finally(() => {
          if (isMounted) setLoading(false);
        });
    }, 0);

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [shopId]);

  const handleCopyCode = (voucher) => {
    const code = voucher.code || '';
    if (!code) return;
    navigator.clipboard?.writeText(code).catch(() => {});
    const id = voucher.voucher_id || voucher.id || code;
    setCopiedId(id);
    toast.success(`Đã sao chép mã voucher ${code}. Dán vào bước Thanh toán để áp dụng.`);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
  };

  if (!loading && vouchers.length === 0) {
    return null;
  }

  return (
    <div className="bg-white p-4 sm:p-6 border border-taca-border rounded-card flex flex-col gap-brand-4 mb-6 shadow-brand">
      <div className="flex items-center gap-2">
        <Ticket className="w-4 h-4 text-taca-primary" aria-hidden="true" />
        <h2 className="text-[16px] font-bold text-taca-text-main uppercase m-0">VOUCHER CỬA HÀNG</h2>
      </div>

      {loading ? (
        <div className="flex gap-3 overflow-hidden">
          {[1, 2, 3].map((i) => (
            <div key={i} className="w-[280px] h-[64px] rounded-control bg-slate-100 animate-pulse shrink-0" />
          ))}
        </div>
      ) : (
        <div className="flex gap-3 sm:gap-4 overflow-x-auto pb-2 scrollbar-hide">
          {vouchers.map((voucher) => {
            const id = voucher.voucher_id || voucher.id || voucher.code;
            const isCopied = copiedId === id;
            return (
              <div
                key={id}
                className="flex-shrink-0 flex items-center justify-between border border-taca-border rounded-control bg-taca-primary-light/40 w-[280px] sm:w-[300px] min-h-[64px] px-4 py-2 gap-2"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-bold text-taca-text-main truncate">
                    {formatVoucherTitle(voucher)}
                  </div>
                  {voucher.code && (
                    <div className="text-[11px] font-mono font-bold text-taca-primary mt-0.5">
                      {voucher.code}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyCode(voucher)}
                  className="text-[12px] font-bold text-white hover:bg-taca-primary-hover px-3 py-2 bg-taca-primary border border-taca-primary rounded-control cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30 shrink-0 inline-flex items-center gap-1"
                >
                  {isCopied ? (
                    <>
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Đã chép</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Sao chép</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

ShopVouchers.propTypes = {
  shopId: PropTypes.string,
};

export default ShopVouchers;
