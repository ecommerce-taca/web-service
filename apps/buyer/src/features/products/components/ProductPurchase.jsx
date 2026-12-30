import { useState, useMemo, useEffect } from 'react';
import PropTypes from 'prop-types';
import { useNavigate } from 'react-router-dom';
import { Star, Zap, Check, MessageCircle, Package, RefreshCw, Minus, Plus } from 'lucide-react';
import { Button } from '@taca/ui-components';
import { useCart } from '../../cart/hooks/useCart';
import { useBuyerChat } from '../../chat/hooks/useBuyerChat';
import FavoriteButton from './FavoriteButton';
import { sanitizeMediaUrl } from '../../../../../../shared/utils/adapters/product.adapter';

// Chuẩn hoá stock_display (số từ mock hoặc object từ Product Catalog API) về { status, qty }
const toStockInfo = (stock) => {
  if (typeof stock === 'number') {
    return { status: stock <= 0 ? 'OUT_OF_STOCK' : stock <= 5 ? 'LOW_STOCK' : 'IN_STOCK', qty: stock };
  }
  if (stock && typeof stock === 'object') {
    return { status: stock.status || 'UNKNOWN', qty: stock.available_qty_snapshot ?? null };
  }
  return { status: 'UNKNOWN', qty: null };
};

const ProductPurchase = ({
  product,
  isFavorite = false,
  onToggleFavorite,
  onRefreshStock = null,
  refreshingStock = false,
}) => {
  const navigate = useNavigate();
  const { addToCart } = useCart();
  const buyerChat = useBuyerChat();
  const [addedToast, setAddedToast] = useState(false);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [brokenGalleryUrls, setBrokenGalleryUrls] = useState(() => new Set());
  const [quantity, setQuantity] = useState(1);
  const [submitting, setSubmitting] = useState(false);

  // 1. Chuẩn hóa Attribute Definitions từ API backend (attributes) hoặc mock variants
  // Lọc bỏ các thuộc tính mô tả (non-variant) không xuất hiện trong product.skus[].attributes để tránh khóa nhầm nút Mua
  const attributeDefinitions = useMemo(() => {
    let rawDefs = [];
    if (product.attributes && product.attributes.length > 0) {
      rawDefs = product.attributes.map(a => ({
        name: a.label || a.name || a.key,
        key: a.key || a.name,
        display_as: (a.type === 'color' || a.key === 'color') ? 'COLOR_SWATCH' : 'PLAIN',
        values: Array.isArray(a.values) ? a.values : [],
        value_meta: a.value_meta || {}
      }));
    } else if (product.attribute_definitions && product.attribute_definitions.length > 0) {
      rawDefs = product.attribute_definitions;
    } else if (product.variants && product.variants.length > 0) {
      rawDefs = product.variants.map(v => ({
        name: v.type === 'storage' ? 'Dung lượng' : v.type === 'ram' ? 'RAM' : 'Màu sắc',
        display_as: v.type === 'color' ? 'COLOR_SWATCH' : 'PLAIN',
        values: v.options,
        value_meta: {}
      }));
    }

    if (rawDefs.length === 0 || !Array.isArray(product.skus) || product.skus.length === 0) {
      return rawDefs;
    }

    const skuAttrKeySet = new Set();
    product.skus.forEach((sku) => {
      if (sku?.attributes && typeof sku.attributes === 'object') {
        Object.keys(sku.attributes).forEach((k) => skuAttrKeySet.add(String(k).toLowerCase()));
      }
    });
    if (skuAttrKeySet.size === 0) {
      return [];
    }

    return rawDefs.filter((def) => {
      const nameLower = String(def?.name || '').toLowerCase();
      const keyLower = String(def?.key || '').toLowerCase();
      return (nameLower && skuAttrKeySet.has(nameLower)) || (keyLower && skuAttrKeySet.has(keyLower));
    });
  }, [product]);

  // 2. Khởi tạo thuộc tính đã chọn mặc định (lấy option đầu tiên của mỗi nhóm)
  const [selectedAttributes, setSelectedAttributes] = useState(() => {
    const initial = {};
    attributeDefinitions.forEach(attr => {
      if (attr.values && attr.values.length > 0) {
        initial[attr.name] = attr.values[0];
      }
    });
    return initial;
  });

  // 3. Tìm SKU phù hợp nhất với tổ hợp thuộc tính đang chọn (hỗ trợ cả normalized key & tiếng Việt)
  const activeSku = useMemo(() => {
    if (!product.skus || product.skus.length === 0) return null;
    if (attributeDefinitions.length === 0) return product.skus[0];
    return product.skus.find(sku => {
      if (!sku.attributes) return false;
      return Object.entries(selectedAttributes).every(([attrName, selectedVal]) => {
        const def = attributeDefinitions.find(d => d.name === attrName || d.key === attrName);
        const matchVal = (val) => String(val || '').trim().toLowerCase() === String(selectedVal || '').trim().toLowerCase();

        if (sku.attributes[attrName] !== undefined && matchVal(sku.attributes[attrName])) return true;
        if (def?.key && sku.attributes[def.key] !== undefined && matchVal(sku.attributes[def.key])) return true;

        const matchedKey = Object.keys(sku.attributes).find(k =>
          k.toLowerCase() === attrName.toLowerCase() || (def?.key && k.toLowerCase() === def.key.toLowerCase())
        );
        if (matchedKey && matchVal(sku.attributes[matchedKey])) return true;

        return false;
      });
    }) || null;
  }, [product.skus, selectedAttributes, attributeDefinitions]);

  // 4. Tính toán giá và tồn kho hiển thị (hỗ trợ cả price số đã chuẩn hóa từ product.adapter và price object { base_price, sale_price })
  const resolvedSkuPrice =
    typeof activeSku?.price === 'number' && Number.isFinite(activeSku.price) && activeSku.price > 0
      ? activeSku.price
      : activeSku?.price?.sale_price ?? activeSku?.price?.base_price ?? activeSku?.price_override;
  const rawPrice =
    resolvedSkuPrice ??
    (typeof product.price === 'object'
      ? product.price?.sale_price ?? product.price?.base_price
      : product.price);
  const currentPrice =
    typeof rawPrice === 'object'
      ? rawPrice?.sale_price ?? rawPrice?.base_price ?? 0
      : Number(rawPrice) || 0;

  const resolvedSkuOriginal =
    typeof activeSku?.originalPrice === 'number' &&
    Number.isFinite(activeSku.originalPrice) &&
    activeSku.originalPrice > 0
      ? activeSku.originalPrice
      : activeSku?.price?.base_price;
  const rawOriginal =
    resolvedSkuOriginal ??
    (typeof product.price === 'object' ? product.price?.base_price : product.originalPrice);
  const currentOriginalPrice =
    typeof rawOriginal === 'object' ? rawOriginal?.base_price ?? currentPrice : rawOriginal;

  // stock_display: API thật trả { status, available_qty_snapshot?, as_of } (docs product-catalog §ProductDetail)
  const stockInfo = toStockInfo(activeSku?.stock_display ?? product.stock_display);
  const hasMissingSku = Array.isArray(product.skus) && product.skus.length > 0 && !activeSku;
  const isOutOfStock =
    hasMissingSku ||
    stockInfo.status === 'OUT_OF_STOCK' ||
    (stockInfo.qty !== null && stockInfo.qty <= 0 && stockInfo.status !== 'UNKNOWN' && stockInfo.status !== 'STALE');
  const currentSkuCode = activeSku?.sku_code || activeSku?.seller_sku || activeSku?.sku_id || product.sku || 'SPU-DEFAULT';
  const targetSkuId = activeSku?.sku_id || activeSku?.id || currentSkuCode;
  const maxQuantity =
    stockInfo?.qty != null && Number.isFinite(Number(stockInfo.qty))
      ? Math.max(1, Math.min(999, Math.trunc(Number(stockInfo.qty))))
      : 999;
  const effectiveQuantity = Math.max(1, Math.min(maxQuantity, Math.trunc(Number(quantity) || 1)));

  useEffect(() => {
    setQuantity((prev) => Math.max(1, Math.min(maxQuantity, Math.trunc(Number(prev) || 1))));
  }, [maxQuantity, targetSkuId]);

  const handleDecreaseQuantity = () => {
    setQuantity((prev) => Math.max(1, Math.min(maxQuantity, (Math.trunc(Number(prev) || 1)) - 1)));
  };

  const handleIncreaseQuantity = () => {
    setQuantity((prev) => Math.min(maxQuantity, Math.max(1, (Math.trunc(Number(prev) || 1)) + 1)));
  };

  const handleQuantityInputChange = (e) => {
    const digits = String(e.target.value || '').replace(/\D/g, '');
    if (!digits) {
      setQuantity(1);
      return;
    }
    const parsed = Number.parseInt(digits, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      setQuantity(1);
      return;
    }
    setQuantity(Math.min(maxQuantity, parsed));
  };

  // Tính % giảm giá nếu có
  const discountPercent = currentOriginalPrice && currentOriginalPrice > currentPrice
    ? Math.round(((currentOriginalPrice - currentPrice) / currentOriginalPrice) * 100)
    : product.discount;

  const handleSelectAttribute = (attrName, value) => {
    setSelectedAttributes(prev => ({
      ...prev,
      [attrName]: value
    }));
  };

  const handleAddToCart = async () => {
    if (isOutOfStock || submitting) return;
    setSubmitting(true);
    try {
      const ok = await addToCart(
        {
          ...product,
          product_id: product.product_id || product.id,
          sku_id: targetSkuId,
          price: currentPrice,
          sku: currentSkuCode,
          shop_id: product.shop?.id || product.shop_id
        },
        effectiveQuantity,
        { sku: currentSkuCode, sku_id: targetSkuId, selectedAttributes }
      );
      if (ok !== false) {
        setAddedToast(true);
        setTimeout(() => setAddedToast(false), 2500);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleBuyNow = async () => {
    if (isOutOfStock || submitting) return;
    setSubmitting(true);
    try {
      const ok = await addToCart(
        {
          ...product,
          product_id: product.product_id || product.id,
          sku_id: targetSkuId,
          price: currentPrice,
          sku: currentSkuCode,
          shop_id: product.shop?.id || product.shop_id
        },
        effectiveQuantity,
        { sku: currentSkuCode, sku_id: targetSkuId, selectedAttributes, buyNow: true }
      );
      if (ok !== false) {
        navigate('/checkout');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const galleryImages = useMemo(() => {
    const rawList =
      Array.isArray(product.images) && product.images.length > 0
        ? product.images
        : product.image
          ? [product.image]
          : [];
    return rawList.map((img) => sanitizeMediaUrl(img)).filter(Boolean);
  }, [product.images, product.image]);

  const activeImageUrl = galleryImages[selectedImageIndex] || galleryImages[0] || '';
  const showMainImage = Boolean(activeImageUrl) && !brokenGalleryUrls.has(activeImageUrl);

  const markGalleryImageBroken = (url) => {
    if (!url) return;
    setBrokenGalleryUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  };

  return (
    <div className="bg-white p-4 sm:p-6 rounded-card border border-taca-border shadow-brand flex flex-col lg:flex-row gap-5 lg:gap-brand-8">
      {/* Left: Gallery */}
      <div className="w-full lg:w-[400px] xl:w-[440px] flex-shrink-0 flex flex-col gap-brand-3">
        <div className="w-full aspect-square bg-taca-surface rounded-card flex items-center justify-center text-taca-text-muted overflow-hidden relative border border-taca-border">
          {showMainImage ? (
            <img
              src={activeImageUrl}
              alt={product.name || product.title}
              width={440}
              height={440}
              fetchpriority="high"
              decoding="async"
              onError={() => markGalleryImageBroken(activeImageUrl)}
              className="w-full h-full object-cover transition-all duration-200"
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 text-slate-400">
              <Package className="w-14 h-14 text-slate-300" aria-hidden="true" />
              <span className="text-xs font-medium">Chưa có hình ảnh sản phẩm</span>
            </div>
          )}
          <div className="absolute top-4 right-4 z-10">
            <FavoriteButton
              isFavorite={Boolean(isFavorite)}
              onToggle={() => onToggleFavorite && onToggleFavorite()}
            />
          </div>
        </div>
        {galleryImages.length > 0 && (
          <div className="flex gap-brand-2 sm:gap-brand-3 overflow-x-auto pb-1">
            {galleryImages.map((img, i) => {
              const showThumb = !brokenGalleryUrls.has(img);
              return (
                <button
                  type="button"
                  key={`${img}-${i}`}
                  aria-label={`Xem ảnh sản phẩm ${i + 1}`}
                  onClick={() => setSelectedImageIndex(i)}
                  className={`w-[64px] h-[64px] sm:w-[72px] sm:h-[72px] flex-shrink-0 bg-taca-surface rounded-control border cursor-pointer overflow-hidden transition-all flex items-center justify-center ${
                    selectedImageIndex === i ? 'border-2 border-taca-primary shadow-brand' : 'border-taca-border hover:border-taca-primary/50'
                  }`}
                >
                  {showThumb ? (
                    <img
                      src={img}
                      alt={`Ảnh ${i + 1}`}
                      width={72}
                      height={72}
                      loading="lazy"
                      decoding="async"
                      onError={() => markGalleryImageBroken(img)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Package className="w-5 h-5 text-slate-300" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Info */}
      <div className="flex-1 min-w-0 flex flex-col gap-brand-4 sm:gap-5">
        {/* Title & Brand */}
        <div>
          {product.isOfficial && (
            <span className="inline-block text-[10px] font-bold text-white bg-taca-primary px-2 py-1 rounded-[4px] mr-2 align-middle">
              CHÍNH HÃNG
            </span>
          )}
          <h1 className="text-[20px] sm:text-[22px] lg:text-[24px] leading-[1.35] font-bold text-taca-text-main inline align-middle">
            {product.name || product.title}
          </h1>
          <div className="flex items-center gap-x-3 gap-y-1.5 flex-wrap text-[13px] sm:text-[14px] text-taca-text-muted mt-3">
            <div className="flex items-center text-amber-500 text-[14px] font-bold gap-1">
              <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
              <span className="text-taca-text-main font-bold">
                {Number(product.rating ?? product.rating_summary?.avg ?? 0).toFixed(1)}
              </span>
            </div>
            <div className="w-[1px] h-3 bg-taca-border"></div>
            <div>{(product.reviewCount ?? product.ratingCount ?? product.rating_summary?.count ?? 0).toLocaleString('vi-VN')} đánh giá</div>
            <div className="w-[1px] h-3 bg-taca-border"></div>
            <div>Đã bán {(product.soldCount ?? product.rating_summary?.sold_count ?? 0).toLocaleString('vi-VN')}</div>
            {product.brand && (
              <>
                <div className="w-[1px] h-3 bg-taca-border"></div>
                <div>Thương hiệu: <span className="font-semibold text-taca-text-main">{product.brand}</span></div>
              </>
            )}
          </div>
        </div>

        {/* Price Area */}
        <div className="bg-taca-surface rounded-card border border-taca-border p-brand-4 flex flex-col gap-2">
          {product.isFlashSale && (
            <div className="text-taca-sale text-[12px] font-bold flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 fill-taca-sale" />
              <span>FLASH SALE · Kết thúc trong 02:45:18</span>
            </div>
          )}
          <div className="flex items-end gap-3 flex-wrap">
            <span className="text-[28px] sm:text-[32px] font-bold text-taca-sale leading-none">
              {Number(currentPrice).toLocaleString('vi-VN')} ₫
            </span>
            {currentOriginalPrice && currentOriginalPrice > currentPrice && (
              <span className="text-[14px] text-taca-text-muted line-through mb-1">
                {Number(currentOriginalPrice).toLocaleString('vi-VN')} ₫
              </span>
            )}
            {discountPercent && discountPercent > 0 && (
              <span className="text-[12px] font-bold text-taca-sale bg-taca-sale/10 px-1.5 py-0.5 rounded-[3px] mb-1">
                -{discountPercent}%
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 pt-0.5">
            <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded flex items-center gap-1">
              <Check className="w-3 h-3 text-emerald-600 flex-shrink-0" />
              Giá đã bao gồm thuế VAT
              {product.tax_rate_bps !== null &&
              product.tax_rate_bps !== undefined &&
              product.tax_rate_bps !== '' &&
              Number.isFinite(Number(product.tax_rate_bps))
                ? ` (${Number(product.tax_rate_bps) / 100}%)`
                : ''}
            </span>
          </div>
        </div>

        {/* Dynamic Multi-Attributes / SKU Picker (Khớp Penpot Taca Buyer / Product Detail) */}
        {attributeDefinitions.length > 0 && (
          <div className="flex flex-col gap-4">
            {attributeDefinitions.map((attr) => (
              <div key={attr.name} className="flex flex-col gap-2">
                <span className="text-[13px] font-semibold text-taca-text-main">
                  {attr.name}
                </span>
                <div className="flex flex-wrap gap-2.5">
                  {attr.values.map((val) => {
                    const isSelected = selectedAttributes[attr.name] === val;
                    const meta = attr.value_meta?.[val];
                    const hasSwatchHex = meta?.swatch_hex;

                    return (
                      <button 
                        key={val}
                        type="button"
                        onClick={() => handleSelectAttribute(attr.name, val)}
                        className={`px-3.5 py-2 text-[13px] transition-all rounded-[8px] border cursor-pointer flex items-center gap-2 ${
                          isSelected 
                            ? 'bg-taca-primary-light border-taca-primary text-taca-primary font-semibold ring-1 ring-taca-primary'
                            : 'bg-white border-taca-border text-taca-text-main hover:border-taca-primary/50'
                        }`}
                      >
                        {hasSwatchHex && (
                          <span 
                            className="w-3.5 h-3.5 rounded-full border border-slate-300 shadow-2xs" 
                            style={{ backgroundColor: meta.swatch_hex }}
                          />
                        )}
                        <span>{val}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
        
        {/* SKU status badge */}
        <div className="text-[12px] font-medium text-taca-text-muted bg-taca-surface border border-taca-border rounded-control px-3 py-2 w-fit max-w-full flex items-center gap-2 flex-wrap">
          <span>SKU đã chọn: <strong className="text-taca-text-main">{currentSkuCode}</strong></span>
          <span className="text-slate-300">·</span>
          <span>
            {isOutOfStock ? (
              <strong className="text-rose-600">Tạm hết hàng</strong>
            ) : stockInfo.status === 'LOW_STOCK' ? (
              <span className="text-amber-700 font-bold">
                {stockInfo.qty != null ? `Chỉ còn ${stockInfo.qty} sản phẩm` : 'Sắp hết hàng'}
              </span>
            ) : stockInfo.status === 'STALE' ? (
              <span className="inline-flex items-center gap-1.5 text-amber-700">
                <span>Tồn kho đang đồng bộ</span>
                {onRefreshStock && (
                  <button
                    type="button"
                    disabled={refreshingStock}
                    onClick={onRefreshStock}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-taca-primary hover:underline bg-transparent border-0 p-0 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${refreshingStock ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>Làm mới</span>
                  </button>
                )}
              </span>
            ) : stockInfo.status === 'UNKNOWN' ? (
              <span className="inline-flex items-center gap-1.5">
                <span>Đang cập nhật tồn kho</span>
                {onRefreshStock && (
                  <button
                    type="button"
                    disabled={refreshingStock}
                    onClick={onRefreshStock}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-taca-primary hover:underline bg-transparent border-0 p-0 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${refreshingStock ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>Làm mới</span>
                  </button>
                )}
              </span>
            ) : stockInfo.qty != null ? (
              <span>Còn <strong className="text-slate-900">{stockInfo.qty}</strong> sản phẩm</span>
            ) : (
              <span>Còn hàng</span>
            )}
          </span>
        </div>

        {/* Quantity Selector */}
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[13px] font-semibold text-taca-text-main">
            Số lượng
          </span>
          <div className="inline-flex items-center rounded-control border border-taca-border bg-white overflow-hidden">
            <button
              type="button"
              onClick={handleDecreaseQuantity}
              disabled={isOutOfStock || submitting || effectiveQuantity <= 1}
              aria-label="Giảm số lượng"
              className="w-9 h-9 inline-flex items-center justify-center text-taca-text-main hover:bg-taca-surface disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer border-0 bg-transparent transition-colors"
            >
              <Minus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              aria-label="Số lượng"
              value={effectiveQuantity}
              min={1}
              max={maxQuantity}
              disabled={isOutOfStock || submitting}
              onChange={handleQuantityInputChange}
              className="w-12 h-9 text-center text-[14px] font-bold text-taca-text-main border-x border-taca-border focus:outline-none focus:bg-taca-primary-light/40 disabled:bg-taca-surface disabled:text-taca-text-muted"
            />
            <button
              type="button"
              onClick={handleIncreaseQuantity}
              disabled={isOutOfStock || submitting || effectiveQuantity >= maxQuantity}
              aria-label="Tăng số lượng"
              className="w-9 h-9 inline-flex items-center justify-center text-taca-text-main hover:bg-taca-surface disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer border-0 bg-transparent transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          {!isOutOfStock && stockInfo.qty != null && stockInfo.qty > 0 && (
            <span className="text-[12px] text-taca-text-muted">
              Tối đa {maxQuantity} sản phẩm
            </span>
          )}
        </div>

        {/* Actions */}
        <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 mt-1 relative">
          <Button 
            variant="outline" 
            className="flex-1 h-[48px] text-[15px] font-semibold rounded-control border-2 border-taca-primary text-taca-primary bg-white hover:bg-taca-primary-light"
            onClick={handleAddToCart}
            disabled={isOutOfStock || submitting}
          >
            {isOutOfStock ? 'Hết hàng' : 'Thêm vào giỏ'}
          </Button>
          <Button 
            variant="primary" 
            className="flex-[2] h-[48px] text-[15px] font-semibold rounded-[8px]"
            onClick={handleBuyNow}
            disabled={isOutOfStock || submitting}
          >
            {isOutOfStock ? 'Tạm hết hàng' : 'Mua ngay'}
          </Button>
          {buyerChat && (product.shop_id || product.shop?.shop_id || product.shop?.id) && (
            <button
              type="button"
              disabled={buyerChat.openingConversation}
              onClick={() =>
                buyerChat.openChatWithShop({
                  shopId: product.shop_id || product.shop?.shop_id || product.shop?.id,
                  shopName: product.shop?.shop_name || product.shop?.name || 'Gian hàng Taca',
                  sellerUserId: product.shop?.owner_user_id || product.shop?.seller_user_id || null,
                  contextType: 'PRODUCT',
                  contextId: String(product.id || ''),
                  contextLabel: product.title || product.name || '',
                })
              }
              aria-label="Chat với cửa hàng về sản phẩm này"
              title="Chat với cửa hàng"
              className="h-[48px] px-3.5 rounded-[8px] border border-taca-border bg-white hover:border-taca-primary hover:text-taca-primary text-taca-text-main inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold cursor-pointer transition-colors shrink-0 disabled:opacity-50"
            >
              <MessageCircle className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Chat</span>
            </button>
          )}

          {addedToast && (
            <div className="absolute -top-12 left-0 right-0 mx-auto w-fit bg-emerald-600 text-white text-[13px] font-bold py-1.5 px-4 rounded-[6px] shadow-lg animate-in fade-in duration-200 flex items-center gap-1.5 z-20">
              <Check className="w-4 h-4 text-white" />
              <span>Đã thêm vào giỏ hàng thành công!</span>
            </div>
          )}
        </div>
        
        <div className="text-[12px] text-taca-text-muted flex items-center gap-x-6 gap-y-2 flex-wrap pt-1">
          <span className="flex items-center gap-1"><Check className="w-3.5 h-3.5 text-emerald-600" /> Thanh toán an toàn</span>
          <span className="flex items-center gap-1"><Check className="w-3.5 h-3.5 text-emerald-600" /> Hoàn tiền nếu hàng giả</span>
          <span className="flex items-center gap-1"><Check className="w-3.5 h-3.5 text-emerald-600" /> Bảo hành 12 tháng</span>
        </div>
      </div>
    </div>
  );
};

ProductPurchase.propTypes = {
  product: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    name: PropTypes.string,
    title: PropTypes.string,
    isOfficial: PropTypes.bool,
    rating: PropTypes.number,
    reviewCount: PropTypes.number,
    soldCount: PropTypes.number,
    price: PropTypes.number,
    originalPrice: PropTypes.number,
    discount: PropTypes.number,
    isFlashSale: PropTypes.bool,
    sku: PropTypes.string,
    brand: PropTypes.string,
    stock_display: PropTypes.oneOfType([
      PropTypes.number,
      PropTypes.shape({ status: PropTypes.string, available_qty_snapshot: PropTypes.number, as_of: PropTypes.string })
    ]),
    image: PropTypes.string,
    images: PropTypes.arrayOf(PropTypes.string),
    rating_summary: PropTypes.shape({
      average_rating: PropTypes.number,
      review_count: PropTypes.number,
      sold_count: PropTypes.number
    }),
    attribute_definitions: PropTypes.arrayOf(PropTypes.shape({
      name: PropTypes.string,
      display_as: PropTypes.string,
      values: PropTypes.arrayOf(PropTypes.string),
      value_meta: PropTypes.object
    })),
    skus: PropTypes.arrayOf(PropTypes.shape({
      id: PropTypes.string,
      sku_code: PropTypes.string,
      attributes: PropTypes.object,
      price: PropTypes.shape({
        base_price: PropTypes.number,
        sale_price: PropTypes.number
      }),
      stock_display: PropTypes.oneOfType([
        PropTypes.number,
        PropTypes.shape({ status: PropTypes.string, available_qty_snapshot: PropTypes.number, as_of: PropTypes.string })
      ]),
      status: PropTypes.string
    })),
    variants: PropTypes.arrayOf(PropTypes.shape({
      type: PropTypes.string,
      options: PropTypes.arrayOf(PropTypes.string)
    }))
  }).isRequired,
  isFavorite: PropTypes.bool,
  onToggleFavorite: PropTypes.func,
  onRefreshStock: PropTypes.func,
  refreshingStock: PropTypes.bool,
};

export default ProductPurchase;
