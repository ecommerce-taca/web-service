import apiClient, { isMockMode } from '../../../../shared/utils/api-client';

const generateIdempotencyKey = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

const MOCK_FEES_STORE = [
  {
    id: '01912f50-0001-7000-8000-000000000001',
    scope: 'PLATFORM',
    category_id: null,
    rate_bps: 500,
    effective_from: '2026-01-01T00:00:00Z',
    note: 'Biểu phí hoa hồng tiêu chuẩn toàn sàn',
    created_by: '01912f53-7a1b-7c12-9c55-8b1c34a6d921',
    created_at: '2026-01-01T08:00:00Z',
  },
  {
    id: '01912f50-0002-7000-8000-000000000002',
    scope: 'CATEGORY',
    category_id: '01912f20-7a1b-7c12-9c55-8b1c34a6d901',
    rate_bps: 450,
    effective_from: '2026-02-01T00:00:00Z',
    note: 'Ưu đãi hoa hồng ngành Điện thoại & Máy tính bảng',
    created_by: '01912f53-7a1b-7c12-9c55-8b1c34a6d921',
    created_at: '2026-02-01T08:00:00Z',
  },
  {
    id: '01912f50-0003-7000-8000-000000000003',
    scope: 'CATEGORY',
    category_id: '01912f20-7a1b-7c12-9c55-8b1c34a6d902',
    rate_bps: 800,
    effective_from: '2026-06-01T00:00:00Z',
    note: 'Biểu phí ngành Mỹ phẩm & Làm đẹp cao cấp',
    created_by: '01912f53-7a1b-7c12-9c55-8b1c34a6d921',
    created_at: '2026-06-01T08:00:00Z',
  },
  {
    id: '01912f50-0004-7000-8000-000000000004',
    scope: 'PLATFORM',
    category_id: null,
    rate_bps: 550,
    effective_from: '2027-01-01T00:00:00Z',
    note: 'Điều chỉnh biểu phí toàn sàn áp dụng năm 2027',
    created_by: '01912f53-7a1b-7c12-9c55-8b1c34a6d921',
    created_at: '2026-12-15T10:00:00Z',
  },
  {
    id: '01912f50-0005-7000-8000-000000000005',
    scope: 'PLATFORM',
    category_id: null,
    rate_bps: 400,
    effective_from: '2025-06-01T00:00:00Z',
    note: 'Biểu phí giai đoạn ra mắt sàn (đã thay thế)',
    created_by: '01912f53-7a1b-7c12-9c55-8b1c34a6d921',
    created_at: '2025-05-20T08:00:00Z',
  },
];

const MOCK_TAXES_STORE = [
  {
    id: '01912f60-0001-7000-8000-000000000001',
    scope: 'PLATFORM',
    category_id: null,
    rate_bps: 100,
    effective_from: '2026-01-01T00:00:00Z',
    note: 'Thuế suất GTGT khấu trừ tại nguồn toàn sàn (Thông tư 40/2021/TT-BTC)',
    created_by: '01912f53-7a1b-7c12-9c55-8b1c34a6d921',
    created_at: '2026-01-01T08:00:00Z',
  },
];

export const adminFinanceApi = {
  /**
   * Đối soát giao dịch sàn và VNPAY: GET /admin/payments/reconciliation (#10)
   * Quyền: FINANCE_OPS
   */
  getPaymentReconciliation: async (params = { page: 1, size: 20 }, options = {}) => {
    if (!isMockMode()) {
      const response = await apiClient.get('/admin/payments/reconciliation', {
        params,
        signal: options?.signal,
      });
      return response;
    }
    return {
      data: [
        {
          payment_id: 'VNP-20260827-001',
          provider: 'VNPAY',
          local_status: 'CAPTURED',
          provider_status: 'CAPTURED',
          amount: 12500000,
          match: true,
          checked_at: '2026-08-27T09:15:00Z',
        },
        {
          payment_id: 'VNP-20260826-014',
          provider: 'VNPAY',
          local_status: 'PROCESSING',
          provider_status: 'CAPTURED',
          amount: 4850000,
          match: false,
          checked_at: '2026-08-26T16:40:00Z',
        },
        {
          payment_id: 'VNP-20260718-009',
          provider: 'VNPAY',
          local_status: 'CAPTURED',
          provider_status: 'CAPTURED',
          amount: 8920000,
          match: true,
          checked_at: '2026-07-18T11:20:00Z',
        },
      ],
      meta: { page: 1, size: 20, total: 3, total_pages: 1, mismatch_count: 1 },
    };
  },

  /**
   * Tạo lô quyết toán doanh thu người bán: POST /admin/settlements/batch (#15a, MISS-009)
   * Quyền: FINANCE_OPS + 2FA (header X-MFA-Step-Up)
   * Lưu ý: Đối soát thanh toán chạy theo lịch Cron tự động tại backend, không có endpoint thủ công (API-007).
   */
  createSettlementBatch: async (...args) => {
    if (!isMockMode()) {
      console.warn('Quyết toán sàn chạy tự động theo lịch Cron tại backend, không có endpoint thủ công.');
      throw new Error('Quyết toán sàn là tiến trình tự động định kỳ (Scheduled Job T+2), Backend không hỗ trợ tạo thủ công qua API.');
    }
    const [payload = {}] = args;
    const newBatchId = `SET-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${Math.random().toString(36).substring(2, 5).toUpperCase()}`;
    const newBatch = {
      batch_id: newBatchId,
      period: payload?.period_start && payload?.period_end
        ? `${payload.period_start.slice(5)} – ${payload.period_end.slice(5)}`
        : '01/09 – 15/09',
      sellers_count: payload?.shop_ids?.length || 1850,
      total_gross: 135000000000,
      total_commission: 6750000000,
      total_net: 128250000000,
      status: 'PENDING_RECONCILIATION',
      status_label: 'Chờ đối soát',
      created_at: new Date().toISOString(),
      note: payload?.note || 'Đợt quyết toán chu kỳ bán hàng'
    };
    return {
      data: newBatch,
      meta: { request_id: `req-set-${Date.now()}` }
    };
  },

  /**
   * Xem danh sách version config commission sàn: GET /admin/fees (#11)
   */
  getFees: async (options = {}) => {
    if (!isMockMode()) {
      const response = await apiClient.get('/admin/fees', { signal: options?.signal });
      return response;
    }
    return {
      data: [...MOCK_FEES_STORE],
    };
  },

  /**
   * Cập nhật version commission sàn: PUT /admin/fees (#12)
   * Yêu cầu header 2FA: X-MFA-Step-Up
   */
  updateFees: async (feePayload, stepUpToken) => {
    const strictScope = feePayload?.scope === 'CATEGORY' ? 'CATEGORY' : 'PLATFORM';
    const strictBody = {
      scope: strictScope,
      category_id: strictScope === 'CATEGORY' ? (feePayload?.category_id || null) : null,
      rate_bps: Math.round(Number(feePayload?.rate_bps) || 0),
      effective_from: feePayload?.effective_from || new Date().toISOString(),
      note: String(feePayload?.note || '').trim() || 'Cập nhật biểu phí sàn',
    };
    if (!isMockMode()) {
      const headers = stepUpToken ? { 'X-MFA-Step-Up': stepUpToken } : {};
      // Strict DTO AdminFeeConfigRequest (payment-wallet-service): chỉ gửi 5 field chuẩn BE
      const response = await apiClient.put('/admin/fees', strictBody, { headers });
      return response;
    }
    const created = {
      id: generateIdempotencyKey(),
      ...strictBody,
      created_by: '01912f53-7a1b-7c12-9c55-8b1c34a6d921',
      created_at: new Date().toISOString(),
    };
    MOCK_FEES_STORE.unshift(created);
    return { data: created };
  },

  /**
   * Xem cấu hình thuế: GET /admin/taxes (#13)
   */
  getTaxes: async (options = {}) => {
    if (!isMockMode()) {
      const response = await apiClient.get('/admin/taxes', { signal: options?.signal });
      return response;
    }
    return {
      data: [...MOCK_TAXES_STORE],
    };
  },

  /**
   * Cập nhật cấu hình thuế: PUT /admin/taxes (#14)
   */
  updateTaxes: async (taxPayload, stepUpToken) => {
    const strictScope = taxPayload?.scope === 'CATEGORY' ? 'CATEGORY' : 'PLATFORM';
    const strictBody = {
      scope: strictScope,
      category_id: strictScope === 'CATEGORY' ? (taxPayload?.category_id || null) : null,
      rate_bps: Math.round(Number(taxPayload?.rate_bps) || 0),
      effective_from: taxPayload?.effective_from || new Date().toISOString(),
      note: String(taxPayload?.note || '').trim() || 'Thuế suất GTGT khấu trừ tại nguồn theo Thông tư 40/2021/TT-BTC',
    };
    if (!isMockMode()) {
      const headers = stepUpToken ? { 'X-MFA-Step-Up': stepUpToken } : {};
      // Strict DTO AdminTaxConfigRequest (payment-wallet-service): scope chuẩn PLATFORM / CATEGORY
      const response = await apiClient.put('/admin/taxes', strictBody, { headers });
      return response;
    }
    const created = {
      id: generateIdempotencyKey(),
      ...strictBody,
      created_by: '01912f53-7a1b-7c12-9c55-8b1c34a6d921',
      created_at: new Date().toISOString(),
    };
    MOCK_TAXES_STORE.unshift(created);
    return { data: created };
  },

  /**
   * Danh sách đợt quyết toán cho Shop: GET /admin/settlements (#15)
   * BE AdminSettlementController không nhận query params phân trang.
   */
  getSettlements: async (params = { page: 1, size: 20 }, options = {}) => {
    if (!isMockMode()) {
      const response = await apiClient.get('/admin/settlements', {
        signal: options?.signal,
      });
      return response;
    }
    const page = Number(params?.page) || 1;
    const size = Number(params?.size) || 20;
    return {
      data: [
        {
          id: 'SET-260827-A',
          batch_id: 'SET-260827-A',
          period_start: '2026-08-26T00:00:00Z',
          period_end: '2026-08-27T23:59:59Z',
          created_at: '2026-08-28T01:00:00Z',
          shop_count: 1842,
          sellers_count: 1842,
          total_gross: 128400000000,
          total_commission: 6420000000,
          total_tax: 1284000000,
          total_net: 120696000000,
          total_released: 108626400000,
          total_held: 12069600000,
          status: 'PARTIALLY_COMPLETED',
          status_label: 'Hoàn tất một phần',
        },
        {
          id: 'SET-260820-B',
          batch_id: 'SET-260820-B',
          period_start: '2026-08-18T00:00:00Z',
          period_end: '2026-08-20T23:59:59Z',
          created_at: '2026-08-21T01:00:00Z',
          closed_at: '2026-08-21T03:15:00Z',
          shop_count: 1795,
          sellers_count: 1795,
          total_gross: 115200000000,
          total_commission: 5760000000,
          total_tax: 1152000000,
          total_net: 108288000000,
          total_released: 108288000000,
          total_held: 0,
          status: 'COMPLETED',
          status_label: 'Đã quyết toán',
        },
        {
          id: 'SET-260812-C',
          batch_id: 'SET-260812-C',
          period_start: '2026-08-10T00:00:00Z',
          period_end: '2026-08-12T23:59:59Z',
          created_at: '2026-08-13T01:00:00Z',
          shop_count: 1680,
          sellers_count: 1680,
          total_gross: 98600000000,
          total_commission: 4930000000,
          total_tax: 986000000,
          total_net: 92684000000,
          total_released: 0,
          total_held: 92684000000,
          status: 'FAILED',
          status_label: 'Thất bại',
          last_error: 'Timeout khi đối chiếu số dư ví trung gian với ngân hàng thụ hưởng.',
        },
        {
          id: 'SET-260725-D',
          batch_id: 'SET-260725-D',
          period_start: '2026-07-20T00:00:00Z',
          period_end: '2026-07-25T23:59:59Z',
          created_at: '2026-07-26T01:00:00Z',
          closed_at: '2026-07-26T02:40:00Z',
          shop_count: 1620,
          sellers_count: 1620,
          total_gross: 104500000000,
          total_commission: 5225000000,
          total_tax: 1045000000,
          total_net: 98230000000,
          total_released: 98230000000,
          total_held: 0,
          status: 'COMPLETED',
          status_label: 'Đã quyết toán',
        },
        {
          id: 'SET-260628-E',
          batch_id: 'SET-260628-E',
          period_start: '2026-06-22T00:00:00Z',
          period_end: '2026-06-28T23:59:59Z',
          created_at: '2026-06-29T01:00:00Z',
          closed_at: '2026-06-29T03:00:00Z',
          shop_count: 1510,
          sellers_count: 1510,
          total_gross: 91200000000,
          total_commission: 4560000000,
          total_tax: 912000000,
          total_net: 85728000000,
          total_released: 85728000000,
          total_held: 0,
          status: 'COMPLETED',
          status_label: 'Đã quyết toán',
        },
        {
          id: 'SET-251228-F',
          batch_id: 'SET-251228-F',
          period_start: '2025-12-20T00:00:00Z',
          period_end: '2025-12-28T23:59:59Z',
          created_at: '2025-12-29T01:00:00Z',
          closed_at: '2025-12-29T02:20:00Z',
          shop_count: 1390,
          sellers_count: 1390,
          total_gross: 84000000000,
          total_commission: 4200000000,
          total_tax: 840000000,
          total_net: 78960000000,
          total_released: 78960000000,
          total_held: 0,
          status: 'COMPLETED',
          status_label: 'Đã quyết toán',
        },
      ],
      meta: { page, size, total: 6, total_pages: 1 },
    };
  },

  /**
   * Chi tiết đợt quyết toán theo Shop: GET /admin/settlements/{batchId} (#16)
   * Hợp đồng payment-wallet §3.8
   */
  getSettlementDetail: async (batchId, options = {}) => {
    if (!isMockMode()) {
      const response = await apiClient.get(`/admin/settlements/${encodeURIComponent(batchId)}`, {
        signal: options?.signal,
      });
      return response;
    }
    return {
      data: {
        batch_id: batchId || 'SET-240827-A',
        period: '26/08 – 27/08',
        status: batchId === 'SET-240825-C' ? 'FAILED' : 'COMPLETED',
        total_gross: 128400000000,
        total_commission: 6420000000,
        total_tax: 1284000000,
        total_net: 121980000000,
        shops: [
          {
            shop_id: 'shop-01912f31',
            shop_name: 'Taca Apple Flagship Store',
            bank_masked: 'Vietcombank •••• 4838',
            gross: 4280000000,
            commission: 214000000,
            tax: 42800000,
            net: 4023200000,
            released_amount: 4023200000,
            held_amount: 0,
            status: 'RELEASED'
          },
          {
            shop_id: 'shop-01912f32',
            shop_name: 'Samsung Official Store',
            bank_masked: 'BIDV •••• 9921',
            gross: 3150000000,
            commission: 157500000,
            tax: 31500000,
            net: 2961000000,
            released_amount: 2961000000,
            held_amount: 0,
            status: 'RELEASED'
          },
          {
            shop_id: 'shop-01912f33',
            shop_name: 'Anker Official Flagship',
            bank_masked: 'Techcombank •••• 3341',
            gross: 980000000,
            commission: 49000000,
            tax: 9800000,
            net: 921200000,
            released_amount: 850000000,
            held_amount: 71200000,
            status: 'PARTIALLY_HELD'
          }
        ]
      }
    };
  },

  /**
   * Thử lại đợt quyết toán bị lỗi: POST /admin/settlements/{batchId}/retry (#17)
   */
  retrySettlement: async (batchId, stepUpToken) => {
    if (!isMockMode()) {
      const headers = stepUpToken ? { 'X-MFA-Step-Up': stepUpToken } : {};
      const response = await apiClient.post(
        `/admin/settlements/${encodeURIComponent(batchId)}/retry`,
        {},
        { headers }
      );
      return response;
    }
    return { data: { batch_id: batchId, status: 'PROCESSING' } };
  },

  /**
   * Báo cáo tài chính toàn sàn: GET /admin/finance/summary (#18)
   * BE AdminFinanceSummaryController trả ảnh chụp tích lũy toàn sàn (không nhận from/to).
   */
  getFinanceSummary: async (...args) => {
    const options = args[1] || {};
    if (!isMockMode()) {
      const response = await apiClient.get('/admin/finance/summary', {
        signal: options?.signal,
      });
      return response;
    }
    return {
      data: {
        captured_amount: 4862000000,
        refunded_amount: 12000000,
        gross_amount: 4850000000,
        commission_amount: 242500000,
        tax_amount: 48500000,
        seller_net_amount: 4559000000,
        available_balance: 520000000,
        pending_balance: 239000000,
        completed_payout_amount: 3800000000,
        as_of: new Date().toISOString(),
        gmv: 4850000000,
        commission_income: 242500000,
        tax_collected: 48500000,
        refunded: 12000000,
        payout_volume: 3800000000,
      }
    };
  },

  /**
   * Xuất báo cáo tài chính toàn sàn: GET /admin/finance/summary/export (#18a)
   * BE trả { download_url: "/api/v1/admin/finance/summary/exports/{token}", expires_at } (không nhận from/to/format).
   */
  exportFinanceSummary: async (params = { format: 'xlsx' }, options = {}) => {
    if (!isMockMode()) {
      const response = await apiClient.get('/admin/finance/summary/export', {
        signal: options?.signal,
      });
      return response;
    }
    return {
      data: {
        export_url: `https://storage.example/signed-download/finance-summary-export.${params.format || 'xlsx'}`,
        format: params.format || 'xlsx',
        generated_at: new Date().toISOString()
      }
    };
  },

  /**
   * Tải tệp báo cáo tài chính qua API Gateway có đính kèm Bearer token (GET /admin/finance/summary/exports/{token}).
   * Tránh dùng window.open trực tiếp gây 401 PAYMENT_UNAUTHENTICATED trên endpoint có bảo vệ FINANCE_OPS.
   */
  downloadFinanceExport: async (downloadUrl, options = {}) => {
    if (!downloadUrl || typeof downloadUrl !== 'string') {
      throw new Error('EXPORT_URL_MISSING');
    }
    const trimmed = downloadUrl.trim();
    if (/^https?:\/\//i.test(trimmed)) {
      return { externalUrl: trimmed };
    }
    const normalizedPath = trimmed.replace(/^\/api\/v1(?=\/)/i, '');
    const response = await apiClient.get(normalizedPath, {
      responseType: 'blob',
      signal: options?.signal,
    });
    const blob =
      response instanceof Blob
        ? response
        : response?.data instanceof Blob
          ? response.data
          : new Blob([response?.data ?? response ?? ''], { type: 'text/csv;charset=utf-8' });
    const disposition =
      response?.headers?.['content-disposition'] ||
      response?.headers?.['Content-Disposition'] ||
      '';
    const fileMatch = /filename\*?=(?:UTF-8''|")?([^";\n]+)/i.exec(disposition);
    const filename = fileMatch
      ? decodeURIComponent(fileMatch[1].replace(/"/g, '').trim())
      : `bao-cao-tai-chinh-${new Date().toISOString().slice(0, 10)}.csv`;
    return { blob, filename };
  },

  /**
   * Tạo lệnh hoàn tiền giao dịch: POST /payments/{paymentId}/refunds (#4, REQ-04)
   * Quyền: ADMIN / FINANCE_OPS + 2FA (header X-MFA-Step-Up)
   * @param {string} paymentId - Mã thanh toán cần hoàn tiền
   * @param {Object} refundData - { amount, reason, order_id }
   * @param {string} [stepUpToken] - Mã xác thực 2FA OTP
   */
  createRefund: async (paymentId, refundData, stepUpToken = '', options = {}) => {
    if (!paymentId) throw new Error('paymentId is required');
    const headers = {
      'Idempotency-Key': options?.idempotencyKey || generateIdempotencyKey(),
    };
    if (stepUpToken) {
      headers['X-MFA-Step-Up'] = stepUpToken;
    }
    const payload = {
      amount: refundData.amount,
      reason: refundData.reason,
    };
    if (!isMockMode()) {
      const response = await apiClient.post(
        `/payments/${encodeURIComponent(paymentId)}/refunds`,
        payload,
        { headers, signal: options?.signal }
      );
      return response;
    }
    return {
      data: {
        refund_id: `ref-${Date.now()}`,
        payment_id: paymentId,
        order_id: refundData.order_id || 'ord-sample',
        amount: refundData.amount || 1094000,
        currency: 'VND',
        status: 'SUCCESS',
        reason: refundData.reason || 'Khách hàng hủy đơn / hoàn hàng đối soát',
        created_at: new Date().toISOString()
      },
      meta: { request_id: `req-ref-${Date.now()}` }
    };
  }
};

export default adminFinanceApi;
