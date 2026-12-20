import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  generateMessageIdempotencyKey,
  isMessageEditable,
  messageApi as defaultMessageApi,
} from './message.api';
import { MessageWsClient } from './message-ws.client';
import { isMockMode } from './api-client';
import { getSafeErrorMessage, isCancellation } from './error-normalizer';

const mergeMessagesBySequence = (prevList, incomingList) => {
  const byKey = new Map();
  const upsert = (msg) => {
    if (!msg) return;
    const key = msg.message_id || msg.client_message_id;
    if (!key) return;
    // Nếu có tin optimistic trùng client_message_id, thay thế bằng bản thật từ server
    if (msg.message_id && msg.client_message_id) {
      for (const [existingKey, existing] of byKey.entries()) {
        if (
          existingKey !== msg.message_id &&
          existing.client_message_id &&
          existing.client_message_id === msg.client_message_id
        ) {
          byKey.delete(existingKey);
        }
      }
    }
    byKey.set(key, { ...(byKey.get(key) || {}), ...msg });
  };

  prevList.forEach(upsert);
  incomingList.forEach(upsert);

  return Array.from(byKey.values()).sort((a, b) => {
    const seqA = Number(a.sequence || 0);
    const seqB = Number(b.sequence || 0);
    if (seqA !== seqB) return seqA - seqB;
    return String(a.created_at || '').localeCompare(String(b.created_at || ''));
  });
};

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
  api = defaultMessageApi,
} = {}) {
  const [conversations, setConversations] = useState([]);
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [conversationsError, setConversationsError] = useState('');

  const [activeConversationId, setActiveConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [messagesError, setMessagesError] = useState('');

  const [sending, setSending] = useState(false);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [actionError, setActionError] = useState('');
  const [wsStatus, setWsStatus] = useState('disconnected');
  const [typingByConv, setTypingByConv] = useState({});

  const wsRef = useRef(null);
  const activeConvRef = useRef(activeConversationId);
  const currentUserIdRef = useRef(currentUserId);
  const typingTimersRef = useRef(new Map());
  const fetchConversationsRef = useRef(null);
  const lastConvRefreshRef = useRef(0);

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
    [enabled, api, statusFilter, typeFilter]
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

    const client = new MessageWsClient();
    wsRef.current = client;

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
            data.sender_user_id !== currentUserIdRef.current &&
            Number.isInteger(data.sequence)
          ) {
            client.sendDelivered(convId, data.sequence);
            client.sendRead(convId, data.sequence);
          }
        }
        setConversations((prev) => {
          const exists = prev.some((c) => c.conversation_id === convId);
          if (!exists) {
            const now = Date.now();
            if (now - lastConvRefreshRef.current > 1500) {
              lastConvRefreshRef.current = now;
              fetchConversationsRef.current?.();
            }
            return prev;
          }
          return prev
            .map((c) => {
              if (c.conversation_id !== convId) return c;
              const isIncoming = data.sender_user_id !== currentUserIdRef.current;
              const isOpen = convId === activeConvRef.current;
              return {
                ...c,
                last_message: {
                  sequence: data.sequence,
                  preview: data.deleted ? 'Tin nhắn đã được thu hồi' : data.body || '[Tệp đính kèm]',
                  sender_user_id: data.sender_user_id,
                  created_at: data.created_at,
                },
                unread_count: isOpen ? 0 : isIncoming ? Number(c.unread_count || 0) + 1 : c.unread_count,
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

    client.connect();

    return () => {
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
    if (!enabled || !activeConversationId) {
      setMessages([]);
      setHasMoreOlder(false);
      return undefined;
    }
    const controller = new AbortController();
    loadMessagesForConversation(activeConversationId, { signal: controller.signal });
    return () => {
      controller.abort();
      wsRef.current?.leaveConversation(activeConversationId);
    };
  }, [enabled, activeConversationId, loadMessagesForConversation]);

  const loadOlderMessages = useCallback(async () => {
    if (!activeConversationId || loadingOlder || !hasMoreOlder || messages.length === 0) return;
    const oldestSeq = Number(messages[0]?.sequence || 0);
    if (!Number.isInteger(oldestSeq) || oldestSeq <= 1) {
      setHasMoreOlder(false);
      return;
    }
    setLoadingOlder(true);
    try {
      const res = await api.listMessages(activeConversationId, {
        before_sequence: oldestSeq,
        limit: 30,
      });
      const older = Array.isArray(res?.data) ? res.data : [];
      setMessages((prev) => mergeMessagesBySequence(older, prev));
      setHasMoreOlder(Boolean(res?.meta?.has_more));
    } catch (err) {
      setActionError(getSafeErrorMessage(err, 'Không thể tải thêm tin nhắn cũ hơn.'));
    } finally {
      setLoadingOlder(false);
    }
  }, [activeConversationId, loadingOlder, hasMoreOlder, messages, api]);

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
      const clientMessageId = generateMessageIdempotencyKey('cli');
      const idempotencyKey = generateMessageIdempotencyKey('msg');

      try {
        const sent = await api.sendMessage(
          activeConversationId,
          {
            client_message_id: clientMessageId,
            body: trimmed || undefined,
            attachment_ids: attachmentIds.length > 0 ? attachmentIds : undefined,
          },
          { idempotencyKey }
        );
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
    async (message) => {
      if (!message?.message_id) return null;
      setActionError('');
      try {
        const deleted = await api.deleteMessage(message.message_id, {
          version: message.version,
        });
        if (deleted) {
          setMessages((prev) =>
            prev.map((m) => (m.message_id === deleted.message_id ? { ...m, ...deleted } : m))
          );
        }
        return deleted;
      } catch (err) {
        if (err?.response?.status === 409 && activeConversationId) {
          loadMessagesForConversation(activeConversationId);
        }
        setActionError(getSafeErrorMessage(err, 'Không thể thu hồi tin nhắn này.'));
        return null;
      }
    },
    [api, activeConversationId, loadMessagesForConversation]
  );

  const notifyTyping = useCallback(
    (isTyping = true) => {
      if (!activeConversationId) return;
      wsRef.current?.sendTyping(activeConversationId, isTyping);
    },
    [activeConversationId]
  );

  return {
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
    reloadMessages: () =>
      activeConversationId && loadMessagesForConversation(activeConversationId),
    loadOlderMessages,

    sending,
    uploadingAttachment,
    actionError,
    setActionError,
    wsStatus,
    isOtherTyping: Boolean(activeConversationId && typingByConv[activeConversationId]),

    openOrCreateConversation,
    sendMessage,
    uploadAttachment,
    editMessage,
    deleteMessage,
    notifyTyping,
    canEditMessage: (msg) => isMessageEditable(msg, currentUserId),
  };
}

export default useChatRoom;
