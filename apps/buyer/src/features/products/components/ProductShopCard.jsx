import { useState } from 'react';
import PropTypes from 'prop-types';
import { Link } from 'react-router-dom';
import { Star } from 'lucide-react';
import { Button } from '@taca/ui-components';
import { buildShopUrl } from '../utils/shopCardLink';

const ProductShopCard = ({ shop }) => {
  const [logoBroken, setLogoBroken] = useState(false);
  const shopUrl = buildShopUrl(shop);
  const hasLogo = Boolean(shop.logo_url) && !logoBroken;
  const ratingValue = Number(shop.rating);
  const hasRating = Number.isFinite(ratingValue) && ratingValue > 0;
  const hasFollowers = Boolean(shop.followers && String(shop.followers).trim());
  const isOfficial = Boolean(shop.isOfficial ?? shop.is_official);

  const metaParts = [];
  if (isOfficial) {
    metaParts.push(<span key="official">Gian hàng chính hãng</span>);
  }
  if (hasRating) {
    metaParts.push(
      <span key="rating" className="inline-flex items-center gap-0.5 text-amber-500 font-bold">
        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
        <span>{ratingValue.toFixed(1)}</span>
      </span>
    );
  }
  if (hasFollowers) {
    metaParts.push(<span key="followers">{shop.followers} người theo dõi</span>);
  }

  const shopInfoContent = (
    <>
      {/* Avatar / Logo */}
      <div className="w-[64px] h-[64px] sm:w-[80px] sm:h-[80px] shrink-0 bg-taca-primary-light flex items-center justify-center text-[20px] sm:text-[24px] font-bold text-taca-primary rounded-card overflow-hidden border border-taca-border/60">
        {hasLogo ? (
          <img
            src={shop.logo_url}
            alt={shop.name}
            width={80}
            height={80}
            loading="lazy"
            decoding="async"
            onError={() => setLogoBroken(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          shop.avatar || (shop.name || 'TC').slice(0, 2).toUpperCase()
        )}
      </div>

      {/* Shop Info */}
      <div className="flex flex-col gap-1.5 min-w-0">
        <span className="text-[18px] font-bold text-taca-text-main group-hover:text-taca-primary transition-colors truncate">
          {shop.name}
        </span>
        {metaParts.length > 0 ? (
          <span className="text-[14px] text-taca-text-muted flex items-center gap-1.5 flex-wrap">
            {metaParts.map((part, idx) => (
              <span key={part.key} className="inline-flex items-center gap-1.5">
                {idx > 0 && <span className="text-slate-300" aria-hidden="true">·</span>}
                {part}
              </span>
            ))}
          </span>
        ) : (
          <span className="text-[13px] text-taca-text-muted">Gian hàng đối tác Taca</span>
        )}
      </div>
    </>
  );

  return (
    <div className="bg-white p-4 sm:p-6 rounded-card border border-taca-border shadow-brand flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      {shopUrl ? (
        <Link to={shopUrl} className="flex min-w-0 items-center gap-4 sm:gap-6 hover:opacity-80 transition-opacity no-underline">
          {shopInfoContent}
        </Link>
      ) : (
        <div className="flex min-w-0 items-center gap-4 sm:gap-6">
          {shopInfoContent}
        </div>
      )}

      {/* Xem cửa hàng Action */}
      {shopUrl ? (
        <Link to={shopUrl} className="w-full sm:w-auto">
          <Button variant="outline" className="w-full sm:w-auto px-6 h-[44px] text-[14px] font-semibold rounded-control border-taca-border hover:!border-taca-primary hover:!text-taca-primary">
            Xem cửa hàng
          </Button>
        </Link>
      ) : (
        <Button
          variant="outline"
          disabled
          aria-disabled="true"
          className="w-full sm:w-auto px-6 h-[44px] text-[14px] font-semibold rounded-control border-taca-border"
        >
          Xem cửa hàng
        </Button>
      )}
    </div>
  );
};

ProductShopCard.propTypes = {
  shop: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    shop_id: PropTypes.string,
    slug: PropTypes.string,
    name: PropTypes.string.isRequired,
    avatar: PropTypes.string,
    logo_url: PropTypes.string,
    isOfficial: PropTypes.bool,
    is_official: PropTypes.bool,
    rating: PropTypes.number,
    followers: PropTypes.string
  }).isRequired
};

export default ProductShopCard;
