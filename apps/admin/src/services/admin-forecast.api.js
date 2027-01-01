import apiClient from '../../../../shared/utils/api-client';

export const adminForecastApi = {
  models: (signal) => apiClient.get('/admin/inventory-forecast/models', { signal }).then((r) => r.data),
  accuracy: (signal) => apiClient.get('/admin/inventory-forecast/accuracy', { signal }).then((r) => r.data),
  rollback: (id) => apiClient.post('/admin/inventory-forecast/models/' + encodeURIComponent(id) + '/rollback'),
};

