import { useState, useEffect } from 'react';
import PropTypes from 'prop-types';
import { Check, MapPin } from 'lucide-react';
import { Button } from '@taca/ui-components';
import {
  ALL_PROVINCES,
  getWardsByProvince,
  findProvinceByCode,
  findWardByCode,
  findProvinceByName,
  findWardByName,
} from '../../../../../../../shared/utils/location';

const AVAILABLE_CARRIERS = ['GHTK', 'GHN', 'SPX', 'Viettel Post', 'J&T Express'];

/**
 * Tab 2: Địa chỉ kho lấy hàng & Cấu hình vận chuyển mặc định
 */
export default function WarehouseTab({
  warehouseName,
  setWarehouseName,
  warehouseContact,
  setWarehouseContact,
  warehousePhone,
  setWarehousePhone,
  warehouseProvince,
  setWarehouseProvince,
  warehouseDistrict,
  setWarehouseDistrict,
  warehouseWard,
  setWarehouseWard,
  warehousePostalCode,
  setWarehousePostalCode,
  warehouseAddressLine1,
  setWarehouseAddressLine1,
  codEnabled,
  setCodEnabled,
  carrierPreferences,
  setCarrierPreferences,
  saving,
  readOnly = false,
  onSaveWarehouse,
}) {
  const [selectedProvinceCode, setSelectedProvinceCode] = useState('');
  const [selectedWardCode, setSelectedWardCode] = useState('');
  const [wards, setWards] = useState([]);

  useEffect(() => {
    if (warehouseProvince && !selectedProvinceCode) {
      const matchedP = findProvinceByName(warehouseProvince);
      if (matchedP) {
        const wList = getWardsByProvince(matchedP.code);
        Promise.resolve().then(() => {
          setSelectedProvinceCode(matchedP.code);
          setWards(wList);
          if (warehouseWard) {
            const matchedW = findWardByName(matchedP.code, warehouseWard);
            if (matchedW) setSelectedWardCode(matchedW.code);
          }
        });
      }
    }
  }, [warehouseProvince, warehouseWard, selectedProvinceCode]);

  return (
    <form onSubmit={onSaveWarehouse} className="space-y-6 text-[13px]">
      <div>
        <h2 className="text-[16px] font-bold text-slate-900 tracking-tight">
          Kho lấy hàng & Tùy chọn vận chuyển
        </h2>
        <p className="text-[12px] text-slate-500 mt-1">
          Đơn vị vận chuyển sẽ đến lấy kiện hàng theo địa chỉ này. Bạn có thể bật thanh toán COD và chọn đối tác ưu tiên.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div>
          <label htmlFor="settings-wh-name" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Tên kho lấy hàng <span className="text-rose-600">*</span>
          </label>
          <input
            id="settings-wh-name"
            type="text"
            required
            value={warehouseName}
            onChange={(e) => setWarehouseName(e.target.value)}
            placeholder="VD: Kho Tổng Quận 1"
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5]"
          />
        </div>
        <div>
          <label htmlFor="settings-wh-contact" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Người phụ trách kho <span className="text-rose-600">*</span>
          </label>
          <input
            id="settings-wh-contact"
            type="text"
            required
            value={warehouseContact}
            onChange={(e) => setWarehouseContact(e.target.value)}
            placeholder="Họ tên người bàn giao hàng"
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5]"
          />
        </div>

        <div>
          <label htmlFor="settings-wh-phone" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Số điện thoại liên hệ kho <span className="text-rose-600">*</span>
          </label>
          <input
            id="settings-wh-phone"
            type="text"
            required
            value={warehousePhone}
            onChange={(e) => setWarehousePhone(e.target.value)}
            placeholder="VD: 0901234567"
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5]"
          />
        </div>

        <div>
          <label htmlFor="settings-wh-postal" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Mã bưu chính
          </label>
          <input
            id="settings-wh-postal"
            type="text"
            value={warehousePostalCode}
            onChange={(e) => setWarehousePostalCode(e.target.value)}
            placeholder="VD: 700000"
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5]"
          />
        </div>

        <div>
          <label htmlFor="settings-wh-province" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Tỉnh / Thành phố <span className="text-rose-600">*</span>
          </label>
          <select
            id="settings-wh-province"
            required
            value={selectedProvinceCode}
            onChange={(e) => {
              const code = e.target.value;
              setSelectedProvinceCode(code);
              setSelectedWardCode('');
              const p = findProvinceByCode(code);
              const wList = getWardsByProvince(code);
              setWards(wList);
              setWarehouseProvince(p ? p.name : '');
              setWarehouseWard('');
              setWarehouseDistrict('');
            }}
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#4F46E5]"
          >
            <option value="">-- Chọn Tỉnh / Thành phố --</option>
            {ALL_PROVINCES.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="settings-wh-ward" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Phường / Xã <span className="text-rose-600">*</span>
          </label>
          <select
            id="settings-wh-ward"
            required
            disabled={!selectedProvinceCode}
            value={selectedWardCode}
            onChange={(e) => {
              const wCode = e.target.value;
              setSelectedWardCode(wCode);
              const w = findWardByCode(selectedProvinceCode, wCode);
              setWarehouseWard(w ? w.name : '');
              setWarehouseDistrict('');
            }}
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#4F46E5] disabled:bg-slate-100 disabled:text-slate-400"
          >
            <option value="">
              {selectedProvinceCode ? '-- Chọn Phường / Xã --' : 'Chọn Tỉnh/Thành trước'}
            </option>
            {wards.map((w) => (
              <option key={w.code} value={w.code}>
                {w.name}
              </option>
            ))}
          </select>
        </div>

        {warehouseDistrict && (
          <div className="sm:col-span-2">
            <label htmlFor="settings-wh-district" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
              Quận / Huyện (tùy chọn)
            </label>
            <input
              id="settings-wh-district"
              type="text"
              value={warehouseDistrict}
              onChange={(e) => setWarehouseDistrict(e.target.value)}
              className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5]"
            />
          </div>
        )}

        <div className="sm:col-span-2">
          <label htmlFor="settings-wh-line1" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Địa chỉ chi tiết (số nhà, tên đường, tòa nhà) <span className="text-rose-600">*</span>
          </label>
          <input
            id="settings-wh-line1"
            type="text"
            required
            value={warehouseAddressLine1}
            onChange={(e) => setWarehouseAddressLine1(e.target.value)}
            placeholder="Số nhà, tên đường, khu vực..."
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5]"
          />
        </div>
      </div>

      {/* Preview địa chỉ */}
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-[12px] text-slate-700 flex items-start gap-2.5">
        <MapPin className="w-4 h-4 text-[#4F46E5] shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <span className="font-bold">Địa chỉ lấy hàng: </span>
          <span className="font-medium text-slate-900">
            {[warehouseAddressLine1, warehouseWard, warehouseDistrict, warehouseProvince]
              .filter(Boolean)
              .join(', ') || 'Chưa hoàn tất chọn địa chỉ'}
          </span>
        </div>
      </div>

      {/* COD & Preferred Carriers */}
      <div className="space-y-4 pt-2 border-t border-slate-100">
        <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between gap-4">
          <div>
            <p className="font-bold text-slate-800">Thanh toán khi nhận hàng (COD)</p>
            <p className="text-xs text-slate-500 mt-0.5">
              Cho phép người mua thanh toán tiền mặt khi shipper giao hàng.
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={codEnabled}
              onChange={(e) => setCodEnabled(e.target.checked)}
              aria-label="Bật hoặc tắt thanh toán khi nhận hàng COD"
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-slate-200 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#4F46E5]" />
          </label>
        </div>

        <div className="border border-slate-200 rounded-xl p-4 space-y-3">
          <p className="font-bold text-slate-800 text-xs uppercase tracking-wider">
            Đơn vị vận chuyển ưu tiên
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {AVAILABLE_CARRIERS.map((carrier) => {
              const isSelected = carrierPreferences.includes(carrier);
              return (
                <button
                  key={carrier}
                  type="button"
                  disabled={readOnly}
                  aria-pressed={isSelected}
                  onClick={() => {
                    if (readOnly) return;
                    if (isSelected) {
                      setCarrierPreferences(carrierPreferences.filter((c) => c !== carrier));
                    } else {
                      setCarrierPreferences([...carrierPreferences, carrier]);
                    }
                  }}
                  className={`p-3 rounded-lg border text-left font-semibold text-xs flex items-center justify-between transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                    isSelected
                      ? 'bg-indigo-50 border-[#4F46E5] text-[#4F46E5]'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span>{carrier}</span>
                  {isSelected && <Check className="w-4 h-4 text-[#4F46E5]" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-3 flex-wrap">
        {readOnly ? (
          <p className="text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5 w-full">
            Gian hàng đã được phê duyệt hoạt động. Hệ thống hiện khóa chỉnh sửa địa chỉ kho trực tiếp tại đây (chỉ áp dụng khi hồ sơ đang ở trạng thái thiết lập). Vui lòng liên hệ hỗ trợ đối tác Taca nếu cần thay đổi kho lấy hàng.
          </p>
        ) : (
          <div className="w-full flex justify-end">
            <Button type="submit" variant="primary" loading={saving}>
              {saving ? 'Đang lưu...' : 'Lưu cấu hình kho & vận chuyển'}
            </Button>
          </div>
        )}
      </div>
    </form>
  );
}

WarehouseTab.propTypes = {
  warehouseName: PropTypes.string.isRequired,
  setWarehouseName: PropTypes.func.isRequired,
  warehouseContact: PropTypes.string.isRequired,
  setWarehouseContact: PropTypes.func.isRequired,
  warehousePhone: PropTypes.string.isRequired,
  setWarehousePhone: PropTypes.func.isRequired,
  warehouseProvince: PropTypes.string.isRequired,
  setWarehouseProvince: PropTypes.func.isRequired,
  warehouseDistrict: PropTypes.string,
  setWarehouseDistrict: PropTypes.func.isRequired,
  warehouseWard: PropTypes.string.isRequired,
  setWarehouseWard: PropTypes.func.isRequired,
  warehousePostalCode: PropTypes.string,
  setWarehousePostalCode: PropTypes.func.isRequired,
  warehouseAddressLine1: PropTypes.string.isRequired,
  setWarehouseAddressLine1: PropTypes.func.isRequired,
  codEnabled: PropTypes.bool.isRequired,
  setCodEnabled: PropTypes.func.isRequired,
  carrierPreferences: PropTypes.arrayOf(PropTypes.string).isRequired,
  setCarrierPreferences: PropTypes.func.isRequired,
  saving: PropTypes.bool.isRequired,
  readOnly: PropTypes.bool,
  onSaveWarehouse: PropTypes.func.isRequired,
};
