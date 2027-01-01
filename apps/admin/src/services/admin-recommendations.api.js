import apiClient from '../../../../shared/utils/api-client';

/**
 * Admin API client for TACA Recommendation Service (verified against D:\HDV\recommendation-service/app/api/v1/admin.py).
 * NOTE: promote/rollback endpoints are intentionally NOT wired until BE REC-04 (real ONNX hot-swap)
 * and REC-01 (TRUSTED_GATEWAY_TOKEN verification) are resolved.
 */
export const adminRecommendationsApi = {
  listModels: async ({ signal } = {}) => {
    const res = await apiClient.get('/admin/recommendations/models', signal ? { signal } : undefined);
    const items = res?.data?.items || res?.items || [];
    return Array.isArray(items) ? items : [];
  },

  listExperiments: async ({ signal } = {}) => {
    const res = await apiClient.get('/admin/recommendations/experiments', signal ? { signal } : undefined);
    const items = res?.data?.items || res?.items || [];
    return Array.isArray(items) ? items : [];
  },

  createExperiment: async (payload) => {
    const body = {
      name: String(payload?.name || '').trim(),
      placement: String(payload?.placement || '').trim().toUpperCase(),
      control_model_id: String(payload?.control_model_id || '').trim(),
      treatment_model_id: String(payload?.treatment_model_id || '').trim(),
      traffic_split_pct: Math.max(0, Math.min(100, Math.trunc(Number(payload?.traffic_split_pct ?? 10)))),
    };
    const res = await apiClient.post('/admin/recommendations/experiments', body);
    return res?.data ?? res;
  },

  updateExperiment: async (experimentId, payload = {}) => {
    const body = {};
    if (payload.traffic_split_pct !== undefined && payload.traffic_split_pct !== null) {
      body.traffic_split_pct = Math.max(0, Math.min(100, Math.trunc(Number(payload.traffic_split_pct))));
    }
    if (payload.status !== undefined && payload.status !== null && String(payload.status).trim()) {
      body.status = String(payload.status).trim().toUpperCase();
    }
    const res = await apiClient.patch(
      `/admin/recommendations/experiments/${encodeURIComponent(String(experimentId))}`,
      body
    );
    return res?.data ?? res;
  },

  listPolicies: async ({ signal } = {}) => {
    const res = await apiClient.get('/admin/recommendations/policies', signal ? { signal } : undefined);
    const items = res?.data?.items || res?.items || [];
    return Array.isArray(items) ? items : [];
  },

  updatePolicy: async (placement, payload) => {
    const cleanPlacement = String(placement || '').trim().toUpperCase();
    const body = {
      max_per_shop: Math.max(1, Math.min(20, Math.trunc(Number(payload?.max_per_shop)))),
      max_per_category: Math.max(1, Math.min(50, Math.trunc(Number(payload?.max_per_category)))),
      bandit_explore_ratio: Math.max(0, Math.min(0.5, Number(payload?.bandit_explore_ratio))),
      min_stock_threshold: Math.max(0, Math.min(1000, Math.trunc(Number(payload?.min_stock_threshold)))),
      enable_uplift_voucher: Boolean(payload?.enable_uplift_voucher),
    };
    const res = await apiClient.put(
      `/admin/recommendations/policies/${encodeURIComponent(cleanPlacement)}`,
      body
    );
    return res?.data ?? res;
  },
};

export default adminRecommendationsApi;
