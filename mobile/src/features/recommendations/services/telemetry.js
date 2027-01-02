import { AppState } from 'react-native';
import { mobileRecommendationApi } from './recommendation.api';
import {
  createTelemetryDeduper,
  sanitizeTelemetryEvent,
} from '../utils/recommendation-helpers';

const FLUSH_DELAY_MS = 1200;
const AUTO_FLUSH_THRESHOLD = 20;
const VIEW_DEDUP_WINDOW_MS = 5000;
const CLICK_DEDUP_WINDOW_MS = 1000;
const IMMEDIATE_INTENT_EVENTS = new Set(['CLICK', 'VIEW_PDP', 'ADD_TO_CART']);

let impressionDeduper = createTelemetryDeduper(800);
const recentViewTimestamps = new Map();
const recentClickTimestamps = new Map();
let eventQueue = [];
let flushTimer = null;
let appStateSub = null;

const scheduleFlush = () => {
  if (flushTimer !== null || typeof setTimeout !== 'function') return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushMobileTelemetry();
  }, FLUSH_DELAY_MS);
};

export const flushMobileTelemetry = async () => {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (eventQueue.length === 0) return { sent: 0 };
  const batch = eventQueue;
  eventQueue = [];
  return mobileRecommendationApi.postTelemetryEvents(batch);
};

export const resetMobileTelemetryState = () => {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  eventQueue = [];
  impressionDeduper = createTelemetryDeduper(800);
  recentViewTimestamps.clear();
  recentClickTimestamps.clear();
};

const attachAppStateListener = () => {
  if (appStateSub || typeof AppState?.addEventListener !== 'function') return;
  appStateSub = AppState.addEventListener('change', (nextState) => {
    if (nextState === 'background' || nextState === 'inactive') {
      void flushMobileTelemetry();
    }
  });
};

const enqueueEvent = (rawEvent) => {
  attachAppStateListener();
  const sanitized = sanitizeTelemetryEvent(rawEvent);
  if (!sanitized) return false;

  eventQueue.push(sanitized);
  if (IMMEDIATE_INTENT_EVENTS.has(sanitized.event_type)) {
    void flushMobileTelemetry();
  } else if (eventQueue.length >= AUTO_FLUSH_THRESHOLD) {
    void flushMobileTelemetry();
  } else {
    scheduleFlush();
  }
  return true;
};

export const trackMobileRecommendationImpression = ({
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

export const trackMobileRecommendationClick = ({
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
  if (now - lastAt < CLICK_DEDUP_WINDOW_MS) return false;
  if (recentClickTimestamps.size > 300) {
    const oldest = recentClickTimestamps.keys().next().value;
    if (oldest !== undefined) recentClickTimestamps.delete(oldest);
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

export const trackMobileProductView = ({ skuId, productId, categoryId, shopId }) => {
  const targetKey = `${productId || ''}:${skuId || ''}`;
  if (!targetKey || targetKey === ':') return false;

  const now = Date.now();
  const lastAt = recentViewTimestamps.get(targetKey) || 0;
  if (now - lastAt < VIEW_DEDUP_WINDOW_MS) return false;
  if (recentViewTimestamps.size > 300) {
    const oldest = recentViewTimestamps.keys().next().value;
    if (oldest !== undefined) recentViewTimestamps.delete(oldest);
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

export const trackMobileAddToCart = ({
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
