import apiClient from './api-client.js';
import {
  fetchRecommendationsCore,
  trackTelemetryEventCore,
  stitchIdentityCore,
  fetchOnboardingPreferencesCore,
  saveOnboardingPreferencesCore,
} from './recommendation-core.js';

export const fetchRecommendations = (opts = {}) =>
  fetchRecommendationsCore(opts.client || apiClient, opts);

export const trackTelemetryEvent = (opts = {}) =>
  trackTelemetryEventCore(opts.client || apiClient, opts);

export const stitchIdentity = (opts = {}) =>
  stitchIdentityCore(opts.client || apiClient);

export const fetchOnboardingPreferences = (opts = {}) =>
  fetchOnboardingPreferencesCore(opts.client || apiClient);

export const saveOnboardingPreferences = (opts = {}) =>
  saveOnboardingPreferencesCore(opts.client || apiClient, opts);

export const adminRecommendationApi = {
  listModels: (client = apiClient) => client.get('/admin/recommendations/models'),
  promoteModel: (modelId, client = apiClient) =>
    client.post(`/admin/recommendations/models/${encodeURIComponent(modelId)}/promote`),
  rollbackModel: (modelId, client = apiClient) =>
    client.post(`/admin/recommendations/models/${encodeURIComponent(modelId)}/rollback`),
  listExperiments: (client = apiClient) => client.get('/admin/recommendations/experiments'),
  createExperiment: (payload, client = apiClient) =>
    client.post('/admin/recommendations/experiments', payload),
  patchExperiment: (experimentId, payload, client = apiClient) =>
    client.patch(`/admin/recommendations/experiments/${encodeURIComponent(experimentId)}`, payload),
  listPolicies: (client = apiClient) => client.get('/admin/recommendations/policies'),
  updatePolicy: (placement, payload, client = apiClient) =>
    client.put(`/admin/recommendations/policies/${encodeURIComponent(placement)}`, payload),
};
