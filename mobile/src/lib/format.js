/**
 * Bộ helper định dạng hiển thị thống nhất (CONTENT-01)
 * - Tiền tệ luôn dùng dấu chấm phân tách hàng nghìn + ký hiệu 'đ' liền sau.
 * - Ngày tháng: DD/MM/YYYY.
 */

export const formatPriceVnd = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return 'Liên hệ';
  return `${Math.round(numeric).toLocaleString('vi-VN')}đ`;
};

/** Định dạng tiền tệ cho giỏ hàng, checkout, vận chuyển, thuế và đơn hàng (giá trị 0 hiển thị 0đ). */
export const formatCurrencyVnd = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return '0đ';
  return `${Math.round(numeric).toLocaleString('vi-VN')}đ`;
};

export const formatSoldCount = (count) => {
  const numeric = Number(count);
  if (!Number.isFinite(numeric) || numeric <= 0) return 'Mới mở bán';
  if (numeric >= 1000) {
    return `Đã bán ${(numeric / 1000).toFixed(1).replace('.', ',')}k`;
  }
  return `Đã bán ${numeric}`;
};

export const formatCompactNumber = (count) => {
  const numeric = Number(count);
  if (!Number.isFinite(numeric) || numeric <= 0) return '0';
  if (numeric >= 1000) {
    return `${(numeric / 1000).toFixed(1).replace('.', ',')}k`;
  }
  return String(numeric);
};

export const formatDateVi = (isoString) => {
  if (!isoString) return '';
  const raw = String(isoString).trim();
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (dateOnlyMatch) {
    return `${dateOnlyMatch[3]}/${dateOnlyMatch[2]}/${dateOnlyMatch[1]}`;
  }
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return '';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

export const formatDateTimeVi = (isoString) => {
  if (!isoString) return '';
  const raw = String(isoString).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return formatDateVi(raw);
  }
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return '';
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${min} · ${formatDateVi(date.toISOString())}`;
};

export const getProductTagBg = (tag) => {
  if (tag === 'MALL') return 'bg-taca-buyer';
  if (tag === 'HOT') return 'bg-amber-600';
  if (tag === 'NEW') return 'bg-taca-success';
  return 'bg-taca-sale';
};
