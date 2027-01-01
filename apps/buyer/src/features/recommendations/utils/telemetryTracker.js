import { recommendationApi } from '../services/recommendation.api';
import { scheduleHomeRecommendationsPrefetch } from './recommendationCache';
import {
  createTelemetryDeduper,
  sanitizeTelemetryEvent,
} from '../utils/recommendationHelpers';

const FLUSH_DELAY_MS = 1200;
const AUTO_FLUSH_THRESHOLD = 20;
const VIEW_DEDUP_WINDOW_MS = 5000;
const CLICK_DEDUP_WINDOW_MS = 1000;
const IMMEDIATE_INTENT_EVENTS = new Set(['CLICK', 'VIEW_PDP', 'ADD_TO_CART']);

const impressionDeduper = createTelemetryDeduper(800);
const recentViewTimestamps = new Map();
const recentClickTimestamps = new Map();
let eventQueue = [];
let flushTimer = null;
let listenersAttached = false;

const scheduleFlush = () => {
  if (flushTimer !== null || typeof setTimeout !== 'function') return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushTelemetry();
  }, FLUSH_DELAY_MS);
};

export const flushTelemetry = async ({ keepalive = false } = {}) => {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (eventQueue.length === 0) return { sent: 0 };
  const batch = eventQueue;
  eventQueue = [];
  return recommendationApi.postTelemetryEvents(batch, { keepalive });
};

const attachLifecycleListeners = () => {
  if (listenersAttached || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  listenersAttached = true;

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      void flushTelemetry({ keepalive: true });
    }
  };
  const handlePageHide = () => {
    void flushTelemetry({ keepalive: true });
  };

  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('pagehide', handlePageHide);
};

const enqueueEvent = (rawEvent) => {
  attachLifecycleListeners();
  const sanitized = sanitizeTelemetryEvent(rawEvent);
  if (!sanitized) return false;

  eventQueue.push(sanitized);
  if (IMMEDIATE_INTENT_EVENTS.has(sanitized.event_type)) {
    void flushTelemetry({ keepalive: true }).then(() => {
      scheduleHomeRecommendationsPrefetch();
    });
  } else if (eventQueue.length >= AUTO_FLUSH_THRESHOLD) {
    void flushTelemetry();
  } else {
    scheduleFlush();
  }
  return true;
};

export const trackRecommendationImpression = ({
  skuId,
  productId,
  categoryId,
  shopId,
  placement,
  requestId,
  rankPosition,
}) => {
  const dedupKey = `IMP:${placement || ''}:${requestId || 'none'}:${skuId || productId || ''}`;
  if (!impressionDeduper.checkAndMark(dedupKey)) return false;

  return enqueueEvent({
    event_type: 'IMPRESSION',
    sku_id: skuId || productId,
    product_id: productId,
    category_id: categoryId,
    shop_id: shopId,
    placement,
    request_id: requestId,
    rank_position: rankPosition,
  });
};

export const trackRecommendationClick = ({
  skuId,
  productId,
  categoryId,
  shopId,
  placement,
  requestId,
  rankPosition,
}) => {
  const dedupKey = `CLK:${placement || ''}:${requestId || 'none'}:${skuId || productId || ''}`;
  const now = Date.now();
  const lastAt = recentClickTimestamps.get(dedupKey) || 0;
  // Prevents accidental double-click telemetry inflation on the same recommendation card.
  if (now - lastAt < CLICK_DEDUP_WINDOW_MS) return false;
  if (recentClickTimestamps.size > 300) {
    const oldestKey = recentClickTimestamps.keys().next().value;
    if (oldestKey !== undefined) recentClickTimestamps.delete(oldestKey);
  }
  recentClickTimestamps.set(dedupKey, now);

  return enqueueEvent({
    event_type: 'CLICK',
    sku_id: skuId || productId,
    product_id: productId,
    category_id: categoryId,
    shop_id: shopId,
    placement,
    request_id: requestId,
    rank_position: rankPosition,
  });
};

export const trackProductView = ({ skuId, productId, categoryId, shopId }) => {
  const targetKey = `${productId || ''}:${skuId || ''}`;
  if (!targetKey || targetKey === ':') return false;

  const now = Date.now();
  const lastAt = recentViewTimestamps.get(targetKey) || 0;
  // Prevents duplicate VIEW_PDP under React StrictMode double-mounts or rapid rerenders.
  if (now - lastAt < VIEW_DEDUP_WINDOW_MS) return false;

  if (recentViewTimestamps.size > 300) {
    const oldestKey = recentViewTimestamps.keys().next().value;
    if (oldestKey !== undefined) recentViewTimestamps.delete(oldestKey);
  }
  recentViewTimestamps.set(targetKey, now);

  return enqueueEvent({
    event_type: 'VIEW_PDP',
    sku_id: skuId || productId,
    product_id: productId,
    category_id: categoryId,
    shop_id: shopId,
    placement: 'PDP',
  });
};

export const trackAddToCart = ({
  skuId,
  productId,
  categoryId,
  shopId,
  placement = 'PDP',
  requestId,
  rankPosition,
}) =>
  enqueueEvent({
    event_type: 'ADD_TO_CART',
    sku_id: skuId || productId,
    product_id: productId,
    category_id: categoryId,
    shop_id: shopId,
    placement,
    request_id: requestId,
    rank_position: rankPosition,
  });

export const resetTelemetryState = () => {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  eventQueue = [];
  impressionDeduper.clear();
  recentViewTimestamps.clear();
  recentClickTimestamps.clear();
};
