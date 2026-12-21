import { useState, useEffect, useCallback, useRef } from 'react';
import PropTypes from 'prop-types';
import { useParams } from 'react-router-dom';
import { Star, Check, Plus, MessageCircle } from 'lucide-react';
import { AlertBanner, Button, Badge, useToast } from '@taca/ui-components';
import { useBuyerChat } from '../../chat/hooks/useBuyerChat';
import { shopApi } from '../services/shop.api';
import { createShopHeroCoordinator } from '../utils/shopProfileLoader';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const DEFAULT_SHOP_ID = '01912f31-7a1b-7c12-9c55-8b1c34a6d921';

const formatFollowersCount = (count) => {
  if (count === null || count === undefined || !Number.isFinite(Number(count))) return '—';
  const numeric = Number(count);
  if (numeric >= 1000000) {
    return `${(numeric / 1000000).toFixed(1)}M`.replace('.0M', 'M');
  }
  if (numeric >= 1000) {
    return `${(numeric / 1000).toFixed(1)}k`.replace('.0k', 'k');
  }
  return numeric.toLocaleString('vi-VN');
};

const ShopHero = ({ shopId, onShopLoaded, onShopError }) => {
  const { toast } = useToast();
  const buyerChat = useBuyerChat();
  const routeParams = useParams();
  const effectiveShopId = shopId || routeParams?.shopId || routeParams?.id || DEFAULT_SHOP_ID;

  const [heroState, setHeroState] = useState({
    shop: null,
    followersCount: null,
    isFollowing: false,
    loading: true,
    profileError: '',
    followActionLoading: false,
  });
  const {
    shop,
    followersCount,
    isFollowing,
    loading,
    profileError,
    followActionLoading,
  } = heroState;
  const resolvedShopId = shop?.id || null;

  const onShopLoadedRef = useRef(onShopLoaded);
  const onShopErrorRef = useRef(onShopError);
  const toastRef = useRef(toast);

  useEffect(() => {
    onShopLoadedRef.current = onShopLoaded;
    onShopErrorRef.current = onShopError;
    toastRef.current = toast;
  }, [onShopLoaded, onShopError, toast]);

  const coordinatorRef = useRef(null);

  const createCoordinator = useCallback(
    () =>
      createShopHeroCoordinator({
        getShopProfile: shopApi.getShopProfile,
        getShopFollowerCount: shopApi.getShopFollowerCount,
        followShop: shopApi.followShop,
        unfollowShop: shopApi.unfollowShop,
        getSafeErrorMessage,
        isCancellation,
        onStateChange: (nextState) => setHeroState(nextState),
        onShopLoaded: (payload) => onShopLoadedRef.current?.(payload),
        onShopError: (err) => onShopErrorRef.current?.(err),
        onFollowError: (message, err) => {
          console.error('[ShopHero] handleToggleFollow error:', err);
          toastRef.current?.error(message);
        },
      }),
    []
  );

  useEffect(() => {
    if (!effectiveShopId) return undefined;
    const coordinator = createCoordinator();
    coordinatorRef.current = coordinator;
    const cleanupLoad = coordinator.loadShop(effectiveShopId);
    return () => {
      cleanupLoad();
      coordinator.unmount();
      if (coordinatorRef.current === coordinator) {
        coordinatorRef.current = null;
      }
    };
  }, [createCoordinator, effectiveShopId]);

  const fetchShopData = useCallback(() => {
    if (!effectiveShopId || !coordinatorRef.current) return () => {};
    return coordinatorRef.current.loadShop(effectiveShopId);
  }, [effectiveShopId]);

  // Xử lý Follow / Unfollow (#41 & #42) - luôn dùng UUID đã resolve
  const handleToggleFollow = () => {
    coordinatorRef.current?.toggleFollow();
  };

  if (loading && !shop) {
    return (
      <div className="bg-white p-4 sm:p-6 border border-taca-border rounded-card flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6 animate-pulse">
        <div className="flex items-center gap-4 sm:gap-6">
          <div className="w-[72px] h-[72px] sm:w-[80px] sm:h-[80px] bg-taca-surface rounded-control" />
          <div className="space-y-3">
            <div className="h-5 w-48 bg-slate-200 rounded" />
            <div className="h-4 w-32 bg-slate-200 rounded" />
            <div className="h-4 w-64 bg-slate-200 rounded" />
          </div>
        </div>
        <div className="flex gap-3">
          <div className="w-24 h-10 bg-slate-200 rounded-[8px]" />
          <div className="w-24 h-10 bg-slate-200 rounded-[8px]" />
        </div>
      </div>
    );
  }

  if (profileError && !shop) {
    return (
      <div className="mb-6">
        <AlertBanner
          variant="error"
          title="Không thể tải thông tin gian hàng"
          message={profileError}
          action={(
            <Button type="button" variant="outline" size="sm" onClick={fetchShopData}>
              Thử lại
            </Button>
          )}
        />
      </div>
    );
  }

  const shopName = shop?.name || 'Gian hàng';
  const isOfficial = shop?.is_verified ?? shop?.is_official ?? false;
  const rating = shop?.rating ?? '—';
  const responseRate = shop?.response_rate || null;
  const responseTime = shop?.response_time || '';
  const logoUrl = shop?.logo_url;

  return (
    <div className="bg-gradient-to-r from-[#F4F8FF] via-white to-white p-4 sm:p-6 border border-taca-border rounded-card flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 shadow-brand">
      {/* Left side: Logo and Info */}
      <div className="flex items-start sm:items-center gap-4 sm:gap-6 min-w-0">
        {/* Shop Logo */}
        {logoUrl ? (
          <img
            src={logoUrl}
            alt={shopName}
            width={80}
            height={80}
            fetchPriority="high"
            decoding="async"
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.style.display = 'none';
            }}
            className="w-[72px] h-[72px] sm:w-[80px] sm:h-[80px] rounded-control object-cover border border-taca-border shrink-0 bg-white"
          />
        ) : (
          <div className="w-[72px] h-[72px] sm:w-[80px] sm:h-[80px] bg-white border border-taca-border text-taca-text-main flex flex-col items-center justify-center rounded-control shrink-0 text-[10px] font-bold p-1 text-center shadow-brand">
            <span className="text-taca-primary font-black tracking-tight text-[12px]">taca</span>
            <span className="uppercase tracking-wider line-clamp-2 leading-tight text-taca-text-muted">
              {shopName.slice(0, 15)}
            </span>
          </div>
        )}

        {/* Shop Info */}
        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[18px] sm:text-[20px] font-bold text-taca-text-main m-0 leading-snug">
              {shopName}
            </h1>
            {isOfficial && (
              <Badge variant="official" className="border border-taca-primary/30 !rounded-pill text-[11px] font-bold">
                Official Store
              </Badge>
            )}
          </div>

          {responseTime && (
            <div className="text-[13px] text-taca-text-muted flex items-center gap-2">
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>{responseTime}</span>
            </div>
          )}

          <div className="text-[13px] text-taca-text-main font-medium flex flex-wrap items-center gap-3 sm:gap-4 mt-0.5">
            <span className="flex items-center gap-1">
              <span className="text-amber-500 font-bold flex items-center gap-0.5">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                <span>{rating}</span>
              </span>
              <span>Đánh giá</span>
            </span>
            <span className="text-taca-border">|</span>
            <span>{responseRate ? `${responseRate} phản hồi` : '— phản hồi'}</span>
            <span className="text-taca-border">|</span>
            <span className="font-semibold text-taca-text-main">
              {formatFollowersCount(followersCount)} người theo dõi
            </span>
          </div>
        </div>
      </div>

      {/* Right side: Actions */}
      <div className="flex items-center gap-2 sm:gap-3 self-stretch sm:self-end md:self-center shrink-0">
        <Button
          variant={isFollowing ? 'secondary' : 'outline'}
          onClick={handleToggleFollow}
          disabled={!resolvedShopId || followActionLoading}
          className={`flex-1 sm:flex-none px-4 sm:px-5 h-[40px] rounded-control text-[13px] font-bold cursor-pointer transition-colors ${
            isFollowing
              ? '!bg-white !text-taca-text-main !border-taca-border hover:!bg-taca-primary-light hover:!text-taca-primary hover:!border-taca-primary/30'
              : '!bg-taca-primary !border-taca-primary !text-white hover:!bg-taca-primary-hover focus-visible:!ring-2 focus-visible:!ring-taca-primary/30'
          }`}
        >
          {followActionLoading ? (
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
              Đang lưu...
            </span>
          ) : isFollowing ? (
            <span className="flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 text-emerald-600" /> Đang theo dõi
            </span>
          ) : (
            <span className="flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5" /> Theo dõi
            </span>
          )}
        </Button>

        {buyerChat && resolvedShopId && (
          <Button
            type="button"
            variant="primary"
            disabled={buyerChat.openingConversation}
            onClick={() =>
              buyerChat.openChatWithShop({
                shopId: resolvedShopId,
                shopName,
                sellerUserId: shop?.owner_user_id || shop?.seller_user_id || null,
                contextType: 'SHOP',
                contextId: resolvedShopId,
                contextLabel: shopName,
              })
            }
            className="flex-1 sm:flex-none px-4 sm:px-5 h-[40px] rounded-control text-[13px] font-bold cursor-pointer inline-flex items-center justify-center gap-1.5"
          >
            <MessageCircle className="w-4 h-4" aria-hidden="true" />
            <span>Chat ngay</span>
          </Button>
        )}
      </div>
    </div>
  );
};

ShopHero.propTypes = {
  shopId: PropTypes.string,
  onShopLoaded: PropTypes.func,
  onShopError: PropTypes.func,
};

export default ShopHero;
