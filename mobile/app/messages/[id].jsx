import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Check,
  CheckCheck,
  ChevronLeft,
  Edit3,
  FileText,
  Send,
  Trash2,
  X,
} from 'lucide-react-native';
import {
  Badge,
  Button,
  ErrorState,
  LoadingState,
} from '../../src/components/ui';
import {
  createMobileMessageWsClient,
  generateMessageIdempotencyKey,
  isMessageEditable,
  mobileMessageApi,
} from '../../src/features/messages/services/message.api';
import { getSafeErrorMessage, isMockMode } from '../../src/lib/api';
import { useAuth } from '../../src/providers/AuthProvider';

const mergeMessages = (prev, incoming) => {
  const map = new Map();
  const upsert = (msg) => {
    if (!msg) return;
    const key = msg.message_id || msg.client_message_id;
    if (!key) return;
    map.set(key, { ...(map.get(key) || {}), ...msg });
  };
  prev.forEach(upsert);
  incoming.forEach(upsert);
  return Array.from(map.values()).sort(
    (a, b) => Number(a.sequence || 0) - Number(b.sequence || 0)
  );
};

export default function ChatRoomScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const conversationId = Array.isArray(params.id) ? params.id[0] : params.id;
  const headerTitleParam = Array.isArray(params.title) ? params.title[0] : params.title;

  const { user } = useAuth();
  const currentUserId = user?.id || user?.user_id || null;

  const [conversation, setConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [actionError, setActionError] = useState('');

  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [editingMsg, setEditingMsg] = useState(null);
  const [otherTyping, setOtherTyping] = useState(false);

  const wsRef = useRef(null);
  const lastTypingRef = useRef(0);

  const loadRoom = useCallback(async () => {
    if (!conversationId) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const [conv, msgRes] = await Promise.all([
        mobileMessageApi.getConversationById(conversationId).catch(() => null),
        mobileMessageApi.listMessages(conversationId, { limit: 50 }),
      ]);
      if (conv) setConversation(conv);
      const list = Array.isArray(msgRes?.data) ? msgRes.data : [];
      setMessages(list);
      setHasMoreOlder(Boolean(msgRes?.meta?.has_more));

      const maxSeq = list.reduce((acc, m) => Math.max(acc, Number(m.sequence || 0)), 0);
      wsRef.current?.joinConversation(conversationId, maxSeq);
      if (maxSeq > 0) {
        mobileMessageApi
          .markRead(conversationId, { last_read_sequence: maxSeq, delivered_sequence: maxSeq })
          .catch(() => {});
        wsRef.current?.sendRead(conversationId, maxSeq);
      }
    } catch (err) {
      setErrorMsg(getSafeErrorMessage(err, 'Không thể tải lịch sử trò chuyện.'));
    } finally {
      setLoading(false);
    }
  }, [conversationId]);

  useEffect(() => {
    if (!conversationId) return undefined;
    const timer = setTimeout(() => {
      loadRoom();
    }, 0);
    return () => clearTimeout(timer);
  }, [conversationId, loadRoom]);

  useEffect(() => {
    if (!conversationId || isMockMode()) return undefined;
    const client = createMobileMessageWsClient();
    wsRef.current = client;

    let typingTimer = null;
    const unsub = client.subscribe((frame) => {
      const { event, data } = frame || {};
      if (!data || data.conversation_id !== conversationId) return;

      if (event === 'message.created' || event === 'message.ack') {
        setMessages((prev) => mergeMessages(prev, [data]));
        if (Number.isInteger(data.sequence)) {
          client.updateLastSequence(conversationId, data.sequence);
          if (String(data.sender_user_id) !== String(currentUserId)) {
            client.sendDelivered(conversationId, data.sequence);
            client.sendRead(conversationId, data.sequence);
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
      } else if (event === 'conversation.sync' && Array.isArray(data.messages)) {
        setMessages((prev) => mergeMessages(prev, data.messages));
      } else if (event === 'message.read' || event === 'message.delivered') {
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
      }
    });

    client.connect();

    return () => {
      if (typingTimer) clearTimeout(typingTimer);
      unsub();
      client.disconnect();
      wsRef.current = null;
    };
  }, [conversationId, currentUserId]);

  const handleLoadOlder = async () => {
    if (!conversationId || loadingOlder || !hasMoreOlder || messages.length === 0) return;
    const oldestSeq = Number(messages[0]?.sequence || 0);
    if (!Number.isInteger(oldestSeq) || oldestSeq <= 1) {
      setHasMoreOlder(false);
      return;
    }
    setLoadingOlder(true);
    try {
      const res = await mobileMessageApi.listMessages(conversationId, {
        before_sequence: oldestSeq,
        limit: 30,
      });
      const older = Array.isArray(res?.data) ? res.data : [];
      setMessages((prev) => mergeMessages(older, prev));
      setHasMoreOlder(Boolean(res?.meta?.has_more));
    } catch (err) {
      setActionError(getSafeErrorMessage(err, 'Không thể tải thêm tin nhắn cũ hơn.'));
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleSendOrEdit = async () => {
    const trimmed = draftText.trim();
    if (!trimmed || sending || !conversationId) return;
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

      const sent = await mobileMessageApi.sendMessage(
        conversationId,
        {
          client_message_id: generateMessageIdempotencyKey('cli'),
          body: trimmed,
        },
        { idempotencyKey: generateMessageIdempotencyKey('msg') }
      );
      if (sent) {
        setMessages((prev) => mergeMessages(prev, [sent]));
        setDraftText('');
        wsRef.current?.sendTyping(conversationId, false);
      }
    } catch (err) {
      if (err?.response?.status === 409) {
        loadRoom();
      }
      setActionError(getSafeErrorMessage(err, 'Không thể gửi tin nhắn. Vui lòng thử lại.'));
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = (msg) => {
    Alert.alert('Thu hồi tin nhắn', 'Bạn có chắc muốn thu hồi tin nhắn này?', [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Thu hồi',
        style: 'destructive',
        onPress: async () => {
          try {
            const deleted = await mobileMessageApi.deleteMessage(msg.message_id, {
              version: msg.version,
            });
            if (deleted) {
              setMessages((prev) =>
                prev.map((m) => (m.message_id === deleted.message_id ? { ...m, ...deleted } : m))
              );
            }
          } catch (err) {
            if (err?.response?.status === 409) {
              loadRoom();
            }
            setActionError(getSafeErrorMessage(err, 'Không thể thu hồi tin nhắn này.'));
          }
        },
      },
    ]);
  };

  const title = conversation?.shop?.shop_name || headerTitleParam || 'Trò chuyện';
  const isReadOnly =
    Boolean(conversation?.status) && conversation.status !== 'ACTIVE';
  const readOnlyLabel =
    conversation?.status === 'BLOCKED' ? 'Đã bị khóa' : 'Đã đóng';

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
      <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
        <Pressable
          onPress={() => router.back()}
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
            <Text numberOfLines={1} className="text-center text-[11px] text-taca-buyer">
              {conversation.context.label}
            </Text>
          ) : null}
        </View>
        <View className="w-11 items-end">
          {isReadOnly ? <Badge label={readOnlyLabel} variant="neutral" /> : null}
        </View>
      </View>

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
            data={messages}
            keyExtractor={(item) => item.message_id || item.client_message_id}
            contentContainerStyle={{ padding: 14, gap: 10 }}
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
            ListFooterComponent={
              otherTyping ? (
                <Text className="mt-1 text-xs italic text-taca-text-muted">
                  Cửa hàng đang nhập tin nhắn...
                </Text>
              ) : null
            }
            renderItem={({ item }) => {
              const isMine = String(item.sender_user_id) === String(currentUserId);
              const editable = isMessageEditable(item, currentUserId);
              return (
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
                                  onPress={() => att.url && Linking.openURL(att.url)}
                                >
                                  <Image
                                    source={{ uri: att.url }}
                                    contentFit="cover"
                                    style={{ width: 180, height: 140, borderRadius: 8 }}
                                  />
                                </Pressable>
                              ) : (
                                <Pressable
                                  key={att.attachment_id}
                                  onPress={() => att.url && Linking.openURL(att.url)}
                                  className="flex-row items-center gap-1.5 rounded-lg bg-black/10 px-2.5 py-1.5"
                                >
                                  <FileText size={14} color={isMine ? '#FFFFFF' : '#334155'} />
                                  <Text
                                    className={`text-xs font-semibold underline ${
                                      isMine ? 'text-white' : 'text-slate-700'
                                    }`}
                                  >
                                    Tệp đính kèm
                                  </Text>
                                </Pressable>
                              )
                            )}
                          </View>
                        ) : null}
                      </>
                    )}

                    <View className="mt-1 flex-row items-center justify-end gap-1">
                      {item.edited_at && !item.deleted ? (
                        <Text
                          className={`text-[10px] ${
                            isMine ? 'text-white/75' : 'text-slate-400'
                          }`}
                        >
                          Đã sửa
                        </Text>
                      ) : null}
                      {isMine && !item.deleted && item.delivery_status === 'READ' ? (
                        <CheckCheck size={12} color="#BAE6FD" />
                      ) : isMine && !item.deleted && item.delivery_status === 'DELIVERED' ? (
                        <CheckCheck size={12} color="#E2E8F0" />
                      ) : isMine && !item.deleted && item.delivery_status === 'SENT' ? (
                        <Check size={12} color="#E2E8F0" />
                      ) : null}
                    </View>
                  </View>

                  {isMine && !item.deleted ? (
                    <View className="mt-1 flex-row items-center gap-3 px-1">
                      {editable ? (
                        <Pressable
                          onPress={() => {
                            setEditingMsg(item);
                            setDraftText(item.body || '');
                          }}
                          className="flex-row items-center gap-1"
                        >
                          <Edit3 size={11} color="#64748B" />
                          <Text className="text-[11px] text-slate-500">Sửa</Text>
                        </Pressable>
                      ) : null}
                      <Pressable
                        onPress={() => handleDeleteMessage(item)}
                        className="flex-row items-center gap-1"
                      >
                        <Trash2 size={11} color="#E11D48" />
                        <Text className="text-[11px] text-rose-600">Thu hồi</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              );
            }}
          />

          {actionError ? (
            <View className="flex-row items-center justify-between border-t border-rose-200 bg-rose-50 px-4 py-2">
              <Text className="flex-1 text-xs text-rose-700">{actionError}</Text>
              <Pressable onPress={() => setActionError('')} hitSlop={8}>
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
                hitSlop={8}
              >
                <X size={15} color="#0068A0" />
              </Pressable>
            </View>
          ) : null}

          {isReadOnly ? (
            <SafeAreaView
              edges={['bottom']}
              className="border-t border-taca-border bg-slate-50 px-4 py-3"
            >
              <Text className="text-center text-xs text-taca-text-muted">
                {conversation?.status === 'BLOCKED'
                  ? 'Cuộc trò chuyện này đã bị khóa, không thể gửi tin nhắn mới.'
                  : 'Cuộc trò chuyện này đã đóng.'}
              </Text>
            </SafeAreaView>
          ) : (
            <SafeAreaView
              edges={['bottom']}
              className="border-t border-taca-border bg-white px-3 py-2"
            >
              <View className="flex-row items-center gap-2">
                <TextInput
                  value={draftText}
                  onChangeText={(text) => {
                    setDraftText(text);
                    const now = Date.now();
                    if (text.trim() && now - lastTypingRef.current > 2500) {
                      lastTypingRef.current = now;
                      wsRef.current?.sendTyping(conversationId, true);
                    }
                  }}
                  placeholder="Nhập tin nhắn..."
                  placeholderTextColor="#94A3B8"
                  maxLength={5000}
                  className="h-11 flex-1 rounded-control border border-taca-border bg-taca-surface px-3.5 text-sm text-taca-text-main"
                />
                <Pressable
                  onPress={handleSendOrEdit}
                  disabled={sending || !draftText.trim()}
                  accessibilityRole="button"
                  accessibilityLabel="Gửi tin nhắn"
                  className={`h-11 w-11 items-center justify-center rounded-control ${
                    sending || !draftText.trim() ? 'bg-slate-200' : 'bg-taca-buyer'
                  }`}
                >
                  <Send size={18} color="#FFFFFF" />
                </Pressable>
              </View>
            </SafeAreaView>
          )}
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}
