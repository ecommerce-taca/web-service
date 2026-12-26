import apiClient, { isMockMode, createResponseEnvelope } from '../../../../shared/utils/api-client';

/**
 * Admin Search Index Management API (search-service)
 * Khớp 100% 4 endpoints BE:
 * - GET  /api/v1/admin/search/status
 * - POST /api/v1/admin/search/reindex (Yêu cầu Step-Up MFA)
 * - GET  /api/v1/admin/search/reindex/:jobId
 * - POST /api/v1/admin/search/reindex/:jobId/cancel (Yêu cầu Step-Up MFA)
 */

const MOCK_STATUS = {
  alias: 'taca_products_read',
  active_index: 'taca_products_v3',
  mapping_version: 3,
  document_count: 14820,
  last_event_at: new Date(Date.now() - 2 * 60 * 1000).toISOString(),
  consumer_lag: 0,
  dlq_count: 0,
  reindex_state: 'IDLE',
};

export const adminSearchApi = {
  getSearchStatus: async (params = {}, options = {}) => {
    if (isMockMode()) {
      return createResponseEnvelope(MOCK_STATUS);
    }
    const { signal: paramSignal, ...restParams } = params || {};
    const signal = options?.signal || paramSignal;
    return apiClient.get('/admin/search/status', {
      params: Object.keys(restParams).length > 0 ? restParams : undefined,
      ...(signal ? { signal } : {}),
    });
  },

  triggerReindex: async ({ source = 'INDEX_COPY', mapping_version, reason }, stepUpToken = '') => {
    if (isMockMode()) {
      return createResponseEnvelope({
        job_id: `reindex-${Date.now()}`,
        state: 'RUNNING',
        target_index: `taca_products_v${mapping_version || 3}_reindexed`,
      });
    }
    const headers = stepUpToken ? { 'X-MFA-Step-Up': stepUpToken } : {};
    return apiClient.post(
      '/admin/search/reindex',
      {
        source,
        mapping_version: Number(mapping_version),
        reason: String(reason || '').trim(),
      },
      { headers }
    );
  },

  getReindexJob: async (jobId, options = {}) => {
    if (!jobId) throw new Error('jobId is required');
    if (isMockMode()) {
      return createResponseEnvelope({
        job_id: jobId,
        state: 'SWAPPED',
        target_index: 'taca_products_v3_reindexed',
        mapping_version: 3,
        processed_count: 14820,
        failed_count: 0,
        total_estimate: 14820,
        started_at: new Date(Date.now() - 60000).toISOString(),
        finished_at: new Date().toISOString(),
      });
    }
    return apiClient.get(`/admin/search/reindex/${jobId}`, {
      ...(options?.signal ? { signal: options.signal } : {}),
    });
  },

  cancelReindexJob: async (jobId, stepUpToken = '') => {
    if (!jobId) throw new Error('jobId is required');
    if (isMockMode()) {
      return createResponseEnvelope({ job_id: jobId, state: 'CANCELLED' });
    }
    const headers = stepUpToken ? { 'X-MFA-Step-Up': stepUpToken } : {};
    return apiClient.post(`/admin/search/reindex/${jobId}/cancel`, {}, { headers });
  },
};

export default adminSearchApi;
