export const CATEGORY_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const getCategoryIdentifier = (node) =>
  String(node?.slug || node?.category_id || node?.id || '').trim();

export const getCategoryLabel = (node) =>
  String(node?.name || node?.title || node?.label || '').trim();

export const extractCategoryNodes = (res) => {
  if (Array.isArray(res?.data)) return res.data;
  if (Array.isArray(res?.data?.items)) return res.data.items;
  if (Array.isArray(res)) return res;
  return [];
};

export const findCategoryInTree = (nodes, slugOrId) => {
  if (!Array.isArray(nodes) || !slugOrId) return null;
  for (const node of nodes) {
    if (!node || typeof node !== 'object') continue;
    const id = node.category_id || node.id;
    if (String(id) === String(slugOrId) || (node.slug && String(node.slug) === String(slugOrId))) {
      return node;
    }
    if (Array.isArray(node.children) && node.children.length > 0) {
      const found = findCategoryInTree(node.children, slugOrId);
      if (found) return found;
    }
  }
  return null;
};

export const normalizeCategoryTree = (nodes) => {
  if (!Array.isArray(nodes)) return [];
  return nodes
    .map((node) => {
      if (!node || typeof node !== 'object') return null;
      const key = getCategoryIdentifier(node);
      const name = getCategoryLabel(node);
      if (!key || !name) return null;
      const children = normalizeCategoryTree(node.children);
      return {
        id: String(node.category_id || node.id || key),
        slug: node.slug ? String(node.slug).trim() : '',
        key,
        name,
        path: `/category/${encodeURIComponent(key)}`,
        children,
      };
    })
    .filter(Boolean);
};

export const resolveCategoryResolution = ({
  rawTarget,
  matchedCategory,
  isMock = false,
  lookupFailed = false,
}) => {
  const target = String(rawTarget || 'all').trim() || 'all';
  if (target === 'all') {
    return {
      status: 'all',
      resolvedCatId: 'all',
      resolvedCatObj: null,
      shouldFetchProducts: true,
      categoryNotFound: false,
    };
  }
  if (matchedCategory) {
    return {
      status: 'found',
      resolvedCatId: matchedCategory.category_id || matchedCategory.id || target,
      resolvedCatObj: matchedCategory,
      shouldFetchProducts: true,
      categoryNotFound: false,
    };
  }
  if (lookupFailed) {
    return {
      status: 'error',
      resolvedCatId: target,
      resolvedCatObj: null,
      shouldFetchProducts: false,
      categoryNotFound: false,
    };
  }
  if (!isMock) {
    return {
      status: 'not_found',
      resolvedCatId: target,
      resolvedCatObj: null,
      shouldFetchProducts: false,
      categoryNotFound: true,
    };
  }
  return {
    status: 'mock_fallback',
    resolvedCatId: target,
    resolvedCatObj: null,
    shouldFetchProducts: true,
    categoryNotFound: false,
  };
};
