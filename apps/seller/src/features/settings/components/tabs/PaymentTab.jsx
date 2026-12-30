import PropTypes from 'prop-types';
import { Check } from 'lucide-react';
import { Button } from '@taca/ui-components';
import { getAvailableBankCatalog } from '../../../../services/seller-shop.api';

/**
 * Tab 3: Tài khoản ngân hàng nhận tiền đối soát
 */
export default function PaymentTab({
  bankSummary,
  bankForm,
  setBankForm,
  saving,
  readOnly = false,
  onSaveBank
}) {
  const bankCatalog = getAvailableBankCatalog();
  return (
    <form onSubmit={onSaveBank} className="space-y-6 text-[13px]">
      <div>
        <h2 className="text-[16px] font-bold text-slate-900 tracking-tight">
          Tài khoản ngân hàng đối soát & nhận tiền
        </h2>
        <p className="text-[12px] text-slate-500 mt-1">
          Doanh thu bán hàng từ ví sẽ được đối soát và chuyển về tài khoản ngân hàng chính chủ này.
        </p>
      </div>

      {bankSummary ? (
        <div className="p-5 bg-emerald-50/80 rounded-xl border border-emerald-200 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider">
              Tài khoản liên kết hiện tại
            </span>
            <span className="text-xs font-bold px-2 py-0.5 bg-white text-emerald-700 border border-emerald-200 rounded inline-flex items-center gap-1">
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Đã liên kết</span>
            </span>
          </div>
          <p className="text-[15px] font-extrabold text-slate-900">{bankSummary.bank_name}</p>
          <p className="text-xs text-slate-600 font-mono">
            Chủ tài khoản: <strong className="text-slate-800">{bankSummary.account_name || '—'}</strong> · Số TK: <strong className="text-slate-800">{bankSummary.masked_account || bankSummary.account_number_masked || bankSummary.masked_account_number || bankSummary.account_number || '—'}</strong>
          </p>
        </div>
      ) : readOnly ? (
        <div className="p-5 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
          <p className="text-[14px] font-bold text-slate-900">
            Chưa có thông tin ngân hàng được cung cấp
          </p>
          <p className="text-[12px] text-slate-600 leading-relaxed">
            Hồ sơ gian hàng hiện chưa ghi nhận tài khoản ngân hàng nhận tiền đối soát.
          </p>
        </div>
      ) : null}

      {readOnly ? (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-[12px] text-amber-900 leading-relaxed">
          {bankSummary
            ? 'Tài khoản ngân hàng thụ hưởng đã được khóa sau khi gian hàng được phê duyệt hoạt động (theo quy chuẩn bảo mật đối soát T+2). Vui lòng liên hệ bộ phận hỗ trợ đối tác Taca để xác minh khi cần thay đổi tài khoản nhận tiền.'
            : 'Thông tin ngân hàng hiện không thể chỉnh sửa qua luồng onboarding sau khi hồ sơ đã được duyệt. Vui lòng liên hệ bộ phận hỗ trợ đối tác Taca để được xác minh và cập nhật tài khoản nhận tiền.'}
        </div>
      ) : (
        <>
          <div className="space-y-4 pt-2">
            <h3 className="font-bold text-slate-800 text-[14px]">Cập nhật tài khoản thụ hưởng</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div className="sm:col-span-2">
                <label htmlFor="settings-bank-code" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
                  Ngân hàng thụ hưởng <span className="text-rose-600">*</span>
                </label>
                <select
                  id="settings-bank-code"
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
                <label htmlFor="settings-bank-number" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
                  Số tài khoản (8–20 chữ số) <span className="text-rose-600">*</span>
                </label>
                <input
                  id="settings-bank-number"
                  type="text"
                  required
                  minLength={8}
                  maxLength={20}
                  value={bankForm.account_number}
                  onChange={(e) => setBankForm({ ...bankForm, account_number: e.target.value.replace(/\D/g, '') })}
                  placeholder="Nhập 8–20 chữ số"
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5]"
                />
              </div>

              <div>
                <label htmlFor="settings-bank-holder" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
                  Tên chủ tài khoản (viết hoa không dấu) <span className="text-rose-600">*</span>
                </label>
                <input
                  id="settings-bank-holder"
                  type="text"
                  required
                  value={bankForm.account_name}
                  onChange={(e) => setBankForm({ ...bankForm, account_name: e.target.value.toUpperCase() })}
                  placeholder="VD: NGUYEN VAN A"
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5]"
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
                  <span>Tôi xác nhận tên chủ tài khoản khớp với chủ thể đăng ký gian hàng.</span>
                </label>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex justify-end">
            <Button type="submit" variant="primary" loading={saving}>
              {saving ? 'Đang lưu...' : 'Lưu tài khoản ngân hàng'}
            </Button>
          </div>
        </>
      )}
    </form>
  );
}

PaymentTab.propTypes = {
  bankSummary: PropTypes.shape({
    bank_code: PropTypes.string,
    bank_name: PropTypes.string,
    account_name: PropTypes.string,
    masked_account: PropTypes.string,
    account_number_masked: PropTypes.string,
    masked_account_number: PropTypes.string,
    account_number: PropTypes.string,
    verified: PropTypes.bool,
  }),
  bankForm: PropTypes.shape({
    bank_code: PropTypes.string.isRequired,
    bank_name: PropTypes.string.isRequired,
    account_name: PropTypes.string.isRequired,
    account_number: PropTypes.string.isRequired,
  }).isRequired,
  setBankForm: PropTypes.func.isRequired,
  saving: PropTypes.bool.isRequired,
  readOnly: PropTypes.bool,
  onSaveBank: PropTypes.func.isRequired,
};
