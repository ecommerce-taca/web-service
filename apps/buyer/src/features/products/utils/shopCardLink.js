/**
 * Resolve a valid shop identifier (slug or UUID/string id) for Buyer shop URLs.
 * Never falls back to numeric placeholders such as 1 or 0.
 */
export function resolveShopIdentifier(shop) {
  if (!shop || typeof shop !== 'object') return null;

  const candidates = [shop.slug, shop.shop_id, shop.id];
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim();
      if (trimmed) return trimmed;
    }
  }

  return null;
}

export function buildShopUrl(shop) {
  const identifier = resolveShopIdentifier(shop);
  return identifier ? `/shop/${encodeURIComponent(identifier)}` : null;
}
