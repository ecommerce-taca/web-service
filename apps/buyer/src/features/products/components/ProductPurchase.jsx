import { useState, useMemo, useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { useNavigate } from 'react-router-dom';
import { Star, Zap, Check, MessageCircle, Package, RefreshCw, Minus, Plus, AlertCircle } from 'lucide-react';
import { Button } from '@taca/ui-components';
import { useCart } from '../../cart/hooks/useCart';
import { useBuyerChat } from '../../chat/hooks/useBuyerChat';
import { trackAddToCart } from '../../recommendations/utils/telemetryTracker';
import FavoriteButton from './FavoriteButton';
import { sanitizeMediaUrl } from '../../../../../../shared/utils/adapters/product.adapter';
import {
  buildDefaultSelectedAttributes,
  collectSkuAttributeKeys,
  resolveActiveSku,
  resolveProductAttributeDefinitions,
  resolveSkuAvailability,
  resolveSkuPricing,
} from '../utils/productSelection';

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
  const [cartFeedbackError, setCartFeedbackError] = useState('');
  const submittingRef = useRef(false);

  // 1. Chuẩn hóa Attribute Definitions (lọc bỏ thuộc tính mô tả non-variant)
  const skuAttrKeySet = useMemo(
    () => collectSkuAttributeKeys(product?.skus),
    [product?.skus]
  );
  const attributeDefinitions = useMemo(
    () => resolveProductAttributeDefinitions(product, skuAttrKeySet),
    [product, skuAttrKeySet]
  );

  // 2. Khởi tạo thuộc tính mặc định (ưu tiên SKU đang ACTIVE và còn hàng)
  const [selectedAttributes, setSelectedAttributes] = useState(() =>
    buildDefaultSelectedAttributes(product, attributeDefinitions)
  );

  // 3. Tìm SKU phù hợp nhất với tổ hợp thuộc tính đang chọn
  const activeSku = useMemo(
    () => resolveActiveSku(product?.skus, selectedAttributes, attributeDefinitions, product),
    [product, selectedAttributes, attributeDefinitions]
  );
  const stock = activeSku?.stock_display ?? product?.stock_display ?? null;
  const stockQuantitySnapshot =
    stock && typeof stock === 'object' && stock.available_qty_snapshot !== undefined
      ? stock.available_qty_snapshot
      : null;

  // 4. Tính toán giá & trạng thái khả dụng chính xác theo SKU đang chọn
  const resolvedSkuPrice =
    typeof activeSku?.price === 'number' && Number.isFinite(activeSku.price) && activeSku.price > 0
      ? activeSku.price
      : null;
  const { currentPrice, currentOriginalPrice, discountPercent } = useMemo(
    () => resolveSkuPricing(product, activeSku, resolvedSkuPrice),
    [product, activeSku, resolvedSkuPrice]
  );

  const {
    canPurchase,
    unavailableReason,
    productUnavailable,
    productStatusUnknown,
    hasMissingSku,
    skuUnavailable,
    skuStatusUnknown,
    isOutOfStock,
    stockInfo,
    targetSkuId,
    currentSkuCode,
    maxQuantity,
  } = useMemo(
    () => resolveSkuAvailability(product, activeSku, stockQuantitySnapshot),
    [product, activeSku, stockQuantitySnapshot]
  );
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

  const handleSelectAttribute = (attrName, value) => {
    setCartFeedbackError('');
    setSelectedAttributes(prev => ({
      ...prev,
      [attrName]: value
    }));
  };

  const buildCartSnapshot = () => ({
    payloadProduct: {
      ...product,
      product_id: product.product_id || product.id,
      sku_id: targetSkuId,
      price: currentPrice,
      sku: currentSkuCode,
      shop_id: product.shop?.shop_id || product.shop?.id || product.shop_id || '',
      category_id: product.primary_category_id || product.category_id || '',
    },
    qty: effectiveQuantity,
    options: {
      sku: currentSkuCode,
      sku_id: targetSkuId,
      selectedAttributes: { ...selectedAttributes },
    },
  });

  const handleAddToCart = async () => {
    if (!canPurchase || submittingRef.current) {
      if (!canPurchase && unavailableReason) setCartFeedbackError(unavailableReason);
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setCartFeedbackError('');
    const snapshot = buildCartSnapshot();
    try {
      const ok = await addToCart(snapshot.payloadProduct, snapshot.qty, snapshot.options);
      if (ok !== false) {
        trackAddToCart({
          skuId: snapshot.options.sku_id || snapshot.payloadProduct.product_id,
          productId: snapshot.payloadProduct.product_id,
          categoryId: snapshot.payloadProduct.category_id,
          shopId: snapshot.payloadProduct.shop_id,
          placement: 'PDP',
        });
        setAddedToast(true);
        setTimeout(() => setAddedToast(false), 2500);
      } else {
        setCartFeedbackError('Không thể thêm sản phẩm vào giỏ hàng. Vui lòng thử lại.');
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleBuyNow = async () => {
    if (!canPurchase || submittingRef.current) {
      if (!canPurchase && unavailableReason) setCartFeedbackError(unavailableReason);
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setCartFeedbackError('');
    const snapshot = buildCartSnapshot();
    try {
      const ok = await addToCart(snapshot.payloadProduct, snapshot.qty, {
        ...snapshot.options,
        buyNow: true,
      });
      if (ok !== false) {
        trackAddToCart({
          skuId: snapshot.options.sku_id || snapshot.payloadProduct.product_id,
          productId: snapshot.payloadProduct.product_id,
          categoryId: snapshot.payloadProduct.category_id,
          shopId: snapshot.payloadProduct.shop_id,
          placement: 'PDP',
        });
        navigate('/checkout');
      } else {
        setCartFeedbackError('Không thể tiến hành mua ngay. Vui lòng thử lại.');
      }
    } finally {
      submittingRef.current = false;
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
            {productUnavailable ? (
              <strong className="text-rose-600">Sản phẩm ngừng bán</strong>
            ) : productStatusUnknown ? (
              <strong className="text-amber-700">Trạng thái sản phẩm chưa xác định</strong>
            ) : hasMissingSku ? (
              <strong className="text-rose-600">Phân loại không khả dụng</strong>
            ) : skuUnavailable ? (
              <strong className="text-rose-600">Phân loại tạm ngừng bán</strong>
            ) : skuStatusUnknown ? (
              <strong className="text-amber-700">Trạng thái phân loại chưa xác định</strong>
            ) : isOutOfStock ? (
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
              disabled={!canPurchase || submitting || effectiveQuantity <= 1}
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
              disabled={!canPurchase || submitting}
              onChange={handleQuantityInputChange}
              className="w-12 h-9 text-center text-[14px] font-bold text-taca-text-main border-x border-taca-border focus:outline-none focus:bg-taca-primary-light/40 disabled:bg-taca-surface disabled:text-taca-text-muted"
            />
            <button
              type="button"
              onClick={handleIncreaseQuantity}
              disabled={!canPurchase || submitting || effectiveQuantity >= maxQuantity}
              aria-label="Tăng số lượng"
              className="w-9 h-9 inline-flex items-center justify-center text-taca-text-main hover:bg-taca-surface disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer border-0 bg-transparent transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          {canPurchase && stockInfo.qty != null && stockInfo.qty > 0 && (
            <span className="text-[12px] text-taca-text-muted">
              Tối đa {maxQuantity} sản phẩm
            </span>
          )}
        </div>

        {cartFeedbackError && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-control border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-medium text-rose-700"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" aria-hidden="true" />
            <span>{cartFeedbackError}</span>
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 mt-1 relative">
          <Button
            variant="outline"
            className="flex-1 h-[48px] text-[15px] font-semibold rounded-control border-2 border-taca-primary text-taca-primary bg-white hover:bg-taca-primary-light"
            onClick={handleAddToCart}
            disabled={!canPurchase || submitting}
          >
            {productUnavailable || productStatusUnknown || skuUnavailable || skuStatusUnknown || hasMissingSku
              ? 'Không khả dụng'
              : isOutOfStock
                ? 'Hết hàng'
                : 'Thêm vào giỏ'}
          </Button>
          <Button
            variant="primary"
            className="flex-[2] h-[48px] text-[15px] font-semibold rounded-[8px]"
            onClick={handleBuyNow}
            disabled={!canPurchase || submitting}
          >
            {productUnavailable || productStatusUnknown || skuUnavailable || skuStatusUnknown || hasMissingSku
              ? 'Không thể mua'
              : isOutOfStock
                ? 'Tạm hết hàng'
                : 'Mua ngay'}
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
