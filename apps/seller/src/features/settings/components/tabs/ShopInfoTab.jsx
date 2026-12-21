import PropTypes from 'prop-types';
import { Store, ExternalLink, Users } from 'lucide-react';
import { Button } from '@taca/ui-components';

/**
 * Tab 1: Thông tin gian hàng, nhận diện hiển thị & pháp lý
 */
export default function ShopInfoTab({
  shopId,
  shopName,
  setShopName,
  slug,
  businessName,
  taxCodeMasked,
  desc,
  setDesc,
  logoUrl,
  setLogoUrl,
  logoEditable = true,
  followerCount = null,
  saving,
  onSaveInfo,
}) {
  const publicIdentifier = slug || shopId;

  return (
    <form onSubmit={onSaveInfo} className="space-y-6 text-[13px]">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-bold text-slate-900 tracking-tight">
            Hồ sơ gian hàng & Hiển thị công khai
          </h2>
          <p className="text-[12px] text-slate-500 mt-1">
            Chỉnh sửa tên hiển thị, ảnh đại diện và giới thiệu gian hàng với người mua.
          </p>
        </div>

        {publicIdentifier && (
          <a
            href={`/shop/${publicIdentifier}`}
            target="_blank"
            rel="noreferrer"
            className="px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg text-[12px] font-semibold transition-colors inline-flex items-center gap-1.5 no-underline self-start sm:self-auto"
          >
            <span>Xem trang gian hàng</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        )}
      </div>

      {/* Logo & Public summary preview */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-5 p-4 bg-slate-50 rounded-xl border border-slate-200">
        <div className="w-16 h-16 rounded-xl bg-[#4F46E5] text-white font-extrabold flex items-center justify-center text-2xl shadow-sm overflow-hidden shrink-0">
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={shopName}
              width={64}
              height={64}
              loading="lazy"
              decoding="async"
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.style.display = 'none';
              }}
              className="w-full h-full object-cover"
            />
          ) : (
            <Store className="w-8 h-8 text-white" aria-hidden="true" />
          )}
        </div>
        <div className="space-y-2 flex-1 min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            {logoEditable ? (
              <>
                <label htmlFor="settings-shop-logo" className="sr-only">
                  Đường dẫn ảnh đại diện gian hàng
                </label>
                <input
                  id="settings-shop-logo"
                  type="text"
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder="Nhập đường dẫn ảnh logo gian hàng (PNG/JPG/WEBP)"
                  className="px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs w-full max-w-md focus:outline-none focus:border-[#4F46E5]"
                />
              </>
            ) : (
              <span className="text-xs font-semibold text-slate-600">
                Ảnh đại diện gian hàng (hệ thống đang nâng cấp tính năng tải ảnh đại diện)
              </span>
            )}
            {typeof followerCount === 'number' && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 bg-white px-2.5 py-1 rounded-lg border border-slate-200">
                <Users className="w-3.5 h-3.5 text-[#4F46E5]" aria-hidden="true" />
                <span>{followerCount.toLocaleString('vi-VN')} người theo dõi</span>
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500">
            Khuyên dùng ảnh vuông tỉ lệ 1:1 (PNG, JPG hoặc WEBP). Tính năng tải ảnh logo trực tiếp lên máy chủ đang được nâng cấp.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div>
          <label htmlFor="settings-shop-name" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Tên gian hàng <span className="text-rose-600">*</span>
          </label>
          <input
            id="settings-shop-name"
            type="text"
            required
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5]"
          />
        </div>

        <div>
          <label htmlFor="settings-shop-slug" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Đường dẫn gian hàng
          </label>
          <input
            id="settings-shop-slug"
            type="text"
            disabled
            value={slug ? `/${slug}` : 'Chưa thiết lập'}
            className="w-full px-3 py-2.5 border border-slate-200 bg-slate-50 rounded-lg text-slate-500 font-mono text-xs"
          />
        </div>

        <div>
          <label htmlFor="settings-business-name" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Tên doanh nghiệp đăng ký
          </label>
          <input
            id="settings-business-name"
            type="text"
            disabled
            value={businessName || 'Chưa cập nhật'}
            className="w-full px-3 py-2.5 border border-slate-200 bg-slate-50 rounded-lg text-slate-500"
          />
        </div>

        <div>
          <label htmlFor="settings-tax-code" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Mã số thuế (đã ẩn bớt)
          </label>
          <input
            id="settings-tax-code"
            type="text"
            disabled
            value={taxCodeMasked || 'Chưa cập nhật'}
            className="w-full px-3 py-2.5 border border-slate-200 bg-slate-50 rounded-lg text-slate-500 font-mono"
          />
        </div>
      </div>

      <div>
        <label htmlFor="settings-shop-desc" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
          Giới thiệu gian hàng
        </label>
        <textarea
          id="settings-shop-desc"
          rows={4}
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          placeholder="Mô tả ngắn về gian hàng, sản phẩm chủ lực và chính sách hỗ trợ khách hàng..."
          className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5]"
        />
      </div>

      <div className="pt-4 border-t border-slate-200 flex justify-end">
        <Button type="submit" variant="primary" loading={saving}>
          {saving ? 'Đang lưu...' : 'Lưu hồ sơ gian hàng'}
        </Button>
      </div>
    </form>
  );
}

ShopInfoTab.propTypes = {
  shopId: PropTypes.string,
  shopName: PropTypes.string.isRequired,
  setShopName: PropTypes.func.isRequired,
  slug: PropTypes.string,
  businessName: PropTypes.string,
  taxCodeMasked: PropTypes.string,
  desc: PropTypes.string,
  setDesc: PropTypes.func.isRequired,
  logoUrl: PropTypes.string,
  setLogoUrl: PropTypes.func.isRequired,
  logoEditable: PropTypes.bool,
  followerCount: PropTypes.number,
  saving: PropTypes.bool.isRequired,
  onSaveInfo: PropTypes.func.isRequired,
};
