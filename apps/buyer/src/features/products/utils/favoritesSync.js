import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

export const getFavoriteItemId = (item) => String(item?.id || item?.product_id || '');

/**
 * Summarize rejected guest-favorite sync results into at most one user-facing warning
 * so multiple failed items never spam repeated toasts.
 */
export const summarizeGuestSyncRejections = (settledResults = []) => {
  const rejected = settledResults.filter(
    (res) => res?.status === 'rejected' && !isCancellation(res.reason)
  );
  if (rejected.length === 0) return null;
  return {
    rejectedCount: rejected.length,
    message:
      rejected.length === 1
        ? 'Có 1 sản phẩm yêu thích chưa thể đồng bộ lên tài khoản.'
        : `Có ${rejected.length} sản phẩm yêu thích chưa thể đồng bộ lên tài khoản.`,
  };
};

/**
 * Apply an optimistic toggle on a favorites list and return rollback metadata
 * scoped strictly to targetId.
 */
export const applyOptimisticFavoriteToggle = (list = [], targetId, newItem) => {
  const key = String(targetId);
  const removedIndex = list.findIndex((item) => getFavoriteItemId(item) === key);
  if (removedIndex >= 0) {
    return {
      wasExisting: true,
      removedItem: list[removedIndex],
      removedIndex,
      nextList: list.filter((item) => getFavoriteItemId(item) !== key),
    };
  }
  return {
    wasExisting: false,
    removedItem: null,
    removedIndex: -1,
    nextList: [newItem, ...list],
  };
};

/**
 * Roll back a single item's optimistic mutation without clobbering concurrent changes
 * to other items.
 */
export const rollbackFavoriteByItem = (
  currentList = [],
  { targetId, wasExisting, removedItem, removedIndex = 0 }
) => {
  const key = String(targetId);
  const currentlyExists = currentList.some((item) => getFavoriteItemId(item) === key);

  if (wasExisting) {
    if (currentlyExists || !removedItem) return currentList;
    const next = [...currentList];
    const insertAt = Math.min(Math.max(0, removedIndex), next.length);
    next.splice(insertAt, 0, removedItem);
    return next;
  }

  if (!currentlyExists) return currentList;
  return currentList.filter((item) => getFavoriteItemId(item) !== key);
};

/**
 * Merge hydrated server favorites with any guest items whose sync failed/cancelled,
 * preserving unsynced guest items without creating duplicates.
 */
export const mergeServerAndUnsyncedGuestFavorites = ({
  serverItems = [],
  currentFavorites = [],
  guestIdsToSync = [],
  settledResults = [],
}) => {
  const rejectedIds = new Set(
    guestIdsToSync.filter((_, index) => settledResults[index]?.status === 'rejected')
  );

  const merged = [];
  const seenIds = new Set();

  for (const item of serverItems) {
    const id = getFavoriteItemId(item);
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    merged.push(item);
  }

  if (rejectedIds.size > 0) {
    for (const item of currentFavorites) {
      const id = getFavoriteItemId(item);
      if (!id || !rejectedIds.has(id) || seenIds.has(id)) continue;
      seenIds.add(id);
      merged.push(item);
    }
  }

  return merged;
};

/**
 * Reconcile hydrated server/guest-merged favorites with any optimistic per-item
 * mutations that occurred while syncFromServer was in flight.
 */
export const reconcileMergedWithConcurrentMutations = ({
  mergedItems = [],
  latestFavorites = [],
  mutationVersionsAtStart = new Map(),
  getCurrentMutationVersion,
}) => {
  const wasMutatedDuringSync = (id) => {
    if (typeof getCurrentMutationVersion !== 'function') return false;
    return getCurrentMutationVersion(id) !== mutationVersionsAtStart.get(id);
  };

  const result = [];
  const seenIds = new Set();

  for (const item of latestFavorites) {
    const id = getFavoriteItemId(item);
    if (!id || seenIds.has(id)) continue;
    if (wasMutatedDuringSync(id)) {
      seenIds.add(id);
      result.push(item);
    }
  }

  for (const item of mergedItems) {
    const id = getFavoriteItemId(item);
    if (!id || seenIds.has(id) || wasMutatedDuringSync(id)) continue;
    seenIds.add(id);
    result.push(item);
  }

  return result;
};

/**
 * Handle rollback and user notification when optimistic favorite add/remove fails,
 * guarding against stale requests on the same item or from an older session.
 */
export const handleFavoriteMutationError = ({
  err,
  targetId,
  mutationVersion,
  getCurrentMutationVersion,
  sessionGeneration,
  getCurrentSessionGeneration,
  rollbackInfo,
  setFavorites,
  notifyError,
  fallbackMessage,
}) => {
  if (
    typeof getCurrentSessionGeneration === 'function' &&
    getCurrentSessionGeneration() !== sessionGeneration
  ) {
    return false;
  }
  if (
    typeof getCurrentMutationVersion === 'function' &&
    getCurrentMutationVersion(targetId) !== mutationVersion
  ) {
    return false;
  }

  setFavorites((prev) =>
    rollbackFavoriteByItem(prev, rollbackInfo || { targetId, wasExisting: false })
  );

  if (isCancellation(err)) return true;
  if (typeof notifyError === 'function') {
    notifyError(getSafeErrorMessage(err, fallbackMessage));
  }
  return true;
};

/**
 * Execute server favorites sync with monotonic request-generation guarding so
 * stale/cross-user/post-logout responses cannot overwrite newer state.
 */
export const executeFavoritesServerSync = async ({
  requestId,
  isStale,
  currentFavorites,
  uuidRegex,
  fetchServerList,
  addServerFavorite,
  hydrateItems,
  onMerged,
  onGuestSyncWarning,
  onError,
  onFinally,
}) => {
  try {
    const res = await fetchServerList();
    if (isStale()) return { status: 'stale' };

    const serverIds = (res?.data || []).map((f) => String(f.product_id)).filter(Boolean);
    const guestOnly = currentFavorites
      .map(getFavoriteItemId)
      .filter((id) => uuidRegex.test(id) && !serverIds.includes(id));

    const pushed = await Promise.allSettled(guestOnly.map((id) => addServerFavorite(id)));
    if (isStale()) return { status: 'stale' };

    const guestSyncSummary = summarizeGuestSyncRejections(pushed);
    if (guestSyncSummary && typeof onGuestSyncWarning === 'function') {
      onGuestSyncWarning(guestSyncSummary.message);
    }

    const accepted = guestOnly.filter((_, i) => pushed[i]?.status === 'fulfilled');
    const serverItems = await hydrateItems([...accepted, ...serverIds]);
    if (isStale()) return { status: 'stale' };

    const merged = mergeServerAndUnsyncedGuestFavorites({
      serverItems,
      currentFavorites,
      guestIdsToSync: guestOnly,
      settledResults: pushed,
    });

    onMerged(merged);
    return { status: 'synced', items: merged, requestId };
  } catch (e) {
    if (isCancellation(e) || isStale()) return { status: 'cancelled_or_stale' };
    if (typeof onError === 'function') {
      onError(getSafeErrorMessage(e, 'Không thể tải danh sách sản phẩm yêu thích. Vui lòng thử lại.'), e);
    }
    return { status: 'error' };
  } finally {
    if (typeof onFinally === 'function') {
      onFinally();
    }
  }
};
