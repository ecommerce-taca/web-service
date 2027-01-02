import { useState, useRef, useEffect } from 'react';
import PropTypes from 'prop-types';
import { Modal } from '@taca/ui-components';
import { X, Download, FileSpreadsheet, UploadCloud, AlertTriangle } from 'lucide-react';
import sellerProductApi from '../services/seller-product.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const MAX_IMPORT_FILE_BYTES = 2 * 1024 * 1024; // 2MB (khớp SellerImportController)
const POLL_INTERVAL_MS = 1200;
const MAX_POLL_ATTEMPTS = 60;
const EXCEL_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Triggers a browser file download from a Blob (or Axios-unwrapped response),
 * falling back to JSON download_url handling if the server returned JSON instead of binary.
 */
const triggerExcelBlobDownload = async (res, fallbackFilename, fallbackErrorMessage) => {
  const raw = res instanceof Blob ? res : res?.data;
  if (!raw) {
    throw new Error(fallbackErrorMessage);
  }

  if (raw instanceof Blob && raw.type && raw.type.includes('application/json')) {
    const text = await raw.text();
    const parsed = JSON.parse(text);
    const downloadUrl = parsed?.data?.download_url || parsed?.data?.result_file_url || parsed?.download_url;
    if (downloadUrl) {
      window.open(downloadUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    throw new Error(parsed?.error?.message || parsed?.message || fallbackErrorMessage);
  }

  const blob =
    raw instanceof Blob
      ? raw.type
        ? raw
        : new Blob([raw], { type: EXCEL_MIME_TYPE })
      : new Blob([raw], { type: EXCEL_MIME_TYPE });

  if (blob.size === 0) {
    throw new Error('Tệp Excel tải xuống bị rỗng.');
  }

  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', fallbackFilename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => window.URL.revokeObjectURL(url), 1000);
};

export default function ProductImportModal({ isOpen, onClose, onSuccess }) {
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [jobStatus, setJobStatus] = useState(null);
  const [error, setError] = useState(null);
  const fileInputRef = useRef(null);
  const pollTimerRef = useRef(null);
  const pollSessionRef = useRef(0);
  const isMountedRef = useRef(true);
  const isOpenRef = useRef(isOpen);

  useEffect(() => {
    isMountedRef.current = true;
    isOpenRef.current = isOpen;
    if (!isOpen) {
      pollSessionRef.current += 1;
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    }
    return () => {
      isMountedRef.current = false;
      pollSessionRef.current += 1;
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleDownloadTemplate = async () => {
    try {
      setDownloadingTemplate(true);
      setError(null);
      const res = await sellerProductApi.downloadImportTemplate({ layout_mode: 'MULTI_SHEET' });
      await triggerExcelBlobDownload(
        res,
        'Taca_Product_Import_Template.xlsx',
        'Không thể tải file mẫu. Vui lòng thử lại.'
      );
    } catch (err) {
      if (isCancellation(err)) return;
      setError(getSafeErrorMessage(err, 'Không thể tải file mẫu. Vui lòng thử lại.'));
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const handleFileSelect = (e) => {
    const selected = e.target.files?.[0];
    e.target.value = '';
    validateAndSetFile(selected);
  };

  const validateAndSetFile = (selected) => {
    if (!selected) return;
    setError(null);
    if (!selected.name.toLowerCase().endsWith('.xlsx')) {
      setFile(null);
      setError('Vui lòng chỉ chọn tệp Excel có đuôi .xlsx');
      return;
    }
    if (selected.size === 0) {
      setFile(null);
      setError('Tệp Excel đang rỗng (0 byte). Vui lòng chọn tệp hợp lệ.');
      return;
    }
    if (selected.size > MAX_IMPORT_FILE_BYTES) {
      setFile(null);
      setError('Dung lượng tệp không được vượt quá 2MB');
      return;
    }
    setFile(selected);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    validateAndSetFile(dropped);
  };

  const pollJobStatus = async (jobId, attempt = 0, sessionId = pollSessionRef.current) => {
    if (!isMountedRef.current || !isOpenRef.current || pollSessionRef.current !== sessionId) {
      return;
    }
    if (attempt >= MAX_POLL_ATTEMPTS) {
      setLoading(false);
      setError('Quá thời gian chờ xử lý tác vụ import. Vui lòng thử kiểm tra lại sau.');
      return;
    }
    try {
      const statusRes = await sellerProductApi.getImportJobStatus(jobId);
      if (!isMountedRef.current || !isOpenRef.current || pollSessionRef.current !== sessionId) {
        return;
      }
      const data = statusRes?.data || {};
      const status = data.status || 'PROCESSING';
      const totalRows = Number(data.total_rows ?? 0);
      const processedRows = Number(data.processed_rows ?? 0);
      const successCount = Number(data.success_count ?? 0);
      const errorCount = Number(data.error_count ?? 0);
      const progress =
        status === 'COMPLETED' || status === 'FAILED'
          ? 100
          : totalRows > 0
          ? Math.min(95, Math.max(15, Math.round((processedRows / totalRows) * 100)))
          : Math.min(90, 20 + attempt * 5);

      setJobStatus({
        job_id: jobId,
        status,
        progress,
        total_rows: totalRows,
        processed_rows: processedRows,
        success_count: successCount,
        error_count: errorCount,
        error_summary: Array.isArray(data.error_summary) ? data.error_summary : [],
      });

      if (status === 'COMPLETED' || status === 'FAILED') {
        setLoading(false);
        if (status === 'COMPLETED' && successCount > 0 && onSuccess) {
          onSuccess();
        }
        return;
      }

      pollTimerRef.current = setTimeout(() => {
        pollJobStatus(jobId, attempt + 1, sessionId);
      }, POLL_INTERVAL_MS);
    } catch (pollErr) {
      if (
        !isMountedRef.current ||
        !isOpenRef.current ||
        pollSessionRef.current !== sessionId ||
        isCancellation(pollErr)
      ) {
        return;
      }
      setLoading(false);
      setError(
        getSafeErrorMessage(
          pollErr,
          'Không thể kiểm tra trạng thái nhập sản phẩm. Vui lòng thử lại.'
        )
      );
    }
  };

  const handleSubmitImport = async () => {
    if (!file) return;

    try {
      setLoading(true);
      setError(null);
      const res = await sellerProductApi.submitImportExcel(file);
      const jobId = res?.data?.job_id;
      if (!jobId) {
        throw new Error('Không nhận được job_id từ hệ thống');
      }

      setJobStatus({
        job_id: jobId,
        status: res?.data?.status || 'PENDING',
        progress: 15,
        total_rows: Number(res?.data?.total_rows ?? 0),
        processed_rows: 0,
        success_count: 0,
        error_count: 0,
        error_summary: [],
      });

      pollTimerRef.current = setTimeout(() => {
        pollJobStatus(jobId, 0);
      }, 600);
    } catch (err) {
      setLoading(false);
      if (isCancellation(err)) return;
      setError(getSafeErrorMessage(err, 'Không thể gửi tệp nhập dữ liệu. Vui lòng thử lại.'));
    }
  };

  const handleDownloadResultReport = async () => {
    if (!jobStatus?.job_id) return;
    try {
      const res = await sellerProductApi.getImportJobResultUrl(jobStatus.job_id);
      if (res?.data?.result_file_url) {
        window.open(res.data.result_file_url, '_blank', 'noopener,noreferrer');
      } else {
        await triggerExcelBlobDownload(
          res,
          `import_errors_${jobStatus.job_id}.xlsx`,
          'Lỗi tải báo cáo. Vui lòng thử lại.'
        );
      }
    } catch (err) {
      if (isCancellation(err)) return;
      setError(getSafeErrorMessage(err, 'Lỗi tải báo cáo. Vui lòng thử lại.'));
    }
  };

  const resetAll = () => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    setFile(null);
    setJobStatus(null);
    setError(null);
    setLoading(false);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={resetAll}
      title="Nhập sản phẩm hàng loạt (Excel)"
      width="max-w-[620px]"
      hideHeader
      hideCloseButton
    >
      <div className="-m-4 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/60">
          <div>
            <h2 className="text-[17px] font-bold text-slate-900 tracking-tight uppercase">
              NHẬP SẢN PHẨM HÀNG LOẠT (EXCEL)
            </h2>
            <p className="text-[12px] text-slate-500 mt-0.5">
              Tải tệp mẫu, điền dữ liệu sản phẩm và tải lên hệ thống.
            </p>
          </div>
          <button
            type="button"
            onClick={resetAll}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5">
          {/* Section 1: Template helper banner */}
          <div className="p-4 bg-[#f8faff] border border-[#e0e7ff] rounded-xl flex items-center justify-between gap-3">
            <div className="text-[12px] text-slate-700">
              <span className="font-bold text-[#4F46E5] block mb-0.5">Chưa có file mẫu?</span>
              Tải xuống template Excel chuẩn gồm thông tin SPU, SKU, giá bán, khối lượng đóng gói (g) và kích thước Dài × Rộng × Cao (mm) theo từng SKU.
            </div>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              disabled={downloadingTemplate}
              className="px-3.5 py-1.5 bg-white border border-[#c7d2fe] hover:bg-[#eef2ff] text-[#4F46E5] font-bold text-[12px] rounded-lg transition-colors whitespace-nowrap cursor-pointer shrink-0 disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{downloadingTemplate ? 'Đang tải...' : 'Tải file mẫu'}</span>
            </button>
          </div>

          {/* Section 2: Drag & Drop Dropzone */}
          {!jobStatus ? (
            <div>
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all ${
                  isDragging
                    ? 'border-[#4F46E5] bg-[#f5f7ff]'
                    : file
                    ? 'border-emerald-300 bg-emerald-50/30'
                    : 'border-slate-200 hover:border-slate-300 bg-slate-50/50'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={handleFileSelect}
                  className="hidden"
                />

                {file ? (
                  <div className="space-y-2">
                    <div className="w-12 h-12 mx-auto rounded-full bg-emerald-100 flex items-center justify-center">
                      <FileSpreadsheet className="w-6 h-6 text-emerald-600" aria-hidden="true" />
                    </div>
                    <div className="text-[14px] font-bold text-slate-900">{file.name}</div>
                    <div className="text-[12px] text-slate-500 font-mono">
                      {(file.size / 1024).toFixed(1)} KB · Nhấn để chọn file khác
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="w-12 h-12 mx-auto rounded-full bg-slate-100 flex items-center justify-center">
                      <UploadCloud className="w-6 h-6 text-slate-400" aria-hidden="true" />
                    </div>
                    <div className="text-[14px] font-bold text-slate-800">
                      Kéo thả tệp Excel vào đây, hoặc <span className="text-[#4F46E5] underline">chọn tệp từ máy tính</span>
                    </div>
                    <div className="text-[12px] text-slate-400">
                      Chỉ hỗ trợ định dạng .xlsx (Dung lượng tối đa 2MB)
                    </div>
                  </div>
                )}
              </div>

              {error && (
                <div className="mt-3 p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-[12px] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}
            </div>
          ) : (
            /* Section 3: Job Status & Progress View */
            <div className="space-y-4 p-5 bg-slate-50 rounded-xl border border-slate-200">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-bold text-slate-800">
                  {jobStatus.status === 'COMPLETED'
                    ? 'Nhập dữ liệu hoàn tất'
                    : jobStatus.status === 'FAILED'
                    ? 'Tác vụ nhập dữ liệu thất bại'
                    : 'Đang xử lý tệp Excel...'}
                </span>
                <span className="text-[12px] font-mono font-bold text-[#4F46E5]">
                  {jobStatus.progress}%
                </span>
              </div>

              {/* Progress bar */}
              <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-500 ${
                    jobStatus.status === 'COMPLETED'
                      ? 'bg-emerald-500'
                      : jobStatus.status === 'FAILED'
                      ? 'bg-rose-500'
                      : 'bg-[#4F46E5]'
                  }`}
                  style={{ width: `${jobStatus.progress}%` }}
                />
              </div>

              {(jobStatus.status === 'COMPLETED' || jobStatus.status === 'FAILED') && (
                <div className="space-y-3 pt-2">
                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div className="p-3 bg-white border border-slate-200 rounded-lg">
                      <div className="text-[11px] text-slate-500 font-semibold">TỔNG SỐ DÒNG</div>
                      <div className="text-[18px] font-extrabold text-slate-900 mt-1">
                        {jobStatus.total_rows}
                      </div>
                    </div>
                    <div className="p-3 bg-white border border-emerald-200 rounded-lg">
                      <div className="text-[11px] text-emerald-600 font-semibold">THÀNH CÔNG</div>
                      <div className="text-[18px] font-extrabold text-emerald-600 mt-1">
                        {jobStatus.success_count}
                      </div>
                    </div>
                    <div className="p-3 bg-white border border-slate-200 rounded-lg">
                      <div className="text-[11px] text-rose-500 font-semibold">LỖI</div>
                      <div className="text-[18px] font-extrabold text-rose-600 mt-1">
                        {jobStatus.error_count}
                      </div>
                    </div>
                  </div>

                  {jobStatus.error_summary && jobStatus.error_summary.length > 0 && (
                    <div className="max-h-36 overflow-y-auto rounded-lg border border-rose-200 bg-white p-2.5 space-y-1 text-[11px] text-rose-700">
                      {jobStatus.error_summary.slice(0, 10).map((errItem, idx) => (
                        <div key={idx} className="flex items-start gap-2">
                          <span className="font-mono font-bold shrink-0">Dòng {errItem.row_index}:</span>
                          <span>{errItem.error_message}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {jobStatus.error_count > 0 && (
                    <button
                      type="button"
                      onClick={handleDownloadResultReport}
                      className="w-full py-2 bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 font-bold text-[12px] rounded-lg transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
                    >
                      <AlertTriangle className="w-4 h-4 text-rose-600" aria-hidden="true" />
                      <span>Tải báo cáo chi tiết các dòng bị lỗi (.xlsx)</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50/60 border-t border-slate-200 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={resetAll}
            className="px-4 py-2 text-slate-600 hover:text-slate-800 text-[13px] font-semibold cursor-pointer"
          >
            {jobStatus?.status === 'COMPLETED' || jobStatus?.status === 'FAILED' ? 'Đóng' : 'Hủy bỏ'}
          </button>

          {!jobStatus ? (
            <button
              type="button"
              onClick={handleSubmitImport}
              disabled={!file || loading}
              className="px-5 py-2.5 bg-[#4F46E5] hover:bg-[#4338CA] text-white font-bold text-[13px] rounded-lg shadow-sm transition-colors cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Đang gửi tệp...' : 'Bắt đầu nhập dữ liệu'}
            </button>
          ) : jobStatus.status === 'COMPLETED' || jobStatus.status === 'FAILED' ? (
            <button
              type="button"
              onClick={resetAll}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[13px] rounded-lg shadow-sm transition-colors cursor-pointer"
            >
              Hoàn thành
            </button>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

ProductImportModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
};
