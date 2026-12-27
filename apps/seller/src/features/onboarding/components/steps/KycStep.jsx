import PropTypes from 'prop-types';
import { Check, FileText, Trash2, ArrowLeft, ArrowRight } from 'lucide-react';
import { Button } from '@taca/ui-components';

const KYC_STATUS_BADGES = {
  APPROVED: { label: 'Đã xác thực', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  PENDING: { label: 'Đang chờ duyệt', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  NEEDS_INFO: { label: 'Cần bổ sung', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  REJECTED: { label: 'Cần tải lại', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  DRAFT: { label: 'Chưa nộp', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
};

const KYC_DOC_TYPE_LABELS = {
  BUSINESS_REGISTRATION: 'Giấy phép ĐKKD / Hộ KD',
  TAX_CERTIFICATE: 'Giấy chứng nhận mã số thuế',
  BANK_STATEMENT: 'Sao kê tài khoản ngân hàng',
  AUTHORIZATION_LETTER: 'Giấy ủy quyền',
};

export default function KycStep({
  kycStatus,
  kycDocs,
  uploadingDoc,
  saving,
  hasBusinessReg,
  isKycComplete,
  onUploadKycDoc,
  onDeleteKycDoc,
  onBackToProfile,
  onContinueToWarehouse
}) {
  const statusInfo = KYC_STATUS_BADGES[kycStatus] || KYC_STATUS_BADGES.DRAFT;
  const isKycLocked = kycStatus === 'PENDING' || kycStatus === 'APPROVED';

  return (
    <div className="space-y-6 text-[13px] max-w-4xl">
      <div>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-[17px] font-bold text-slate-900 tracking-tight">
            Bước 2: Giấy tờ pháp lý gian hàng
          </h2>
          <span className={`text-[12px] font-bold px-3 py-1 rounded-full border ${statusInfo.cls}`}>
            {statusInfo.label}
          </span>
        </div>
        <p className="text-[12px] text-slate-500 mt-1">
          Tải lên bản scan hoặc ảnh chụp rõ nét Giấy chứng nhận đăng ký kinh doanh / Hộ kinh doanh.
        </p>
      </div>

      {/* Tài liệu Checklist */}
      <div className="max-w-xl">
        <div className={`p-4 rounded-xl border transition-all ${hasBusinessReg ? 'bg-emerald-50/70 border-emerald-300' : 'bg-amber-50/60 border-amber-200'}`}>
          <div className="flex items-center justify-between mb-1.5">
            <span className="font-bold text-[13px] text-slate-800">
              Giấy chứng nhận ĐKKD / Hộ kinh doanh <span className="text-rose-600">*</span>
            </span>
            <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded flex items-center gap-1 ${hasBusinessReg ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
              {hasBusinessReg ? (
                <>
                  <Check className="w-3 h-3" aria-hidden="true" />
                  <span>Đã tải lên</span>
                </>
              ) : 'Bắt buộc'}
            </span>
          </div>
          <p className="text-[11px] text-slate-500">
            Thông tin trên giấy phép cần khớp với tên doanh nghiệp và mã số thuế đã khai báo ở Bước 1.
          </p>
        </div>
      </div>

      {/* Upload box */}
      <div className="p-5 bg-slate-50 rounded-xl border border-slate-200 space-y-4">
        <h3 className="font-bold text-slate-800 text-[14px]">Tải lên tài liệu mới</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
          <div>
            <span className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
              Loại tài liệu
            </span>
            <div className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-slate-800 text-[13px] font-medium flex items-center justify-between">
              <span className="truncate">Giấy chứng nhận ĐKKD / Hộ kinh doanh</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0 ml-2">
                Hợp lệ
              </span>
            </div>
          </div>

          <div>
            <label htmlFor="kyc-file-input" className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
              Chọn tệp (PDF, PNG, JPG — Tối đa 10MB) <span className="text-rose-600">*</span>
            </label>
            <input
              id="kyc-file-input"
              type="file"
              accept=".pdf,.png,.jpg,.jpeg"
              disabled={uploadingDoc || isKycLocked}
              onChange={onUploadKycDoc}
              className="w-full text-xs text-slate-500 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-[#4F46E5] hover:file:bg-indigo-100 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            />
          </div>
        </div>
        {uploadingDoc && (
          <p className="text-xs text-[#4F46E5] font-semibold animate-pulse">
            Đang kiểm tra tính toàn vẹn tệp và tải lên hệ thống...
          </p>
        )}
      </div>

      {/* Documents table with Delete action */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-bold text-slate-800 text-[14px]">
            Tài liệu đã tải ({kycDocs.length})
          </h3>
          <span className={`text-[12px] font-bold inline-flex items-center gap-1 ${isKycComplete ? 'text-emerald-700' : 'text-amber-700'}`}>
            {isKycComplete ? (
              <>
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Đã đủ tài liệu hợp lệ</span>
              </>
            ) : 'Cần tải lên Giấy phép kinh doanh'}
          </span>
        </div>

        {kycDocs.length === 0 ? (
          <div className="py-8 text-center text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
            Chưa có tài liệu nào. Vui lòng chọn tệp ở trên để tải lên.
          </div>
        ) : (
          <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-200">
            {kycDocs.map((doc) => {
              const typeLabel =
                KYC_DOC_TYPE_LABELS[doc.document_type] || 'Tài liệu pháp lý';
              const isUploading = doc.status === 'UPLOADING';
              const docStatusLabel = isUploading
                ? 'Chưa hoàn tất'
                : doc.status === 'PENDING'
                  ? 'Đã tiếp nhận'
                  : 'Hợp lệ';

              return (
                <div key={doc.id} className="p-4 flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors">
                  <div className="flex items-center gap-3 min-w-0">
                    <FileText className="w-5 h-5 text-slate-500 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="font-bold text-slate-800 text-[13px] flex items-center gap-2 flex-wrap">
                        <span className="truncate">{doc.original_file_name || doc.file_name}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                          {typeLabel}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {(doc.size_bytes ? doc.size_bytes / (1024 * 1024) : 1.5).toFixed(2)} MB · {doc.uploaded_at ? new Date(doc.uploaded_at).toLocaleString('vi-VN') : 'Mới tải lên'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded border ${
                        isUploading
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      {docStatusLabel}
                    </span>
                    {!isKycLocked && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => onDeleteKycDoc(doc.id)}
                        className="px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:text-rose-800 hover:bg-rose-50 border border-rose-200 rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1"
                        title="Xóa tài liệu"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Xóa</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Navigation actions */}
      <div className="pt-4 border-t border-slate-200 flex justify-between items-center gap-3">
        <button
          type="button"
          onClick={onBackToProfile}
          className="px-4 py-2 text-slate-600 hover:text-slate-900 font-semibold cursor-pointer inline-flex items-center gap-1.5"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Quay lại bước 1</span>
        </button>

        <Button
          type="button"
          variant="primary"
          disabled={!isKycComplete}
          onClick={onContinueToWarehouse}
        >
          <span>Tiếp tục bước 3</span>
          <ArrowRight className="w-4 h-4 ml-1.5" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

KycStep.propTypes = {
  kycStatus: PropTypes.string.isRequired,
  kycDocs: PropTypes.arrayOf(PropTypes.object).isRequired,
  uploadingDoc: PropTypes.bool.isRequired,
  saving: PropTypes.bool.isRequired,
  hasBusinessReg: PropTypes.bool.isRequired,
  isKycComplete: PropTypes.bool.isRequired,
  onUploadKycDoc: PropTypes.func.isRequired,
  onDeleteKycDoc: PropTypes.func.isRequired,
  onBackToProfile: PropTypes.func.isRequired,
  onContinueToWarehouse: PropTypes.func.isRequired,
};
