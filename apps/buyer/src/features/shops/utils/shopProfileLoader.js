/**
 * Pure controller/orchestrator for loading ShopHero profile & follower count
 * with request-sequence / cancellation guards to prevent stale updates
 * when switching shops or unmounting.
 */

export function createShopHeroCoordinator({
  getShopProfile,
  getShopFollowerCount,
  followShop,
  unfollowShop,
  getSafeErrorMessage,
  isCancellation,
  onStateChange,
  onShopLoaded,
  onShopError,
  onFollowError,
}) {
  let mounted = true;
  let activeSeq = 0;
  let state = {
    shop: null,
    followersCount: null,
    isFollowing: false,
    loading: true,
    profileError: '',
    followActionLoading: false,
  };

  const emit = (patch) => {
    state = { ...state, ...patch };
    onStateChange?.(state);
  };

  const isCurrent = (seq, localCancelled) =>
    mounted && !localCancelled && seq === activeSeq;

  const loadShop = (shopIdOrSlug) => {
    if (!shopIdOrSlug) {
      return () => {};
    }

    const seq = ++activeSeq;
    let localCancelled = false;

    emit({
      shop: null,
      followersCount: null,
      isFollowing: false,
      loading: true,
      profileError: '',
      followActionLoading: false,
    });

    (async () => {
      try {
        const profileRes = await getShopProfile(shopIdOrSlug);
        if (!isCurrent(seq, localCancelled)) return;

        const payload = profileRes?.data || profileRes;
        if (!payload || typeof payload !== 'object' || !payload.id) {
          emit({
            shop: null,
            isFollowing: false,
            followersCount: null,
            loading: false,
            profileError: 'Không thể tải thông tin gian hàng lúc này.',
          });
          onShopError?.();
          return;
        }

        emit({
          shop: payload,
          isFollowing: typeof payload.is_following === 'boolean' ? payload.is_following : false,
          loading: false,
          profileError: '',
        });
        onShopLoaded?.(payload);

        try {
          const countRes = await getShopFollowerCount(payload.id);
          if (!isCurrent(seq, localCancelled)) return;
          const countPayload = countRes?.data || countRes;
          const count =
            countPayload?.followers_count ??
            countPayload?.follower_count ??
            payload.follower_count ??
            payload.followers_count ??
            null;
          emit({ followersCount: count });
        } catch (countErr) {
          if (!isCurrent(seq, localCancelled)) return;
          if (!isCancellation(countErr)) {
            const fallbackCount = payload.follower_count ?? payload.followers_count ?? null;
            emit({ followersCount: fallbackCount });
          }
        }
      } catch (err) {
        if (!isCurrent(seq, localCancelled)) return;
        if (isCancellation(err)) {
          emit({ loading: false });
          return;
        }
        emit({
          shop: null,
          isFollowing: false,
          followersCount: null,
          loading: false,
          profileError: getSafeErrorMessage(err, 'Không thể tải thông tin gian hàng lúc này.'),
        });
        onShopError?.(err);
      }
    })();

    return () => {
      localCancelled = true;
      if (seq === activeSeq) {
        activeSeq += 1;
      }
    };
  };

  const toggleFollow = async () => {
    const resolvedShopId = state.shop?.id || null;
    if (!mounted || !resolvedShopId || state.followActionLoading) return;

    const seq = activeSeq;
    const currentlyFollowing = state.isFollowing;
    emit({ followActionLoading: true });

    try {
      if (currentlyFollowing) {
        await unfollowShop(resolvedShopId);
        if (!mounted || seq !== activeSeq) return;
        emit({
          isFollowing: false,
          followersCount: Math.max(0, (state.followersCount ?? 0) - 1),
          followActionLoading: false,
        });
      } else {
        await followShop(resolvedShopId);
        if (!mounted || seq !== activeSeq) return;
        emit({
          isFollowing: true,
          followersCount: (state.followersCount ?? 0) + 1,
          followActionLoading: false,
        });
      }
    } catch (err) {
      if (!mounted || seq !== activeSeq) return;
      emit({ followActionLoading: false });
      if (isCancellation(err)) return;
      onFollowError?.(getSafeErrorMessage(err, 'Thao tác theo dõi thất bại'), err);
    }
  };

  const unmount = () => {
    mounted = false;
    activeSeq += 1;
  };

  return {
    getState: () => state,
    loadShop,
    toggleFollow,
    unmount,
  };
}
