import { useState } from 'react';
import PropTypes from 'prop-types';
import { Link } from 'react-router-dom';
import { Sparkles, ShoppingBag, Plus, Check } from 'lucide-react';
import ProductCard from '../../products/components/ProductCard';
import { useFavorites } from '../../products/hooks/useFavorites';
import { useRecommendations } from '../hooks/useRecommendations';
import { useImpressionObserver } from '../hooks/useImpressionObserver';
import {
  trackRecommendationClick,
  trackAddToCart,
} from '../utils/telemetryTracker';
import { resolveSinglePurchasableSku } from '../utils/recommendationHelpers';

export function TrackedRecommendationCard({
  product,
  placement,
  requestId,
  isFavorite,
  onToggleFavorite,
  onQuickAddToCart,
}) {
  const recMeta = product?._recMeta || {};
  const productId = product?.id || product?.product_id || '';
  const skuId = recMeta.skuId || productId;

  const observerRef = useImpressionObserver({
    skuId,
    productId,
    categoryId: recMeta.categoryId,
    shopId: recMeta.shopId,
    placement,
    requestId,
    rankPosition: recMeta.rankPosition,
  });

  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);

  const singleSku = onQuickAddToCart ? resolveSinglePurchasableSku(product) : null;

  const handleCardClickCapture = (e) => {
    // Only record navigation clicks, not favorite or quick-add button clicks nested inside <Link>.
    if (e.target?.closest?.('button')) return;
    const anchor = e.target?.closest?.('a');
    if (!anchor) return;
    trackRecommendationClick({
      skuId,
      productId,
      categoryId: recMeta.categoryId,
      shopId: recMeta.shopId,
      placement,
      requestId,
      rankPosition: recMeta.rankPosition,
    });
  };

  const handleQuickAdd = async () => {
    if (!singleSku || !onQuickAddToCart || adding) return;
    setAdding(true);
    try {
      const targetSkuId = String(singleSku.sku_id || singleSku.id || '').trim();
      const ok = await onQuickAddToCart(product, singleSku);
      if (ok !== false) {
        setAdded(true);
        trackAddToCart({
          skuId: targetSkuId,
          productId,
          categoryId: recMeta.categoryId,
          shopId: recMeta.shopId,
          placement,
          requestId,
          rankPosition: recMeta.rankPosition,
        });
        setTimeout(() => setAdded(false), 1800);
      }
    } finally {
      setAdding(false);
    }
  };

  return (
    <div
      ref={observerRef}
      onClickCapture={handleCardClickCapture}
      className="flex h-full min-w-0 flex-col gap-1.5"
    >
      {recMeta.reasonLabel && (
        <span className="inline-flex w-fit max-w-full items-center truncate rounded-md border border-taca-border bg-taca-primary-light/70 px-2 py-0.5 text-[10px] font-semibold text-taca-primary">
          {recMeta.reasonLabel}
        </span>
      )}
      <div className="flex-1 min-w-0">
        <ProductCard
          product={product}
          isFavorite={isFavorite}
          onToggleFavorite={onToggleFavorite}
        />
      </div>
      {onQuickAddToCart && (
        singleSku ? (
          <button
            type="button"
            disabled={adding}
            onClick={handleQuickAdd}
            className="mt-0.5 inline-flex h-8 w-full items-center justify-center gap-1 rounded-control border border-taca-primary bg-white px-2.5 text-[12px] font-bold text-taca-primary transition-colors hover:bg-taca-primary-light disabled:opacity-50 cursor-pointer"
          >
            {added ? (
              <>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Đã thêm</span>
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{adding ? 'Đang thêm...' : 'Thêm vào giỏ'}</span>
              </>
            )}
          </button>
        ) : (
          <Link
            to={productId ? `/product/${productId}` : '#'}
            className="mt-0.5 inline-flex h-8 w-full items-center justify-center gap-1 rounded-control border border-taca-border bg-taca-surface px-2.5 text-[12px] font-semibold text-taca-text-main no-underline transition-colors hover:border-taca-primary hover:text-taca-primary"
          >
            <span>Chọn phân loại</span>
          </Link>
        )
      )}
    </div>
  );
}

TrackedRecommendationCard.propTypes = {
  product: PropTypes.object.isRequired,
  placement: PropTypes.string.isRequired,
  requestId: PropTypes.string,
  isFavorite: PropTypes.bool,
  onToggleFavorite: PropTypes.func,
  onQuickAddToCart: PropTypes.func,
};

export default function RecommendationSection({
  placement,
  title,
  subtitle = '',
  seedSku = null,
  cartSkus = [],
  categoryId = null,
  excludeProductIds = [],
  excludeSkuIds = [],
  limit = 10,
  onQuickAddToCart = null,
}) {
  const { isFavorite, toggleFavorite } = useFavorites();
  const { items, loading, error, meta } = useRecommendations({
    placement,
    seedSku,
    cartSkus,
    categoryId,
    excludeProductIds,
    excludeSkuIds,
    limit,
  });

  // Fail silently without disrupting PDP/Cart layout if recommendation service is unavailable or empty.
  if (!loading && (error || items.length === 0)) {
    return null;
  }

  const Icon = placement === 'CART' ? ShoppingBag : Sparkles;

  return (
    <section
      aria-label={title}
      className="rounded-panel border border-taca-border bg-white p-4 shadow-brand sm:p-6"
    >
      <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-taca-border bg-taca-primary-light text-taca-primary">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="m-0 text-[16px] sm:text-[18px] font-black tracking-tight text-slate-900">
            {title}
          </h2>
          {subtitle && (
            <p className="m-0 text-[11px] font-medium text-slate-500">
              {subtitle}
            </p>
          )}
        </div>
      </div>

      {loading ? (
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5">
          {[...Array(Math.min(limit, 5))].map((_, idx) => (
            <div
              key={idx}
              className="h-64 animate-pulse rounded-panel border border-taca-border bg-taca-surface"
            />
          ))}
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5">
          {items.map((product) => {
            const productId = product.id || product.product_id;
            return (
              <TrackedRecommendationCard
                key={productId}
                product={product}
                placement={placement}
                requestId={meta.requestId}
                isFavorite={isFavorite(productId)}
                onToggleFavorite={() => toggleFavorite(product)}
                onQuickAddToCart={onQuickAddToCart}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}

RecommendationSection.propTypes = {
  placement: PropTypes.oneOf(['HOME', 'PDP', 'CART']).isRequired,
  title: PropTypes.string.isRequired,
  subtitle: PropTypes.string,
  seedSku: PropTypes.string,
  cartSkus: PropTypes.arrayOf(PropTypes.string),
  categoryId: PropTypes.string,
  excludeProductIds: PropTypes.arrayOf(PropTypes.string),
  excludeSkuIds: PropTypes.arrayOf(PropTypes.string),
  limit: PropTypes.number,
  onQuickAddToCart: PropTypes.func,
};
