import { unwrapApiResponse } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage } from '../../../../../../shared/utils/error-normalizer';

const isPlainObject = (value) =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * Format an order count safely for UI display without inventing 0 when missing.
 */
export const formatOrderCountText = (orderCount, suffix = 'đơn hàng') => {
  if (orderCount === null || orderCount === undefined || !Number.isFinite(Number(orderCount))) {
    return `— ${suffix}`;
  }
  return `${Number(orderCount).toLocaleString('vi-VN')} ${suffix}`;
};

const extractListPayload = (resValue) => {
  const unwrapped = unwrapApiResponse(resValue);
  if (Array.isArray(unwrapped)) return unwrapped;
  if (Array.isArray(unwrapped?.items)) return unwrapped.items;
  return null;
};

const pickNonEmptyString = (...values) => {
  for (const value of values) {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed) return trimmed;
    }
  }
  return '';
};

export const WALLET_NOT_INITIALIZED_MESSAGE = 'Ví gian hàng chưa được khởi tạo';

/**
 * Nhận diện chính xác lỗi HTTP 404 kèm error.code === 'WALLET_NOT_FOUND' từ payment-wallet-service.
 * Không gom các lỗi 404 khác, 401, 403, 500 hoặc lỗi mạng.
 */
export const isWalletNotInitializedError = (reason) => {
  if (!reason || typeof reason !== 'object') return false;
  const status = reason?.response?.status ?? reason?.status;
  if (Number(status) !== 404) return false;
  const code = reason?.response?.data?.error?.code ?? reason?.normalizedError?.code;
  return typeof code === 'string' && code.trim() === 'WALLET_NOT_FOUND';
};

/**
 * Định dạng số dư ví an toàn: khi ví chưa khởi tạo hoặc null thì hiển thị '—', tuyệt đối không hiển thị '0 ₫'.
 */
export const formatWalletBalances = (wallet, walletNotInitialized = false) => {
  if (walletNotInitialized || !isPlainObject(wallet)) {
    return { available: '—', pending: '—' };
  }
  const formatAmount = (val) => {
    if (val === null || val === undefined || val === '') return '—';
    const num = Number(val);
    if (!Number.isFinite(num)) return '—';
    return `${num.toLocaleString('vi-VN')} ₫`;
  };
  return {
    available: formatAmount(wallet.available_balance),
    pending: formatAmount(wallet.pending_balance),
  };
};

/**
 * Chuẩn hóa bank_summary theo contract BE (bank_name, masked_account, verified),
 * đồng thời giữ tương thích ngược với các field cũ (account_number, account_number_masked, masked_account_number).
 */
export const normalizeBankSummary = (raw) => {
  if (!isPlainObject(raw)) return null;
  const bankName = pickNonEmptyString(raw.bank_name);
  const maskedAccount = pickNonEmptyString(
    raw.masked_account,
    raw.account_number,
    raw.account_number_masked,
    raw.masked_account_number
  );
  if (!bankName && !maskedAccount) return null;
  return {
    ...raw,
    ...(bankName ? { bank_name: bankName } : {}),
    account_number: maskedAccount,
    ...(maskedAccount ? { masked_account: maskedAccount } : {}),
  };
};

/**
 * Evaluate Promise.allSettled results for Seller FinancePage.
 * Distinguishes full success, partial failure (even when only 1 source fails), and total failure,
 * while preserving successfully loaded sections.
 */
export const evaluateSellerFinanceSettledResults = ({
  walletRes,
  revenueRes,
  ledgerRes,
  payoutsRes,
  bankRes,
  ledgerPage = 1,
}) => {
  const failedSections = [];
  const failedKeys = [];
  const failedReasons = [];

  let wallet = undefined;
  let walletNotInitialized = false;
  let revenue = undefined;
  let ledger = undefined;
  let ledgerMeta = undefined;
  let payouts = undefined;
  let bankAccount = undefined;
  let bankShopKycStatus = null;

  if (walletRes?.status === 'fulfilled') {
    const walletData = unwrapApiResponse(walletRes.value);
    if (isPlainObject(walletData)) {
      wallet = walletData;
    } else {
      failedKeys.push('wallet');
      failedSections.push('thông tin ví');
      failedReasons.push(new Error('INVALID_WALLET_PAYLOAD'));
    }
  } else if (isWalletNotInitializedError(walletRes?.reason)) {
    wallet = null;
    walletNotInitialized = true;
    failedKeys.push('wallet');
    failedReasons.push(walletRes?.reason);
  } else {
    failedKeys.push('wallet');
    failedSections.push('thông tin ví');
    failedReasons.push(walletRes?.reason);
  }

  if (revenueRes?.status === 'fulfilled') {
    const revenueData = unwrapApiResponse(revenueRes.value);
    if (isPlainObject(revenueData)) {
      revenue = revenueData;
    } else {
      failedKeys.push('revenue');
      failedSections.push('báo cáo doanh thu');
      failedReasons.push(new Error('INVALID_REVENUE_PAYLOAD'));
    }
  } else {
    failedKeys.push('revenue');
    failedSections.push('báo cáo doanh thu');
    failedReasons.push(revenueRes?.reason);
  }

  if (ledgerRes?.status === 'fulfilled') {
    const ledgerVal = ledgerRes.value;
    const ledgerList = extractListPayload(ledgerVal);
    if (ledgerList !== null) {
      ledger = ledgerList;
      const metaObj = ledgerVal?.meta || {};
      const total = Number(metaObj.total ?? ledgerList.length) || 0;
      ledgerMeta = {
        page: Number(metaObj.page) || ledgerPage,
        size: Number(metaObj.size) || 20,
        total,
        total_pages: Math.max(1, Number(metaObj.total_pages) || Math.ceil(total / 20) || 1),
      };
    } else {
      failedKeys.push('ledger');
      failedSections.push('sổ cái giao dịch');
      failedReasons.push(new Error('INVALID_LEDGER_PAYLOAD'));
    }
  } else {
    failedKeys.push('ledger');
    failedSections.push('sổ cái giao dịch');
    failedReasons.push(ledgerRes?.reason);
  }

  if (payoutsRes?.status === 'fulfilled') {
    const payoutList = extractListPayload(payoutsRes.value);
    if (payoutList !== null) {
      payouts = payoutList;
    } else {
      failedKeys.push('payouts');
      failedSections.push('lịch sử quyết toán');
      failedReasons.push(new Error('INVALID_PAYOUTS_PAYLOAD'));
    }
  } else {
    failedKeys.push('payouts');
    failedSections.push('lịch sử quyết toán');
    failedReasons.push(payoutsRes?.reason);
  }

  if (bankRes?.status === 'fulfilled') {
    const shopData = unwrapApiResponse(bankRes.value);
    if (!isPlainObject(shopData)) {
      failedKeys.push('bank');
      failedSections.push('thông tin ngân hàng');
      failedReasons.push(new Error('INVALID_SHOP_PROFILE_PAYLOAD'));
    } else {
      bankShopKycStatus = shopData.kyc_status || null;
      const rawBank = 'bank_summary' in shopData ? shopData.bank_summary : shopData;
      const normalizedBank = normalizeBankSummary(rawBank);
      if (normalizedBank) {
        bankAccount = normalizedBank;
      }
    }
  } else {
    failedKeys.push('bank');
    failedSections.push('thông tin ngân hàng');
    failedReasons.push(bankRes?.reason);
  }

  const totalCount = 5;
  const issueCount = failedKeys.length;
  if (issueCount === 0) {
    return {
      status: 'success',
      wallet,
      walletNotInitialized,
      revenue,
      ledger,
      ledgerMeta,
      payouts,
      bankAccount,
      bankShopKycStatus,
      failedKeys,
      failedSections,
      errorMessage: '',
    };
  }

  if (failedSections.length === totalCount) {
    return {
      status: 'error',
      wallet,
      walletNotInitialized,
      revenue,
      ledger,
      ledgerMeta,
      payouts,
      bankAccount,
      bankShopKycStatus,
      failedKeys,
      failedSections,
      errorMessage: getSafeErrorMessage(
        failedReasons[0],
        'Không thể tải dữ liệu tài chính từ máy chủ. Vui lòng thử lại.'
      ),
    };
  }

  if (walletNotInitialized && failedSections.length === 0) {
    return {
      status: 'partial',
      wallet,
      walletNotInitialized,
      revenue,
      ledger,
      ledgerMeta,
      payouts,
      bankAccount,
      bankShopKycStatus,
      failedKeys,
      failedSections,
      errorMessage: `${WALLET_NOT_INITIALIZED_MESSAGE}. Số dư ví sẽ hiển thị sau khi hệ thống hoàn tất khởi tạo ví cho gian hàng.`,
    };
  }

  if (walletNotInitialized) {
    return {
      status: 'partial',
      wallet,
      walletNotInitialized,
      revenue,
      ledger,
      ledgerMeta,
      payouts,
      bankAccount,
      bankShopKycStatus,
      failedKeys,
      failedSections,
      errorMessage: `${WALLET_NOT_INITIALIZED_MESSAGE}. Đồng thời không thể tải: ${failedSections.join(', ')}. Vui lòng thử lại để đồng bộ đầy đủ.`,
    };
  }

  return {
    status: 'partial',
    wallet,
    walletNotInitialized,
    revenue,
    ledger,
    ledgerMeta,
    payouts,
    bankAccount,
    bankShopKycStatus,
    failedKeys,
    failedSections,
    errorMessage: `Chỉ tải được một phần dữ liệu tài chính (không thể tải: ${failedSections.join(', ')}). Vui lòng thử lại để đồng bộ đầy đủ.`,
  };
};
