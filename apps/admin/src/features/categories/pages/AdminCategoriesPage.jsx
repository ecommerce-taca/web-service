import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useToast } from '@taca/ui-components';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  Layers,
  Search,
  Plus,
  RefreshCw,
  AlertTriangle,
  ChevronRight,
  ChevronDown,
  Archive,
  Save,
  Percent,
  FolderTree,
  Loader2,
  X,
  Sparkles,
} from 'lucide-react';
import adminCatalogApi from '../../../services/admin-catalog.api';
import CreateCategoryModal from '../components/CreateCategoryModal';
import AdminPageGuide from '../../../components/common/AdminPageGuide';
import { VAT_PRESETS, CATEGORY_SLUG_REGEX, toCategorySlug } from '../utils/categorySlug';

const CATEGORY_STATUS_VI = {
  ACTIVE: {
    label: 'Đang hoạt động',
    className: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  },
  INACTIVE: {
    label: 'Tạm ẩn',
    className: 'bg-amber-50 text-amber-800 border border-amber-200',
  },
  ARCHIVED: {
    label: 'Đã lưu trữ',
    className: 'bg-slate-100 text-slate-600 border border-slate-200',
  },
};

const getSubtreeHeight = (categoryId, allCategories) => {
  const childrenMap = new Map();
  allCategories.forEach((c) => {
    if (!c.parent_id) return;
    if (!childrenMap.has(c.parent_id)) childrenMap.set(c.parent_id, []);
    childrenMap.get(c.parent_id).push(c.category_id);
  });
  const walk = (id, visited = new Set()) => {
    if (visited.has(id)) return 0;
    visited.add(id);
    const kids = childrenMap.get(id) || [];
    if (kids.length === 0) return 0;
    return 1 + Math.max(...kids.map((kid) => walk(kid, visited)));
  };
  return walk(categoryId);
};

const isDescendantOf = (candidate, ancestor, categoryById) => {
  if (!candidate || !ancestor) return false;
  if (candidate.category_id === ancestor.category_id) return true;
  if (ancestor.path && candidate.path && candidate.path.startsWith(`${ancestor.path}/`)) {
    return true;
  }
  let cursor = candidate.parent_id;
  let guard = 0;
  while (cursor && guard < 10) {
    if (cursor === ancestor.category_id) return true;
    cursor = categoryById.get(cursor)?.parent_id || null;
    guard += 1;
  }
  return false;
};

export default function AdminCategoriesPage() {
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filters & Selection
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [expandedKeys, setExpandedKeys] = useState(new Set());
  const [reloadTrigger, setReloadTrigger] = useState(0);

  // Form edit state
  const [formData, setFormData] = useState({
    name: '',
    slug: '',
    parent_id: '',
    tax_percent: '10',
    inherit_tax: false,
    sort_order: '1',
    status: 'ACTIVE',
  });
  const [saving, setSaving] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [showArchivePrompt, setShowArchivePrompt] = useState(false);
  const [archiveReason, setArchiveReason] = useState('');

  // Create Modal
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [createDefaultParentId, setCreateDefaultParentId] = useState('');
  const { toast } = useToast();

  const selectCategory = useCallback((cat) => {
    setSelectedCategory(cat);
    if (!cat) {
      setShowArchivePrompt(false);
      return;
    }
    const hasExplicitTax = cat.tax_rate_bps !== null && cat.tax_rate_bps !== undefined;
    setFormData({
      name: cat.name || '',
      slug: cat.slug || '',
      parent_id: cat.parent_id || '',
      tax_percent: hasExplicitTax ? (cat.tax_rate_bps / 100).toString() : '10',
      inherit_tax: !hasExplicitTax && Boolean(cat.parent_id),
      sort_order: String(cat.sort_order ?? 1),
      status: cat.status || 'ACTIVE',
    });
    setShowArchivePrompt(false);
    setArchiveReason('');
  }, []);

  const pendingSelectIdRef = useRef(null);

  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();

    adminCatalogApi
      .getAdminCategories({ status: statusFilter, size: 100 }, { signal: controller.signal })
      .then((res) => {
        if (!isMounted) return;
        const list = Array.isArray(res?.data) ? res.data : [];
        setCategories(list);
        setError(null);
        const allParentIds = new Set(list.filter((c) => !c.parent_id).map((c) => c.category_id));
        setExpandedKeys(allParentIds);
        if (list.length > 0) {
          const targetId = pendingSelectIdRef.current;
          pendingSelectIdRef.current = null;
          const matched = targetId ? list.find((c) => c.category_id === targetId) : null;
          selectCategory(matched || list[0]);
        } else {
          pendingSelectIdRef.current = null;
          selectCategory(null);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (!isMounted || isCancellation(err)) return;
        setError(getSafeErrorMessage(err, 'Không thể tải cây danh mục hệ thống. Vui lòng thử lại.'));
        setLoading(false);
      });

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [reloadTrigger, selectCategory, statusFilter]);

  const handleRefresh = () => {
    setLoading(true);
    setError(null);
    setReloadTrigger((v) => v + 1);
  };

  const toggleExpand = (catId) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) {
        next.delete(catId);
      } else {
        next.add(catId);
      }
      return next;
    });
  };

  const categoryById = useMemo(() => {
    const map = new Map();
    categories.forEach((c) => map.set(c.category_id, c));
    return map;
  }, [categories]);

  // Build Tree Structure sorted by sort_order
  const treeNodes = useMemo(() => {
    const map = new Map();
    categories.forEach((c) => map.set(c.category_id, { ...c, children: [] }));
    const roots = [];

    categories.forEach((c) => {
      if (c.parent_id && map.has(c.parent_id)) {
        map.get(c.parent_id).children.push(map.get(c.category_id));
      } else {
        roots.push(map.get(c.category_id));
      }
    });

    const sortNodes = (nodes) => {
      nodes.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
      nodes.forEach((n) => sortNodes(n.children));
    };
    sortNodes(roots);
    return roots;
  }, [categories]);

  const filteredCategories = useMemo(() => {
    if (!searchQuery.trim()) return categories;
    const qLower = searchQuery.toLowerCase().trim();
    return categories.filter(
      (c) =>
        c.name?.toLowerCase().includes(qLower) ||
        c.slug?.toLowerCase().includes(qLower)
    );
  }, [categories, searchQuery]);

  // Eligible parent options for currently selected category (no self/descendants, max depth <= 5)
  const eligibleEditParents = useMemo(() => {
    if (!selectedCategory) return [];
    const subtreeHeight = getSubtreeHeight(selectedCategory.category_id, categories);
    return categories.filter((c) => {
      if (c.status === 'ARCHIVED') return false;
      if (isDescendantOf(c, selectedCategory, categoryById)) return false;
      const candidateDepth = c.depth || 1;
      if (candidateDepth + 1 + subtreeHeight > 5) return false;
      return true;
    });
  }, [selectedCategory, categories, categoryById]);

  // Human-readable breadcrumb for selected category
  const breadcrumbNames = useMemo(() => {
    if (!selectedCategory) return [];
    const trail = [];
    let cursor = selectedCategory;
    let guard = 0;
    while (cursor && guard < 10) {
      trail.unshift(cursor.name);
      cursor = cursor.parent_id ? categoryById.get(cursor.parent_id) : null;
      guard += 1;
    }
    return trail;
  }, [selectedCategory, categoryById]);

  const parentEffectiveVatText = useMemo(() => {
    if (!formData.parent_id) return null;
    let cursor = categoryById.get(formData.parent_id);
    let guard = 0;
    while (cursor && guard < 10) {
      if (cursor.tax_rate_bps !== null && cursor.tax_rate_bps !== undefined) {
        return `${cursor.tax_rate_bps / 100}% (từ ${cursor.name})`;
      }
      cursor = cursor.parent_id ? categoryById.get(cursor.parent_id) : null;
      guard += 1;
    }
    return 'theo danh mục gốc';
  }, [formData.parent_id, categoryById]);

  // Handle Save (PATCH /admin/catalog/categories/{categoryId})
  const handleSaveCategory = async (e) => {
    e.preventDefault();
    if (!selectedCategory) return;

    const trimmedName = formData.name.trim();
    if (!trimmedName) {
      toast.error('Tên danh mục không được để trống.');
      return;
    }

    const normalizedSlug = (formData.slug.trim() || toCategorySlug(trimmedName)).toLowerCase();
    if (!normalizedSlug || !CATEGORY_SLUG_REGEX.test(normalizedSlug)) {
      toast.error('Đường dẫn chỉ gồm chữ thường không dấu, số và dấu gạch ngang đơn.');
      return;
    }

    const isRoot = !formData.parent_id;
    if (isRoot && formData.inherit_tax) {
      toast.error('Danh mục gốc bắt buộc phải có mức thuế suất VAT cụ thể.');
      return;
    }

    let taxRateBps = null;
    if (!formData.inherit_tax) {
      const pct = Number(formData.tax_percent);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        toast.error('Thuế suất VAT phải nằm trong khoảng từ 0% đến 100%.');
        return;
      }
      taxRateBps = Math.round(pct * 100);
    }

    const parsedSortOrder = Math.max(0, Math.floor(Number(formData.sort_order) || 0));

    try {
      setSaving(true);
      const res = await adminCatalogApi.updateCategory(selectedCategory.category_id, {
        version: selectedCategory.version || 1,
        name: trimmedName,
        slug: normalizedSlug,
        parent_id: formData.parent_id || null,
        tax_rate_bps: taxRateBps,
        sort_order: parsedSortOrder,
        status: selectedCategory.status === 'ARCHIVED' ? 'ARCHIVED' : formData.status,
      });

      toast.success(`Đã lưu thay đổi cho danh mục "${trimmedName}".`);
      pendingSelectIdRef.current = res?.data?.category_id || selectedCategory.category_id;
      handleRefresh();
      if (res?.data) {
        selectCategory(res.data);
      }
    } catch (err) {
      if (isCancellation(err)) return;
      toast.error(getSafeErrorMessage(err, 'Không thể lưu thay đổi danh mục. Vui lòng thử lại.'));
    } finally {
      setSaving(false);
    }
  };

  // Handle Archive (POST /admin/catalog/categories/{categoryId}/archive)
  const handleArchiveCategory = async () => {
    if (!selectedCategory) return;
    try {
      setArchiving(true);
      await adminCatalogApi.archiveCategory(selectedCategory.category_id, {
        version: selectedCategory.version || 1,
        reason: archiveReason.trim() || 'Cập nhật cấu trúc danh mục mới',
      });
      toast.success(`Đã lưu trữ danh mục "${selectedCategory.name}".`);
      setShowArchivePrompt(false);
      setArchiveReason('');
      handleRefresh();
    } catch (err) {
      if (isCancellation(err)) return;
      toast.error(getSafeErrorMessage(err, 'Không thể lưu trữ danh mục. Vui lòng thử lại.'));
    } finally {
      setArchiving(false);
    }
  };

  // Handle Create Success (POST /admin/catalog/categories)
  const handleCreateSuccess = async (payload) => {
    const res = await adminCatalogApi.createCategory(payload);
    toast.success(`Đã tạo thành công danh mục "${payload.name}".`);
    if (res?.data?.category_id) {
      pendingSelectIdRef.current = res.data.category_id;
    }
    handleRefresh();
    if (res?.data) {
      selectCategory(res.data);
    }
  };

  const openCreateModal = (defaultParent = '') => {
    setCreateDefaultParentId(defaultParent);
    setIsCreateModalOpen(true);
  };

  const renderTreeBranch = (node, depth = 1) => {
    const hasChildren = node.children && node.children.length > 0;
    const isExpanded = expandedKeys.has(node.category_id);
    const isSelected = selectedCategory?.category_id === node.category_id;
    const isArchived = node.status === 'ARCHIVED';
    const isInactive = node.status === 'INACTIVE';

    return (
      <div key={node.category_id} className="space-y-0.5 select-none">
        <div
          onClick={() => selectCategory(node)}
          className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-all ${
            isSelected
              ? 'bg-[#0A68FF] text-white shadow-xs'
              : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
          }`}
          style={{ paddingLeft: `${(depth - 1) * 16 + 12}px` }}
        >
          <div className="flex items-center gap-2 truncate">
            {hasChildren ? (
              <button
                type="button"
                aria-label={isExpanded ? 'Thu gọn nhánh' : 'Mở rộng nhánh'}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpand(node.category_id);
                }}
                className={`p-0.5 rounded hover:bg-black/10 cursor-pointer ${
                  isSelected ? 'text-white' : 'text-slate-400'
                }`}
              >
                {isExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            ) : (
              <span className="w-3.5" />
            )}
            <span className={`truncate ${isArchived ? 'line-through opacity-75' : ''}`}>
              {node.name}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {node.tax_rate_bps !== null && node.tax_rate_bps !== undefined ? (
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                  isSelected ? 'bg-white/20 text-white' : 'bg-blue-50 text-blue-700'
                }`}
              >
                {node.tax_rate_bps / 100}% VAT
              </span>
            ) : (
              <span
                className={`text-[10px] px-1 py-0.5 rounded italic ${
                  isSelected ? 'text-blue-100' : 'text-slate-400'
                }`}
              >
                Kế thừa
              </span>
            )}
            {isInactive && (
              <span
                className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${
                  isSelected ? 'bg-amber-400/30 text-white' : 'bg-amber-50 text-amber-700'
                }`}
              >
                Tạm ẩn
              </span>
            )}
            {isArchived && (
              <span
                className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${
                  isSelected ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-600'
                }`}
              >
                Lưu trữ
              </span>
            )}
          </div>
        </div>

        {hasChildren && isExpanded && (
          <div className="space-y-0.5">
            {node.children.map((child) => renderTreeBranch(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const selectedStatusMeta =
    CATEGORY_STATUS_VI[selectedCategory?.status] || CATEGORY_STATUS_VI.ACTIVE;
  const canAddSubcategory =
    Boolean(selectedCategory) &&
    selectedCategory.status !== 'ARCHIVED' &&
    (selectedCategory.depth || 1) < 5;

  return (
    <div className="space-y-5">
      <AdminPageGuide
        title="Quản lý cây danh mục & thuế suất ngành hàng"
        description="Tổ chức ngành hàng tối đa 5 cấp và cài đặt mức thuế VAT mặc định cho từng nhánh. Chọn một danh mục bên trái để chỉnh sửa hoặc thêm nhanh danh mục con."
      />

      {/* Compact Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={statusFilter}
            aria-label="Lọc trạng thái danh mục"
            onChange={(e) => {
              setLoading(true);
              setStatusFilter(e.target.value);
            }}
            className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:border-[#0A68FF]"
          >
            <option value="ALL">Trạng thái: Tất cả</option>
            <option value="ACTIVE">Đang hoạt động</option>
            <option value="INACTIVE">Tạm ẩn</option>
            <option value="ARCHIVED">Đã lưu trữ</option>
          </select>

          <button
            type="button"
            onClick={() => setExpandedKeys(new Set(categories.map((c) => c.category_id)))}
            className="px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 cursor-pointer"
          >
            Mở rộng hết
          </button>
          <button
            type="button"
            onClick={() => setExpandedKeys(new Set())}
            className="px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 cursor-pointer"
          >
            Thu gọn
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading}
            className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#0A68FF]' : ''}`} aria-hidden="true" />
            <span>Tải lại</span>
          </button>
          <button
            type="button"
            onClick={() => openCreateModal('')}
            className="px-4 py-2 bg-[#0A68FF] hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Thêm danh mục mới</span>
          </button>
        </div>
      </div>

      {/* Main Two-Column Layout */}
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Left Column: Category Tree */}
        <div className="w-full lg:w-[330px] xl:w-[360px] shrink-0 bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col max-h-[720px]">
          <div className="p-4 border-b border-slate-100 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
                <FolderTree className="w-4 h-4 text-[#0A68FF]" aria-hidden="true" />
                <span>Cây danh mục sàn</span>
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-bold">
                  {categories.length}
                </span>
              </span>
              <span className="text-[11px] text-slate-400">Tối đa 5 cấp</span>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo tên hoặc đường dẫn..."
                aria-label="Tìm danh mục theo tên hoặc đường dẫn"
                className="w-full pl-8 pr-7 py-1.5 text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0A68FF]/20 focus:border-[#0A68FF]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Xóa tìm kiếm"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="p-3 overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden flex-1 space-y-1">
            {loading ? (
              <div className="p-8 text-center space-y-2">
                <div className="w-6 h-6 border-2 border-[#0A68FF] border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-xs text-slate-400">Đang tải danh sách danh mục...</p>
              </div>
            ) : error ? (
              <div className="p-6 text-center space-y-3">
                <AlertTriangle className="w-6 h-6 text-rose-500 mx-auto" aria-hidden="true" />
                <p className="text-xs font-semibold text-rose-700">{error}</p>
                <button
                  type="button"
                  onClick={handleRefresh}
                  className="px-3.5 py-1.5 bg-[#0A68FF] hover:bg-blue-700 text-white rounded-lg text-xs font-bold cursor-pointer"
                >
                  Thử lại
                </button>
              </div>
            ) : searchQuery.trim() ? (
              filteredCategories.length > 0 ? (
                filteredCategories.map((c) => (
                  <div
                    key={c.category_id}
                    onClick={() => selectCategory(c)}
                    className={`px-3 py-2 rounded-xl text-xs font-medium cursor-pointer flex items-center justify-between ${
                      selectedCategory?.category_id === c.category_id
                        ? 'bg-[#0A68FF] text-white'
                        : 'hover:bg-slate-100 text-slate-800'
                    }`}
                  >
                    <span className="truncate">{c.name}</span>
                    <span className="text-[10px] opacity-75 shrink-0 ml-2">Cấp {c.depth || 1}</span>
                  </div>
                ))
              ) : (
                <p className="text-xs text-slate-400 text-center py-8">Không có danh mục nào khớp từ khóa.</p>
              )
            ) : treeNodes.length > 0 ? (
              treeNodes.map((root) => renderTreeBranch(root, 1))
            ) : (
              <div className="text-center py-8 space-y-2.5">
                <p className="text-xs text-slate-500">Chưa có danh mục nào phù hợp bộ lọc.</p>
                {statusFilter !== 'ALL' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setLoading(true);
                      setStatusFilter('ALL');
                    }}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    Xem tất cả trạng thái
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openCreateModal('')}
                    className="px-3 py-1.5 bg-[#0A68FF] text-white rounded-lg text-xs font-bold cursor-pointer"
                  >
                    + Tạo danh mục đầu tiên
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Category Detail & Edit Form */}
        <div className="flex-1 min-w-0 w-full bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col">
          {selectedCategory ? (
            <form onSubmit={handleSaveCategory} className="divide-y divide-slate-100">
              {/* Detail Header */}
              <div className="p-6 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${selectedStatusMeta.className}`}>
                        {selectedStatusMeta.label}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600">
                        Cấp {selectedCategory.depth || 1}/5
                      </span>
                    </div>
                    <h2 className="text-xl font-black text-slate-900 tracking-tight truncate">
                      {selectedCategory.name}
                    </h2>
                  </div>

                  {canAddSubcategory && (
                    <button
                      type="button"
                      onClick={() => openCreateModal(selectedCategory.category_id)}
                      className="px-3.5 py-2 bg-blue-50 hover:bg-blue-100 text-[#0A68FF] border border-blue-200 rounded-xl text-xs font-bold transition-colors cursor-pointer inline-flex items-center gap-1.5 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Thêm danh mục con</span>
                    </button>
                  )}
                </div>

                {/* Human-readable Breadcrumb */}
                <div className="text-xs text-slate-600 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200 flex items-center gap-1.5 flex-wrap">
                  <span className="text-slate-400 font-medium">Vị trí:</span>
                  <span>Danh mục gốc</span>
                  {breadcrumbNames.map((segment, index) => (
                    <span key={`${segment}-${index}`} className="inline-flex items-center gap-1.5">
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      <span className={index === breadcrumbNames.length - 1 ? 'font-bold text-slate-900' : ''}>
                        {segment}
                      </span>
                    </span>
                  ))}
                </div>
              </div>

              {/* Form Inputs */}
              <div className="p-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="edit-cat-name" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Tên hiển thị <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="edit-cat-name"
                      type="text"
                      maxLength={120}
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      className="w-full px-3.5 py-2.5 text-sm font-semibold rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#0A68FF]/20 focus:border-[#0A68FF]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label htmlFor="edit-cat-slug" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Đường dẫn trang danh mục <span className="text-rose-500">*</span>
                      </label>
                      {formData.name.trim() && (
                        <button
                          type="button"
                          onClick={() =>
                            setFormData((prev) => ({
                              ...prev,
                              slug: toCategorySlug(prev.name),
                            }))
                          }
                          className="text-[11px] font-semibold text-[#0A68FF] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Sparkles className="w-3 h-3" aria-hidden="true" />
                          <span>Tạo từ tên</span>
                        </button>
                      )}
                    </div>
                    <input
                      id="edit-cat-slug"
                      type="text"
                      maxLength={160}
                      value={formData.slug}
                      onChange={(e) => setFormData({ ...formData, slug: e.target.value })}
                      className="w-full px-3.5 py-2.5 text-xs font-mono rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0A68FF]/20 focus:border-[#0A68FF]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2 space-y-1.5">
                    <label htmlFor="edit-cat-parent" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Danh mục cha
                    </label>
                    <select
                      id="edit-cat-parent"
                      value={formData.parent_id}
                      onChange={(e) => {
                        const newParent = e.target.value;
                        setFormData({
                          ...formData,
                          parent_id: newParent,
                          inherit_tax: Boolean(newParent),
                        });
                      }}
                      className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 bg-white focus:outline-hidden focus:border-[#0A68FF]"
                    >
                      <option value="">-- Là danh mục gốc (Cấp 1) --</option>
                      {eligibleEditParents.map((c) => (
                        <option key={c.category_id} value={c.category_id}>
                          {'— '.repeat((c.depth || 1) - 1)}
                          {c.name} (Cấp {c.depth || 1})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="edit-cat-sort" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Thứ tự hiển thị
                    </label>
                    <input
                      id="edit-cat-sort"
                      type="number"
                      min="0"
                      value={formData.sort_order}
                      onChange={(e) => setFormData({ ...formData, sort_order: e.target.value })}
                      className="w-full px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-300 bg-white focus:outline-hidden focus:border-[#0A68FF]"
                    />
                  </div>
                </div>

                {/* Thuế suất VAT */}
                <div className="p-4 bg-blue-50/70 rounded-xl border border-blue-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label htmlFor="edit-cat-vat" className="text-xs font-bold text-blue-900 uppercase tracking-wider flex items-center gap-1.5">
                      <Percent className="w-3.5 h-3.5 text-[#0A68FF]" aria-hidden="true" />
                      Thuế suất VAT ngành hàng
                    </label>
                    {formData.parent_id && (
                      <label className="flex items-center gap-1.5 text-xs text-blue-800 cursor-pointer select-none font-medium">
                        <input
                          type="checkbox"
                          checked={formData.inherit_tax}
                          onChange={(e) => setFormData({ ...formData, inherit_tax: e.target.checked })}
                          className="rounded text-[#0A68FF]"
                        />
                        <span>Kế thừa từ danh mục cha</span>
                      </label>
                    )}
                  </div>

                  {formData.inherit_tax ? (
                    <p className="text-xs text-blue-800 bg-white/75 px-3 py-2 rounded-lg border border-blue-100">
                      Đang tự động kế thừa thuế suất VAT{' '}
                      <strong className="text-[#0A68FF]">{parentEffectiveVatText}</strong>.
                    </p>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1.5">
                        <input
                          id="edit-cat-vat"
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          value={formData.tax_percent}
                          onChange={(e) => setFormData({ ...formData, tax_percent: e.target.value })}
                          className="w-24 px-3 py-1.5 text-sm bg-white font-bold rounded-lg border border-blue-300 text-blue-900 focus:outline-hidden focus:ring-2 focus:ring-[#0A68FF]/30"
                        />
                        <span className="text-xs font-bold text-blue-900">%</span>
                      </div>
                      <div className="flex items-center gap-1">
                        {VAT_PRESETS.map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => setFormData({ ...formData, tax_percent: String(pct) })}
                            className={`px-2 py-1 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                              Number(formData.tax_percent) === pct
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
                  <p className="text-[11px] text-blue-800 leading-relaxed">
                    Danh mục gốc bắt buộc có thuế suất VAT mặc định để các nhánh con tự động kế thừa khi không cấu hình riêng.
                  </p>
                </div>

                {/* Trạng thái hiển thị */}
                <div className="space-y-1.5">
                  <label htmlFor="edit-cat-status" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Trạng thái hiển thị
                  </label>
                  {selectedCategory.status === 'ARCHIVED' ? (
                    <div className="text-xs text-slate-600 bg-slate-100 border border-slate-200 rounded-xl px-3.5 py-2.5">
                      Danh mục này đang ở trạng thái <strong>Đã lưu trữ</strong> và không tiếp nhận sản phẩm mới.
                    </div>
                  ) : (
                    <select
                      id="edit-cat-status"
                      value={formData.status}
                      onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                      className="w-56 px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-300 bg-white focus:outline-hidden focus:border-[#0A68FF]"
                    >
                      <option value="ACTIVE">Đang hoạt động</option>
                      <option value="INACTIVE">Tạm ẩn trên sàn</option>
                    </select>
                  )}
                </div>

                {/* Archive prompt section */}
                {showArchivePrompt && (
                  <div className="p-4 rounded-xl border border-rose-200 bg-rose-50/80 space-y-3">
                    <div className="text-xs font-bold text-rose-900 flex items-center gap-2">
                      <Archive className="w-4 h-4 text-rose-600" aria-hidden="true" />
                      Xác nhận lưu trữ danh mục
                    </div>
                    <p className="text-xs text-rose-800">
                      Danh mục sau khi lưu trữ sẽ ngừng nhận sản phẩm mới và không hiển thị để chọn làm danh mục cha.
                    </p>
                    <input
                      type="text"
                      maxLength={500}
                      value={archiveReason}
                      onChange={(e) => setArchiveReason(e.target.value)}
                      placeholder="Nhập lý do lưu trữ (tùy chọn)..."
                      aria-label="Lý do lưu trữ danh mục"
                      className="w-full px-3 py-2 text-xs bg-white border border-rose-300 rounded-lg focus:outline-hidden focus:ring-1 focus:ring-rose-500"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowArchivePrompt(false)}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-white rounded-lg cursor-pointer"
                      >
                        Hủy
                      </button>
                      <button
                        type="button"
                        onClick={handleArchiveCategory}
                        disabled={archiving}
                        className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {archiving ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        Xác nhận lưu trữ
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Detail Footer Actions */}
              <div className="p-6 bg-slate-50 flex items-center justify-between gap-3 flex-wrap">
                <div>
                  {selectedCategory.status !== 'ARCHIVED' && !showArchivePrompt && (
                    <button
                      type="button"
                      onClick={() => setShowArchivePrompt(true)}
                      className="px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100/60 rounded-xl transition-colors cursor-pointer flex items-center gap-1.5"
                    >
                      <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                      Lưu trữ danh mục
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={saving || selectedCategory.status === 'ARCHIVED'}
                  title={
                    selectedCategory.status === 'ARCHIVED'
                      ? 'Danh mục đã lưu trữ không thể chỉnh sửa'
                      : undefined
                  }
                  className="px-5 py-2.5 bg-[#0A68FF] hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {saving ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      <span>Đang lưu...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Lưu thay đổi</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          ) : (
            <div className="p-16 text-center space-y-3">
              <Layers className="w-10 h-10 text-slate-300 mx-auto" aria-hidden="true" />
              <p className="text-sm font-bold text-slate-700">Chọn một danh mục để xem chi tiết</p>
              <p className="text-xs text-slate-400">Hoặc bấm nút &ldquo;+ Thêm danh mục mới&rdquo; ở trên để khởi tạo.</p>
            </div>
          )}
        </div>
      </div>

      {/* Create Category Modal */}
      <CreateCategoryModal
        isOpen={isCreateModalOpen}
        onClose={() => {
          setIsCreateModalOpen(false);
          setCreateDefaultParentId('');
        }}
        categories={categories}
        defaultParentId={createDefaultParentId}
        onSuccess={handleCreateSuccess}
      />
    </div>
  );
}
