import { unwrapApiResponse } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage } from '../../../../../../shared/utils/error-normalizer';

const extractListPayload = (resValue) => {
  const unwrapped = unwrapApiResponse(resValue);
  if (Array.isArray(unwrapped)) return unwrapped;
  if (Array.isArray(unwrapped?.items)) return unwrapped.items;
  return null;
};

/**
 * Evaluate Promise.allSettled results for AdminFinancePage without discarding partial data
 * or silently ignoring rejected requests.
 */
export const evaluateAdminFinanceSettledResults = ({ sumRes, reconRes, setRes }) => {
  const failedSections = [];
  const failedReasons = [];

  let summary = undefined;
  let reconciliation = undefined;
  let settlements = undefined;

  if (sumRes?.status === 'fulfilled') {
    const unwrapped = unwrapApiResponse(sumRes.value);
    if (unwrapped && typeof unwrapped === 'object' && !Array.isArray(unwrapped)) {
      summary = unwrapped;
    } else {
      failedSections.push('tổng quan tài chính');
      failedReasons.push(new Error('INVALID_FINANCE_SUMMARY_PAYLOAD'));
    }
  } else {
    failedSections.push('tổng quan tài chính');
    failedReasons.push(sumRes?.reason);
  }

  if (reconRes?.status === 'fulfilled') {
    const list = extractListPayload(reconRes.value);
    if (list !== null) {
      reconciliation = list;
    } else {
      failedSections.push('đối soát VNPAY');
      failedReasons.push(new Error('INVALID_RECONCILIATION_PAYLOAD'));
    }
  } else {
    failedSections.push('đối soát VNPAY');
    failedReasons.push(reconRes?.reason);
  }

  if (setRes?.status === 'fulfilled') {
    const list = extractListPayload(setRes.value);
    if (list !== null) {
      settlements = list;
    } else {
      failedSections.push('đợt quyết toán');
      failedReasons.push(new Error('INVALID_SETTLEMENTS_PAYLOAD'));
    }
  } else {
    failedSections.push('đợt quyết toán');
    failedReasons.push(setRes?.reason);
  }

  const totalCount = 3;
  if (failedSections.length === 0) {
    return {
      status: 'success',
      summary,
      reconciliation,
      settlements,
      failedSections,
      errorMessage: '',
    };
  }

  if (failedSections.length === totalCount) {
    return {
      status: 'error',
      summary,
      reconciliation,
      settlements,
      failedSections,
      errorMessage: getSafeErrorMessage(
        failedReasons[0],
        'Không thể tải dữ liệu tài chính từ máy chủ. Vui lòng thử lại.'
      ),
    };
  }

  return {
    status: 'partial',
    summary,
    reconciliation,
    settlements,
    failedSections,
    errorMessage: `Chỉ tải được một phần dữ liệu tài chính (không thể tải: ${failedSections.join(', ')}). Dữ liệu hiển thị có thể chưa đầy đủ.`,
  };
};
