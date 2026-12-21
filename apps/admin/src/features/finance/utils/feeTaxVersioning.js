export const VERSION_STATUS_META = {
  ACTIVE: {
    label: 'Đang áp dụng',
    className: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  },
  SCHEDULED: {
    label: 'Sắp áp dụng',
    className: 'bg-amber-50 text-amber-800 border border-amber-200',
  },
  SUPERSEDED: {
    label: 'Đã thay thế',
    className: 'bg-slate-100 text-slate-600 border border-slate-200',
  },
};

const parseTimestamp = (value) => {
  if (!value) return 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
};

/**
 * Suy luận trạng thái hiệu lực thực tế từ `effective_from` theo mô hình append-only versioned config của BE:
 * - SCHEDULED: effective_from > now
 * - ACTIVE: bản mới nhất có effective_from <= now trong cùng nhóm (scope + category_id)
 * - SUPERSEDED: các bản cũ hơn trong cùng nhóm đã bị bản mới thay thế
 */
export function computeVersionStatuses(records = [], nowMs = Date.now()) {
  if (!Array.isArray(records) || records.length === 0) return [];

  const groups = new Map();
  const normalized = records.map((item, idx) => {
    const scope = item?.scope === 'CATEGORY' ? 'CATEGORY' : 'PLATFORM';
    const categoryId = scope === 'CATEGORY' ? item?.category_id || '' : '';
    const groupKey = `${scope}::${categoryId}`;
    const effectiveMs = parseTimestamp(item?.effective_from);
    const createdMs = parseTimestamp(item?.created_at);
    const entry = {
      ...item,
      scope,
      category_id: scope === 'CATEGORY' ? item?.category_id || null : null,
      _idx: idx,
      _effectiveMs: effectiveMs,
      _createdMs: createdMs,
      _groupKey: groupKey,
    };
    if (!groups.has(groupKey)) groups.set(groupKey, []);
    groups.get(groupKey).push(entry);
    return entry;
  });

  const activeWinnerByGroup = new Map();
  for (const [groupKey, list] of groups.entries()) {
    const eligible = list.filter((e) => e._effectiveMs <= nowMs);
    if (eligible.length === 0) continue;
    eligible.sort((a, b) => {
      if (b._effectiveMs !== a._effectiveMs) return b._effectiveMs - a._effectiveMs;
      if (b._createdMs !== a._createdMs) return b._createdMs - a._createdMs;
      return a._idx - b._idx;
    });
    activeWinnerByGroup.set(groupKey, eligible[0]._idx);
  }

  return normalized.map((entry) => {
    let version_status = 'SUPERSEDED';
    if (entry._effectiveMs > nowMs) {
      version_status = 'SCHEDULED';
    } else if (activeWinnerByGroup.get(entry._groupKey) === entry._idx) {
      version_status = 'ACTIVE';
    }
    const clean = { ...entry, version_status };
    delete clean._idx;
    delete clean._effectiveMs;
    delete clean._createdMs;
    delete clean._groupKey;
    return clean;
  });
}

export function flattenCategoryOptions(nodes = [], prefix = '') {
  if (!Array.isArray(nodes)) return [];
  const result = [];
  for (const node of nodes) {
    const id = node?.id || node?.category_id;
    const rawName = node?.name || node?.title || '';
    if (id && rawName) {
      const displayName = prefix ? `${prefix} › ${rawName}` : rawName;
      result.push({ id: String(id), name: displayName });
      if (Array.isArray(node.children) && node.children.length > 0) {
        result.push(...flattenCategoryOptions(node.children, displayName));
      }
    }
  }
  return result;
}
