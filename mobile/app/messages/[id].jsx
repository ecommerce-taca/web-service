import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Check,
  CheckCheck,
  ChevronLeft,
  Edit3,
  ExternalLink,
  FileText,
  ImagePlus,
  Paperclip,
  Send,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react-native';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../src/components/ui';
import {
  MESSAGE_MAX_ATTACHMENTS,
  MESSAGE_MAX_BODY_LENGTH,
  createMobileMessageWsClient,
  formatAttachmentMeta,
  formatMessageDateSeparator,
  formatMessageTime,
  generateMessageIdempotencyKey,
  getConversationContextPrefix,
  getConversationReadOnlyMeta,
  getMessageDateKey,
  isMessageEditable,
  mergeMessagesBySequence,
  mobileMessageApi,
  setMobileMessageCurrentUserId,
  uploadMobileAttachment,
} from '../../src/features/messages/services/message.api';
import { CHAT_UNREAD_COUNT_KEY } from '../../src/features/messages/hooks/useUnreadChatCount';
import { showAlert } from '../../src/lib/alert';
import { getSafeErrorMessage, isCancellation, isMockMode } from '../../src/lib/api';
import { safeGoBack } from '../../src/lib/navigation';
import { useAuth } from '../../src/providers/AuthProvider';
import { getUserScopeKey } from '../../src/providers/auth-session';

const TYPING_THROTTLE_MS = 2500;
const TYPING_AUTO_STOP_MS = 3500;

const resolveMobileContextRoute = (context) => {
  if (!context?.id) return null;
  const id = encodeURIComponent(String(context.id));
  switch (String(context.type || '').toUpperCase()) {
    case 'ORDER':
      return `/account/order/${id}`;
    case 'PRODUCT':
      return `/product/${id}`;
    case 'SHOP':
      return `/shop/${id}`;
    default:
      return null;
  }
};

export default function ChatRoomScreen() {
  const params = useLocalSearchParams();
  const { user } = useAuth();
  const userScopeKey = getUserScopeKey(user);
  const conversationId = Array.isArray(params.id) ? params.id[0] : params.id;
  const headerTitleParam = Array.isArray(params.title) ? params.title[0] : params.title;

  return (
    <ChatRoomContent
      key={`${userScopeKey}:${conversationId || 'none'}`}
      conversationId={conversationId}
      headerTitleParam={headerTitleParam}
      userScopeKey={userScopeKey}
    />
  );
}

function ChatRoomContent({ conversationId, headerTitleParam, userScopeKey }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const currentUserId = user?.id || user?.user_id || null;
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => setKeyboardVisible(true)
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setKeyboardVisible(false)
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const [conversation, setConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [actionError, setActionError] = useState('');

  const [draftText, setDraftText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState([]);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [sending, setSending] = useState(false);
  const [editingMsg, setEditingMsg] = useState(null);
  const editingMsgRef = useRef(null);
  useEffect(() => {
    editingMsgRef.current = editingMsg;
  }, [editingMsg]);
  const [deletingMessageIds, setDeletingMessageIds] = useState({});
  const [otherTyping, setOtherTyping] = useState(false);
  const [wsStatus, setWsStatus] = useState('disconnected');
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());
  const [lightboxImageUrl, setLightboxImageUrl] = useState('');

  const flatListRef = useRef(null);
  const lastScrolledBottomIdRef = useRef(null);
  const wsRef = useRef(null);
  const activeConvRef = useRef(conversationId);
  const isNearBottomRef = useRef(true);
  const roomAbortRef = useRef(null);
  const olderAbortRef = useRef(null);
  const pendingSendKeyRef = useRef(null);
  const selfTypingRef = useRef({ isTyping: false, lastSentAt: 0, stopTimer: null });

  useEffect(() => {
    const interval = setInterval(() => {
      setNowTickMs(Date.now());
    }, 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const lastMsg = messages[messages.length - 1];
    const lastId = lastMsg?.message_id || lastMsg?.client_message_id || null;
    if (lastId && lastId !== lastScrolledBottomIdRef.current) {
      const isInitialLoad = !lastScrolledBottomIdRef.current;
      const isOwnLastMsg =
        Boolean(currentUserId) &&
        String(lastMsg?.sender_user_id || '') === String(currentUserId);
      lastScrolledBottomIdRef.current = lastId;
      if (isInitialLoad || isOwnLastMsg || isNearBottomRef.current) {
        requestAnimationFrame(() => {
          flatListRef.current?.scrollToEnd({ animated: !isInitialLoad });
        });
      }
    }
  }, [messages, currentUserId]);

  useEffect(() => {
    setMobileMessageCurrentUserId(currentUserId);
  }, [currentUserId]);

  useEffect(() => {
    activeConvRef.current = conversationId;
    return () => {
      activeConvRef.current = null;
    };
  }, [conversationId]);

  const stopSelfTyping = useCallback((targetConvId) => {
    const state = selfTypingRef.current;
    if (state.stopTimer) {
      clearTimeout(state.stopTimer);
      state.stopTimer = null;
    }
    if (state.isTyping && targetConvId) {
      state.isTyping = false;
      state.lastSentAt = 0;
      wsRef.current?.sendTyping(targetConvId, false);
    }
  }, []);

  const conversationRef = useRef(null);
  useEffect(() => {
    conversationRef.current = conversation;
  }, [conversation]);

  const loadRoom = useCallback(
    async ({ silent = false } = {}) => {
      if (!conversationId) return;
      if (roomAbortRef.current) {
        roomAbortRef.current.abort();
      }
      const controller = new AbortController();
      roomAbortRef.current = controller;

      if (!silent) {
        setLoading(true);
        setErrorMsg('');
      }
      try {
        const [convResult, msgRes] = await Promise.all([
          mobileMessageApi
            .getConversationById(conversationId, { signal: controller.signal })
            .then((data) => ({ ok: true, data }))
            .catch((err) => ({ ok: false, err })),
          mobileMessageApi.listMessages(conversationId, {
            limit: 50,
            signal: controller.signal,
          }),
        ]);
        if (controller.signal.aborted || activeConvRef.current !== conversationId) return;
        if (convResult.ok && convResult.data) {
          setConversation(convResult.data);
        } else if (!convResult.ok && !conversationRef.current) {
          throw convResult.err;
        }
        const list = Array.isArray(msgRes?.data) ? msgRes.data : [];
        setMessages(list);
        setHasMoreOlder(Boolean(msgRes?.meta?.has_more));

        const maxSeq = list.reduce((acc, m) => Math.max(acc, Number(m.sequence || 0)), 0);
        wsRef.current?.joinConversation(conversationId, maxSeq);
        if (maxSeq > 0) {
          mobileMessageApi
            .markRead(conversationId, { last_read_sequence: maxSeq, delivered_sequence: maxSeq })
            .then(() => {
              queryClient.invalidateQueries({ queryKey: CHAT_UNREAD_COUNT_KEY });
              queryClient.invalidateQueries({
                queryKey: ['messages', 'conversations', userScopeKey],
              });
            })
            .catch(() => {});
          wsRef.current?.sendRead(conversationId, maxSeq);
        }
      } catch (err) {
        if (isCancellation(err) || activeConvRef.current !== conversationId) return;
        if (!silent) {
          setErrorMsg(getSafeErrorMessage(err, 'Không thể tải lịch sử trò chuyện.'));
        }
      } finally {
        if (roomAbortRef.current === controller) {
          roomAbortRef.current = null;
        }
        if (!silent && !controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [conversationId, queryClient, userScopeKey]
  );

  useEffect(() => {
    if (!conversationId || !user) return undefined;
    const timer = setTimeout(() => {
      loadRoom();
    }, 0);
    return () => {
      clearTimeout(timer);
      if (roomAbortRef.current) {
        roomAbortRef.current.abort();
        roomAbortRef.current = null;
      }
      if (olderAbortRef.current) {
        olderAbortRef.current.abort();
        olderAbortRef.current = null;
      }
      stopSelfTyping(conversationId);
    };
  }, [conversationId, user, loadRoom, stopSelfTyping]);

  useEffect(() => {
    if (!conversationId || !currentUserId || isMockMode()) return undefined;
    const client = createMobileMessageWsClient();
    wsRef.current = client;

    let typingTimer = null;
    let unreadInvalidateTimer = null;
    const scheduleUnreadRefresh = () => {
      if (unreadInvalidateTimer) clearTimeout(unreadInvalidateTimer);
      unreadInvalidateTimer = setTimeout(() => {
        unreadInvalidateTimer = null;
        queryClient.invalidateQueries({ queryKey: CHAT_UNREAD_COUNT_KEY });
        queryClient.invalidateQueries({
          queryKey: ['messages', 'conversations', userScopeKey],
        });
      }, 300);
    };
    const unsubStatus = client.subscribeStatus((st) => setWsStatus(st));
    const unsub = client.subscribe((frame) => {
      const { event, data } = frame || {};
      if (!data || data.conversation_id !== conversationId) return;

      if (event === 'message.created' || event === 'message.ack') {
        setMessages((prev) => mergeMessagesBySequence(prev, [data]));
        if (Number.isInteger(data.sequence)) {
          client.updateLastSequence(conversationId, data.sequence);
          if (String(data.sender_user_id) !== String(currentUserId)) {
            client.sendDelivered(conversationId, data.sequence);
            client.sendRead(conversationId, data.sequence);
            scheduleUnreadRefresh();
          }
        }
      } else if (event === 'message.edited' || event === 'message.deleted') {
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
        if (
          event === 'message.deleted' &&
          data.message_id &&
          editingMsgRef.current?.message_id === data.message_id
        ) {
          setEditingMsg(null);
          setDraftText('');
        }
      } else if (event === 'conversation.sync' && Array.isArray(data.messages)) {
        setMessages((prev) => mergeMessagesBySequence(prev, data.messages));
        if (Number.isInteger(data.next_after_sequence)) {
          client.updateLastSequence(conversationId, data.next_after_sequence);
        }
        const maxIncomingSeq = data.messages.reduce((acc, m) => {
          if (String(m?.sender_user_id || '') !== String(currentUserId)) {
            return Math.max(acc, Number(m?.sequence || 0));
          }
          return acc;
        }, 0);
        if (maxIncomingSeq > 0) {
          client.sendDelivered(conversationId, maxIncomingSeq);
          client.sendRead(conversationId, maxIncomingSeq);
          scheduleUnreadRefresh();
        }
      } else if (event === 'message.read' || event === 'message.delivered') {
        // Bỏ qua self-echo từ BE để không đánh dấu sai "Đã xem" cho tin của chính mình
        if (!data.user_id || String(data.user_id) === String(currentUserId)) return;
        const readSeq = Number(data.last_read_sequence || 0);
        const delivSeq = Number(data.delivered_sequence || 0);
        setMessages((prev) =>
          prev.map((m) => {
            if (String(m.sender_user_id) !== String(currentUserId)) return m;
            if (readSeq >= Number(m.sequence || 0)) return { ...m, delivery_status: 'READ' };
            if (delivSeq >= Number(m.sequence || 0) && m.delivery_status !== 'READ') {
              return { ...m, delivery_status: 'DELIVERED' };
            }
            return m;
          })
        );
      } else if (event === 'message.typing' && String(data.user_id) !== String(currentUserId)) {
        setOtherTyping(Boolean(data.is_typing));
        if (typingTimer) clearTimeout(typingTimer);
        if (data.is_typing) {
          typingTimer = setTimeout(() => setOtherTyping(false), 4000);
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

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        client.reconnectNow();
        loadRoom({ silent: true });
      } else {
        client.disconnect({ preserveRooms: true });
      }
    });

    client.connect();

    return () => {
      appStateSub?.remove?.();
      if (typingTimer) clearTimeout(typingTimer);
      if (unreadInvalidateTimer) clearTimeout(unreadInvalidateTimer);
      stopSelfTyping(conversationId);
      unsubStatus();
      unsub();
      client.disconnect();
      wsRef.current = null;
    };
  }, [conversationId, currentUserId, stopSelfTyping, loadRoom, queryClient, userScopeKey]);

  const handleLoadOlder = async () => {
    if (!conversationId || loadingOlder || !hasMoreOlder || messages.length === 0) return;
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
      const res = await mobileMessageApi.listMessages(conversationId, {
        before_sequence: oldestSeq,
        limit: 30,
        signal: controller.signal,
      });
      if (controller.signal.aborted || activeConvRef.current !== conversationId) return;
      const older = Array.isArray(res?.data) ? res.data : [];
      setMessages((prev) => mergeMessagesBySequence(older, prev));
      setHasMoreOlder(Boolean(res?.meta?.has_more));
    } catch (err) {
      if (isCancellation(err) || activeConvRef.current !== conversationId) return;
      setActionError(getSafeErrorMessage(err, 'Không thể tải thêm tin nhắn cũ hơn.'));
    } finally {
      if (olderAbortRef.current === controller) {
        olderAbortRef.current = null;
      }
      setLoadingOlder(false);
    }
  };

  const handleUploadPickedAsset = async (asset) => {
    if (!conversationId || !asset) return;
    if (pendingAttachments.length >= MESSAGE_MAX_ATTACHMENTS) {
      setActionError(`Mỗi tin nhắn chỉ được đính kèm tối đa ${MESSAGE_MAX_ATTACHMENTS} tệp.`);
      return;
    }
    setUploadingAttachment(true);
    setActionError('');
    try {
      const uploaded = await uploadMobileAttachment(conversationId, asset);
      if (uploaded?.attachment_id && activeConvRef.current === conversationId) {
        setPendingAttachments((prev) => [
          ...prev,
          {
            attachment_id: uploaded.attachment_id,
            name: uploaded.name,
            content_type: uploaded.content_type,
            previewUri: uploaded.previewUri || uploaded.url || '',
          },
        ]);
      }
    } catch (err) {
      setActionError(getSafeErrorMessage(err, 'Không thể tải tệp đính kèm lên.'));
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handlePickImage = async () => {
    if (uploadingAttachment || !conversationId) return;
    if (pendingAttachments.length >= MESSAGE_MAX_ATTACHMENTS) {
      setActionError(`Mỗi tin nhắn chỉ được đính kèm tối đa ${MESSAGE_MAX_ATTACHMENTS} tệp.`);
      return;
    }
    try {
      if (Platform.OS !== 'web') {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          setActionError('Cần cấp quyền thư viện ảnh để gửi hình ảnh.');
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
        allowsEditing: false,
      });
      if (result.canceled || !result.assets?.[0]) return;
      await handleUploadPickedAsset(result.assets[0]);
    } catch (err) {
      setActionError(getSafeErrorMessage(err, 'Không thể chọn hình ảnh lúc này.'));
    }
  };

  const handlePickDocument = async () => {
    if (uploadingAttachment || !conversationId) return;
    if (pendingAttachments.length >= MESSAGE_MAX_ATTACHMENTS) {
      setActionError(`Mỗi tin nhắn chỉ được đính kèm tối đa ${MESSAGE_MAX_ATTACHMENTS} tệp.`);
      return;
    }
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'text/plain'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets?.[0]) return;
      await handleUploadPickedAsset(result.assets[0]);
    } catch (err) {
      setActionError(getSafeErrorMessage(err, 'Không thể chọn tệp đính kèm lúc này.'));
    }
  };

  const handleSendOrEdit = async () => {
    const trimmed = draftText.trim();
    if (sending || !conversationId) return;
    if (editingMsg && !trimmed) return;
    if (!editingMsg && !trimmed && pendingAttachments.length === 0) return;

    setSending(true);
    setActionError('');
    try {
      if (editingMsg) {
        const updated = await mobileMessageApi.editMessage(editingMsg.message_id, {
          version: editingMsg.version,
          body: trimmed,
        });
        if (updated) {
          setMessages((prev) =>
            prev.map((m) => (m.message_id === updated.message_id ? { ...m, ...updated } : m))
          );
        }
        setEditingMsg(null);
        setDraftText('');
        return;
      }

      const attachmentIds = pendingAttachments.map((a) => a.attachment_id);
      const fingerprint = `${conversationId}|${trimmed}|${attachmentIds.join(',')}`;
      let pendingKey = pendingSendKeyRef.current;
      if (!pendingKey || pendingKey.fingerprint !== fingerprint) {
        pendingKey = {
          fingerprint,
          clientMessageId: generateMessageIdempotencyKey('cli'),
          idempotencyKey: generateMessageIdempotencyKey('msg'),
        };
        pendingSendKeyRef.current = pendingKey;
      }

      const sent = await mobileMessageApi.sendMessage(
        conversationId,
        {
          client_message_id: pendingKey.clientMessageId,
          body: trimmed || undefined,
          attachment_ids: attachmentIds.length > 0 ? attachmentIds : undefined,
        },
        { idempotencyKey: pendingKey.idempotencyKey }
      );
      pendingSendKeyRef.current = null;
      if (sent) {
        setMessages((prev) => mergeMessagesBySequence(prev, [sent]));
        if (Number.isInteger(sent.sequence)) {
          wsRef.current?.updateLastSequence(conversationId, sent.sequence);
        }
        setDraftText('');
        setPendingAttachments([]);
        stopSelfTyping(conversationId);
      }
    } catch (err) {
      const status = Number(err?.response?.status || err?.status || 0);
      if (status === 409) {
        if (editingMsg) {
          setEditingMsg(null);
          setDraftText('');
        }
        loadRoom({ silent: true });
      }
      if (!editingMsg && status >= 400 && status < 500 && status !== 429) {
        pendingSendKeyRef.current = null;
      }
      setActionError(getSafeErrorMessage(err, 'Không thể gửi tin nhắn. Vui lòng thử lại.'));
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = (msg) => {
    const msgId = msg?.message_id;
    if (!msgId || deletingMessageIds[msgId]) return;
    const executeDelete = async () => {
      setDeletingMessageIds((prev) => ({ ...prev, [msgId]: true }));
      try {
        const deleted = await mobileMessageApi.deleteMessage(msgId, {
          version: msg.version,
        });
        if (deleted) {
          const targetDeletedId = deleted.message_id || msgId;
          setMessages((prev) =>
            prev.map((m) =>
              m.message_id === targetDeletedId
                ? {
                    ...m,
                    ...deleted,
                    deleted: true,
                    status: 'DELETED',
                    body: null,
                    attachments: [],
                  }
                : m
            )
          );
          if (editingMsg?.message_id === targetDeletedId) {
            setEditingMsg(null);
            setDraftText('');
          }
        }
      } catch (err) {
        if (err?.response?.status === 409) {
          loadRoom({ silent: true });
        }
        setActionError(getSafeErrorMessage(err, 'Không thể thu hồi tin nhắn này.'));
      } finally {
        setDeletingMessageIds((prev) => {
          if (!prev[msgId]) return prev;
          const next = { ...prev };
          delete next[msgId];
          return next;
        });
      }
    };

    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.confirm === 'function') {
      if (window.confirm('Bạn có chắc muốn thu hồi tin nhắn này?')) {
        executeDelete();
      }
      return;
    }

    Alert.alert('Thu hồi tin nhắn', 'Bạn có chắc muốn thu hồi tin nhắn này?', [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Thu hồi',
        style: 'destructive',
        onPress: executeDelete,
      },
    ]);
  };

  const title = conversation?.shop?.shop_name || headerTitleParam || 'Trò chuyện';
  const readOnlyMeta = getConversationReadOnlyMeta(conversation?.status);
  const isReadOnly = readOnlyMeta.isReadOnly;
  const readOnlyLabel = readOnlyMeta.badge;
  const contextPrefix = getConversationContextPrefix(conversation?.context?.type);
  const contextRoute = resolveMobileContextRoute(conversation?.context);

  if (!user) {
    return (
      <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
        <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
          <Pressable
            onPress={() => safeGoBack(router, '/messages')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            className="h-11 w-11 items-center justify-center rounded-control"
          >
            <ChevronLeft size={22} color="#0F172A" />
          </Pressable>
          <Text className="text-base font-bold text-taca-text-main">Trò chuyện</Text>
          <View className="w-11" />
        </View>
        <EmptyState
          title="Vui lòng đăng nhập"
          description="Đăng nhập tài khoản Taca để xem và trả lời tin nhắn với cửa hàng."
          actionLabel="Đăng nhập ngay"
          onAction={() => router.push('/(auth)/login')}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
      <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
        <Pressable
          onPress={() => safeGoBack(router, '/messages')}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
          className="h-11 w-11 items-center justify-center rounded-control"
        >
          <ChevronLeft size={22} color="#0F172A" />
        </Pressable>
        <View className="flex-1 px-2">
          <Text numberOfLines={1} className="text-center text-sm font-bold text-taca-text-main">
            {title}
          </Text>
          {conversation?.context?.label ? (
            contextRoute ? (
              <Pressable
                onPress={() => router.push(contextRoute)}
                hitSlop={6}
                accessibilityRole="link"
                accessibilityLabel="Xem chi tiết ngữ cảnh"
                className="flex-row items-center justify-center gap-1"
              >
                <Text numberOfLines={1} className="text-center text-[11px] text-taca-buyer underline">
                  {contextPrefix ? `${contextPrefix}: ` : ''}
                  {conversation.context.label}
                </Text>
                <ExternalLink size={10} color="#0068A0" />
              </Pressable>
            ) : (
              <Text numberOfLines={1} className="text-center text-[11px] text-taca-buyer">
                {contextPrefix ? `${contextPrefix}: ` : ''}
                {conversation.context.label}
              </Text>
            )
          ) : null}
        </View>
        <View className="min-w-[44px] items-end">
          {isReadOnly ? <Badge label={readOnlyLabel} variant="neutral" /> : null}
        </View>
      </View>

      {!isMockMode() && wsStatus === 'disconnected' && !loading ? (
        <View className="flex-row items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3.5 py-2">
          <View className="flex-1 flex-row items-center gap-1.5">
            <WifiOff size={14} color="#B45309" />
            <Text className="flex-1 text-[11px] text-amber-800">
              Mất kết nối trực tuyến — đang thử kết nối lại...
            </Text>
          </View>
          <Pressable
            onPress={() => wsRef.current?.reconnectNow()}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Kết nối lại"
            className="rounded-md bg-amber-100 px-2.5 py-1"
          >
            <Text className="text-[11px] font-bold text-amber-900">Kết nối lại</Text>
          </Pressable>
        </View>
      ) : null}

      {loading ? (
        <LoadingState message="Đang tải cuộc trò chuyện..." />
      ) : errorMsg ? (
        <ErrorState
          title="Không thể tải tin nhắn"
          message={errorMsg}
          onRetry={loadRoom}
        />
      ) : (
        <KeyboardAvoidingView
          className="flex-1"
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <FlatList
            ref={flatListRef}
            data={messages}
            keyExtractor={(item) => item.message_id || item.client_message_id}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={{ padding: 14, gap: 10 }}
            scrollEventThrottle={100}
            onScroll={(e) => {
              const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
              const distanceFromBottom =
                contentSize.height - (contentOffset.y + layoutMeasurement.height);
              isNearBottomRef.current = distanceFromBottom <= 120;
            }}
            ListHeaderComponent={
              hasMoreOlder ? (
                <View className="mb-2 items-center">
                  <Button
                    title={loadingOlder ? 'Đang tải...' : 'Tải tin nhắn cũ hơn'}
                    variant="outline"
                    size="sm"
                    loading={loadingOlder}
                    onPress={handleLoadOlder}
                  />
                </View>
              ) : null
            }
            ListEmptyComponent={
              <View className="items-center justify-center py-12">
                <Text className="text-center text-xs leading-5 text-taca-text-muted">
                  Chưa có tin nhắn nào trong cuộc trò chuyện này.{'\n'}Hãy gửi lời chào đến cửa hàng để bắt đầu!
                </Text>
              </View>
            }
            ListFooterComponent={
              otherTyping ? (
                <Text className="mt-1 text-xs italic text-taca-text-muted">
                  Cửa hàng đang nhập tin nhắn...
                </Text>
              ) : null
            }
            renderItem={({ item, index }) => {
              const isMine = String(item.sender_user_id) === String(currentUserId);
              const editable = isMessageEditable(item, currentUserId, nowTickMs);
              const currentDateKey = getMessageDateKey(item.created_at);
              const prevDateKey =
                index > 0 ? getMessageDateKey(messages[index - 1]?.created_at) : '';
              const showDateSep = Boolean(currentDateKey && currentDateKey !== prevDateKey);

              return (
                <View>
                  {showDateSep ? (
                    <View className="my-2 items-center">
                      <View className="rounded-full bg-slate-200/80 px-3 py-0.5">
                        <Text className="text-[10px] font-semibold text-slate-600">
                          {formatMessageDateSeparator(item.created_at)}
                        </Text>
                      </View>
                    </View>
                  ) : null}
                  <View className={isMine ? 'items-end' : 'items-start'}>
                    <View
                      className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 ${
                        item.deleted
                          ? 'border border-slate-200 bg-slate-100'
                          : isMine
                            ? 'rounded-br-sm bg-taca-buyer'
                            : 'rounded-bl-sm border border-taca-border bg-white'
                      }`}
                    >
                      {item.deleted ? (
                        <Text className="text-xs italic text-slate-400">
                          Tin nhắn đã được thu hồi
                        </Text>
                      ) : (
                        <>
                          {item.body ? (
                            <Text
                              className={`text-sm leading-5 ${
                                isMine ? 'text-white' : 'text-taca-text-main'
                              }`}
                            >
                              {item.body}
                            </Text>
                          ) : null}
                          {Array.isArray(item.attachments) && item.attachments.length > 0 ? (
                            <View className="mt-2 gap-1.5">
                              {item.attachments.map((att) =>
                                String(att.content_type || '').startsWith('image/') ? (
                                  <Pressable
                                    key={att.attachment_id}
                                    accessibilityRole="button"
                                    accessibilityLabel="Xem ảnh đính kèm toàn màn hình"
                                    onPress={() => {
                                      const rawUrl = String(att.url || '').trim();
                                      if (rawUrl && (/^https?:\/\//i.test(rawUrl) || rawUrl.startsWith('data:image/'))) {
                                        setLightboxImageUrl(rawUrl);
                                      }
                                    }}
                                  >
                                    <Image
                                      source={{ uri: att.url }}
                                      contentFit="cover"
                                      cachePolicy="memory-disk"
                                      style={{ width: 180, height: 140, borderRadius: 8 }}
                                    />
                                  </Pressable>
                                ) : (
                                  <Pressable
                                    key={att.attachment_id}
                                    accessibilityRole="button"
                                    accessibilityLabel="Mở tệp đính kèm"
                                    onPress={() => {
                                      if (att.url && /^https?:\/\//i.test(String(att.url))) {
                                        Linking.openURL(att.url).catch(() => {
                                          showAlert(
                                            'Không thể mở tệp đính kèm',
                                            'Thiết bị không có ứng dụng hỗ trợ mở liên kết tệp này.'
                                          );
                                        });
                                      }
                                    }}
                                    className="flex-row items-center gap-1.5 rounded-lg bg-black/10 px-2.5 py-1.5"
                                  >
                                    <FileText size={14} color={isMine ? '#FFFFFF' : '#334155'} />
                                    <Text
                                      className={`text-xs font-semibold underline ${
                                        isMine ? 'text-white' : 'text-slate-700'
                                      }`}
                                    >
                                      {formatAttachmentMeta(att)}
                                    </Text>
                                  </Pressable>
                                )
                              )}
                            </View>
                          ) : null}
                        </>
                      )}

                      <View className="mt-1 flex-row items-center justify-end gap-1.5">
                        {item.edited_at && !item.deleted ? (
                          <Text
                            className={`text-[10px] ${
                              isMine ? 'text-white/75' : 'text-slate-400'
                            }`}
                          >
                            Đã sửa
                          </Text>
                        ) : null}
                        {item.created_at ? (
                          <Text
                            className={`text-[10px] ${
                              isMine && !item.deleted ? 'text-white/75' : 'text-slate-400'
                            }`}
                          >
                            {formatMessageTime(item.created_at)}
                          </Text>
                        ) : null}
                        {isMine && !item.deleted && item.delivery_status === 'READ' ? (
                          <View accessibilityLabel="Đã xem">
                            <CheckCheck size={12} color="#BAE6FD" />
                          </View>
                        ) : isMine && !item.deleted && item.delivery_status === 'DELIVERED' ? (
                          <View accessibilityLabel="Đã nhận">
                            <CheckCheck size={12} color="#E2E8F0" />
                          </View>
                        ) : isMine && !item.deleted && item.delivery_status === 'SENT' ? (
                          <View accessibilityLabel="Đã gửi">
                            <Check size={12} color="#E2E8F0" />
                          </View>
                        ) : null}
                      </View>
                    </View>

                    {!isReadOnly && isMine && !item.deleted ? (
                      <View className="mt-1 flex-row items-center gap-5 px-1">
                        {editable ? (
                          <Pressable
                            onPress={() => {
                              setEditingMsg(item);
                              setDraftText(item.body || '');
                            }}
                            hitSlop={4}
                            accessibilityRole="button"
                            accessibilityLabel="Chỉnh sửa tin nhắn"
                            className="flex-row items-center gap-1 rounded px-1.5 py-1 active:opacity-70"
                          >
                            <Edit3 size={12} color="#64748B" />
                            <Text className="text-[11px] font-medium text-slate-500">Sửa</Text>
                          </Pressable>
                        ) : null}
                        <Pressable
                          onPress={() => handleDeleteMessage(item)}
                          disabled={Boolean(deletingMessageIds[item.message_id])}
                          hitSlop={4}
                          accessibilityRole="button"
                          accessibilityLabel="Thu hồi tin nhắn"
                          className={`flex-row items-center gap-1 rounded px-1.5 py-1 ${
                            deletingMessageIds[item.message_id] ? 'opacity-40' : ''
                          }`}
                        >
                          <Trash2 size={12} color="#E11D48" />
                          <Text className="text-[11px] font-medium text-rose-600">
                            {deletingMessageIds[item.message_id] ? 'Đang thu hồi...' : 'Thu hồi'}
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                </View>
              );
            }}
          />

          {actionError ? (
            <View className="flex-row items-center justify-between border-t border-rose-200 bg-rose-50 px-4 py-2">
              <Text className="flex-1 text-xs text-rose-700">{actionError}</Text>
              <Pressable
                onPress={() => setActionError('')}
                hitSlop={15}
                accessibilityRole="button"
                accessibilityLabel="Đóng thông báo lỗi"
              >
                <X size={15} color="#E11D48" />
              </Pressable>
            </View>
          ) : null}

          {editingMsg ? (
            <View className="flex-row items-center justify-between border-t border-sky-200 bg-sky-50 px-4 py-2">
              <Text className="text-xs font-semibold text-taca-buyer">
                Đang chỉnh sửa tin nhắn
              </Text>
              <Pressable
                onPress={() => {
                  setEditingMsg(null);
                  setDraftText('');
                }}
                hitSlop={15}
                accessibilityRole="button"
                accessibilityLabel="Hủy chỉnh sửa tin nhắn"
              >
                <X size={15} color="#0068A0" />
              </Pressable>
            </View>
          ) : null}

          {!editingMsg && pendingAttachments.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              className="border-t border-taca-border bg-slate-50 px-3 py-2"
              contentContainerStyle={{ gap: 8, alignItems: 'center' }}
            >
              {pendingAttachments.map((att) => (
                <View
                  key={att.attachment_id}
                  className="flex-row items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2 py-1"
                >
                  {String(att.content_type || '').startsWith('image/') && att.previewUri ? (
                    <Image
                      source={{ uri: att.previewUri }}
                      contentFit="cover"
                      style={{ width: 24, height: 24, borderRadius: 4 }}
                    />
                  ) : (
                    <FileText size={14} color="#0068A0" />
                  )}
                  <Text
                    numberOfLines={1}
                    className="max-w-[110px] text-[11px] font-medium text-taca-buyer"
                  >
                    {att.name}
                  </Text>
                  <Pressable
                    onPress={() =>
                      setPendingAttachments((prev) =>
                        prev.filter((item) => item.attachment_id !== att.attachment_id)
                      )
                    }
                    hitSlop={15}
                    accessibilityRole="button"
                    accessibilityLabel="Gỡ tệp đính kèm"
                  >
                    <X size={13} color="#0068A0" />
                  </Pressable>
                </View>
              ))}
              <Text className="text-[11px] text-slate-400">
                {pendingAttachments.length}/{MESSAGE_MAX_ATTACHMENTS}
              </Text>
            </ScrollView>
          ) : null}

          {isReadOnly ? (
            <SafeAreaView
              edges={['bottom']}
              className="border-t border-taca-border bg-slate-50 px-4 py-3"
            >
              <Text className="text-center text-xs text-taca-text-muted">
                {readOnlyMeta.notice}
              </Text>
            </SafeAreaView>
          ) : (
            <View
              style={{
                paddingBottom: keyboardVisible ? 8 : Math.max(insets.bottom, 8),
              }}
              className="border-t border-taca-border bg-white px-3 pt-2"
            >
              <View className="flex-row items-end gap-1.5">
                {!editingMsg ? (
                  <>
                    <Pressable
                      onPress={handlePickImage}
                      disabled={
                        uploadingAttachment ||
                        pendingAttachments.length >= MESSAGE_MAX_ATTACHMENTS
                      }
                      accessibilityRole="button"
                      accessibilityLabel="Chọn hình ảnh đính kèm"
                      className={`h-11 w-11 items-center justify-center rounded-control border border-taca-border bg-taca-surface ${
                        uploadingAttachment ||
                        pendingAttachments.length >= MESSAGE_MAX_ATTACHMENTS
                          ? 'opacity-40'
                          : 'active:opacity-75'
                      }`}
                    >
                      {uploadingAttachment ? (
                        <ActivityIndicator size="small" color="#0068A0" />
                      ) : (
                        <ImagePlus size={18} color="#475569" />
                      )}
                    </Pressable>
                    <Pressable
                      onPress={handlePickDocument}
                      disabled={
                        uploadingAttachment ||
                        pendingAttachments.length >= MESSAGE_MAX_ATTACHMENTS
                      }
                      accessibilityRole="button"
                      accessibilityLabel="Đính kèm tệp PDF hoặc văn bản"
                      className={`h-11 w-11 items-center justify-center rounded-control border border-taca-border bg-taca-surface ${
                        uploadingAttachment ||
                        pendingAttachments.length >= MESSAGE_MAX_ATTACHMENTS
                          ? 'opacity-40'
                          : 'active:opacity-75'
                      }`}
                    >
                      <Paperclip size={18} color="#475569" />
                    </Pressable>
                  </>
                ) : null}
                <TextInput
                  value={draftText}
                  onChangeText={(text) => {
                    setDraftText(text);
                    if (!text.trim()) {
                      stopSelfTyping(conversationId);
                      return;
                    }
                    const state = selfTypingRef.current;
                    const now = Date.now();
                    if (!state.isTyping || now - state.lastSentAt >= TYPING_THROTTLE_MS) {
                      state.isTyping = true;
                      state.lastSentAt = now;
                      wsRef.current?.sendTyping(conversationId, true);
                    }
                    if (state.stopTimer) clearTimeout(state.stopTimer);
                    state.stopTimer = setTimeout(() => {
                      stopSelfTyping(conversationId);
                    }, TYPING_AUTO_STOP_MS);
                  }}
                  multiline
                  textAlignVertical="center"
                  accessibilityLabel="Nhập tin nhắn"
                  placeholder="Nhập tin nhắn..."
                  placeholderTextColor="#94A3B8"
                  maxLength={MESSAGE_MAX_BODY_LENGTH}
                  className="max-h-[110px] min-h-[44px] flex-1 rounded-control border border-taca-border bg-taca-surface px-3.5 py-2.5 text-sm text-taca-text-main"
                />
                <Pressable
                  onPress={handleSendOrEdit}
                  disabled={
                    sending ||
                    uploadingAttachment ||
                    (editingMsg
                      ? !draftText.trim()
                      : !draftText.trim() && pendingAttachments.length === 0)
                  }
                  accessibilityRole="button"
                  accessibilityLabel="Gửi tin nhắn"
                  accessibilityState={{ busy: sending }}
                  className={`h-11 w-11 items-center justify-center rounded-control ${
                    sending ||
                    uploadingAttachment ||
                    (editingMsg
                      ? !draftText.trim()
                      : !draftText.trim() && pendingAttachments.length === 0)
                      ? 'bg-slate-200'
                      : 'bg-taca-buyer active:opacity-80'
                  }`}
                >
                  {sending ? (
                    <ActivityIndicator size="small" color="#0068A0" />
                  ) : (
                    <Send size={18} color="#FFFFFF" />
                  )}
                </Pressable>
              </View>
            </View>
          )}
        </KeyboardAvoidingView>
      )}

      <Modal
        visible={Boolean(lightboxImageUrl)}
        transparent
        animationType="fade"
        onRequestClose={() => setLightboxImageUrl('')}
      >
        <View className="flex-1 items-center justify-center bg-black/90 px-4 py-8">
          <SafeAreaView className="w-full flex-row items-center justify-end gap-2" edges={['top']}>
            {/^https?:\/\//i.test(lightboxImageUrl) ? (
              <Pressable
                onPress={() => {
                  Linking.openURL(lightboxImageUrl).catch(() => {
                    showAlert(
                      'Không thể mở hình ảnh',
                      'Thiết bị không mở được liên kết hình ảnh này.'
                    );
                  });
                }}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Mở ảnh bằng trình duyệt"
                className="h-11 w-11 items-center justify-center rounded-full bg-white/15"
              >
                <ExternalLink size={20} color="#FFFFFF" />
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => setLightboxImageUrl('')}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Đóng ảnh xem trước"
              className="h-11 w-11 items-center justify-center rounded-full bg-white/20"
            >
              <X size={22} color="#FFFFFF" />
            </Pressable>
          </SafeAreaView>
          <Pressable
            onPress={() => setLightboxImageUrl('')}
            className="flex-1 w-full items-center justify-center"
            accessibilityRole="button"
            accessibilityLabel="Chạm để đóng ảnh xem trước"
          >
            {lightboxImageUrl ? (
              <Image
                source={{ uri: lightboxImageUrl }}
                contentFit="contain"
                cachePolicy="memory-disk"
                style={{ width: '100%', height: '85%' }}
              />
            ) : null}
          </Pressable>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
