export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function generateSafeSlug(text) {
  if (!text || typeof text !== 'string') return `spu-${Date.now()}`;
  const slug = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || `spu-${Date.now()}`;
}

export function flattenCategoryTree(nodes, prefix = '') {
  let result = [];
  if (!Array.isArray(nodes)) return result;
  for (const node of nodes) {
    if (!node) continue;
    const catId = node.category_id || node.id || node._id;
    if (!catId) continue;
    const currentPath = prefix ? `${prefix} › ${node.name}` : node.name;
    result.push({
      category_id: String(catId),
      name: node.name,
      slug: node.slug,
      label: currentPath,
    });
    if (node.children && Array.isArray(node.children) && node.children.length > 0) {
      result = result.concat(flattenCategoryTree(node.children, currentPath));
    }
  }
  return result;
}

export const COMMON_ATTR_KEYS = {
  'màu sắc': 'color',
  'màu': 'color',
  'dung lượng': 'storage',
  'kích thước': 'size',
  'size': 'size',
  'kích cỡ': 'size',
  'bộ nhớ': 'memory',
  'ram': 'ram',
  'ssd': 'ssd',
  'kết nối': 'connectivity',
  'chất liệu': 'material',
  'phiên bản': 'version'
};

export const getAttrKey = (name, idx) => {
  if (!name) return `attr_${idx + 1}`;
  const normalized = name.toLowerCase().trim();
  if (COMMON_ATTR_KEYS[normalized]) return COMMON_ATTR_KEYS[normalized];
  const slug = normalized
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || `attr_${idx + 1}`;
};
