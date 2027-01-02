import { UUID_REGEX, getAttrKey } from './productEditorHelpers';

/**
 * Pure functions chuẩn hóa attribute identity, sinh tổ hợp Cartesian Product,
 * bảo toàn danh tính SKU và serialize payload cho Product Editor.
 */

export const DEFAULT_SINGLE_SKU_UI_ID = 'sku-single';

export const SKU_SHIPPING_FIELDS = ['weight_gram', 'length_mm', 'width_mm', 'height_mm'];

export const SKU_SHIPPING_LIMITS = {
  weight_gram: { min: 0, max: 1000000, label: 'Khối lượng (g)' },
  length_mm: { min: 1, max: 10000, label: 'Chiều dài (mm)' },
  width_mm: { min: 1, max: 10000, label: 'Chiều rộng (mm)' },
  height_mm: { min: 1, max: 10000, label: 'Chiều cao (mm)' },
};

/**
 * Parse an optional integer shipping field while strictly preserving null (missing) vs 0.
 * Never coerces empty string/null/undefined to 0.
 */
export function parseOptionalShippingInt(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string' && raw.trim() === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || !Number.isInteger(num)) return NaN;
  return num;
}

export function normalizeSkuShippingInput(sku = {}) {
  return {
    weight_gram: sku?.weight_gram === null || sku?.weight_gram === undefined ? '' : String(sku.weight_gram),
    length_mm: sku?.length_mm === null || sku?.length_mm === undefined ? '' : String(sku.length_mm),
    width_mm: sku?.width_mm === null || sku?.width_mm === undefined ? '' : String(sku.width_mm),
    height_mm: sku?.height_mm === null || sku?.height_mm === undefined ? '' : String(sku.height_mm),
  };
}

export function validateSkuShippingFields(skus = []) {
  for (let i = 0; i < skus.length; i += 1) {
    const sku = skus[i] || {};
    const label = sku.seller_sku || sku.code || sku.name || `SKU #${i + 1}`;
    const parsed = {};
    for (const field of SKU_SHIPPING_FIELDS) {
      const value = parseOptionalShippingInt(sku[field]);
      if (Number.isNaN(value)) {
        return `${SKU_SHIPPING_LIMITS[field].label} của ${label} phải là số nguyên hợp lệ.`;
      }
      if (value !== null) {
        const { min, max, label: fieldLabel } = SKU_SHIPPING_LIMITS[field];
        if (value < min || value > max) {
          return `${fieldLabel} của ${label} phải nằm trong khoảng ${min.toLocaleString('vi-VN')} – ${max.toLocaleString('vi-VN')}.`;
        }
      }
      parsed[field] = value;
    }
    const dimCount = ['length_mm', 'width_mm', 'height_mm'].filter((f) => parsed[f] !== null).length;
    if (dimCount !== 0 && dimCount !== 3) {
      return `Kích thước đóng gói (dài, rộng, cao) của ${label} phải nhập đầy đủ cả 3 chiều hoặc để trống.`;
    }
  }
  return null;
}

export function getStableAttributeKey(attr = {}, idx = 0) {
  const rawKey = typeof attr?.key === 'string' ? attr.key.trim() : '';
  if (rawKey) return rawKey;
  return getAttrKey(attr?.name || attr?.label, idx);
}

export function normalizeSkuStatus(sku = {}) {
  const rawStatus = typeof sku?.status === 'string' ? sku.status.trim().toUpperCase() : '';
  if (rawStatus === 'ARCHIVED') return 'ARCHIVED';
  if (rawStatus === 'INACTIVE') return 'INACTIVE';
  if (rawStatus === 'ACTIVE') return 'ACTIVE';
  return sku?.enabled === false ? 'INACTIVE' : 'ACTIVE';
}

export function formatSkuPriceValue(sku = {}) {
  if (!sku) return '';
  if (sku.price_override !== undefined && sku.price_override !== null && sku.price_override !== '') {
    const num = Math.round(Number(sku.price_override));
    return num > 0 ? num.toLocaleString('vi-VN') : '';
  }
  if (sku.price && typeof sku.price === 'object') {
    const raw = sku.price.sale_price ?? sku.price.base_price ?? null;
    if (raw !== null && raw !== undefined && raw !== '') {
      const num = Math.round(Number(raw));
      return num > 0 ? num.toLocaleString('vi-VN') : '';
    }
    return '';
  }
  if (typeof sku.price === 'number') {
    const num = Math.round(sku.price);
    return num > 0 ? num.toLocaleString('vi-VN') : '';
  }
  if (typeof sku.price === 'string') {
    const clean = sku.price.replace(/\D/g, '');
    if (!clean) return '';
    const num = Math.round(Number(clean));
    return num > 0 ? num.toLocaleString('vi-VN') : '';
  }
  return '';
}

export function buildAttributeLookup(attributes = []) {
  const byKey = new Map();
  const byLabel = new Map();
  attributes.forEach((attr, idx) => {
    if (!attr) return;
    const key = getStableAttributeKey(attr, idx);
    byKey.set(key, key);
    const name = typeof attr.name === 'string' ? attr.name.trim() : '';
    const label = typeof attr.label === 'string' ? attr.label.trim() : '';
    if (name && !byLabel.has(name)) byLabel.set(name, key);
    if (label && !byLabel.has(label)) byLabel.set(label, key);
  });
  return { byKey, byLabel };
}

export function normalizeSkuAttributes(rawAttrs = {}, attributes = []) {
  if (!rawAttrs || typeof rawAttrs !== 'object') return {};
  const { byKey, byLabel } = buildAttributeLookup(attributes);
  const normalized = {};
  Object.entries(rawAttrs).forEach(([rawKey, rawVal]) => {
    const trimmedKey = String(rawKey).trim();
    if (!trimmedKey) return;
    // Luôn ưu tiên khớp attr.key trước khi fallback sang label/name hiển thị
    const canonicalKey = byKey.get(trimmedKey) || byLabel.get(trimmedKey) || trimmedKey;
    const value = rawVal === null || rawVal === undefined ? '' : String(rawVal).trim();
    if (value !== '') {
      normalized[canonicalKey] = value;
    }
  });
  return normalized;
}

export function buildCanonicalVariantSignature(rawAttrs = {}, attributes = []) {
  const normalized = normalizeSkuAttributes(rawAttrs, attributes);
  const sortedEntries = Object.keys(normalized)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((k) => [k, normalized[k]]);
  return JSON.stringify(sortedEntries);
}

export function isSingleVariantSku(sku, attributes = []) {
  return Object.keys(normalizeSkuAttributes(sku?.attributes || {}, attributes)).length === 0;
}

export function findExistingSingleSku(existingSkus = [], attributes = []) {
  if (!Array.isArray(existingSkus)) return null;
  return existingSkus.find((s) => isSingleVariantSku(s, attributes)) || null;
}

export function buildAttributeLabelMap(attributes = []) {
  const map = {};
  (attributes || []).forEach((attr, idx) => {
    if (!attr) return;
    const key = getStableAttributeKey(attr, idx);
    map[key] = (attr.name || attr.label || key).trim();
  });
  return map;
}

export function getExistingSkuId(sku) {
  if (!sku) return undefined;
  const candidate = sku.sku_id || sku.id;
  if (typeof candidate === 'string' && UUID_REGEX.test(candidate)) {
    return candidate;
  }
  return undefined;
}

export function initializeEditorSkuState(product) {
  const hasVariantDefinitions =
    Array.isArray(product?.attribute_definitions) &&
    product.attribute_definitions.some((d) => d && d.is_variant_dimension !== false);
  const hasMultipleSkus = Array.isArray(product?.skus) && product.skus.length > 1;
  const hasVariantAttributesOnSku =
    Array.isArray(product?.skus) &&
    product.skus.some((s) => Object.keys(s?.attributes || {}).length > 0);
  const isMultiVariant = Boolean(hasVariantDefinitions || hasMultipleSkus || hasVariantAttributesOnSku);

  const attributes =
    Array.isArray(product?.attribute_definitions) && product.attribute_definitions.length > 0
      ? product.attribute_definitions.map((a, idx) => {
          const display = (a.label || a.name || `attr_${idx + 1}`).trim();
          const key = getStableAttributeKey(a, idx);
          const rawVals = a.allowed_values || a.values || [];
          return {
            id: idx + 1,
            key,
            name: (a.name || a.label || display).trim(),
            label: display,
            display_as: a.display_as || 'PLAIN',
            values: Array.from(new Set(rawVals.map((v) => String(v).trim()).filter(Boolean))),
            ...(a.value_meta ? { value_meta: a.value_meta } : {}),
            ...(a.unit ? { unit: a.unit } : {}),
          };
        })
      : [
          { id: 1, key: 'color', name: 'Màu sắc', label: 'Màu sắc', display_as: 'COLOR_SWATCH', values: ['Đen', 'Trắng'] },
          { id: 2, key: 'size', name: 'Kích thước', label: 'Kích thước', display_as: 'PLAIN', values: ['Tiêu chuẩn'] },
        ];

  const skus =
    Array.isArray(product?.skus) && product.skus.length > 0
      ? product.skus.map((s, idx) => {
          const realSkuId = getExistingSkuId(s);
          const status = normalizeSkuStatus(s);
          const customCode = s.seller_sku || s.sku_code || s.code || '';
          const normalizedAttrs = normalizeSkuAttributes(s.attributes || {}, attributes);
          const displayName =
            s.name ||
            Object.values(normalizedAttrs).join(' / ') ||
            (Object.keys(normalizedAttrs).length === 0 ? 'Tiêu chuẩn' : `Biến thể ${idx + 1}`);
          return {
            ...s,
            id: realSkuId || s.id || `sku-${idx + 1}`,
            ...(realSkuId ? { sku_id: realSkuId } : {}),
            code: customCode,
            seller_sku: customCode,
            name: displayName,
            price: formatSkuPriceValue(s),
            ...normalizeSkuShippingInput(s),
            stock: s.stock_display ?? s.stock ?? 0,
            status,
            enabled: status === 'ACTIVE',
            attributes: normalizedAttrs,
          };
        })
      : [
          {
            id: DEFAULT_SINGLE_SKU_UI_ID,
            code: '',
            seller_sku: '',
            name: 'Tiêu chuẩn',
            price: '',
            ...normalizeSkuShippingInput({}),
            stock: 0,
            status: 'ACTIVE',
            enabled: true,
            attributes: {},
          },
        ];

  const existingSingle = !isMultiVariant ? findExistingSingleSku(skus, attributes) : null;

  return {
    isMultiVariant,
    attributes,
    skus,
    singleSkuCode: existingSingle
      ? (existingSingle.seller_sku || existingSingle.sku_code || existingSingle.code || '')
      : '',
    singleSkuPrice: existingSingle ? existingSingle.price : '',
  };
}

export function buildSingleSkuEntry({
  existingSingle = null,
  singleSkuCode = '',
  singleSkuPrice = '',
  spuCode = '',
} = {}) {
  const realSkuId = getExistingSkuId(existingSingle);
  const status = existingSingle ? normalizeSkuStatus(existingSingle) : 'ACTIVE';
  const trimmedSingleCode = typeof singleSkuCode === 'string' ? singleSkuCode.trim() : '';
  const existingCode = existingSingle
    ? (existingSingle.seller_sku || existingSingle.sku_code || existingSingle.code || '').trim()
    : '';
  const defaultCode = spuCode && String(spuCode).trim() ? `${String(spuCode).trim()}-DEFAULT` : '';
  const code = trimmedSingleCode || existingCode || defaultCode;
  const price =
    singleSkuPrice !== undefined && singleSkuPrice !== null
      ? String(singleSkuPrice)
      : (existingSingle ? formatSkuPriceValue(existingSingle) : '');

  if (existingSingle) {
    return {
      ...existingSingle,
      id: realSkuId || existingSingle.id || DEFAULT_SINGLE_SKU_UI_ID,
      ...(realSkuId ? { sku_id: realSkuId } : {}),
      code,
      seller_sku: code,
      name: existingSingle.name || 'Tiêu chuẩn',
      price,
      ...normalizeSkuShippingInput(existingSingle),
      stock: existingSingle.stock_display ?? existingSingle.stock ?? 0,
      status,
      enabled: status === 'ACTIVE',
      attributes: {},
    };
  }

  return {
    id: DEFAULT_SINGLE_SKU_UI_ID,
    code,
    seller_sku: code,
    name: 'Tiêu chuẩn',
    price,
    ...normalizeSkuShippingInput({}),
    stock: 0,
    status: 'ACTIVE',
    enabled: true,
    attributes: {},
  };
}

/**
 * Sinh tổ hợp Cartesian Product từ danh sách thuộc tính hợp lệ.
 * Luôn keyed theo attr.key ổn định, KHÔNG dùng attr.name (chỉ để hiển thị).
 * @param {Array<{ key?: string, name: string, label?: string, values: string[] }>} attributes
 * @returns {Array<Record<string, string>>}
 */
export function generateCartesianCombinations(attributes = []) {
  const validAttrs = (attributes || [])
    .map((attr, idx) => ({
      key: getStableAttributeKey(attr, idx),
      values: Array.isArray(attr?.values)
        ? Array.from(new Set(attr.values.map((v) => String(v).trim()).filter(Boolean)))
        : [],
    }))
    .filter((a) => a.key && a.values.length > 0);

  if (validAttrs.length === 0) return [];

  let combos = [{}];
  validAttrs.forEach((attr) => {
    const nextCombos = [];
    combos.forEach((combo) => {
      attr.values.forEach((val) => {
        nextCombos.push({ ...combo, [attr.key]: val });
      });
    });
    combos = nextCombos;
  });

  return combos;
}

/**
 * Tạo mã SKU gợi ý từ tiền tố SPU và các giá trị của tổ hợp thuộc tính
 * @param {string} spuCode
 * @param {Record<string, string>} combo
 * @param {number} idx
 * @returns {string}
 */
export function generateSkuCode(spuCode = 'SPU', combo = {}, idx = 0) {
  const cleanPrefix = (spuCode || 'SKU')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();

  const cleanParts = Object.values(combo).map(val =>
    String(val)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase()
  ).filter(Boolean);

  if (cleanParts.length === 0) {
    return cleanPrefix ? `${cleanPrefix}-STANDARD` : `SKU-${idx + 1}`;
  }

  return [cleanPrefix || 'SKU', ...cleanParts].join('-');
}

/**
 * So sánh xem tổ hợp thuộc tính mới có thay đổi so với các SKU hiện có hay không
 * @param {Array<Record<string, string>>} combos
 * @param {Array} existingSkus
 * @param {Array} attributes
 * @returns {boolean}
 */
export function hasCombinationsChanged(combos = [], existingSkus = [], attributes = []) {
  if (combos.length === 0) {
    // Nếu không có tổ hợp, chỉ không đổi nếu existingSkus đúng 1 SKU đơn
    return !(existingSkus.length === 1 && isSingleVariantSku(existingSkus[0], attributes));
  }

  if (combos.length !== existingSkus.length) return true;

  const matchedIndices = new Set();
  return combos.some((combo) => {
    const comboSig = buildCanonicalVariantSignature(combo, attributes);
    const matchIdx = existingSkus.findIndex(
      (old, idx) =>
        !matchedIndices.has(idx) &&
        buildCanonicalVariantSignature(old?.attributes || {}, attributes) === comboSig
    );
    if (matchIdx === -1) return true;
    matchedIndices.add(matchIdx);
    return false;
  });
}

/**
 * Hàm sinh danh sách SKU từ các tổ hợp thuộc tính Cartesian Product.
 * Bảo toàn nguyên vẹn sku_id, seller_sku, giá, trạng thái và metadata của các SKU cũ khớp tổ hợp.
 * Không copy giá của existingSkus[0] và không dùng giá hardcode cho SKU mới.
 * @param {Array<Record<string, string>>} combos
 * @param {Array} existingSkus
 * @param {string} currentSpuCode
 * @param {string} fallbackPrice
 * @param {number} fallbackStock
 * @param {Array} attributes
 * @returns {Array}
 */
export function generateSkusFromCombos(
  combos = [],
  existingSkus = [],
  currentSpuCode = 'SPU',
  fallbackPrice = '',
  fallbackStock = 0,
  attributes = []
) {
  if (!combos || combos.length === 0) {
    const existingSingle = findExistingSingleSku(existingSkus, attributes);
    return [
      buildSingleSkuEntry({
        existingSingle,
        singleSkuCode: existingSingle ? (existingSingle.seller_sku || existingSingle.code || '') : '',
        singleSkuPrice: existingSingle ? formatSkuPriceValue(existingSingle) : fallbackPrice,
        spuCode: currentSpuCode,
      }),
    ];
  }

  const matchedIndices = new Set();
  return combos.map((combo, idx) => {
    const normalizedCombo = normalizeSkuAttributes(combo, attributes);
    const comboSig = buildCanonicalVariantSignature(normalizedCombo, attributes);

    const matchIdx = existingSkus.findIndex(
      (old, i) =>
        !matchedIndices.has(i) &&
        buildCanonicalVariantSignature(old?.attributes || {}, attributes) === comboSig
    );
    const matchOld = matchIdx !== -1 ? existingSkus[matchIdx] : null;
    if (matchIdx !== -1) matchedIndices.add(matchIdx);

    if (matchOld) {
      const realSkuId = getExistingSkuId(matchOld);
      const status = normalizeSkuStatus(matchOld);
      const code = matchOld.seller_sku || matchOld.sku_code || matchOld.code || generateSkuCode(currentSpuCode, normalizedCombo, idx);
      return {
        ...matchOld,
        id: realSkuId || matchOld.id,
        ...(realSkuId ? { sku_id: realSkuId } : {}),
        code,
        seller_sku: code,
        name: matchOld.name || Object.values(normalizedCombo).join(' / '),
        price: matchOld.price !== undefined && matchOld.price !== null ? matchOld.price : formatSkuPriceValue(matchOld),
        ...normalizeSkuShippingInput(matchOld),
        stock: matchOld.stock_display ?? matchOld.stock ?? fallbackStock,
        status,
        enabled: status === 'ACTIVE',
        attributes: normalizedCombo,
      };
    }

    // Tạo SKU mới từ tổ hợp — không kế thừa sku_id, giá hay trạng thái từ SKU khác
    const code = generateSkuCode(currentSpuCode, normalizedCombo, idx);
    const name = Object.values(normalizedCombo).join(' / ');

    return {
      id: `sku-gen-${idx + 1}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      code,
      seller_sku: code,
      name,
      price: fallbackPrice,
      ...normalizeSkuShippingInput({}),
      stock: fallbackStock,
      status: 'ACTIVE',
      enabled: true,
      attributes: normalizedCombo,
    };
  });
}

/**
 * Chuẩn hóa attribute_definitions và skus thành payload PUT /seller/products/:id/skus.
 */
export function buildReplaceSkusPayload({
  isMultiVariant = false,
  attributes = [],
  skus = [],
  singleSkuCode = '',
  singleSkuPrice = '',
  spuCode = '',
  existingProduct = null,
  rememberedSingleSku = null,
} = {}) {
  const seenDefKeys = new Set();
  const attrDefs = isMultiVariant
    ? (attributes || []).map((a, idx) => {
        const baseKey = getStableAttributeKey(a, idx);
        let key = baseKey;
        let suffix = 2;
        while (seenDefKeys.has(key)) {
          key = `${baseKey}_${suffix++}`;
        }
        seenDefKeys.add(key);

        const rawVals = a.allowed_values || a.values || [];
        const vals = rawVals.map((v) => String(v).trim()).filter(Boolean);
        const uniqueVals = Array.from(new Set(vals));
        return {
          key,
          label: (a.name || a.label || `Thuộc tính ${idx + 1}`).trim(),
          type: 'ENUM',
          is_variant_dimension: true,
          allowed_values: uniqueVals.length > 0 ? uniqueVals : ['Default'],
          display_as:
            a.display_as === 'COLOR_SWATCH'
              ? 'COLOR_SWATCH'
              : a.display_as === 'IMAGE_THUMB'
                ? 'IMAGE_THUMB'
                : 'PLAIN',
          sort_order: idx + 1,
          ...(a.value_meta ? { value_meta: a.value_meta } : {}),
          ...(a.unit ? { unit: a.unit } : {}),
        };
      })
    : [];

  let effectiveSkus;
  if (!isMultiVariant) {
    const existingSingle =
      findExistingSingleSku(skus, attributes) ||
      (isSingleVariantSku(rememberedSingleSku, attributes) ? rememberedSingleSku : null);
    effectiveSkus = [
      buildSingleSkuEntry({
        existingSingle,
        singleSkuCode,
        singleSkuPrice,
        spuCode,
      }),
    ];
  } else {
    // Loại bỏ SKU cũ không khớp đủ tập variant dimension hiện tại (vd: SKU đơn cũ
    // attributes={} còn sót ở trạng thái INACTIVE/ARCHIVED hoặc SKU thiếu dimension)
    // để TUYỆT ĐỐI không backfill allowed_values[0] làm gán nhầm sku_id sang tổ hợp khác.
    const requiredKeys = attrDefs.filter((d) => d.is_variant_dimension).map((d) => d.key);
    const allowedByKey = new Map(
      attrDefs.map((d) => [d.key, new Set(d.allowed_values || [])])
    );
    effectiveSkus = (skus || []).filter((s) => {
      if (!s) return false;
      const realSkuId = getExistingSkuId(s);
      if (!realSkuId) return true;
      const normalized = normalizeSkuAttributes(s.attributes || {}, attributes);
      const normKeys = Object.keys(normalized);
      if (requiredKeys.length === 0) return normKeys.length === 0;
      if (normKeys.length !== requiredKeys.length) return false;
      return requiredKeys.every((key) => {
        const val = normalized[key];
        const allowed = allowedByKey.get(key);
        return Boolean(val) && (!allowed || allowed.size === 0 || allowed.has(val));
      });
    });
  }

  const seenSellerSkus = new Set();
  const formattedSkus = effectiveSkus.map((s, idx) => {
    let skuCode = String(s.seller_sku || s.sku_code || s.code || '').trim();
    if (!skuCode) {
      skuCode = `${(spuCode || 'SKU').toUpperCase()}-${idx + 1}`;
    }
    let finalSkuCode = skuCode;
    let suffix = 1;
    while (seenSellerSkus.has(finalSkuCode)) {
      finalSkuCode = `${skuCode}-${suffix++}`;
    }
    seenSellerSkus.add(finalSkuCode);

    const priceNum = Math.round(Number(String(s.price ?? '').replace(/\D/g, ''))) || 0;

    const mappedAttrs = {};
    if (isMultiVariant) {
      const normalized = normalizeSkuAttributes(s.attributes || {}, attributes);
      Object.entries(normalized).forEach(([k, v]) => {
        const matchedDef = attrDefs.find((d) => d.key === k) || attrDefs.find((d) => d.label === k);
        if (matchedDef) {
          mappedAttrs[matchedDef.key] = String(v).trim();
        }
      });
      // Chỉ điền mặc định cho SKU mới chưa có sku_id thật (SKU cũ đã được filter khớp đủ dimension)
      const isExistingSku = Boolean(getExistingSkuId(s));
      if (!isExistingSku) {
        attrDefs.forEach((def) => {
          if (def.is_variant_dimension && !mappedAttrs[def.key]) {
            mappedAttrs[def.key] = def.allowed_values?.[0] || 'Default';
          }
        });
      }
    }

    const status = normalizeSkuStatus(s);
    const item = {
      seller_sku: finalSkuCode,
      attributes: mappedAttrs,
      status,
    };

    if (priceNum > 0) {
      item.price_override = priceNum;
    }

    for (const field of SKU_SHIPPING_FIELDS) {
      const parsed = parseOptionalShippingInt(s[field]);
      if (parsed !== null && !Number.isNaN(parsed)) {
        item[field] = parsed;
      }
    }

    if (Array.isArray(s.media_ids) && s.media_ids.length > 0) {
      item.media_ids = s.media_ids;
    }

    // Chỉ gửi sku_id khi cập nhật sản phẩm đã tồn tại và ID là UUID hợp lệ
    const realSkuId = getExistingSkuId(s);
    if (existingProduct && realSkuId) {
      item.sku_id = realSkuId;
    }

    return item;
  });

  return { attrDefs, formattedSkus };
}

