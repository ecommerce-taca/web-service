const HIDDEN_PRODUCT_STATUSES = new Set([
  'DELETED',
  'SUSPENDED',
  'INACTIVE',
  'DRAFT',
  'ARCHIVED',
  'REJECTED',
]);

/**
 * Làm phẳng cây danh mục từ GET /api/v1/categories thành Map<categoryId, { id, name, slug, parentId }>
 */
export const flattenCategoryMap = (categoriesTree) => {
  const map = new Map();
  const list = Array.isArray(categoriesTree?.data)
    ? categoriesTree.data
    : Array.isArray(categoriesTree)
      ? categoriesTree
      : [];

  const visit = (nodes, parentId = null) => {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
      if (!node || typeof node !== 'object') continue;
      const id = String(node.category_id || node.id || '').trim();
      const name = typeof node.name === 'string' ? node.name.trim() : '';
      if (id && name) {
        map.set(id, {
          id,
          name,
          slug: typeof node.slug === 'string' ? node.slug.trim() : '',
          parentId: parentId || (node.parent_id ? String(node.parent_id) : null),
        });
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        visit(node.children, id || parentId);
      }
    }
  };

  visit(list, null);
  return map;
};

/**
 * Chỉ tính các sản phẩm hợp lệ đang được phép hiển thị/bán theo trạng thái dữ liệu hiện có.
 */
export const isDisplayableShopProduct = (product) => {
  if (!product || typeof product !== 'object') return false;
  const status = typeof product.status === 'string' ? product.status.trim().toUpperCase() : '';
  if (status && HIDDEN_PRODUCT_STATUSES.has(status)) {
    return false;
  }
  const stockStatus =
    typeof product.stock_display?.status === 'string'
      ? product.stock_display.status.trim().toUpperCase()
      : '';
  if (stockStatus === 'DISCONTINUED') {
    return false;
  }
  return true;
};

/**
 * Tạo danh sách danh mục thực tế từ các sản phẩm hợp lệ của shop và categoryMap từ /categories.
 * Không tạo category giả khi sản phẩm thiếu category; loại bỏ category có count = 0.
 */
export const buildShopCategories = (products = [], categoryMap = new Map()) => {
  const safeProducts = Array.isArray(products) ? products : [];
  const validProducts = safeProducts.filter(isDisplayableShopProduct);
  const countsByCategoryId = new Map();

  for (const product of validProducts) {
    const rawCatId = product.primary_category_id || product.category_id;
    const catId = rawCatId ? String(rawCatId).trim() : '';
    if (!catId) continue;

    // Ưu tiên tên từ categoryMap, fallback sang category_name chỉ khi API trả trực tiếp tên thật
    const knownCategory = categoryMap instanceof Map ? categoryMap.get(catId) : null;
    const directName =
      typeof product.category_name === 'string' && product.category_name.trim()
        ? product.category_name.trim()
        : '';
    const resolvedName = knownCategory?.name || directName;
    if (!resolvedName) continue;

    const existing = countsByCategoryId.get(catId);
    if (existing) {
      existing.count += 1;
    } else {
      countsByCategoryId.set(catId, {
        id: catId,
        name: resolvedName,
        slug: knownCategory?.slug || '',
        count: 1,
      });
    }
  }

  const categories = Array.from(countsByCategoryId.values())
    .filter((cat) => cat.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'));

  return {
    validProducts,
    categories,
  };
};

export const filterShopProductsByCategory = (validProducts = [], selectedCategoryId = 'ALL') => {
  const list = Array.isArray(validProducts) ? validProducts : [];
  if (!selectedCategoryId || selectedCategoryId === 'ALL') {
    return list;
  }
  const targetId = String(selectedCategoryId).trim();
  return list.filter(
    (product) => String(product?.primary_category_id || product?.category_id || '').trim() === targetId
  );
};
