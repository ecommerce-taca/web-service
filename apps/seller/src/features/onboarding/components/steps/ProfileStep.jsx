import PropTypes from 'prop-types';
import { ArrowRight } from 'lucide-react';
import { Button } from '@taca/ui-components';

/**
 * Step 1: Thông tin hồ sơ gian hàng (Tên, Tên công ty, MST, Mô tả)
 */
export default function ProfileStep({ profileForm, setProfileForm, onSaveProfile, saving }) {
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
            onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
            placeholder="Nhập tên hiển thị với người mua"
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:border-[#4F46E5]"
          />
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
            onChange={(e) => setProfileForm({ ...profileForm, business_name: e.target.value })}
            placeholder="Theo giấy phép kinh doanh"
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:border-[#4F46E5]"
          />
        </div>

        <div className="sm:col-span-2">
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="onb-tax-code" className="block text-[11px] font-bold text-slate-700 uppercase">
              Mã số thuế doanh nghiệp (10–14 chữ số) {!profileForm.tax_code_masked && <span className="text-rose-600">*</span>}
            </label>
            {profileForm.tax_code_masked && (
              <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                Đã ghi nhận: {profileForm.tax_code_masked}
              </span>
            )}
          </div>
          <input
            id="onb-tax-code"
            type="text"
            required={!profileForm.tax_code_masked}
            value={profileForm.tax_code}
            placeholder={profileForm.tax_code_masked || 'Nhập mã số thuế 10–14 chữ số'}
            onChange={(e) => setProfileForm({ ...profileForm, tax_code: e.target.value.replace(/\D/g, '') })}
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:border-[#4F46E5]"
          />
          {profileForm.tax_code_masked && !profileForm.tax_code && (
            <p className="text-[11px] text-slate-500 mt-1">
              Hệ thống đã lưu mã số thuế <strong>{profileForm.tax_code_masked}</strong>. Bạn có thể để trống để giữ nguyên hoặc nhập mã mới để cập nhật.
            </p>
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
          onChange={(e) => setProfileForm({ ...profileForm, description: e.target.value })}
          placeholder="Giới thiệu ngắn gọn về ngành hàng, cam kết chất lượng và chính sách bảo hành..."
          className="w-full px-3 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:border-[#4F46E5]"
        />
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
};
