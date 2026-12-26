import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  generateMessageIdempotencyKey,
  isMessageEditable,
  mergeMessagesBySequence,
  messageApi as defaultMessageApi,
} from './message.api';
import { MessageWsClient } from './message-ws.client';
import defaultApiClient, { isMockMode } from './api-client';
import { getSafeErrorMessage, isCancellation } from './error-normalizer';

const TYPING_THROTTLE_MS = 2500;
const TYPING_AUTO_STOP_MS = 3500;

/**
 * Shared Chat Hook cho cả Buyer Floating Widget & Seller Chat Inbox:
 * - Quản lý danh sách hội thoại + tổng unread_count
 * - Kết nối WebSocket `/ws/messages` (khi Live mode) + fallback REST
 * - Gửi tin (text + attachments 3 bước SHA-256), sửa (15 phút), xóa mềm, tải lịch sử cũ (`before_sequence`),
 *   typing indicator, read receipt (`PATCH /read` + WS `message.read`).
 */
export function useChatRoom({
  enabled = false,
  currentUserId = null,
  statusFilter = 'ALL',
  typeFilter = 'ALL',
  searchQuery = '',
  api = defaultMessageApi,
} = {}) {
  const [conversations, setConversations] = useState([]);
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [conversationsError, setConversationsError] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState(() => String(searchQuery || '').trim());

  const [activeConversationId, setActiveConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [messagesError, setMessagesError] = useState('');

  const [sending, setSending] = useState(false);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [deletingMessageIds, setDeletingMessageIds] = useState({});
  const [actionError, setActionError] = useState('');
  const [wsStatus, setWsStatus] = useState('disconnected');
  const [typingByConv, setTypingByConv] = useState({});
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled || !activeConversationId) return undefined;
    const interval = setInterval(() => {
      setNowTickMs(Date.now());
    }, 60 * 1000);
    return () => clearInterval(interval);
  }, [enabled, activeConversationId]);

  const wsRef = useRef(null);
  const isMountedRef = useRef(true);
  const activeConvRef = useRef(activeConversationId);
  const currentUserIdRef = useRef(currentUserId);
  const deletingIdsRef = useRef(new Set());
  const typingTimersRef = useRef(new Map());

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);
  const fetchConversationsRef = useRef(null);
  const lastConvRefreshRef = useRef(0);
  const olderAbortRef = useRef(null);
  const pendingSendKeyRef = useRef(null);
  const selfTypingStateRef = useRef({ convId: null, isTyping: false, lastSentAt: 0, stopTimer: null });

  useEffect(() => {
    const trimmed = String(searchQuery || '').trim();
    if (!trimmed) {
      setDebouncedQuery('');
      return undefined;
    }
    const timer = setTimeout(() => setDebouncedQuery(trimmed), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    activeConvRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    currentUserIdRef.current = currentUserId;
  }, [currentUserId]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.conversation_id === activeConversationId) || null,
    [conversations, activeConversationId]
  );

  const totalUnreadCount = useMemo(
    () => conversations.reduce((sum, c) => sum + Number(c.unread_count || 0), 0),
    [conversations]
  );

  const fetchConversations = useCallback(
    async ({ signal } = {}) => {
      if (!enabled) return;
      setLoadingConversations(true);
      setConversationsError('');
      try {
        const res = await api.listConversations({
          status: statusFilter,
          type: typeFilter,
          q: debouncedQuery || undefined,
          page: 1,
          size: 50,
          signal,
        });
        setConversations(Array.isArray(res?.data) ? res.data : []);
      } catch (err) {
        if (isCancellation(err)) return;
        setConversationsError(
          getSafeErrorMessage(err, 'Không thể tải danh sách cuộc trò chuyện.')
        );
      } finally {
        setLoadingConversations(false);
      }
    },
    [enabled, api, statusFilter, typeFilter, debouncedQuery]
  );

  useEffect(() => {
    fetchConversationsRef.current = fetchConversations;
  }, [fetchConversations]);

  useEffect(() => {
    if (!enabled) {
      setConversations([]);
      setActiveConversationId(null);
      setMessages([]);
      return undefined;
    }
    const controller = new AbortController();
    fetchConversations({ signal: controller.signal });
    return () => controller.abort();
  }, [enabled, currentUserId, fetchConversations]);

  // WebSocket lifecycle (chỉ bật khi Live mode & enabled)
  useEffect(() => {
    if (!enabled || isMockMode()) {
      setWsStatus('disconnected');
      return undefined;
    }

    const client = new MessageWsClient({
      refreshAccessToken:
        typeof defaultApiClient?.refreshAccessToken === 'function'
          ? (failedToken) => defaultApiClient.refreshAccessToken(failedToken)
          : null,
    });
    wsRef.current = client;

    const triggerThrottledConvRefresh = () => {
      const now = Date.now();
      if (now - lastConvRefreshRef.current > 1500) {
        lastConvRefreshRef.current = now;
        fetchConversationsRef.current?.();
      }
    };

    const unsubStatus = client.subscribeStatus((st) => setWsStatus(st));
    const unsubFrames = client.subscribe((frame) => {
      const { event, data } = frame || {};
      if (!data) return;

      if (event === 'message.created' || event === 'message.ack') {
        const convId = data.conversation_id;
        if (convId && Number.isInteger(data.sequence)) {
          client.updateLastSequence(convId, data.sequence);
        }
        if (convId === activeConvRef.current) {
          setMessages((prev) => mergeMessagesBySequence(prev, [data]));
          if (
            String(data.sender_user_id) !== String(currentUserIdRef.current) &&
            Number.isInteger(data.sequence)
          ) {
            client.sendDelivered(convId, data.sequence);
            client.sendRead(convId, data.sequence);
          }
        }
        setConversations((prev) => {
          const exists = prev.some((c) => c.conversation_id === convId);
          if (!exists) {
            triggerThrottledConvRefresh();
            return prev;
          }
          return prev
            .map((c) => {
              if (c.conversation_id !== convId) return c;
              const prevSeq = Number(c.last_message?.sequence || 0);
              const nextSeq = Number(data.sequence || 0);
              const isNewer = nextSeq > prevSeq;
              const isIncoming = String(data.sender_user_id) !== String(currentUserIdRef.current);
              const isOpen = convId === activeConvRef.current;
              return {
                ...c,
                last_message: isNewer
                  ? {
                      sequence: data.sequence,
                      preview: data.deleted ? 'Tin nhắn đã được thu hồi' : data.body || '[Tệp đính kèm]',
                      sender_user_id: data.sender_user_id,
                      created_at: data.created_at,
                    }
                  : c.last_message,
                unread_count: isOpen
                  ? 0
                  : isIncoming && isNewer
                    ? Number(c.unread_count || 0) + 1
                    : c.unread_count,
              };
            })
            .sort((a, b) =>
              String(b.last_message?.created_at || '').localeCompare(
                String(a.last_message?.created_at || '')
              )
            );
        });
      } else if (event === 'conversation.updated') {
        const convId = data.conversation_id;
        if (!convId) return;
        const nextSeq = Number(data.last_message_sequence || 0);
        setConversations((prev) => {
          const exists = prev.some((c) => c.conversation_id === convId);
          if (!exists) {
            triggerThrottledConvRefresh();
            return prev;
          }
          return prev
            .map((c) => {
              if (c.conversation_id !== convId) return c;
              const prevSeq = Number(c.last_message?.sequence || 0);
              const isNewer = nextSeq > prevSeq;
              const isIncoming =
                String(data.last_message_sender_id || '') !== String(currentUserIdRef.current || '');
              const isOpen = convId === activeConvRef.current;
              return {
                ...c,
                last_message: isNewer
                  ? {
                      sequence: nextSeq,
                      preview: data.last_message_preview || '[Tệp đính kèm]',
                      sender_user_id: data.last_message_sender_id || null,
                      created_at: data.last_message_at || c.last_message?.created_at || null,
                    }
                  : c.last_message,
                unread_count: isOpen
                  ? 0
                  : isIncoming && isNewer
                    ? Number(c.unread_count || 0) + 1
                    : c.unread_count,
              };
            })
            .sort((a, b) =>
              String(b.last_message?.created_at || '').localeCompare(
                String(a.last_message?.created_at || '')
              )
            );
        });
      } else if (event === 'message.edited' || event === 'message.deleted') {
        const convId = data.conversation_id;
        if (convId === activeConvRef.current) {
          setMessages((prev) =>
            prev.map((m) =>
              m.message_id === data.message_id
                ? {
                    ...m,
                    ...data,
                    ...(event === 'message.deleted'
                      ? { deleted: true, body: null, attachments: [] }
                      : {}),
                  }
                : m
            )
          );
        }
        if (convId) {
          setConversations((prev) =>
            prev.map((c) => {
              if (c.conversation_id !== convId) return c;
              if (Number(c.last_message?.sequence) !== Number(data.sequence)) return c;
              return {
                ...c,
                last_message: {
                  ...c.last_message,
                  preview:
                    event === 'message.deleted' || data.deleted
                      ? 'Tin nhắn đã được thu hồi'
                      : data.body || '[Tệp đính kèm]',
                },
              };
            })
          );
        }
      } else if (event === 'conversation.sync') {
        const convId = data.conversation_id;
        if (convId === activeConvRef.current && Array.isArray(data.messages)) {
          setMessages((prev) => mergeMessagesBySequence(prev, data.messages));
          if (Number.isInteger(data.next_after_sequence)) {
            client.updateLastSequence(convId, data.next_after_sequence);
          }
        }
      } else if (event === 'message.read' || event === 'message.delivered') {
        // Bỏ qua self-echo từ BE (user_id === currentUserId) để không đánh dấu sai "Đã xem" cho tin của chính mình
        if (!data.user_id || String(data.user_id) === String(currentUserIdRef.current)) {
          return;
        }
        const convId = data.conversation_id;
        const readSeq = Number(data.last_read_sequence || 0);
        const delivSeq = Number(data.delivered_sequence || 0);
        if (convId === activeConvRef.current) {
          setMessages((prev) =>
            prev.map((m) => {
              if (String(m.sender_user_id) !== String(currentUserIdRef.current)) return m;
              if (readSeq >= Number(m.sequence || 0)) {
                return { ...m, delivery_status: 'READ' };
              }
              if (delivSeq >= Number(m.sequence || 0) && m.delivery_status !== 'READ') {
                return { ...m, delivery_status: 'DELIVERED' };
              }
              return m;
            })
          );
        }
      } else if (event === 'message.typing') {
        const convId = data.conversation_id;
        if (!convId || String(data.user_id) === String(currentUserIdRef.current)) return;
        const isTyping = Boolean(data.is_typing);
        setTypingByConv((prev) => ({ ...prev, [convId]: isTyping }));
        const prevTimer = typingTimersRef.current.get(convId);
        if (prevTimer) clearTimeout(prevTimer);
        if (isTyping) {
          const timer = setTimeout(() => {
            setTypingByConv((prev) => ({ ...prev, [convId]: false }));
            typingTimersRef.current.delete(convId);
          }, 4000);
          typingTimersRef.current.set(convId, timer);
        }
      } else if (event === 'error' && data?.code) {
        setActionError(
          getSafeErrorMessage(
            { response: { data: { error: data } } },
            'Không thể đồng bộ tin nhắn lúc này.'
          )
        );
      }
    });

    const handleTokenStorageUpdate = (evt) => {
      if (evt.key === 'taca_access_token' && evt.newValue && client.status === 'disconnected') {
        client.reconnectNow();
      }
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('storage', handleTokenStorageUpdate);
    }

    client.connect();

    return () => {
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('storage', handleTokenStorageUpdate);
      }
      if (selfTypingStateRef.current.stopTimer) {
        clearTimeout(selfTypingStateRef.current.stopTimer);
        selfTypingStateRef.current.stopTimer = null;
      }
      unsubStatus();
      unsubFrames();
      client.disconnect();
      wsRef.current = null;
      typingTimersRef.current.forEach((t) => clearTimeout(t));
      typingTimersRef.current.clear();
    };
  }, [enabled, currentUserId]);

  // Tải tin nhắn & join phòng khi đổi activeConversationId
  const loadMessagesForConversation = useCallback(
    async (convId, { signal } = {}) => {
      if (!convId) return;
      setLoadingMessages(true);
      setMessagesError('');
      setActionError('');
      try {
        const res = await api.listMessages(convId, { limit: 50, signal });
        if (activeConvRef.current !== convId) return;
        const list = Array.isArray(res?.data) ? res.data : [];
        setMessages(list);
        setHasMoreOlder(Boolean(res?.meta?.has_more));

        const maxSeq = list.reduce((acc, m) => Math.max(acc, Number(m.sequence || 0)), 0);
        wsRef.current?.joinConversation(convId, maxSeq);

        if (maxSeq > 0) {
          setConversations((prev) =>
            prev.map((c) => (c.conversation_id === convId ? { ...c, unread_count: 0 } : c))
          );
          api.markRead(convId, { last_read_sequence: maxSeq, delivered_sequence: maxSeq }).catch(() => {});
          wsRef.current?.sendRead(convId, maxSeq);
        }
      } catch (err) {
        if (isCancellation(err)) return;
        setMessagesError(getSafeErrorMessage(err, 'Không thể tải lịch sử tin nhắn.'));
      } finally {
        setLoadingMessages(false);
      }
    },
    [api]
  );

  useEffect(() => {
    pendingSendKeyRef.current = null;
    if (olderAbortRef.current) {
      olderAbortRef.current.abort();
      olderAbortRef.current = null;
    }
    if (!enabled || !activeConversationId) {
      setMessages([]);
      setHasMoreOlder(false);
      return undefined;
    }
    const controller = new AbortController();
    loadMessagesForConversation(activeConversationId, { signal: controller.signal });
    return () => {
      controller.abort();
      if (olderAbortRef.current) {
        olderAbortRef.current.abort();
        olderAbortRef.current = null;
      }
      if (selfTypingStateRef.current.stopTimer) {
        clearTimeout(selfTypingStateRef.current.stopTimer);
        selfTypingStateRef.current.stopTimer = null;
      }
      if (
        selfTypingStateRef.current.isTyping &&
        selfTypingStateRef.current.convId === activeConversationId
      ) {
        selfTypingStateRef.current.isTyping = false;
        wsRef.current?.sendTyping(activeConversationId, false);
      }
      wsRef.current?.leaveConversation(activeConversationId);
    };
  }, [enabled, activeConversationId, loadMessagesForConversation]);

  const loadOlderMessages = useCallback(async () => {
    const convId = activeConvRef.current;
    if (!convId || loadingOlder || !hasMoreOlder || messages.length === 0) return;
    const oldestSeq = Number(messages[0]?.sequence || 0);
    if (!Number.isInteger(oldestSeq) || oldestSeq <= 1) {
      setHasMoreOlder(false);
      return;
    }
    if (olderAbortRef.current) {
      olderAbortRef.current.abort();
    }
    const controller = new AbortController();
    olderAbortRef.current = controller;
    setLoadingOlder(true);
    try {
      const res = await api.listMessages(convId, {
        before_sequence: oldestSeq,
        limit: 30,
        signal: controller.signal,
      });
      if (activeConvRef.current !== convId) return;
      const older = Array.isArray(res?.data) ? res.data : [];
      setMessages((prev) => mergeMessagesBySequence(older, prev));
      setHasMoreOlder(Boolean(res?.meta?.has_more));
    } catch (err) {
      if (isCancellation(err) || activeConvRef.current !== convId) return;
      setActionError(getSafeErrorMessage(err, 'Không thể tải thêm tin nhắn cũ hơn.'));
    } finally {
      if (olderAbortRef.current === controller) {
        olderAbortRef.current = null;
      }
      setLoadingOlder(false);
    }
  }, [loadingOlder, hasMoreOlder, messages, api]);

  const openOrCreateConversation = useCallback(
    async (payload) => {
      setActionError('');
      const created = await api.createOrGetConversation(payload, {
        idempotencyKey: generateMessageIdempotencyKey('conv'),
      });
      const convId = created?.conversation_id;
      if (convId) {
        setConversations((prev) => {
          const exists = prev.some((c) => c.conversation_id === convId);
          return exists
            ? prev.map((c) => (c.conversation_id === convId ? { ...c, ...created } : c))
            : [created, ...prev];
        });
        setActiveConversationId(convId);
      }
      return created;
    },
    [api]
  );

  const sendMessage = useCallback(
    async ({ body = '', attachmentIds = [] } = {}) => {
      if (!activeConversationId || sending) return null;
      const trimmed = String(body || '').trim();
      if (!trimmed && (!Array.isArray(attachmentIds) || attachmentIds.length === 0)) {
        return null;
      }

      setSending(true);
      setActionError('');
      const cleanIds = Array.isArray(attachmentIds) ? attachmentIds : [];
      const fingerprint = `${activeConversationId}|${trimmed}|${cleanIds.join(',')}`;
      let pendingKey = pendingSendKeyRef.current;
      if (!pendingKey || pendingKey.fingerprint !== fingerprint) {
        pendingKey = {
          fingerprint,
          clientMessageId: generateMessageIdempotencyKey('cli'),
          idempotencyKey: generateMessageIdempotencyKey('msg'),
        };
        pendingSendKeyRef.current = pendingKey;
      }

      try {
        const sent = await api.sendMessage(
          activeConversationId,
          {
            client_message_id: pendingKey.clientMessageId,
            body: trimmed || undefined,
            attachment_ids: cleanIds.length > 0 ? cleanIds : undefined,
          },
          { idempotencyKey: pendingKey.idempotencyKey }
        );
        pendingSendKeyRef.current = null;
        if (sent) {
          setMessages((prev) => mergeMessagesBySequence(prev, [sent]));
          if (Number.isInteger(sent.sequence)) {
            wsRef.current?.updateLastSequence(activeConversationId, sent.sequence);
          }
          setConversations((prev) =>
            prev.map((c) =>
              c.conversation_id === activeConversationId
                ? {
                    ...c,
                    last_message: {
                      sequence: sent.sequence,
                      preview: sent.body || '[Tệp đính kèm]',
                      sender_user_id: sent.sender_user_id,
                      created_at: sent.created_at,
                    },
                  }
                : c
            )
          );
        }
        return sent;
      } catch (err) {
        setActionError(getSafeErrorMessage(err, 'Không thể gửi tin nhắn. Vui lòng thử lại.'));
        return null;
      } finally {
        setSending(false);
      }
    },
    [activeConversationId, sending, api]
  );

  const uploadAttachment = useCallback(
    async (file) => {
      if (!activeConversationId || !file) return null;
      setUploadingAttachment(true);
      setActionError('');
      try {
        return await api.uploadAttachmentFlow(activeConversationId, { file });
      } catch (err) {
        setActionError(getSafeErrorMessage(err, 'Không thể tải tệp đính kèm lên.'));
        return null;
      } finally {
        setUploadingAttachment(false);
      }
    },
    [activeConversationId, api]
  );

  const editMessage = useCallback(
    async (message, nextBody) => {
      if (!message?.message_id) return null;
      setActionError('');
      try {
        const updated = await api.editMessage(message.message_id, {
          version: message.version,
          body: nextBody,
        });
        if (updated) {
          setMessages((prev) =>
            prev.map((m) => (m.message_id === updated.message_id ? { ...m, ...updated } : m))
          );
        }
        return updated;
      } catch (err) {
        if (err?.response?.status === 409 && activeConversationId) {
          loadMessagesForConversation(activeConversationId);
        }
        setActionError(getSafeErrorMessage(err, 'Không thể chỉnh sửa tin nhắn này.'));
        return null;
      }
    },
    [api, activeConversationId, loadMessagesForConversation]
  );

  const deleteMessage = useCallback(
    async (message, options = {}) => {
      const messageId = message?.message_id;
      if (!messageId) return null;
      if (deletingIdsRef.current.has(messageId)) return null;

      const targetConvId = message.conversation_id || activeConvRef.current;
      deletingIdsRef.current.add(messageId);
      setDeletingMessageIds((prev) => (prev[messageId] ? prev : { ...prev, [messageId]: true }));
      setActionError('');

      try {
        const deleted = await api.deleteMessage(messageId, {
          version: message.version,
        });
        if (!isMountedRef.current) return deleted || null;

        if (deleted) {
          if (targetConvId === activeConvRef.current) {
            setMessages((prev) =>
              prev.map((m) =>
                m.message_id === deleted.message_id
                  ? { ...m, ...deleted, deleted: true, body: null, attachments: [] }
                  : m
              )
            );
          }
          if (targetConvId) {
            setConversations((prev) =>
              prev.map((c) => {
                if (c.conversation_id !== targetConvId) return c;
                if (
                  deleted.sequence !== undefined &&
                  Number(c.last_message?.sequence) !== Number(deleted.sequence)
                ) {
                  return c;
                }
                return {
                  ...c,
                  last_message: {
                    ...c.last_message,
                    preview: 'Tin nhắn đã được thu hồi',
                  },
                };
              })
            );
          }
        }
        return deleted;
      } catch (err) {
        const safeMsg = getSafeErrorMessage(err, 'Không thể thu hồi tin nhắn này.');
        if (isMountedRef.current && targetConvId === activeConvRef.current) {
          if (err?.response?.status === 409 && targetConvId) {
            loadMessagesForConversation(targetConvId);
          }
          setActionError(safeMsg);
          options?.onError?.(safeMsg, err);
        }
        return null;
      } finally {
        deletingIdsRef.current.delete(messageId);
        if (isMountedRef.current) {
          setDeletingMessageIds((prev) => {
            if (!prev[messageId]) return prev;
            const next = { ...prev };
            delete next[messageId];
            return next;
          });
        }
      }
    },
    [api, loadMessagesForConversation]
  );

  const notifyTyping = useCallback(
    (isTyping = true) => {
      if (!activeConversationId) return;
      const state = selfTypingStateRef.current;
      if (!isTyping) {
        if (state.stopTimer) {
          clearTimeout(state.stopTimer);
          state.stopTimer = null;
        }
        if (state.isTyping) {
          state.isTyping = false;
          state.lastSentAt = 0;
          wsRef.current?.sendTyping(activeConversationId, false);
        }
        return;
      }

      const now = Date.now();
      if (state.convId !== activeConversationId || !state.isTyping || now - state.lastSentAt >= TYPING_THROTTLE_MS) {
        state.convId = activeConversationId;
        state.isTyping = true;
        state.lastSentAt = now;
        wsRef.current?.sendTyping(activeConversationId, true);
      }

      if (state.stopTimer) clearTimeout(state.stopTimer);
      state.stopTimer = setTimeout(() => {
        if (selfTypingStateRef.current.isTyping && selfTypingStateRef.current.convId === activeConversationId) {
          selfTypingStateRef.current.isTyping = false;
          selfTypingStateRef.current.stopTimer = null;
          wsRef.current?.sendTyping(activeConversationId, false);
        }
      }, TYPING_AUTO_STOP_MS);
    },
    [activeConversationId]
  );

  const reconnectRealtime = useCallback(() => {
    wsRef.current?.reconnectNow();
  }, []);

  const reloadMessages = useCallback(
    () => activeConversationId && loadMessagesForConversation(activeConversationId),
    [activeConversationId, loadMessagesForConversation]
  );

  const canEditMessage = useCallback(
    (msg) => isMessageEditable(msg, currentUserId, nowTickMs),
    [currentUserId, nowTickMs]
  );

  const isOtherTyping = Boolean(activeConversationId && typingByConv[activeConversationId]);
  const isLiveRealtime = !isMockMode();

  return useMemo(
    () => ({
      conversations,
      activeConversationId,
      setActiveConversationId,
      activeConversation,
      totalUnreadCount,
      loadingConversations,
      conversationsError,
      refetchConversations: fetchConversations,

      messages,
      loadingMessages,
      loadingOlder,
      hasMoreOlder,
      messagesError,
      reloadMessages,
      loadOlderMessages,

      sending,
      uploadingAttachment,
      actionError,
      setActionError,
      wsStatus,
      isLiveRealtime,
      reconnectRealtime,
      isOtherTyping,

      openOrCreateConversation,
      sendMessage,
      uploadAttachment,
      editMessage,
      deleteMessage,
      deletingMessageIds,
      isDeletingMessage: (messageId) => Boolean(messageId && deletingMessageIds[messageId]),
      notifyTyping,
      canEditMessage,
    }),
    [
      conversations,
      activeConversationId,
      activeConversation,
      totalUnreadCount,
      loadingConversations,
      conversationsError,
      fetchConversations,
      messages,
      loadingMessages,
      loadingOlder,
      hasMoreOlder,
      messagesError,
      reloadMessages,
      loadOlderMessages,
      sending,
      uploadingAttachment,
      actionError,
      wsStatus,
      isLiveRealtime,
      reconnectRealtime,
      isOtherTyping,
      openOrCreateConversation,
      sendMessage,
      uploadAttachment,
      editMessage,
      deleteMessage,
      deletingMessageIds,
      notifyTyping,
      canEditMessage,
    ]
  );
}

export default useChatRoom;
