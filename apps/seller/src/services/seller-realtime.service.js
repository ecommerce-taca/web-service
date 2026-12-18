/**
 * Seller Realtime Service (WebSocket & SSE Fallback)
 * Dựa trên tài liệu hệ thống Taca:
 * - docs/api/message.md §1 & §3.3 (WebSocket Handshake via API Gateway, JWT Subprotocol)
 * - docs/api/auth-user.md §2.26 (Admin KYC Review)
 * - docs/lld/auth-user.md (Outbox Events: shop.kyc.approved, shop.kyc.rejected, shop.status_changed)
 */

import { getOnboardingProgress } from './seller-shop.api';

class SellerRealtimeService {
  constructor() {
    this.pollTimer = null;
    this.pollEpoch = 0;
    this.listeners = new Set();
    this.isConnected = false;
    this.isPolling = false;
    this.lastKnownKycStatus = null;
    this._boundLoginHandler = null;
    this._boundLogoutHandler = null;
  }

  /**
   * Khởi tạo kết nối Realtime
   */
  connect() {
    if (typeof window === 'undefined') return;

    if (!this._boundLogoutHandler) {
      this._boundLogoutHandler = () => {
        this.lastKnownKycStatus = null;
        this.stopPolling();
        this.isConnected = false;
      };
      window.addEventListener('auth:logout', this._boundLogoutHandler);
    }

    // Lấy token xác thực từ localStorage
    const token = localStorage.getItem('taca_access_token');

    // Nếu chưa đăng nhập, lắng nghe sự kiện login (giữ reference để remove khi disconnect)
    if (!token) {
      if (!this._boundLoginHandler) {
        this._boundLoginHandler = () => {
          this._boundLoginHandler = null;
          this.connect();
        };
        window.addEventListener('auth:login', this._boundLoginHandler, { once: true });
      }
      return;
    }

    // Gateway chỉ hỗ trợ WS /ws/messages (không có /ws/notifications) và notification-service là REST-only.
    // Sử dụng cơ chế đồng bộ polling an toàn qua GET /api/v1/seller/onboarding để tránh 404 & rò rỉ JWT trên URL.
    this._startFallbackSync();
  }

  /**
   * Fallback Realtime Sync:
   * Khi WebSocket chưa sẵn sàng hoặc môi trường Dev Mock,
   * kiểm tra định kỳ để UI Seller nhảy trạng thái ngay khi Admin duyệt
   */
  _startFallbackSync() {
    if (this.isPolling || this.listeners.size === 0) return;
    this.isPolling = true;
    this.isConnected = true;
    const callEpoch = ++this.pollEpoch;

    // Kiểm tra định kỳ mỗi 8 giây nếu hồ sơ chưa APPROVED
    const checkStatus = async () => {
      if (!this.isPolling || callEpoch !== this.pollEpoch || this.listeners.size === 0) {
        return;
      }
      try {
        const progress = await getOnboardingProgress();
        if (!this.isPolling || callEpoch !== this.pollEpoch || this.listeners.size === 0) {
          return;
        }
        const currentKyc = progress?.kyc_status;

        if (this.lastKnownKycStatus && currentKyc && this.lastKnownKycStatus !== currentKyc) {
          const eventName =
            currentKyc === 'APPROVED'
              ? 'shop.kyc.approved'
              : currentKyc === 'NEEDS_INFO'
                ? 'shop.kyc.needs_info'
                : 'shop.kyc.rejected';
          const detail = {
            event: eventName,
            decision: currentKyc,
            reason: progress?.reject_reason || progress?.reason || '',
            shopStatus: progress?.shop_status || (currentKyc === 'APPROVED' ? 'ACTIVE' : 'DRAFT'),
            timestamp: new Date().toISOString(),
          };
          window.dispatchEvent(new CustomEvent('taca:kyc_updated', { detail }));
          this._notifyListeners({ type: 'KYC_STATUS_CHANGED', data: detail });
        }

        this.lastKnownKycStatus = currentKyc;

        // Nếu đã APPROVED, dừng polling
        if (currentKyc === 'APPROVED') {
          this.stopPolling();
          return;
        }
      } catch {
        // Bỏ qua lỗi mạng
      }

      if (!this.isPolling || callEpoch !== this.pollEpoch || this.listeners.size === 0) {
        return;
      }
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        this.pollTimer = setTimeout(checkStatus, 16000);
        return;
      }
      this.pollTimer = setTimeout(checkStatus, 8000);
    };

    // Bắt đầu kiểm tra
    this.pollTimer = setTimeout(checkStatus, 4000);
  }

  stopPolling() {
    this.pollEpoch += 1;
    clearTimeout(this.pollTimer);
    this.pollTimer = null;
    this.isPolling = false;
  }

  /**
   * Đăng ký listener nhận sự kiện realtime trong React Component
   */
  subscribe(listener) {
    this.listeners.add(listener);
    // Tự động kết nối khi có listener đầu tiên
    if (this.listeners.size === 1) {
      this.connect();
    }
    return () => {
      this.listeners.delete(listener);
      // Dừng polling và ngắt kết nối sạch sẽ khi không còn component nào lắng nghe
      if (this.listeners.size === 0) {
        this.disconnect();
      }
    };
  }

  _notifyListeners(event) {
    this.listeners.forEach((listener) => {
      try {
        listener(event);
      } catch (err) {
        console.error('[SellerRealtimeService] listener error:', err);
      }
    });
  }

  /**
   * Ngắt kết nối sạch sẽ (khi logout hoặc hủy toàn bộ app)
   */
  disconnect() {
    this.stopPolling();
    this.isConnected = false;
    if (typeof window !== 'undefined') {
      if (this._boundLoginHandler) {
        window.removeEventListener('auth:login', this._boundLoginHandler);
        this._boundLoginHandler = null;
      }
      if (this._boundLogoutHandler) {
        window.removeEventListener('auth:logout', this._boundLogoutHandler);
        this._boundLogoutHandler = null;
      }
    }
  }
}

export const sellerRealtimeService = new SellerRealtimeService();
export default sellerRealtimeService;
