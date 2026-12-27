import { useState, useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { Modal } from '@taca/ui-components';
import { X, CheckCircle2, AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import { reviewKyc, getKycDetail } from '../../../services/admin-kyc.api';
import StepUpMfaModal from '../../../components/common/StepUpMfaModal';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const isUnavailableDownloadUrl = (rawUrl) => {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return true;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return true;
    }
    if (!isMockMode()) {
      const host = parsed.hostname.toLowerCase();
      if (host === 'storage.example' || host.endsWith('.storage.example')) {
        return true;
      }
    }
    return false;
  } catch {
    return true;
  }
};

const getDocumentAccessState = (doc) => {
  const status = String(doc?.status || '').toUpperCase();
  if (status === 'UPLOADING') {
    return 'uploading';
  }
  if (status === 'DELETED') {
    return 'unavailable';
  }
  if (isUnavailableDownloadUrl(doc?.download_url)) {
    return 'unavailable';
  }
  if (doc?.download_expires_at) {
    const expiresMs = Date.parse(doc.download_expires_at);
    if (!Number.isNaN(expiresMs) && expiresMs <= Date.now()) {
      return 'expired';
    }
  }
  return 'ready';
};

const QUICK_REASONS = [
  'Ảnh CMND/CCCD hoặc ĐKKD bị mờ, không rõ nét.',
  'Thông tin đại diện pháp luật không trùng khớp với giấy tờ.',
  'Mã số thuế không hợp lệ hoặc đã ngừng hoạt động.',
  'Tài khoản ngân hàng không chính chủ hoặc không khớp doanh nghiệp.',
];

const KYC_DOC_TYPE_LABELS_VI = {
  BUSINESS_REGISTRATION: 'Giấy phép ĐKKD / Hộ kinh doanh',
  TAX_CERTIFICATE: 'Giấy chứng nhận mã số thuế',
  BANK_STATEMENT: 'Sao kê tài khoản ngân hàng',
  AUTHORIZATION_LETTER: 'Giấy ủy quyền',
};

const KYC_STATUS_LABELS_VI = {
  PENDING: 'Chờ duyệt',
  NEEDS_INFO: 'Cần bổ sung',
  APPROVED: 'Đã phê duyệt',
  REJECTED: 'Đã từ chối',
  EXPIRED: 'Đã hết hạn',
};

export default function KycReviewModal({ isOpen, onClose, item, onDecisionSuccess }) {
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const reasonRef = useRef(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isMfaOpen, setIsMfaOpen] = useState(false);
  const [mfaChallengeId, setMfaChallengeId] = useState('');
  const [pendingDecision, setPendingDecision] = useState('REJECTED');

  const shopId = item?.shop_id;
  const hasFullData = Boolean(item?.tax_code_masked && item?.documents?.length > 0);
  const [loadingDetail, setLoadingDetail] = useState(() => !hasFullData);
  const [detailError, setDetailError] = useState('');
  const [detailReloadKey, setDetailReloadKey] = useState(0);
  const [forceRefresh, setForceRefresh] = useState(false);
  const [detail, setDetail] = useState(null);

  const handleRefreshDetail = () => {
    setLoadingDetail(true);
    setDetailError('');
    setForceRefresh(true);
    setDetailReloadKey((v) => v + 1);
  };

  useEffect(() => {
    if (!isOpen || !shopId || (hasFullData && !forceRefresh)) return;

    let ignore = false;
    const controller = new AbortController();
    getKycDetail(shopId, { signal: controller.signal })
      .then((res) => {
        if (!ignore && res?.data) {
          const shop = res.data.shop || {};
          const kycCase = res.data.kyc_case || {};
          setDetail({
            ...item,
            shop_name: shop.name || item.shop_name,
            business_name: shop.business_name || item.business_name,
            tax_code_masked: shop.tax_code_masked || item.tax_code_masked || '---',
            status: kycCase.status || item.status,
            documents: kycCase.documents || item.documents || [],
            legal_rep: kycCase.legal_rep || item.legal_rep,
            address: kycCase.address || item.address,
            bank_account: kycCase.bank_account || item.bank_account,
            risk_level: kycCase.risk_level ?? item.risk_level,
            risk_signal: kycCase.risk_signal || item.risk_signal,
          });
          setDetailError('');
        }
      })
      .catch((err) => {
        if (ignore || isCancellation(err)) return;
        setDetailError(
          getSafeErrorMessage(err, 'Không thể tải đầy đủ chi tiết chứng từ KYC. Vui lòng thử lại.')
        );
      })
      .finally(() => {
        if (!ignore) {
          setLoadingDetail(false);
          setForceRefresh(false);
        }
      });

    return () => {
      ignore = true;
      controller.abort();
    };
  }, [isOpen, shopId, hasFullData, forceRefresh, item, detailReloadKey]);

  if (!isOpen || !item) return null;

  const effectiveItem = detail || item;
  const effectiveStatus = effectiveItem.status || 'PENDING';
  const canReviewDecision = effectiveStatus === 'PENDING';

  const executeDecision = async (decision, stepUpToken = '') => {
    setLoading(true);
    setErrorMessage('');
    setReasonError('');
    try {
      const trimmedReason = reason.trim();
      const effectiveReason =
        trimmedReason ||
        (decision === 'APPROVED' ? 'Hồ sơ và tài liệu đầy đủ, hợp lệ.' : '');

      await reviewKyc(
        item.shop_id,
        {
          decision,
          reason: effectiveReason,
        },
        stepUpToken
      );
      if (onDecisionSuccess) onDecisionSuccess(item.shop_id, decision);
      if (onClose) onClose();
    } catch (err) {
      if (!isCancellation(err)) {
        const status = err?.response?.status;
        const errCode = String(err?.response?.data?.error?.code || err?.normalizedError?.code || '').toUpperCase();
        if (!stepUpToken && (status === 428 || errCode.includes('MFA_REQUIRED'))) {
          const cid = err?.response?.data?.error?.details?.challenge_id || '';
          setMfaChallengeId(cid);
          setPendingDecision(decision);
          setIsMfaOpen(true);
          return;
        }
        setErrorMessage(
          getSafeErrorMessage(err, 'Có lỗi xảy ra khi thực hiện quyết định KYC.')
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleDecision = (decision) => {
    if (!canReviewDecision) {
      setErrorMessage('Chỉ hồ sơ đang ở trạng thái Chờ duyệt mới có thể thẩm định.');
      return;
    }

    const trimmedReason = reason.trim();
    if (decision === 'NEEDS_INFO' || decision === 'REJECTED') {
      if (trimmedReason.length < 10) {
        setReasonError(
          decision === 'REJECTED'
            ? 'Vui lòng nhập lý do từ chối tối thiểu 10 ký tự trước khi xác thực 2FA.'
            : 'Vui lòng nhập lý do yêu cầu bổ sung tối thiểu 10 ký tự để người bán khắc phục.'
        );
        setErrorMessage('');
        reasonRef.current?.focus();
        return;
      }
      if (trimmedReason.length > 1000) {
        setReasonError('Lý do thẩm định không được vượt quá 1.000 ký tự.');
        setErrorMessage('');
        reasonRef.current?.focus();
        return;
      }
    } else if (trimmedReason.length > 1000) {
      setReasonError('Ghi chú thẩm định không được vượt quá 1.000 ký tự.');
      setErrorMessage('');
      reasonRef.current?.focus();
      return;
    }

    setReasonError('');

    if (decision === 'REJECTED') {
      setPendingDecision('REJECTED');
      setIsMfaOpen(true);
      return;
    }

    executeDecision(decision);
  };

  const getRiskBadge = (level) => {
    if (!level) return null;
    switch (level) {
      case 'HIGH':
        return (
          <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-rose-100 text-rose-700 border border-rose-200">
            Rủi ro cao
          </span>
        );
      case 'MEDIUM':
        return (
          <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-amber-100 text-amber-800 border border-amber-200">
            Rủi ro trung bình
          </span>
        );
      case 'LOW':
        return (
          <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">
            Rủi ro thấp
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <>
      <Modal
        isOpen={isOpen && Boolean(effectiveItem)}
        onClose={onClose}
        title={`Thẩm định KYC · ${effectiveItem?.shop_name || ''}`}
        width="max-w-[680px]"
        hideHeader
        hideCloseButton
      >
        <div className="-m-4 flex flex-col max-h-[88vh] overflow-hidden">
        {/* Modal Header matching Penpot */}
        <div className="p-6 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h2 className="text-[17px] font-black text-slate-900 uppercase tracking-tight">
              Thẩm định KYC · {effectiveItem.shop_name}
            </h2>
            {loadingDetail ? (
              <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 flex items-center gap-1">
                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                Đang nạp hồ sơ...
              </span>
            ) : (
              getRiskBadge(effectiveItem.risk_level)
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer"
            aria-label="Đóng cửa sổ duyệt"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="p-6 space-y-6 overflow-y-auto text-[13px]">
          {detailError && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-[12px] text-amber-900 flex items-center justify-between gap-3">
              <span>{detailError}</span>
              <button
                type="button"
                onClick={() => {
                  setLoadingDetail(true);
                  setDetailError('');
                  setDetailReloadKey((v) => v + 1);
                }}
                className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold shrink-0 cursor-pointer"
              >
                Thử lại
              </button>
            </div>
          )}

          {errorMessage && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-[12px] text-rose-700 font-medium">
              {errorMessage}
            </div>
          )}

          {!canReviewDecision && (
            <div className="p-3 bg-slate-100 border border-slate-200 rounded-xl text-[12px] text-slate-700 font-medium">
              Hồ sơ này đang ở trạng thái{' '}
              <strong>{KYC_STATUS_LABELS_VI[effectiveStatus] || effectiveStatus}</strong>. Chỉ hồ sơ ở trạng thái Chờ duyệt mới có thể phê duyệt, yêu cầu bổ sung hoặc từ chối.
            </div>
          )}

          {/* Legal Profile Grid */}
          <div className="space-y-3 bg-slate-50/70 p-4 rounded-2xl border border-slate-200/80">
            <div className="grid grid-cols-3 gap-2 py-1.5 border-b border-slate-200/60">
              <span className="text-slate-500 font-bold">Pháp nhân</span>
              <span className="col-span-2 font-bold text-slate-900">{effectiveItem.business_name || effectiveItem.business_type}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 py-1.5 border-b border-slate-200/60">
              <span className="text-slate-500 font-bold">Mã số thuế</span>
              <span className="col-span-2 font-mono font-bold text-slate-900">{effectiveItem.tax_code_masked || effectiveItem.tax_code || '---'}</span>
            </div>
            {effectiveItem.legal_rep && (
              <div className="grid grid-cols-3 gap-2 py-1.5 border-b border-slate-200/60">
                <span className="text-slate-500 font-bold">Đại diện</span>
                <span className="col-span-2 font-bold text-slate-900">{effectiveItem.legal_rep}</span>
              </div>
            )}
            {effectiveItem.address && (
              <div className="grid grid-cols-3 gap-2 py-1.5 border-b border-slate-200/60">
                <span className="text-slate-500 font-bold">Địa chỉ</span>
                <span className="col-span-2 text-slate-800">{effectiveItem.address}</span>
              </div>
            )}
            {effectiveItem.bank_account && (
              <div className="grid grid-cols-3 gap-2 py-1.5">
                <span className="text-slate-500 font-bold">Ngân hàng</span>
                <span className="col-span-2 font-medium text-slate-900">{effectiveItem.bank_account}</span>
              </div>
            )}
          </div>

                    {/* Documents Section */}
          <div>
            <div className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider mb-3">
              TÀI LIỆU
            </div>

            <div className="space-y-2">
              {effectiveItem.documents && effectiveItem.documents.length > 0 ? (
                effectiveItem.documents.map((doc) => {
                  const accessState = getDocumentAccessState(doc);
                  const isReady = accessState === 'ready';

                  return (
                    <div
                      key={doc.id}
                      className="flex items-center justify-between gap-3 p-3 bg-white border border-slate-200 rounded-xl hover:border-slate-300 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 truncate">
                        {isReady ? (
                          <CheckCircle2
                            className="w-4 h-4 text-emerald-600 shrink-0"
                            aria-hidden="true"
                          />
                        ) : (
                          <AlertTriangle
                            className="w-4 h-4 text-amber-600 shrink-0"
                            aria-hidden="true"
                          />
                        )}

                        <span className="font-semibold text-slate-800 truncate">
                          {doc.original_file_name ||
                            doc.title ||
                            doc.file_name ||
                            KYC_DOC_TYPE_LABELS_VI[doc.document_type] ||
                            'Tài liệu pháp lý'}
                        </span>
                      </div>

                      {accessState === 'ready' ? (
                        <a
                          href={doc.download_url}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[12px] font-bold rounded-lg transition-colors shrink-0"
                        >
                          Xem
                        </a>
                      ) : accessState === 'expired' ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            role="status"
                            className="px-2.5 py-1 bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold rounded-lg"
                          >
                            Liên kết hết hạn
                          </span>

                          <button
                            type="button"
                            disabled={loadingDetail}
                            onClick={handleRefreshDetail}
                            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold rounded-lg transition-colors inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`w-3 h-3 ${loadingDetail ? 'animate-spin' : ''}`}
                              aria-hidden="true"
                            />
                            <span>Làm mới</span>
                          </button>
                        </div>
                      ) : accessState === 'uploading' ? (
                        <span
                          role="status"
                          className="px-3 py-1 bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold rounded-lg shrink-0"
                        >
                          Chưa hoàn tất tải lên
                        </span>
                      ) : (
                        <span
                          role="status"
                          className="px-3 py-1 bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold rounded-lg shrink-0"
                        >
                          Chưa thể xem tài liệu
                        </span>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="text-slate-400 italic text-[12px]">
                  Không có tài liệu đính kèm.
                </div>
              )}
            </div>
          </div>
          {effectiveItem.risk_signal && (
            <div className="p-3.5 bg-amber-50/80 border border-amber-200 rounded-2xl flex items-start gap-2.5 text-amber-900 text-[12px] leading-relaxed">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <span className="font-bold">Tín hiệu: </span>
                <span>{effectiveItem.risk_signal.replace(/^Tín hiệu:\s*/, '')}</span>
              </div>
            </div>
          )}

          {/* Reason Input Field */}
          {canReviewDecision && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="kyc-reason-textarea" className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Lý do hoặc ghi chú thẩm định (Bắt buộc ≥ 10 ký tự khi Yêu cầu bổ sung / Từ chối):
                </label>
                <span className="text-[11px] font-semibold text-slate-400">
                  {reason.trim().length} / 1000 ký tự
                </span>
              </div>
              <textarea
                id="kyc-reason-textarea"
                ref={reasonRef}
                rows={3}
                maxLength={1000}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (reasonError) setReasonError('');
                  if (errorMessage) setErrorMessage('');
                }}
                placeholder="Nhập ghi chú hoặc lý do cần bổ sung / từ chối (tối thiểu 10 ký tự)..."
                aria-invalid={Boolean(reasonError)}
                className={`w-full px-3.5 py-2.5 border rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none text-[12px] transition-colors ${
                  reasonError
                    ? 'border-rose-400 focus:border-rose-500 focus:ring-1 focus:ring-rose-200 bg-rose-50/20'
                    : 'border-slate-300 focus:border-[#0A68FF]'
                }`}
              />
              {reasonError && (
                <p className="mt-1 text-[11px] font-semibold text-rose-600 flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{reasonError}</span>
                </p>
              )}

              {/* Quick Reason Suggestion Chips */}
              <div className="mt-2.5">
                <span className="text-[11px] font-bold text-slate-500 block mb-1">
                  Gợi ý lý do chuẩn hóa (Click chọn nhanh):
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_REASONS.map((chip, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setReason(chip);
                        setReasonError('');
                        if (errorMessage) setErrorMessage('');
                        reasonRef.current?.focus();
                      }}
                      className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium rounded-lg border border-slate-200 hover:border-slate-300 transition-colors cursor-pointer text-left"
                    >
                      {chip.replace(/\.$/, '')}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Action Buttons matching Penpot */}
        <div className="p-6 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-3">
          {canReviewDecision ? (
            <>
              <button
                type="button"
                disabled={loading}
                onClick={() => handleDecision('NEEDS_INFO')}
                className="px-4 py-2.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold text-[12px] transition-colors cursor-pointer disabled:opacity-50"
              >
                Yêu cầu bổ sung
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => handleDecision('REJECTED')}
                className="px-4 py-2.5 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 font-bold text-[12px] transition-colors cursor-pointer disabled:opacity-50"
              >
                Từ chối
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => handleDecision('APPROVED')}
                className="px-6 py-2.5 rounded-xl bg-[#0A68FF] hover:bg-[#0855D2] text-white font-bold text-[12px] shadow-sm shadow-blue-500/20 transition-all cursor-pointer disabled:opacity-50"
              >
                {loading ? 'Đang cập nhật...' : 'Phê duyệt KYC'}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-[12px] transition-colors cursor-pointer"
            >
              Đóng
            </button>
          )}
        </div>
        </div>
      </Modal>
      <StepUpMfaModal
        isOpen={isMfaOpen}
        challengeId={mfaChallengeId}
        skipAlreadyVerified={true}
        title={
          pendingDecision === 'APPROVED'
            ? 'Xác thực Phê duyệt Hồ sơ KYC'
            : pendingDecision === 'NEEDS_INFO'
            ? 'Xác thực Yêu cầu Bổ sung KYC'
            : 'Xác thực Từ chối Hồ sơ KYC'
        }
        description={`Thao tác thẩm định hồ sơ người bán ${effectiveItem?.shop_name || ''} cần xác thực 2FA để ghi nhận quyết định. Vui lòng nhập mã OTP.`}
        onClose={() => {
          setIsMfaOpen(false);
          setMfaChallengeId('');
        }}
        onSuccess={(stepUpToken) => {
          setIsMfaOpen(false);
          setMfaChallengeId('');
          executeDecision(pendingDecision, stepUpToken);
        }}
      />
    </>
  );
}

KycReviewModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  item: PropTypes.object,
  onDecisionSuccess: PropTypes.func,
};
