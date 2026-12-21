import { useState, useEffect, useMemo, useRef } from 'react';
import PropTypes from 'prop-types';
import { Modal } from '@taca/ui-components';
import {
  X,
  Layers,
  Plus,
  Loader2,
  AlertTriangle,
  Percent,
  Sparkles,
  Search,
  FolderTree,
  CheckCircle2,
} from 'lucide-react';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { VAT_PRESETS, CATEGORY_SLUG_REGEX, toCategorySlug } from '../utils/categorySlug';

function CreateCategoryModalBody({ onClose, categories, defaultParentId, onSuccess }) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [isSlugTouched, setIsSlugTouched] = useState(false);
  const [parentId, setParentId] = useState(defaultParentId || '');
  const [parentSearch, setParentSearch] = useState('');
  const [taxPercent, setTaxPercent] = useState('10');
  const [inheritTax, setInheritTax] = useState(Boolean(defaultParentId));
  const [sortOrder, setSortOrder] = useState('1');
  const [createAnother, setCreateAnother] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdNotice, setCreatedNotice] = useState('');

  const nameInputRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => nameInputRef.current?.focus(), 50);
    return () => clearTimeout(timer);
  }, []);

  const eligibleParents = useMemo(() => {
    const q = parentSearch.trim().toLowerCase();
    return categories.filter((c) => {
      if (c.status === 'ARCHIVED' || (c.depth || 1) >= 5) return false;
      if (!q) return true;
      return c.name?.toLowerCase().includes(q) || c.slug?.toLowerCase().includes(q);
    });
  }, [categories, parentSearch]);

  const selectedParent = useMemo(
    () => categories.find((c) => c.category_id === parentId) || null,
    [categories, parentId]
  );

  const inheritedVatDisplay = useMemo(() => {
    if (!selectedParent) return null;
    if (selectedParent.tax_rate_bps !== null && selectedParent.tax_rate_bps !== undefined) {
      return `${selectedParent.tax_rate_bps / 100}%`;
    }
    return 'theo nhánh gốc';
  }, [selectedParent]);

  const isRoot = !parentId;
  const nextDepth = selectedParent ? (selectedParent.depth || 1) + 1 : 1;

  const handleNameChange = (val) => {
    setName(val);
    if (error) setError('');
    if (!isSlugTouched) {
      setSlug(toCategorySlug(val));
    }
  };

  const resetFormFields = () => {
    setName('');
    setSlug('');
    setIsSlugTouched(false);
    setParentSearch('');
    setError('');
    if (isRoot) {
      setTaxPercent('10');
      setInheritTax(false);
    }
    setTimeout(() => nameInputRef.current?.focus(), 50);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Vui lòng nhập tên danh mục.');
      return;
    }
    if (trimmedName.length > 120) {
      setError('Tên danh mục tối đa 120 ký tự.');
      return;
    }

    const finalSlug = (slug.trim() || toCategorySlug(trimmedName)).toLowerCase();
    if (!finalSlug || !CATEGORY_SLUG_REGEX.test(finalSlug) || finalSlug.length > 160) {
      setError('Đường dẫn tĩnh chỉ gồm chữ thường không dấu, số và dấu gạch ngang đơn (VD: thoi-trang-nam).');
      return;
    }

    if (isRoot && (inheritTax || taxPercent === '' || Number.isNaN(Number(taxPercent)))) {
      setError('Danh mục gốc bắt buộc phải cấu hình thuế suất VAT mặc định cho các nhánh con.');
      return;
    }

    let taxRateBps = null;
    if (!inheritTax && taxPercent !== '') {
      taxRateBps = Math.round(Number(taxPercent) * 100);
      if (taxRateBps < 0 || taxRateBps > 10000) {
        setError('Thuế suất VAT phải nằm trong khoảng từ 0% đến 100%.');
        return;
      }
    }

    const parsedSortOrder = Math.max(0, Math.floor(Number(sortOrder) || 0));

    try {
      setSubmitting(true);
      setError('');
      await onSuccess({
        parent_id: parentId || null,
        name: trimmedName,
        slug: finalSlug,
        tax_rate_bps: taxRateBps,
        sort_order: parsedSortOrder,
      });

      if (createAnother) {
        resetFormFields();
        setSortOrder((prev) => String((Number(prev) || 1) + 1));
        setCreatedNotice(`Đã tạo "${trimmedName}". Bạn có thể tiếp tục thêm danh mục mới.`);
        setTimeout(() => setCreatedNotice(''), 3500);
      } else {
        onClose();
      }
    } catch (err) {
      if (isCancellation(err)) return;
      setError(getSafeErrorMessage(err, 'Có lỗi xảy ra khi tạo danh mục.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="-m-4 flex flex-col max-h-[88vh] overflow-hidden">
      {/* Header */}
      <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-blue-100 flex items-center justify-center text-[#0A68FF]">
            <Layers className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {selectedParent ? 'Thêm danh mục con' : 'Thêm danh mục mới'}
            </h3>
            <p className="text-xs text-slate-500 font-medium">
              Khởi tạo danh mục ngành hàng · Cấp {nextDepth}/5
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          aria-label="Đóng hộp thoại"
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/50 transition-colors cursor-pointer disabled:opacity-40"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Form Body */}
      <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          {createdNotice && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>{createdNotice}</span>
            </div>
          )}

          {/* Danh mục cha */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label htmlFor="create-cat-parent" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                Danh mục cha
              </label>
              <span className="text-[11px] font-semibold text-[#0A68FF] bg-blue-50 px-2 py-0.5 rounded-full flex items-center gap-1">
                <FolderTree className="w-3 h-3" aria-hidden="true" />
                {selectedParent ? `${selectedParent.name} › Mới (Cấp ${nextDepth})` : 'Danh mục gốc (Cấp 1)'}
              </span>
            </div>

            {categories.length > 6 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="text"
                  value={parentSearch}
                  onChange={(e) => setParentSearch(e.target.value)}
                  placeholder="Lọc nhanh danh mục cha..."
                  aria-label="Lọc nhanh danh mục cha"
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0A68FF]/20 focus:border-[#0A68FF]"
                />
              </div>
            )}

            <select
              id="create-cat-parent"
              value={parentId}
              onChange={(e) => {
                const nextId = e.target.value;
                setParentId(nextId);
                if (nextId) {
                  setInheritTax(true);
                } else {
                  setInheritTax(false);
                  setTaxPercent('10');
                }
              }}
              className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0A68FF]/20 focus:border-[#0A68FF]"
            >
              <option value="">-- Danh mục gốc (Cấp 1) --</option>
              {eligibleParents.map((c) => (
                <option key={c.category_id} value={c.category_id}>
                  {'— '.repeat((c.depth || 1) - 1)}
                  {c.name} (Cấp {c.depth || 1})
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500">
              Cây danh mục hỗ trợ tối đa 5 cấp. Danh mục đã lưu trữ được ẩn khỏi danh sách chọn.
            </p>
          </div>

          {/* Tên hiển thị */}
          <div className="space-y-1.5">
            <label htmlFor="create-cat-name" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
              Tên hiển thị danh mục <span className="text-rose-500">*</span>
            </label>
            <input
              id="create-cat-name"
              ref={nameInputRef}
              type="text"
              maxLength={120}
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="Ví dụ: Thời trang Nam, Mỹ phẩm chăm sóc da..."
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#0A68FF]/20 focus:border-[#0A68FF]"
            />
          </div>

          {/* Đường dẫn tĩnh */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="create-cat-slug" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                Đường dẫn trang danh mục <span className="text-rose-500">*</span>
              </label>
              {isSlugTouched && name.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setIsSlugTouched(false);
                    setSlug(toCategorySlug(name));
                  }}
                  className="text-[11px] font-semibold text-[#0A68FF] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  <span>Tạo lại từ tên</span>
                </button>
              )}
            </div>
            <input
              id="create-cat-slug"
              type="text"
              maxLength={160}
              value={slug}
              onChange={(e) => {
                setIsSlugTouched(true);
                setSlug(e.target.value);
              }}
              placeholder="thoi-trang-nam"
              className="w-full px-3.5 py-2.5 text-xs font-mono rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0A68FF]/20 focus:border-[#0A68FF]"
            />
          </div>

          {/* Thuế suất VAT */}
          <div className="p-3.5 bg-blue-50/60 rounded-xl border border-blue-200/80 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="create-cat-vat" className="text-xs font-bold text-blue-900 uppercase tracking-wider flex items-center gap-1.5">
                <Percent className="w-3.5 h-3.5 text-[#0A68FF]" aria-hidden="true" />
                Thuế suất VAT
              </label>
              {!isRoot && (
                <label className="flex items-center gap-1.5 text-xs text-blue-800 cursor-pointer select-none font-medium">
                  <input
                    type="checkbox"
                    checked={inheritTax}
                    onChange={(e) => setInheritTax(e.target.checked)}
                    className="rounded text-[#0A68FF]"
                  />
                  <span>Kế thừa từ danh mục cha</span>
                </label>
              )}
            </div>

            {inheritTax ? (
              <p className="text-xs text-blue-800 bg-white/70 px-3 py-2 rounded-lg border border-blue-100">
                Tự động áp dụng mức VAT{' '}
                <strong className="text-[#0A68FF]">{inheritedVatDisplay}</strong> từ{' '}
                <strong>{selectedParent?.name}</strong>.
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <input
                    id="create-cat-vat"
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    value={taxPercent}
                    onChange={(e) => setTaxPercent(e.target.value)}
                    placeholder="10"
                    className="w-20 px-3 py-1.5 text-sm bg-white font-bold rounded-lg border border-blue-300 text-blue-900 focus:outline-hidden focus:ring-2 focus:ring-[#0A68FF]/30"
                  />
                  <span className="text-xs font-bold text-blue-900">%</span>
                </div>
                <div className="flex items-center gap-1">
                  {VAT_PRESETS.map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setTaxPercent(String(pct))}
                      className={`px-2 py-1 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                        Number(taxPercent) === pct
                          ? 'bg-[#0A68FF] text-white border-[#0A68FF]'
                          : 'bg-white text-blue-800 border-blue-200 hover:bg-blue-100/60'
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>
            )}
            <p className="text-[11px] text-blue-800/90 leading-relaxed">
              {isRoot
                ? 'Danh mục gốc bắt buộc có mức VAT mặc định để các nhánh con kế thừa.'
                : 'Bạn có thể kế thừa từ danh mục cha hoặc nhập mức VAT riêng cho danh mục này.'}
            </p>
          </div>

          {/* Thứ tự hiển thị */}
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-1">
              <label htmlFor="create-cat-sort" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                Thứ tự hiển thị
              </label>
              <p className="text-[11px] text-slate-500">Số nhỏ hơn sẽ hiển thị trước trên menu người mua.</p>
            </div>
            <input
              id="create-cat-sort"
              type="number"
              min="0"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              className="w-24 px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#0A68FF]/20 focus:border-[#0A68FF]"
            />
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Sticky Footer Actions */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none font-medium">
            <input
              type="checkbox"
              checked={createAnother}
              onChange={(e) => setCreateAnother(e.target.checked)}
              className="rounded text-[#0A68FF]"
            />
            <span>Lưu &amp; tạo tiếp</span>
          </label>

          <div className="flex items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-200/60 rounded-xl transition-colors cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 bg-[#0A68FF] hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Đang tạo...</span>
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Tạo danh mục</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

CreateCategoryModalBody.propTypes = {
  onClose: PropTypes.func.isRequired,
  categories: PropTypes.array.isRequired,
  defaultParentId: PropTypes.string,
  onSuccess: PropTypes.func.isRequired,
};

export default function CreateCategoryModal({
  isOpen,
  onClose,
  categories,
  defaultParentId = '',
  onSuccess,
}) {
  if (!isOpen) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Thêm danh mục mới"
      width="max-w-lg"
      hideHeader
      hideCloseButton
    >
      <CreateCategoryModalBody
        key={defaultParentId || 'root'}
        onClose={onClose}
        categories={categories}
        defaultParentId={defaultParentId}
        onSuccess={onSuccess}
      />
    </Modal>
  );
}

CreateCategoryModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  categories: PropTypes.array.isRequired,
  defaultParentId: PropTypes.string,
  onSuccess: PropTypes.func.isRequired,
};
