import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, Star, Tag } from 'lucide-react';
import {
  fetchRecommendations,
  trackTelemetryEvent,
} from '../../../../../../shared/utils/recommendation-sdk';
import { useAuth } from '../../auth/hooks/useAuth';

const PLACEMENT_TITLES = {
  HOME: 'Gợi ý AI dành riêng cho bạn',
  PDP: 'Sản phẩm tương tự được AI đề xuất',
  CART: 'Thường được mua cùng giỏ hàng của bạn',
};

const formatVnd = (value) => {
  const num = Number(value || 0);
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(num);
};

const RecommendationShelf = ({
  placement = 'HOME',
  seedSku = null,
  cartSkus = [],
  categoryId = null,
  limit = 6,
  title = null,
}) => {
  const { user } = useAuth();
  const authKey = user?.id || user?.user_id || user?.email || 'guest';
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({});
  const [loaded, setLoaded] = useState(false);

  const cartKey = Array.isArray(cartSkus) ? cartSkus.join(',') : '';

  useEffect(() => {
    let active = true;
    const load = async () => {
      const res = await fetchRecommendations({
        placement,
        seedSku,
        cartSkus: cartKey ? cartKey.split(',') : [],
        categoryId,
        limit,
      });
      if (!active) return;
      setItems(res.items || []);
      setMeta(res.meta || {});
      setLoaded(true);
    };
    load();
    return () => {
      active = false;
    };
  }, [placement, seedSku, cartKey, categoryId, limit, authKey]);

  // Graceful degradation: render nothing when recommendation-service is offline or empty
  if (!loaded || items.length === 0) {
    return null;
  }

  const heading = title || PLACEMENT_TITLES[placement] || 'Gợi ý AI cho bạn';
  const hasPersonalized = items.some((it) => it.reason_code && it.reason_code !== 'TRENDING_NOW');

  return (
    <section
      data-testid={`recommendation-shelf-${placement.toLowerCase()}`}
      className="bg-white rounded-xl border border-taca-border p-4 sm:p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-orange-50 text-taca-primary">
            <Sparkles className="w-4 h-4" />
          </span>
          <h2 className="text-[16px] sm:text-[18px] font-bold text-taca-text-main">{heading}</h2>
        </div>
        <div className="flex items-center gap-2">
          {hasPersonalized && (
            <span
              data-testid="recommendation-personalized-badge"
              className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200"
            >
              Đã cá nhân hóa theo hành vi của bạn
            </span>
          )}
          {meta?.model_version && (
            <span
              data-testid="recommendation-model-badge"
              className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100"
            >
              AI Ranker: {meta.model_version}
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {items.map((item, idx) => (
          <Link
            key={item.sku_id || item.product_id || idx}
            to={`/products/${item.product_id}`}
            data-testid="recommendation-card"
            onClick={() =>
              trackTelemetryEvent({
                eventType: 'CLICK',
                skuId: item.sku_id,
                productId: item.product_id,
                categoryId: item.category_id,
                placement,
                position: idx + 1,
                requestId: meta?.request_id || null,
              })
            }
            className="group flex flex-col rounded-lg border border-gray-100 bg-white overflow-hidden hover:border-taca-primary hover:shadow-md transition-all"
          >
            <div className="relative aspect-square bg-gray-50 flex items-center justify-center overflow-hidden">
              {item.image_url ? (
                <img
                  src={item.image_url}
                  alt={item.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                  loading="lazy"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-gray-400 p-3 text-center">
                  <Sparkles className="w-6 h-6 mb-1 text-orange-300" />
                  <span className="text-[11px] line-clamp-2">{item.title}</span>
                </div>
              )}
              {item.reason_label && (
                <span
                  data-testid="recommendation-reason-badge"
                  className={`absolute top-1.5 left-1.5 text-[10px] font-semibold px-2 py-0.5 rounded text-white backdrop-blur-sm ${
                    item.reason_code && item.reason_code !== 'TRENDING_NOW'
                      ? 'bg-indigo-600/90'
                      : 'bg-black/70'
                  }`}
                >
                  {item.reason_label}
                </span>
              )}
            </div>

            <div className="p-2.5 flex flex-col flex-1 justify-between gap-1.5">
              <p className="text-[12.5px] font-medium text-taca-text-main line-clamp-2 leading-snug group-hover:text-taca-primary">
                {item.title}
              </p>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[13.5px] font-bold text-taca-sale">
                    {formatVnd(item.price_vnd)}
                  </span>
                  {item.rating_avg ? (
                    <span className="inline-flex items-center gap-0.5 text-[11px] text-amber-500 font-semibold">
                      <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                      {Number(item.rating_avg).toFixed(1)}
                    </span>
                  ) : null}
                </div>

                {item.voucher_hint && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded w-fit">
                    <Tag className="w-2.5 h-2.5" />
                    Ưu đãi AI
                  </span>
                )}
              </div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
};

export default RecommendationShelf;
