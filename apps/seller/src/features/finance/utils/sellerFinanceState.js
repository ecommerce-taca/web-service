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
  let revenue = undefined;
  let ledger = undefined;
  let ledgerMeta = undefined;
  let payouts = undefined;
  let bankAccount = undefined;

  if (walletRes?.status === 'fulfilled') {
    const walletData = unwrapApiResponse(walletRes.value);
    if (isPlainObject(walletData)) {
      wallet = walletData;
    } else {
      failedKeys.push('wallet');
      failedSections.push('thông tin ví');
      failedReasons.push(new Error('INVALID_WALLET_PAYLOAD'));
    }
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
      const bankSummary = shopData.bank_summary || shopData;
      if (
        isPlainObject(bankSummary) &&
        (bankSummary.bank_name ||
          bankSummary.account_number ||
          bankSummary.account_number_masked ||
          bankSummary.masked_account_number)
      ) {
        bankAccount = {
          ...bankSummary,
          account_number:
            bankSummary.account_number ||
            bankSummary.account_number_masked ||
            bankSummary.masked_account_number ||
            '',
        };
      }
    }
  } else {
    failedKeys.push('bank');
    failedSections.push('thông tin ngân hàng');
    failedReasons.push(bankRes?.reason);
  }

  const totalCount = 5;
  if (failedSections.length === 0) {
    return {
      status: 'success',
      wallet,
      revenue,
      ledger,
      ledgerMeta,
      payouts,
      bankAccount,
      failedKeys,
      failedSections,
      errorMessage: '',
    };
  }

  if (failedSections.length === totalCount) {
    return {
      status: 'error',
      wallet,
      revenue,
      ledger,
      ledgerMeta,
      payouts,
      bankAccount,
      failedKeys,
      failedSections,
      errorMessage: getSafeErrorMessage(
        failedReasons[0],
        'Không thể tải dữ liệu tài chính từ máy chủ. Vui lòng thử lại.'
      ),
    };
  }

  return {
    status: 'partial',
    wallet,
    revenue,
    ledger,
    ledgerMeta,
    payouts,
    bankAccount,
    failedKeys,
    failedSections,
    errorMessage: `Chỉ tải được một phần dữ liệu tài chính (không thể tải: ${failedSections.join(', ')}). Vui lòng thử lại để đồng bộ đầy đủ.`,
  };
};
