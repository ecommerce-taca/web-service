import { useEffect } from 'react';
import PropTypes from 'prop-types';
import { MapPin, ArrowLeft, ArrowRight } from 'lucide-react';
import { Button } from '@taca/ui-components';
import {
  ALL_PROVINCES,
  getWardsByProvince,
  findProvinceByCode,
  findWardByCode,
  findProvinceByName,
  findWardByName,
} from '../../../../../../../shared/utils/location';

/**
 * Step 3: Địa chỉ kho hàng & Lấy hàng
 */
export default function WarehouseStep({
  warehouseForm,
  setWarehouseForm,
  selectedProvinceCode,
  setSelectedProvinceCode,
  selectedWardCode,
  setSelectedWardCode,
  wards,
  setWards,
  saving,
  onSaveWarehouse,
  onBackToKyc
}) {
  // Tự động phân giải mã Tỉnh/Xã theo tên nếu chưa có mã
  useEffect(() => {
    if (!selectedProvinceCode && warehouseForm.province) {
      const matchedP = findProvinceByName(warehouseForm.province);
      if (matchedP) {
        setSelectedProvinceCode(matchedP.code);
        const wList = getWardsByProvince(matchedP.code);
        setWards(wList);

        if (!selectedWardCode && warehouseForm.ward) {
          const matchedW = findWardByName(matchedP.code, warehouseForm.ward);
          if (matchedW) {
            setSelectedWardCode(matchedW.code);
          }
        }
      }
    }
  }, [warehouseForm.province, warehouseForm.ward, selectedProvinceCode, selectedWardCode, setSelectedProvinceCode, setSelectedWardCode, setWards]);
  return (
    <form onSubmit={onSaveWarehouse} className="space-y-6 text-[13px] max-w-3xl">
      <div>
        <h2 className="text-[17px] font-bold text-slate-900 tracking-tight">
          Bước 3: Địa chỉ kho lấy hàng
        </h2>
        <p className="text-[12px] text-slate-500 mt-1">
          Chọn địa chỉ kho chuẩn hóa để đối tác vận chuyển đến lấy và trả hàng.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div>
          <label htmlFor="onb-wh-name" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Tên kho lấy hàng <span className="text-rose-600">*</span>
          </label>
          <input
            id="onb-wh-name"
            type="text"
            required
            value={warehouseForm.warehouse_name}
            onChange={(e) => setWarehouseForm({ ...warehouseForm, warehouse_name: e.target.value })}
            placeholder="VD: Kho Tổng Quận 1"
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:border-[#4F46E5]"
          />
        </div>

        <div>
          <label htmlFor="onb-wh-contact" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Người phụ trách kho <span className="text-rose-600">*</span>
          </label>
          <input
            id="onb-wh-contact"
            type="text"
            required
            value={warehouseForm.contact_name}
            onChange={(e) => setWarehouseForm({ ...warehouseForm, contact_name: e.target.value })}
            placeholder="VD: Nguyễn Văn A"
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:border-[#4F46E5]"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="onb-wh-phone" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Số điện thoại liên hệ lấy hàng <span className="text-rose-600">*</span>
          </label>
          <input
            id="onb-wh-phone"
            type="text"
            required
            value={warehouseForm.contact_phone}
            onChange={(e) => setWarehouseForm({ ...warehouseForm, contact_phone: e.target.value })}
            placeholder="VD: 0901234567"
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:border-[#4F46E5]"
          />
        </div>

        {/* Dropdown Tỉnh / Thành phố */}
        <div>
          <label htmlFor="onb-wh-province" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Tỉnh / Thành phố <span className="text-rose-600">*</span>
          </label>
          <select
            id="onb-wh-province"
            value={selectedProvinceCode}
            onChange={(e) => {
              const code = e.target.value;
              setSelectedProvinceCode(code);
              setSelectedWardCode('');
              const p = findProvinceByCode(code);
              const wList = getWardsByProvince(code);
              setWards(wList);
              setWarehouseForm((prev) => ({
                ...prev,
                province: p ? p.name : '',
                ward: '',
                district: '',
              }));
            }}
            required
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

        {/* Dropdown Phường / Xã */}
        <div>
          <label htmlFor="onb-wh-ward" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Phường / Xã <span className="text-rose-600">*</span>
          </label>
          <select
            id="onb-wh-ward"
            value={selectedWardCode}
            onChange={(e) => {
              const wCode = e.target.value;
              setSelectedWardCode(wCode);
              const w = findWardByCode(selectedProvinceCode, wCode);
              setWarehouseForm((prev) => ({
                ...prev,
                ward: w ? w.name : '',
                district: '',
              }));
            }}
            disabled={!selectedProvinceCode}
            required
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#4F46E5] disabled:bg-slate-100 disabled:text-slate-400"
          >
            <option value="">{selectedProvinceCode ? '-- Chọn Phường / Xã --' : 'Vui lòng chọn Tỉnh/Thành trước'}</option>
            {wards.map((w) => (
              <option key={w.code} value={w.code}>
                {w.name}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="onb-wh-line1" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
            Địa chỉ chi tiết (số nhà, tên đường, tòa nhà) <span className="text-rose-600">*</span>
          </label>
          <input
            id="onb-wh-line1"
            type="text"
            required
            value={warehouseForm.line1}
            onChange={(e) => setWarehouseForm({ ...warehouseForm, line1: e.target.value })}
            placeholder="VD: Số 28 Đường Nguyễn Huệ..."
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:border-[#4F46E5]"
          />
        </div>
      </div>

      {/* Preview địa chỉ kho hàng */}
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-[12px] text-slate-700 flex items-start gap-2.5">
        <MapPin className="w-4 h-4 text-[#4F46E5] shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <span className="font-bold">Địa chỉ lấy hàng: </span>
          <span className="font-medium text-slate-900">
            {warehouseForm.line1 ? `${warehouseForm.line1}, ` : ''}
            {warehouseForm.ward ? `${warehouseForm.ward}, ` : ''}
            {warehouseForm.province || 'Chưa chọn địa chỉ'}
          </span>
        </div>
      </div>

      <div className="pt-4 border-t border-slate-200 flex justify-between items-center gap-3">
        <button
          type="button"
          onClick={onBackToKyc}
          className="px-4 py-2 text-slate-600 hover:text-slate-900 font-semibold cursor-pointer inline-flex items-center gap-1.5"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Quay lại bước 2</span>
        </button>

        <Button type="submit" variant="primary" loading={saving}>
          <span>{saving ? 'Đang lưu...' : 'Lưu & Tiếp tục bước 4'}</span>
          <ArrowRight className="w-4 h-4 ml-1.5" aria-hidden="true" />
        </Button>
      </div>
    </form>
  );
}

WarehouseStep.propTypes = {
  warehouseForm: PropTypes.shape({
    warehouse_name: PropTypes.string.isRequired,
    contact_name: PropTypes.string.isRequired,
    contact_phone: PropTypes.string.isRequired,
    line1: PropTypes.string.isRequired,
    line2: PropTypes.string,
    ward: PropTypes.string.isRequired,
    district: PropTypes.string,
    province: PropTypes.string.isRequired,
    postal_code: PropTypes.string,
    carrier_preferences: PropTypes.array,
    cod_enabled: PropTypes.bool,
  }).isRequired,
  setWarehouseForm: PropTypes.func.isRequired,
  selectedProvinceCode: PropTypes.string.isRequired,
  setSelectedProvinceCode: PropTypes.func.isRequired,
  selectedWardCode: PropTypes.string.isRequired,
  setSelectedWardCode: PropTypes.func.isRequired,
  wards: PropTypes.arrayOf(PropTypes.object).isRequired,
  setWards: PropTypes.func.isRequired,
  saving: PropTypes.bool.isRequired,
  onSaveWarehouse: PropTypes.func.isRequired,
  onBackToKyc: PropTypes.func.isRequired,
};
