import apiClient from '../../../../../../shared/utils/api-client';

const base = '/inventory-forecast';
export const forecastApi = {
  dashboard: (signal) => apiClient.get(base + '/dashboard', { signal }).then((r) => r.data),
  alerts: (page, signal) => apiClient.get(base + '/alerts', { params: { page, size: 20 }, signal }),
  sku: (id, horizon, signal) => apiClient.get(base + '/skus/' + encodeURIComponent(id), {
    params: { horizon }, signal,
  }).then((r) => r.data),
  update: (id, config) => apiClient.put(base + '/skus/' + encodeURIComponent(id) + '/config', config),
  acknowledge: (id, quantity) => apiClient.post(base + '/alerts/' + encodeURIComponent(id) + '/acknowledge', {
    action: 'ORDERED', ordered_qty: quantity,
  }),
};

