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
    this.consecutiveErrors = 0;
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
        this.consecutiveErrors = 0;
        this.stopPolling();
        this.isConnected = false;
        this._attachLoginListener();
      };
      window.addEventListener('auth:logout', this._boundLogoutHandler);
    }

    // Lấy token xác thực từ localStorage
    const token = localStorage.getItem('taca_access_token');

    // Nếu chưa đăng nhập, lắng nghe sự kiện login (giữ reference để remove khi disconnect)
    if (!token) {
      this._attachLoginListener();
      return;
    }

    // Gateway chỉ hỗ trợ WS /ws/messages (không có /ws/notifications) và user-auth-service không có SSE stream.
    // Sử dụng cơ chế đồng bộ polling an toàn qua GET /api/v1/seller/onboarding có exponential backoff.
    this._startFallbackSync();
  }

  _attachLoginListener() {
    if (typeof window === 'undefined' || this._boundLoginHandler) return;
    this._boundLoginHandler = () => {
      this._boundLoginHandler = null;
      if (this.listeners.size > 0) {
        this.connect();
      }
    };
    window.addEventListener('auth:login', this._boundLoginHandler, { once: true });
  }

  /**
   * Fallback Realtime Sync:
   * Kiểm tra định kỳ có backoff để UI Seller cập nhật ngay khi Admin duyệt KYC
   */
  _startFallbackSync() {
    if (this.isPolling || this.listeners.size === 0) return;
    this.isPolling = true;
    this.isConnected = true;
    this.consecutiveErrors = 0;
    let announcedOpen = false;
    const callEpoch = ++this.pollEpoch;

    const checkStatus = async () => {
      if (!this.isPolling || callEpoch !== this.pollEpoch || this.listeners.size === 0) {
        return;
      }
      try {
        const progress = await getOnboardingProgress();
        if (!this.isPolling || callEpoch !== this.pollEpoch || this.listeners.size === 0) {
          return;
        }
        this.consecutiveErrors = 0;
        if (!announcedOpen) {
          announcedOpen = true;
          this._notifyListeners({ type: 'CONNECTION_OPEN' });
        }
        const currentKyc = progress?.kyc_status;
        const transitionedToNewStatus =
          Boolean(this.lastKnownKycStatus && currentKyc && this.lastKnownKycStatus !== currentKyc);
        const approvedBeforeFirstPoll = !this.lastKnownKycStatus && currentKyc === 'APPROVED';

        if (transitionedToNewStatus || approvedBeforeFirstPoll) {
          const eventName =
            currentKyc === 'APPROVED'
              ? 'shop.kyc.approved'
              : currentKyc === 'NEEDS_INFO'
                ? 'shop.kyc.needs_info'
                : 'shop.kyc.rejected';
          const detail = {
            event: eventName,
            decision: currentKyc,
            reason: progress?.kyc_decision_reason || progress?.reject_reason || progress?.reason || '',
            shopStatus: progress?.shop_status || (currentKyc === 'APPROVED' ? 'ACTIVE' : 'DRAFT'),
            timestamp: new Date().toISOString(),
          };
          window.dispatchEvent(new CustomEvent('taca:kyc_updated', { detail }));
          this._notifyListeners({ type: 'KYC_STATUS_CHANGED', data: detail });
        }

        this.lastKnownKycStatus = currentKyc;

        // Nếu đã APPROVED hoặc SUSPENDED, dừng polling
        if (currentKyc === 'APPROVED' || currentKyc === 'SUSPENDED') {
          this.stopPolling();
          return;
        }
      } catch (err) {
        const status = err?.response?.status || err?.status;
        if (status === 401 || status === 403 || status === 404) {
          this.stopPolling();
          this.isConnected = false;
          return;
        }
        this.consecutiveErrors += 1;
      }

      if (!this.isPolling || callEpoch !== this.pollEpoch || this.listeners.size === 0) {
        return;
      }
      const baseDelay =
        typeof document !== 'undefined' && document.visibilityState === 'hidden' ? 16000 : 8000;
      const delayMs =
        this.consecutiveErrors > 0
          ? Math.min(60000, baseDelay * Math.pow(2, this.consecutiveErrors))
          : baseDelay;
      this.pollTimer = setTimeout(checkStatus, delayMs);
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
    this.lastKnownKycStatus = null;
    this.consecutiveErrors = 0;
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
