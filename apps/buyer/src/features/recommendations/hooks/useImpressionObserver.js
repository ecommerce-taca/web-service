import { useEffect, useRef } from 'react';
import { trackRecommendationImpression } from '../utils/telemetryTracker';

/**
 * Observes a recommendation card element and emits a deduplicated IMPRESSION event
 * only once it actually enters the viewport (>= 50% visible).
 */
export function useImpressionObserver({
  skuId,
  productId,
  categoryId,
  shopId,
  placement,
  requestId,
  rankPosition,
  enabled = true,
}) {
  const ref = useRef(null);

  useEffect(() => {
    const node = ref.current;
    if (!enabled || !node || !placement || (!skuId && !productId)) return undefined;
    if (typeof IntersectionObserver === 'undefined') return undefined;

    let fired = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (fired) return;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
            fired = true;
            trackRecommendationImpression({
              skuId,
              productId,
              categoryId,
              shopId,
              placement,
              requestId,
              rankPosition,
            });
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.5 }
    );

    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, [enabled, skuId, productId, categoryId, shopId, placement, requestId, rankPosition]);

  return ref;
}

export default useImpressionObserver;
