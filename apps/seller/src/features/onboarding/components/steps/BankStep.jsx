import PropTypes from 'prop-types';
import { Check, AlertTriangle, ClipboardList, ArrowLeft, ArrowRight, Clock } from 'lucide-react';
import { Button } from '@taca/ui-components';
import { getAvailableBankCatalog } from '../../../../services/seller-shop.api';

export default function BankStep({
  bankForm,
  setBankForm,
  bankSummary,
  saving,
  kycStatus,
  profileForm,
  isKycComplete,
  warehouseForm,
  onSaveBank,
  onBackToWarehouse,
  onSubmitKyc
}) {
  const bankCatalog = getAvailableBankCatalog();
  return (
    <div className="space-y-8 max-w-3xl">
      <form onSubmit={onSaveBank} className="space-y-6 text-[13px]">
        <div>
          <h2 className="text-[17px] font-bold text-slate-900 tracking-tight">
            Bước 4: Tài khoản ngân hàng nhận tiền
          </h2>
          <p className="text-[12px] text-slate-500 mt-1">
            Doanh thu bán hàng định kỳ sẽ được đối soát và chuyển về tài khoản ngân hàng chính chủ này.
          </p>
        </div>

        {bankSummary && (
          <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-200 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-emerald-800 uppercase tracking-wider">Tài khoản đã liên kết</p>
              <p className="text-sm font-extrabold text-slate-900 mt-1">
                {bankSummary.bank_name}
              </p>
              <p className="text-xs text-slate-600 font-mono mt-0.5">
                {bankSummary.account_name || '—'} · {bankSummary.masked_account || bankSummary.account_number_masked || '—'}
              </p>
            </div>
            <span className="text-xs font-bold px-2.5 py-1 bg-white text-emerald-700 border border-emerald-200 rounded-lg inline-flex items-center gap-1 shrink-0">
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Đã liên kết</span>
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div className="sm:col-span-2">
            <label htmlFor="onb-bank-code" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
              Ngân hàng thụ hưởng <span className="text-rose-600">*</span>
            </label>
            <select
              id="onb-bank-code"
              value={bankForm.bank_code}
              onChange={(e) => {
                const b = bankCatalog.find((x) => x.code === e.target.value);
                setBankForm({
                  ...bankForm,
                  bank_code: e.target.value,
                  bank_name: b ? b.name : '',
                });
              }}
              className="w-full px-3 py-2.5 border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#4F46E5]"
            >
              {bankCatalog.map((b) => (
                <option key={b.code} value={b.code}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="onb-bank-number" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
              Số tài khoản (8–20 số) <span className="text-rose-600">*</span>
            </label>
            <input
              id="onb-bank-number"
              type="text"
              required
              minLength={8}
              maxLength={20}
              value={bankForm.account_number}
              onChange={(e) => setBankForm({ ...bankForm, account_number: e.target.value.replace(/\D/g, '') })}
              placeholder="VD: 1012345678"
              className="w-full px-3 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:border-[#4F46E5]"
            />
          </div>

          <div>
            <label htmlFor="onb-bank-holder" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
              Tên chủ tài khoản (viết hoa không dấu) <span className="text-rose-600">*</span>
            </label>
            <input
              id="onb-bank-holder"
              type="text"
              required
              value={bankForm.account_name}
              onChange={(e) => setBankForm({ ...bankForm, account_name: e.target.value.toUpperCase() })}
              placeholder="VD: NGUYEN VAN A"
              className="w-full px-3 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:border-[#4F46E5]"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="inline-flex items-center gap-2 text-[12px] text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(bankForm.confirm_account_name)}
                onChange={(e) => setBankForm({ ...bankForm, confirm_account_name: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 text-[#4F46E5] focus:ring-[#4F46E5]"
              />
              <span>Tôi xác nhận tên chủ tài khoản trùng khớp với chủ thể đăng ký kinh doanh.</span>
            </label>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200 flex justify-between items-center gap-3">
          <button
            type="button"
            onClick={onBackToWarehouse}
            className="px-4 py-2 text-slate-600 hover:text-slate-900 font-semibold cursor-pointer inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Quay lại bước 3</span>
          </button>

          <Button type="submit" variant="secondary" loading={saving}>
            {saving ? 'Đang lưu...' : 'Lưu thông tin ngân hàng'}
          </Button>
        </div>
      </form>

      {/* KHỐI TỔNG KẾT & NỘP XÉT DUYỆT */}
      <div className="p-6 bg-indigo-50/70 border border-indigo-200 rounded-2xl space-y-4">
        <div className="flex items-center gap-3">
          <ClipboardList className="w-6 h-6 text-indigo-600 shrink-0" aria-hidden="true" />
          <div>
            <h3 className="text-[15px] font-extrabold text-slate-900 tracking-tight">
              Tổng kết & Gửi hồ sơ xét duyệt
            </h3>
            <p className="text-[12px] text-slate-600">
              Kiểm tra lại thông tin cả 4 bước trước khi gửi Ban Quản Trị xét duyệt mở gian hàng.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
          <div className="bg-white p-3.5 rounded-xl border border-indigo-100">
            <span className="font-bold text-slate-500 uppercase text-[10px] block mb-1">1. Hồ sơ gian hàng</span>
            <p className="font-bold text-slate-900">{profileForm.name || 'Chưa cập nhật'}</p>
            <p className="text-slate-500">MST: {profileForm.tax_code || profileForm.tax_code_masked || '---'}</p>
          </div>

          <div className="bg-white p-3.5 rounded-xl border border-indigo-100">
            <span className="font-bold text-slate-500 uppercase text-[10px] block mb-1">2. Giấy tờ pháp lý</span>
            <p className={`font-bold inline-flex items-center gap-1 ${isKycComplete ? 'text-emerald-700' : 'text-amber-700'}`}>
              {isKycComplete ? (
                <>
                  <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Đã có tài liệu hợp lệ</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Chưa tải lên tài liệu</span>
                </>
              )}
            </p>
            <p className="text-slate-500">Giấy phép ĐKKD / Hộ kinh doanh</p>
          </div>

          <div className="bg-white p-3.5 rounded-xl border border-indigo-100">
            <span className="font-bold text-slate-500 uppercase text-[10px] block mb-1">3. Kho lấy hàng</span>
            <p className="font-bold text-slate-900">{warehouseForm.warehouse_name || 'Chưa lưu kho'}</p>
            <p className="text-slate-500 truncate">{warehouseForm.province ? `${warehouseForm.ward}, ${warehouseForm.province}` : '---'}</p>
          </div>

          <div className="bg-white p-3.5 rounded-xl border border-indigo-100">
            <span className="font-bold text-slate-500 uppercase text-[10px] block mb-1">4. Tài khoản ngân hàng</span>
            <p className="font-bold text-slate-900">{bankSummary ? bankSummary.bank_name : (bankForm.account_number ? bankForm.bank_name : 'Chưa lưu ngân hàng')}</p>
            <p className="text-slate-500 font-mono">{bankSummary ? (bankSummary.masked_account || bankSummary.account_number_masked || '---') : (bankForm.account_number ? `STK: ${bankForm.account_number}` : '---')}</p>
          </div>
        </div>

        <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500">
            * Hồ sơ sẽ được thẩm định trong vòng 24 giờ làm việc.
          </span>

          <Button
            type="button"
            variant="primary"
            disabled={saving || kycStatus === 'PENDING'}
            loading={saving}
            onClick={onSubmitKyc}
            className="w-full sm:w-auto"
          >
            {kycStatus === 'PENDING' ? (
              <>
                <Clock className="w-4 h-4 mr-1.5" aria-hidden="true" />
                <span>Đang chờ xét duyệt</span>
              </>
            ) : kycStatus === 'REJECTED' || kycStatus === 'NEEDS_INFO' ? (
              <>
                <span>Cập nhật & Gửi lại xét duyệt</span>
                <ArrowRight className="w-4 h-4 ml-1.5" aria-hidden="true" />
              </>
            ) : (
              <>
                <span>Gửi hồ sơ xét duyệt</span>
                <ArrowRight className="w-4 h-4 ml-1.5" aria-hidden="true" />
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

BankStep.propTypes = {
  bankForm: PropTypes.shape({
    bank_code: PropTypes.string.isRequired,
    bank_name: PropTypes.string.isRequired,
    account_name: PropTypes.string.isRequired,
    account_number: PropTypes.string.isRequired,
    confirm_account_name: PropTypes.bool,
  }).isRequired,
  setBankForm: PropTypes.func.isRequired,
  bankSummary: PropTypes.shape({
    bank_code: PropTypes.string,
    bank_name: PropTypes.string,
    account_name: PropTypes.string,
    account_number_masked: PropTypes.string,
    verified: PropTypes.bool,
  }),
  saving: PropTypes.bool.isRequired,
  kycStatus: PropTypes.string.isRequired,
  profileForm: PropTypes.shape({
    name: PropTypes.string,
    tax_code: PropTypes.string,
    tax_code_masked: PropTypes.string,
  }).isRequired,
  isKycComplete: PropTypes.bool.isRequired,
  warehouseForm: PropTypes.shape({
    warehouse_name: PropTypes.string,
    province: PropTypes.string,
    ward: PropTypes.string,
  }).isRequired,
  onSaveBank: PropTypes.func.isRequired,
  onBackToWarehouse: PropTypes.func.isRequired,
  onSubmitKyc: PropTypes.func.isRequired,
};
