import { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { ArrowRight, ShieldCheck, Pencil, X } from 'lucide-react';
import { Button } from '@taca/ui-components';
import { sanitizeTaxCodeInput } from '../../utils/taxCode';

/**
 * Step 1: Thông tin hồ sơ gian hàng (Tên, Tên công ty, MST, Mô tả)
 */
export default function ProfileStep({
  profileForm,
  setProfileForm,
  onSaveProfile,
  saving,
  fieldErrors = {},
  isEditingTaxCode = false,
  onStartEditTaxCode,
  onCancelEditTaxCode,
}) {
  const taxInputRef = useRef(null);
  const hasSavedTaxCode = Boolean(profileForm.tax_code_masked);
  const showTaxInput = !hasSavedTaxCode || isEditingTaxCode;

  useEffect(() => {
    if (isEditingTaxCode && taxInputRef.current) {
      taxInputRef.current.focus();
    }
  }, [isEditingTaxCode]);

  return (
    <form onSubmit={onSaveProfile} className="space-y-6 text-[13px] max-w-3xl">
      <div>
        <h2 className="text-[17px] font-bold text-slate-900 tracking-tight">
          Bước 1: Thông tin hồ sơ gian hàng
        </h2>
        <p className="text-[12px] text-slate-500 mt-1">
          Cập nhật tên gian hàng, tên pháp lý doanh nghiệp và mã số thuế hợp lệ.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div>
          <label htmlFor="onb-shop-name" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Tên gian hàng <span className="text-rose-600">*</span>
          </label>
          <input
            id="onb-shop-name"
            type="text"
            required
            value={profileForm.name}
            aria-invalid={Boolean(fieldErrors.name)}
            onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
            placeholder="Nhập tên hiển thị với người mua"
            className={`w-full px-3 py-2.5 border rounded-lg focus:outline-none ${
              fieldErrors.name ? 'border-rose-400 focus:border-rose-500' : 'border-slate-300 focus:border-[#4F46E5]'
            }`}
          />
          {fieldErrors.name && (
            <p role="alert" className="text-[11px] font-medium text-rose-600 mt-1 m-0">
              {fieldErrors.name}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="onb-business-name" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Tên công ty / Hộ kinh doanh <span className="text-rose-600">*</span>
          </label>
          <input
            id="onb-business-name"
            type="text"
            required
            value={profileForm.business_name}
            aria-invalid={Boolean(fieldErrors.business_name)}
            onChange={(e) => setProfileForm({ ...profileForm, business_name: e.target.value })}
            placeholder="Theo giấy phép kinh doanh"
            className={`w-full px-3 py-2.5 border rounded-lg focus:outline-none ${
              fieldErrors.business_name ? 'border-rose-400 focus:border-rose-500' : 'border-slate-300 focus:border-[#4F46E5]'
            }`}
          />
          {fieldErrors.business_name && (
            <p role="alert" className="text-[11px] font-medium text-rose-600 mt-1 m-0">
              {fieldErrors.business_name}
            </p>
          )}
        </div>

        <div className="sm:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <label
              htmlFor={showTaxInput ? 'onb-tax-code' : undefined}
              className="block text-[11px] font-bold text-slate-700 uppercase"
            >
              Mã số thuế doanh nghiệp (10–14 chữ số){' '}
              {showTaxInput && <span className="text-rose-600">*</span>}
            </label>
            {hasSavedTaxCode && (
              <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 inline-flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Đã ghi nhận: {profileForm.tax_code_masked}</span>
              </span>
            )}
          </div>

          {!showTaxInput ? (
            <div className="space-y-1.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="font-mono font-semibold text-slate-800 tracking-wider truncate"
                    aria-label={`Mã số thuế đã lưu ${profileForm.tax_code_masked}`}
                  >
                    {profileForm.tax_code_masked}
                  </span>
                </div>
                {onStartEditTaxCode && (
                  <button
                    type="button"
                    onClick={onStartEditTaxCode}
                    className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#4F46E5] hover:text-[#4338CA] hover:underline bg-transparent border-none p-0 cursor-pointer self-start sm:self-auto shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]/30 rounded"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Thay đổi mã số thuế</span>
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500 m-0">
                Mã số thuế đã được lưu trước đó. Bạn không cần nhập lại nếu không có thay đổi.
              </p>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <input
                  ref={taxInputRef}
                  id="onb-tax-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={14}
                  required
                  value={profileForm.tax_code}
                  aria-invalid={Boolean(fieldErrors.tax_code)}
                  placeholder="Nhập mã số thuế 10–14 chữ số"
                  onChange={(e) =>
                    setProfileForm({
                      ...profileForm,
                      tax_code: sanitizeTaxCodeInput(e.target.value),
                    })
                  }
                  className={`flex-1 min-w-0 px-3 py-2.5 border rounded-lg font-mono focus:outline-none ${
                    fieldErrors.tax_code ? 'border-rose-400 focus:border-rose-500' : 'border-slate-300 focus:border-[#4F46E5]'
                  }`}
                />
                {hasSavedTaxCode && onCancelEditTaxCode && (
                  <button
                    type="button"
                    onClick={onCancelEditTaxCode}
                    className="inline-flex items-center gap-1 px-3 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-[12px] font-semibold cursor-pointer shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]/30"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Hủy</span>
                  </button>
                )}
              </div>
              {hasSavedTaxCode && (
                <p className="text-[11px] text-slate-500 m-0">
                  Nhập đầy đủ mã số thuế mới (10–14 chữ số) để thay thế <strong>{profileForm.tax_code_masked}</strong>, hoặc nhấn <strong>Hủy</strong> để giữ nguyên giá trị đã lưu.
                </p>
              )}
              {fieldErrors.tax_code && (
                <p role="alert" className="text-[11px] font-medium text-rose-600 m-0">
                  {fieldErrors.tax_code}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      <div>
        <label htmlFor="onb-shop-desc" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
          Mô tả gian hàng
        </label>
        <textarea
          id="onb-shop-desc"
          rows={4}
          value={profileForm.description}
          aria-invalid={Boolean(fieldErrors.description)}
          onChange={(e) => setProfileForm({ ...profileForm, description: e.target.value })}
          placeholder="Giới thiệu ngắn gọn về ngành hàng, cam kết chất lượng và chính sách bảo hành..."
          className={`w-full px-3 py-2.5 border rounded-lg focus:outline-none ${
            fieldErrors.description ? 'border-rose-400 focus:border-rose-500' : 'border-slate-300 focus:border-[#4F46E5]'
          }`}
        />
        {fieldErrors.description && (
          <p role="alert" className="text-[11px] font-medium text-rose-600 mt-1 m-0">
            {fieldErrors.description}
          </p>
        )}
      </div>

      <div className="pt-4 border-t border-slate-200 flex justify-end">
        <Button type="submit" variant="primary" loading={saving}>
          <span>{saving ? 'Đang lưu...' : 'Lưu & Tiếp tục bước 2'}</span>
          <ArrowRight className="w-4 h-4 ml-1.5" aria-hidden="true" />
        </Button>
      </div>
    </form>
  );
}

ProfileStep.propTypes = {
  profileForm: PropTypes.shape({
    name: PropTypes.string.isRequired,
    business_name: PropTypes.string.isRequired,
    tax_code: PropTypes.string,
    tax_code_masked: PropTypes.string,
    description: PropTypes.string,
  }).isRequired,
  setProfileForm: PropTypes.func.isRequired,
  onSaveProfile: PropTypes.func.isRequired,
  saving: PropTypes.bool.isRequired,
  fieldErrors: PropTypes.object,
  isEditingTaxCode: PropTypes.bool,
  onStartEditTaxCode: PropTypes.func,
  onCancelEditTaxCode: PropTypes.func,
};
