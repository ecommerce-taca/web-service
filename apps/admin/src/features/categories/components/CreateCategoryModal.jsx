import { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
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

const VAT_PRESETS = [0, 5, 8, 10];

function toSlug(val) {
  return String(val || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

export default function CreateCategoryModal({ isOpen, onClose, categories, onSuccess }) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [isSlugTouched, setIsSlugTouched] = useState(false);
  const [parentId, setParentId] = useState('');
  const [parentSearch, setParentSearch] = useState('');
  const [taxPercent, setTaxPercent] = useState('10'); // Default 10% VAT -> 1000 bps
  const [inheritTax, setInheritTax] = useState(false);
  const [sortOrder, setSortOrder] = useState('1');
  const [createAnother, setCreateAnother] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdNotice, setCreatedNotice] = useState('');

  const nameInputRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const timer = setTimeout(() => nameInputRef.current?.focus(), 50);
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, submitting]);

  const eligibleParents = useMemo(() => {
    const q = parentSearch.trim().toLowerCase();
    return categories.filter((c) => {
      if (c.status === 'ARCHIVED' || (c.depth || 1) >= 5) return false;
      if (!q) return true;
      return (
        c.name?.toLowerCase().includes(q) ||
        c.slug?.toLowerCase().includes(q)
      );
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

  if (!isOpen) return null;

  const isRoot = !parentId;
  const nextDepth = selectedParent ? (selectedParent.depth || 1) + 1 : 1;

  const handleNameChange = (val) => {
    setName(val);
    if (error) setError('');
    if (!isSlugTouched) {
      setSlug(toSlug(val));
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
    if (!name.trim()) {
      setError('Vui lòng nhập tên danh mục.');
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
        setError('Thuế suất VAT phải nằm trong khoảng từ 0% đến 100% (0 đến 10.000 bps).');
        return;
      }
    }

    try {
      setSubmitting(true);
      setError('');
      await onSuccess({
        parent_id: parentId || null,
        name: name.trim(),
        slug: slug.trim() || toSlug(name),
        tax_rate_bps: taxRateBps,
        sort_order: Number(sortOrder) || 1,
      });

      if (createAnother) {
        const createdName = name.trim();
        resetFormFields();
        setSortOrder((prev) => String((Number(prev) || 1) + 1));
        setCreatedNotice(`Đã tạo "${createdName}". Bạn có thể tiếp tục thêm danh mục mới.`);
        setTimeout(() => setCreatedNotice(''), 3500);
      } else {
        setParentId('');
        resetFormFields();
        onClose();
      }
    } catch (err) {
      if (isCancellation(err)) return;
      setError(getSafeErrorMessage(err, 'Có lỗi xảy ra khi tạo danh mục.'));
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="relative bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] overflow-hidden flex flex-col animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-100 flex items-center justify-center text-[#0A68FF]">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Thêm danh mục mới</h3>
              <p className="text-xs text-slate-500 font-medium">
                Khởi tạo taxonomy ngành hàng · Cấp {nextDepth}/5
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/50 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="p-6 space-y-4 overflow-y-auto flex-1">
            {createdNotice && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{createdNotice}</span>
              </div>
            )}

            {/* Danh mục cha */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Danh mục cha
                </label>
                <span className="text-[11px] font-semibold text-[#0A68FF] bg-blue-50 px-2 py-0.5 rounded-full flex items-center gap-1">
                  <FolderTree className="w-3 h-3" />
                  {selectedParent ? `${selectedParent.name} › Mới (Cấp ${nextDepth})` : 'Danh mục gốc (Cấp 1)'}
                </span>
              </div>

              {categories.length > 6 && (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={parentSearch}
                    onChange={(e) => setParentSearch(e.target.value)}
                    placeholder="Lọc nhanh danh mục cha..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0A68FF]/20 focus:border-[#0A68FF]"
                  />
                </div>
              )}

              <select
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
                <option value="">-- Danh mục gốc - Cấp 1 --</option>
                {eligibleParents.map((c) => (
                  <option key={c.category_id} value={c.category_id}>
                    {'— '.repeat((c.depth || 1) - 1)}
                    {c.name} (Cấp {c.depth || 1})
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500">
                Độ sâu tối đa là 5 cấp. Danh mục đã lưu trữ (Archived) được ẩn khỏi danh sách.
              </p>
            </div>

            {/* Tên hiển thị */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                Tên hiển thị danh mục <span className="text-rose-500">*</span>
              </label>
              <input
                ref={nameInputRef}
                type="text"
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="Ví dụ: Thời trang Nam, Mỹ phẩm chăm sóc da..."
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#0A68FF]/20 focus:border-[#0A68FF]"
              />
            </div>

            {/* Slug */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Đường dẫn tĩnh (Slug) <span className="text-rose-500">*</span>
                </label>
                {isSlugTouched && name.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsSlugTouched(false);
                      setSlug(toSlug(name));
                    }}
                    className="text-[11px] font-semibold text-[#0A68FF] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Tạo lại từ tên</span>
                  </button>
                )}
              </div>
              <input
                type="text"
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
                <label className="text-xs font-bold text-blue-900 uppercase tracking-wider flex items-center gap-1.5">
                  <Percent className="w-3.5 h-3.5 text-[#0A68FF]" />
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
                  Tự động kế thừa thuế suất VAT{' '}
                  <strong className="text-[#0A68FF]">{inheritedVatDisplay}</strong> từ{' '}
                  <strong>{selectedParent?.name}</strong>.
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <input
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
                  <span className="text-[11px] text-blue-700 ml-auto">
                    = {taxPercent ? Math.round(Number(taxPercent) * 100) : 0} bps
                  </span>
                </div>
              )}
              <p className="text-[11px] text-blue-800/90 leading-relaxed">
                {isRoot
                  ? 'Danh mục gốc bắt buộc cấu hình thuế suất VAT mặc định cho các nhánh con.'
                  : 'Đơn vị lưu trữ là Basis Points (10% = 1.000 bps).'}
              </p>
            </div>

            {/* Thứ tự hiển thị */}
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Thứ tự hiển thị
                </label>
                <p className="text-[11px] text-slate-500">Số nhỏ hơn sẽ hiển thị trước trên thanh điều hướng.</p>
              </div>
              <input
                type="number"
                min="1"
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
                className="w-24 px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#0A68FF]/20 focus:border-[#0A68FF]"
              />
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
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
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Đang khởi tạo...</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4" />
                    <span>Tạo danh mục</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

CreateCategoryModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  categories: PropTypes.array.isRequired,
  onSuccess: PropTypes.func.isRequired,
};
