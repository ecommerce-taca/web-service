import { useState } from 'react';
import PropTypes from 'prop-types';
import { Copy, Check } from 'lucide-react';

const INELIGIBLE_LABELS = {
  EXPIRED: 'Đã hết hạn',
  NOT_STARTED: 'Chưa đến thời gian áp dụng',
  MIN_ORDER_NOT_MET: 'Chưa đạt đơn tối thiểu',
  USAGE_LIMIT_REACHED: 'Đã hết lượt sử dụng',
  SCOPE_MISMATCH: 'Không áp dụng cho giỏ hàng hiện tại',
  ALREADY_USED: 'Bạn đã sử dụng mã này',
};

const formatCompactVnd = (amount) => {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num >= 1000000 && num % 1000000 === 0) return `${num / 1000000}Tr`;
  if (num >= 1000 && num % 1000 === 0) return `${num / 1000}K`;
  return `${Math.round(num).toLocaleString('vi-VN')}₫`;
};

const VoucherCard = ({ voucher, onCopy }) => {
  const [copied, setCopied] = useState(false);
  const [nowMs] = useState(() => Date.now());
  const expiryRaw = voucher.valid_until || voucher.expires_at || null;
  const expiryMs = expiryRaw ? Date.parse(expiryRaw) : NaN;
  const isExpired =
    voucher.status === 'EXPIRED' ||
    voucher.ineligible_reason === 'EXPIRED' ||
    (Number.isFinite(expiryMs) && expiryMs <= nowMs);
  const isExpiringSoon =
    !isExpired &&
    Number.isFinite(expiryMs) &&
    expiryMs - nowMs <= 7 * 24 * 60 * 60 * 1000;
  const isShop = voucher.provider === 'SHOP' || voucher.scope === 'SHOP';
  const isFreeship = voucher.type === 'SHIPPING' || voucher.scope === 'FREESHIP';
  const isPercent = voucher.discount_type === 'PERCENT' || Boolean(voucher.discount_percent);
  const percentValue = voucher.discount_percent ?? voucher.value;
  const badgeText = isFreeship
    ? isPercent && Number(percentValue) > 0
      ? `Ship -${percentValue}%`
      : 'Freeship'
    : isPercent && Number(percentValue) > 0
      ? `${percentValue}%`
      : formatCompactVnd(voucher.value ?? voucher.discount_amount) || 'Giảm giá';
  const ineligibleText =
    voucher.eligible === false && voucher.ineligible_reason
      ? INELIGIBLE_LABELS[voucher.ineligible_reason] || 'Chưa đủ điều kiện'
      : '';

  const handleCopy = () => {
    if (isExpired) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(voucher.code).catch(() => {});
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
    if (onCopy) onCopy(voucher.code);
  };

  return (
    <div className={`flex bg-white border ${isExpired ? 'border-gray-200 opacity-60' : 'border-[#00cba9] shadow-sm'} rounded-[8px] overflow-hidden relative`}>
      {/* Left part: Decorative ticket edge */}
      <div className={`w-[120px] ${isExpired ? 'bg-gray-400' : (isShop ? 'bg-[#ff9d00]' : isFreeship ? 'bg-emerald-600' : 'bg-[#00cba9]')} text-white flex flex-col justify-center items-center p-3 relative border-r-2 border-dashed border-white`}>
        <div className="absolute -left-2 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-white border border-gray-200"></div>
        
        <span className="text-[19px] font-extrabold leading-tight mb-1 text-center">
          {badgeText}
        </span>
        <span className="text-[12px] text-center font-medium mt-1">
          {isShop ? 'Cửa hàng' : isFreeship ? 'Vận chuyển' : 'Taca'}
        </span>
      </div>

      {/* Right part: Details */}
      <div className="flex-1 p-4 flex flex-col justify-between">
        <div>
          <div className="flex justify-between items-start gap-2 mb-1">
            <h3 className="text-[14px] font-bold text-taca-text-main m-0">{voucher.title}</h3>
            {isShop && voucher.shop_name && (
              <span className="text-[10px] bg-orange-100 text-orange-600 px-2 py-0.5 rounded-sm shrink-0">
                {voucher.shop_name}
              </span>
            )}
          </div>
          <p className="text-[12px] text-taca-text-main font-semibold m-0 mb-1">{voucher.description}</p>
          <p className="text-[11px] text-gray-500 m-0 mb-3">Mã: <span className="font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">{voucher.code}</span></p>
        </div>
        
        <div className="flex justify-between items-end mt-2 gap-2">
          <div>
            {isExpiringSoon && (
              <span className="text-[11px] text-orange-600 bg-orange-50 px-2 py-0.5 rounded-sm block w-fit mb-1">
                Sắp hết hạn
              </span>
            )}
            {ineligibleText && !isExpired && (
              <span className="text-[11px] text-rose-600 bg-rose-50 px-2 py-0.5 rounded-sm block w-fit mb-1">
                {ineligibleText}
              </span>
            )}
            <span className="text-[11px] text-gray-500">
              HSD: {Number.isFinite(expiryMs) ? new Date(expiryMs).toLocaleDateString('vi-VN') : 'Không giới hạn'}
            </span>
          </div>
          <button 
            type="button"
            disabled={isExpired}
            onClick={handleCopy}
            className={`${
              isExpired
                ? 'bg-gray-300 text-gray-600 cursor-not-allowed'
                : copied
                  ? 'bg-emerald-600 text-white'
                  : 'bg-taca-primary hover:bg-taca-primary-hover text-white'
            } text-[12px] font-bold px-3.5 py-1.5 rounded transition-all flex items-center gap-1.5 cursor-pointer shrink-0`}
          >
            {isExpired ? (
              'Đã hết hạn'
            ) : copied ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Đã chép!</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Sao chép</span>
              </>
            )}
          </button>
        </div>
      </div>
      
      {/* Right decorative cutout */}
      <div className="absolute -right-2 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-white border-l border-t border-b border-gray-200"></div>
    </div>
  );
};

VoucherCard.propTypes = {
  voucher: PropTypes.shape({
    id: PropTypes.string.isRequired,
    code: PropTypes.string.isRequired,
    title: PropTypes.string.isRequired,
    description: PropTypes.string.isRequired,
    type: PropTypes.string.isRequired,
    provider: PropTypes.string.isRequired,
    scope: PropTypes.string,
    discount_type: PropTypes.string,
    value: PropTypes.number,
    discount_amount: PropTypes.number,
    eligible: PropTypes.bool,
    ineligible_reason: PropTypes.string,
    shop_name: PropTypes.string,
    status: PropTypes.string.isRequired,
    valid_until: PropTypes.string,
    expires_at: PropTypes.string,
    discount_percent: PropTypes.number
  }).isRequired,
  onCopy: PropTypes.func
};

export default VoucherCard;
