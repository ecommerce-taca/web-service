/**
 * Shared WebSocket Client cho `/ws/messages` (ecommerce-taca/message-service)
 * - Handshake: Sec-WebSocket-Protocol: ['bearer', accessToken]
 * - Heartbeat: ping mỗi 25s (chống idle timeout 30 phút)
 * - Auto-reconnect exponential backoff (1s -> 2s -> 4s -> 8s -> 15s)
 * - Tự động gửi lại conversation.join + conversation.sync khi reconnect
 */

const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 15000];
const HEARTBEAT_INTERVAL_MS = 25000;
const JWT_EXPIRY_SKEW_MS = 30 * 1000;

export const isJwtTokenExpired = (token, skewMs = JWT_EXPIRY_SKEW_MS, nowMs = Date.now()) => {
  if (typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return false;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json =
      typeof atob === 'function'
        ? atob(padded)
        : typeof Buffer !== 'undefined'
          ? Buffer.from(padded, 'base64').toString('utf8')
          : '';
    if (!json) return false;
    const payload = JSON.parse(json);
    if (typeof payload?.exp !== 'number') return false;
    return payload.exp * 1000 <= nowMs + skewMs;
  } catch {
    return false;
  }
};

export const resolveDefaultWebWsUrl = () => {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_WS_URL : '';
  if (configured && String(configured).trim()) {
    return String(configured).trim();
  }
  const configuredApiUrl =
    typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_API_URL : '';
  if (configuredApiUrl && /^https?:\/\//i.test(String(configuredApiUrl).trim())) {
    try {
      const parsed = new URL(String(configuredApiUrl).trim());
      const protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${protocol}//${parsed.host}/ws/messages`;
    } catch {
      // Fall through to window.location
    }
  }
  if (typeof window !== 'undefined' && window.location) {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws/messages`;
  }
  return 'ws://localhost:8090/ws/messages';
};

export class MessageWsClient {
  constructor({
    getWsUrl = resolveDefaultWebWsUrl,
    getAccessToken = () =>
      typeof localStorage !== 'undefined' ? localStorage.getItem('taca_access_token') : null,
    refreshAccessToken = null,
    WebSocketImpl = typeof WebSocket !== 'undefined' ? WebSocket : null,
  } = {}) {
    this.getWsUrl = getWsUrl;
    this.getAccessToken = getAccessToken;
    this.refreshAccessToken = refreshAccessToken;
    this.WebSocketImpl = WebSocketImpl;

    this.socket = null;
    this.listeners = new Set();
    this.statusListeners = new Set();
    this.joinedConversations = new Map(); // conversationId -> lastKnownSequence
    this.status = 'disconnected'; // 'disconnected' | 'connecting' | 'connected'
    this.reconnectAttempt = 0;
    this.reconnectTimer = null;
    this.heartbeatTimer = null;
    this.manualDisconnect = false;
    this.connectionEpoch = 0;
    this.lastToken = null;
    this.consecutiveAuthFailures = 0;
    this.refreshedFromToken = null;
    this.refreshingAuth = false;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  subscribeStatus(listener) {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => this.statusListeners.delete(listener);
  }

  _setStatus(nextStatus) {
    if (this.status === nextStatus) return;
    this.status = nextStatus;
    this.statusListeners.forEach((fn) => {
      try {
        fn(nextStatus);
      } catch {
        // ignore listener error
      }
    });
  }

  async _tryRefreshToken(failedToken) {
    if (typeof this.refreshAccessToken !== 'function' || this.refreshingAuth) {
      return null;
    }
    if (failedToken && this.refreshedFromToken === failedToken) {
      return null;
    }
    this.refreshingAuth = true;
    this.refreshedFromToken = failedToken || '__empty__';
    try {
      const nextToken = await Promise.resolve(this.refreshAccessToken(failedToken));
      if (nextToken) {
        this.consecutiveAuthFailures = 0;
        this.reconnectAttempt = 0;
        return String(nextToken);
      }
      return null;
    } catch {
      return null;
    } finally {
      this.refreshingAuth = false;
    }
  }

  async connect() {
    if (!this.WebSocketImpl) return;
    if (this.socket && (this.socket.readyState === 0 || this.socket.readyState === 1)) {
      return;
    }

    this.manualDisconnect = false;
    const epoch = ++this.connectionEpoch;

    let token = await Promise.resolve(this.getAccessToken());
    if (this.manualDisconnect || epoch !== this.connectionEpoch) return;
    if (!token) {
      this._setStatus('disconnected');
      return;
    }

    if (isJwtTokenExpired(token)) {
      const refreshed = await this._tryRefreshToken(token);
      if (this.manualDisconnect || epoch !== this.connectionEpoch) return;
      if (!refreshed) {
        this._setStatus('disconnected');
        return;
      }
      token = refreshed;
    }

    if (this.manualDisconnect || epoch !== this.connectionEpoch) return;
    this.lastToken = String(token);
    this._clearTimers();
    this._setStatus('connecting');

    const url = typeof this.getWsUrl === 'function' ? this.getWsUrl() : this.getWsUrl;
    let ws;
    try {
      ws = new this.WebSocketImpl(url, ['bearer', String(token)]);
    } catch {
      this._scheduleReconnect();
      return;
    }

    this.socket = ws;

    ws.onopen = () => {
      if (this.socket !== ws) return;
      this.reconnectAttempt = 0;
      this.consecutiveAuthFailures = 0;
      this.refreshedFromToken = null;
      this._setStatus('connected');
      this._startHeartbeat();

      // Re-join và đồng bộ lại tin nhắn cho các phòng đang theo dõi
      for (const [conversationId, lastSeq] of this.joinedConversations.entries()) {
        this._sendRaw({ event: 'conversation.join', data: { conversation_id: conversationId } });
        if (Number.isInteger(lastSeq) && lastSeq >= 0) {
          this._sendRaw({
            event: 'conversation.sync',
            data: { conversation_id: conversationId, after_sequence: lastSeq, limit: 50 },
          });
        }
      }
    };

    ws.onmessage = (evt) => {
      if (this.socket !== ws) return;
      try {
        const frame = JSON.parse(typeof evt.data === 'string' ? evt.data : String(evt.data));
        if (!frame || typeof frame.event !== 'string') return;
        this.listeners.forEach((fn) => {
          try {
            fn(frame);
          } catch {
            // ignore listener error
          }
        });
      } catch {
        // ignore malformed frame
      }
    };

    ws.onerror = () => {
      // onclose sẽ xử lý reconnect
    };

    ws.onclose = async (evt) => {
      const wasConnected = this.status === 'connected';
      if (this.socket === ws) {
        this.socket = null;
      }
      this._stopHeartbeat();
      this._setStatus('disconnected');
      if (this.manualDisconnect) return;

      const isExplicitAuthClose = evt?.code === 1008 || evt?.code === 4001;
      const isHandshakeAuthSuspect = !wasConnected && evt?.code === 1006;

      if (isExplicitAuthClose || isHandshakeAuthSuspect) {
        this.consecutiveAuthFailures += 1;
        if (
          typeof this.refreshAccessToken === 'function' &&
          (isExplicitAuthClose || this.consecutiveAuthFailures >= 2 || isJwtTokenExpired(this.lastToken))
        ) {
          const refreshed = await this._tryRefreshToken(this.lastToken);
          if (refreshed && !this.manualDisconnect) {
            this._scheduleReconnect(300);
            return;
          }
          if (isExplicitAuthClose) {
            return;
          }
        } else if (isExplicitAuthClose) {
          return;
        }
      }

      this._scheduleReconnect();
    };
  }

  reconnectNow() {
    this.manualDisconnect = false;
    this.reconnectAttempt = 0;
    this.consecutiveAuthFailures = 0;
    this.refreshedFromToken = null;
    this._clearTimers();
    return this.connect();
  }

  disconnect({ preserveRooms = false } = {}) {
    this.manualDisconnect = true;
    this.connectionEpoch += 1;
    this._clearTimers();
    if (this.socket) {
      try {
        this.socket.close(1000, 'client_disconnect');
      } catch {
        // ignore
      }
      this.socket = null;
    }
    if (!preserveRooms) {
      this.joinedConversations.clear();
    }
    this._setStatus('disconnected');
  }

  _startHeartbeat() {
    this._stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      this._sendRaw({ event: 'ping', data: {} });
    }, HEARTBEAT_INTERVAL_MS);
  }

  _stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  _clearTimers() {
    this._stopHeartbeat();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  _scheduleReconnect(overrideDelayMs = null) {
    if (this.manualDisconnect || this.reconnectTimer) return;
    const baseDelay =
      overrideDelayMs !== null
        ? overrideDelayMs
        : RECONNECT_DELAYS_MS[Math.min(this.reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
    const jitteredDelay =
      overrideDelayMs !== null
        ? baseDelay
        : Math.max(250, Math.round(baseDelay * (0.75 + Math.random() * 0.5)));
    if (overrideDelayMs === null) {
      this.reconnectAttempt += 1;
    }
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, jitteredDelay);
  }

  _sendRaw(frame) {
    if (!this.socket || this.socket.readyState !== 1) return false;
    try {
      this.socket.send(JSON.stringify(frame));
      return true;
    } catch {
      return false;
    }
  }

  updateLastSequence(conversationId, sequence) {
    if (!conversationId || !Number.isInteger(sequence)) return;
    const prev = this.joinedConversations.get(conversationId) ?? 0;
    if (sequence > prev) {
      this.joinedConversations.set(conversationId, sequence);
    }
  }

  joinConversation(conversationId, lastSequence = 0) {
    if (!conversationId) return false;
    this.joinedConversations.set(conversationId, Number.isInteger(lastSequence) ? lastSequence : 0);
    return this._sendRaw({
      event: 'conversation.join',
      data: { conversation_id: conversationId },
    });
  }

  leaveConversation(conversationId) {
    if (!conversationId) return false;
    this.joinedConversations.delete(conversationId);
    return this._sendRaw({
      event: 'conversation.leave',
      data: { conversation_id: conversationId },
    });
  }

  sendMessage({ conversation_id, idempotency_key, client_message_id, body, attachment_ids }) {
    return this._sendRaw({
      event: 'message.send',
      data: {
        conversation_id,
        ...(idempotency_key ? { idempotency_key } : {}),
        ...(client_message_id ? { client_message_id } : {}),
        ...(body ? { body } : {}),
        ...(Array.isArray(attachment_ids) && attachment_ids.length > 0 ? { attachment_ids } : {}),
      },
    });
  }

  sendDelivered(conversationId, deliveredSequence) {
    if (!conversationId || !Number.isInteger(deliveredSequence) || deliveredSequence < 0) return false;
    return this._sendRaw({
      event: 'message.ack',
      data: { conversation_id: conversationId, delivered_sequence: deliveredSequence },
    });
  }

  sendRead(conversationId, lastReadSequence) {
    if (!conversationId || !Number.isInteger(lastReadSequence) || lastReadSequence < 0) return false;
    return this._sendRaw({
      event: 'message.read',
      data: { conversation_id: conversationId, last_read_sequence: lastReadSequence },
    });
  }

  sendTyping(conversationId, isTyping = true) {
    if (!conversationId) return false;
    return this._sendRaw({
      event: 'message.typing',
      data: { conversation_id: conversationId, is_typing: Boolean(isTyping) },
    });
  }

  syncConversation(conversationId, afterSequence = 0, limit = 50) {
    if (!conversationId) return false;
    return this._sendRaw({
      event: 'conversation.sync',
      data: {
        conversation_id: conversationId,
        after_sequence: afterSequence,
        limit,
      },
    });
  }
}

export default MessageWsClient;
