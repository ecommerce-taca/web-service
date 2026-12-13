import { useState, useEffect, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import ShopHero from '../components/ShopHero';
import ShopVouchers from '../components/ShopVouchers';
import ShopProductFilter from '../components/ShopProductFilter';
import ShopProductList from '../components/ShopProductList';

const DEFAULT_SHOP_ID = '01912f31-7a1b-7c12-9c55-8b1c34a6d921';

const ShopPage = () => {
  const { id, shopId: routeShopId } = useParams();
  const shopIdentifier = routeShopId || id || DEFAULT_SHOP_ID;
  const [shopState, setShopState] = useState({
    identifier: shopIdentifier,
    shopName: 'Gian hàng Taca',
    resolvedShopId: null,
    profileLoading: true,
    profileError: false,
  });

  useEffect(() => {
    setShopState({
      identifier: shopIdentifier,
      shopName: 'Gian hàng Taca',
      resolvedShopId: null,
      profileLoading: true,
      profileError: false,
    });
  }, [shopIdentifier]);

  const handleShopLoaded = useCallback(
    (data) => {
      setShopState({
        identifier: shopIdentifier,
        shopName: data?.name || 'Gian hàng Taca',
        resolvedShopId: data?.id || null,
        profileLoading: false,
        profileError: false,
      });
    },
    [shopIdentifier]
  );

  const handleShopError = useCallback(() => {
    setShopState({
      identifier: shopIdentifier,
      shopName: 'Gian hàng Taca',
      resolvedShopId: null,
      profileLoading: false,
      profileError: true,
    });
  }, [shopIdentifier]);

  const isCurrentShop = shopState.identifier === shopIdentifier;
  const shopName = isCurrentShop ? shopState.shopName : 'Gian hàng Taca';
  const resolvedShopId = isCurrentShop ? shopState.resolvedShopId : null;
  const profileLoading = isCurrentShop ? shopState.profileLoading : true;
  const profileError = isCurrentShop ? shopState.profileError : false;

  return (
    <div className="min-h-full pb-brand-12">
      {/* Breadcrumb */}
      <div className="py-brand-4 text-[12px] text-taca-text-muted font-medium flex flex-wrap gap-2 items-center">
        <Link to="/" className="hover:text-taca-primary no-underline text-inherit">
          Trang chủ
        </Link>
        <span>/</span>
        <span className="text-taca-text-muted">Cửa hàng</span>
        <span>/</span>
        <span className="text-taca-text-main font-semibold truncate max-w-[280px]">
          {shopName}
        </span>
      </div>

      <div className="flex flex-col gap-brand-6">
        {/* Shop Header with real API integration */}
        <ShopHero
          shopId={shopIdentifier}
          onShopLoaded={handleShopLoaded}
          onShopError={handleShopError}
        />

        {/* Vouchers */}
        <ShopVouchers shopId={resolvedShopId} />

        {/* Content Area */}
        <div className="bg-white p-4 sm:p-6 border border-taca-border rounded-card shadow-brand">
          <ShopProductFilter />
          <ShopProductList
            shopId={resolvedShopId}
            profileLoading={profileLoading}
            profileError={profileError}
          />
        </div>
      </div>
    </div>
  );
};

export default ShopPage;
