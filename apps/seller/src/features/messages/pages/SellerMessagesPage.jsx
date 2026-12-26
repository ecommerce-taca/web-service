import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  Check,
  CheckCheck,
  ChevronLeft,
  Edit3,
  ExternalLink,
  FileText,
  Loader2,
  MessageCircle,
  Paperclip,
  RefreshCw,
  Search,
  Send,
  Trash2,
  User,
  WifiOff,
  X,
} from 'lucide-react';
import { useToast } from '@taca/ui-components';
import { useChatRoom } from '../../../../../../shared/utils/useChatRoom';
import {
  MESSAGE_MAX_ATTACHMENTS,
  MESSAGE_MAX_BODY_LENGTH,
  formatAttachmentMeta,
  formatMessageDateSeparator,
  formatMessageFullDateTime,
  formatMessageTime,
  getConversationContextPrefix,
  getConversationReadOnlyMeta,
  getMessageDateKey,
} from '../../../../../../shared/utils/message.api';
import { getSellerUser } from '../../../services/seller-auth.api';

const resolveSellerContextHref = (context) => {
  switch (String(context?.type || '').toUpperCase()) {
    case 'ORDER':
      return '../orders';
    case 'PRODUCT':
      return '../products';
    default:
      return null;
  }
};

const revokeBlobPreview = (att) => {
  if (
    att?.localPreviewUrl &&
    typeof URL !== 'undefined' &&
    typeof URL.revokeObjectURL === 'function'
  ) {
    try {
      URL.revokeObjectURL(att.localPreviewUrl);
    } catch {
      // ignore
    }
  }
};

const renderDeliveryTick = (status) => {
  if (status === 'READ') {
    return (
      <span className="inline-flex items-center gap-0.5 text-[10px] text-indigo-100">
        <CheckCheck className="w-3 h-3" aria-hidden="true" />
        Đã xem
      </span>
    );
  }
  if (status === 'DELIVERED') {
    return (
      <span className="inline-flex items-center gap-0.5 text-[10px] text-white/80">
        <CheckCheck className="w-3 h-3" aria-hidden="true" />
        Đã nhận
      </span>
    );
  }
  if (status === 'SENT') {
    return (
      <span className="inline-flex items-center gap-0.5 text-[10px] text-white/75">
        <Check className="w-3 h-3" aria-hidden="true" />
        Đã gửi
      </span>
    );
  }
  return null;
};

const getBuyerLabel = (conv, currentUserId) => {
  const other = (conv?.participants || []).find(
    (p) => String(p.user_id) !== String(currentUserId)
  );
  if (other?.display_name) return other.display_name;
  if (conv?.context?.type === 'ORDER' && conv?.context?.label) {
    return `Khách hàng · ${conv.context.label}`;
  }
  return 'Khách hàng Taca';
};

const EMPTY_MESSAGES = [];

export default function SellerMessagesPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const targetConversationId = searchParams.get('conversationId') || '';
  const { toast } = useToast();
  const [sellerUser, setSellerUser] = useState(() => getSellerUser());
  const currentUserId = sellerUser?.id || sellerUser?.user_id || null;

  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [draftText, setDraftText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState([]);
  const [editingMessage, setEditingMessage] = useState(null);
  const [editDraft, setEditDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [lightboxImageUrl, setLightboxImageUrl] = useState('');
  const [isScrolledUp, setIsScrolledUp] = useState(false);

  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const messagesEndRef = useRef(null);
  const isNearBottomRef = useRef(true);
  const prevScrollMetaRef = useRef({ convId: null, firstId: null, lastId: null, prevHeight: 0 });
  const pendingAttachmentsRef = useRef(pendingAttachments);

  useEffect(() => {
    pendingAttachmentsRef.current = pendingAttachments;
  }, [pendingAttachments]);

  useEffect(
    () => () => {
      pendingAttachmentsRef.current.forEach(revokeBlobPreview);
    },
    []
  );

  const chat = useChatRoom({
    enabled: Boolean(currentUserId),
    currentUserId,
    statusFilter,
    typeFilter,
    searchQuery: searchTerm,
  });
  const messages = chat.messages ?? EMPTY_MESSAGES;

  // Mở thẳng hội thoại khi điều hướng từ thông báo CONVERSATION (?conversationId=...)
  useEffect(() => {
    if (targetConversationId && chat.activeConversationId !== targetConversationId) {
      chat.setActiveConversationId(targetConversationId);
    }
  }, [targetConversationId, chat]);

  // Phân tầng phím Escape: Lightbox -> Xác nhận thu hồi -> Đang sửa tin
  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key !== 'Escape') return;
      if (lightboxImageUrl) {
        setLightboxImageUrl('');
        return;
      }
      if (confirmDeleteId) {
        if (!chat.isDeletingMessage?.(confirmDeleteId)) {
          setConfirmDeleteId(null);
        }
        return;
      }
      if (editingMessage) {
        setEditingMessage(null);
        setEditDraft('');
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [lightboxImageUrl, confirmDeleteId, editingMessage, chat]);

  useEffect(() => {
    const syncSellerUser = () => {
      const nextUser = getSellerUser();
      setSellerUser((prev) => {
        const prevId = prev?.id || prev?.user_id || null;
        const nextId = nextUser?.id || nextUser?.user_id || null;
        if (prevId !== nextId) {
          pendingAttachmentsRef.current.forEach(revokeBlobPreview);
          setDraftText('');
          setPendingAttachments([]);
          setEditingMessage(null);
          setEditDraft('');
          setConfirmDeleteId(null);
          setSearchTerm('');
        }
        return nextUser;
      });
    };
    const handleStorage = (evt) => {
      if (!evt.key || evt.key === 'taca_user' || evt.key === 'taca_access_token') {
        syncSellerUser();
      }
    };
    window.addEventListener('auth:login', syncSellerUser);
    window.addEventListener('auth:logout', syncSellerUser);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('auth:login', syncSellerUser);
      window.removeEventListener('auth:logout', syncSellerUser);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  // Smart auto-scroll: bảo toàn vị trí khi prepend tin cũ; tự cuộn đáy khi ở gần đáy / tự gửi / mở phòng
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const convId = chat.activeConversationId || null;
    const firstId = messages[0]?.message_id || messages[0]?.client_message_id || null;
    const lastMsg = messages[messages.length - 1] || null;
    const lastId = lastMsg?.message_id || lastMsg?.client_message_id || null;
    const prev = prevScrollMetaRef.current;

    const switchedConv = prev.convId !== convId;
    const prependedOlder =
      !switchedConv &&
      prev.firstId &&
      firstId &&
      prev.firstId !== firstId &&
      prev.lastId === lastId &&
      prev.prevHeight > 0;
    const appendedNew = !switchedConv && prev.lastId !== lastId && Boolean(lastId);

    if (prependedOlder) {
      const delta = container.scrollHeight - prev.prevHeight;
      if (delta > 0) {
        container.scrollTop += delta;
      }
    } else if (
      switchedConv ||
      (appendedNew &&
        (isNearBottomRef.current ||
          String(lastMsg?.sender_user_id) === String(currentUserId)))
    ) {
      container.scrollTop = container.scrollHeight;
      isNearBottomRef.current = true;
    }

    prevScrollMetaRef.current = {
      convId,
      firstId,
      lastId,
      prevHeight: container.scrollHeight,
    };
  }, [messages, chat.activeConversationId, currentUserId]);

  const filteredConversations = (chat.conversations || []).filter((c) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    const label = getBuyerLabel(c, currentUserId).toLowerCase();
    const preview = String(c.last_message?.preview || '').toLowerCase();
    const ctx = String(c.context?.label || '').toLowerCase();
    return label.includes(q) || preview.includes(q) || ctx.includes(q);
  });

  const handleMessagesScroll = () => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    const nearBottom = distanceFromBottom <= 120;
    isNearBottomRef.current = nearBottom;
    setIsScrolledUp(!nearBottom);
  };

  const scrollToBottom = () => {
    const container = scrollContainerRef.current;
    if (container) {
      container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
      isNearBottomRef.current = true;
      setIsScrolledUp(false);
    }
  };

  const handleLoadOlderClick = () => {
    const container = scrollContainerRef.current;
    if (container) {
      prevScrollMetaRef.current = {
        ...prevScrollMetaRef.current,
        prevHeight: container.scrollHeight,
      };
    }
    chat.loadOlderMessages();
  };

  const resizeTextarea = (el) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 108)}px`;
  };

  const handleDraftChange = (val, targetEl) => {
    setDraftText(val);
    if (targetEl) resizeTextarea(targetEl);
    chat.notifyTyping(Boolean(val.trim()));
  };

  const handlePickAttachment = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (pendingAttachments.length >= MESSAGE_MAX_ATTACHMENTS) {
      chat.setActionError(`Mỗi tin nhắn chỉ được đính kèm tối đa ${MESSAGE_MAX_ATTACHMENTS} tệp.`);
      return;
    }
    const uploaded = await chat.uploadAttachment(file);
    if (uploaded?.attachment_id) {
      const localPreviewUrl =
        String(uploaded.content_type || file.type || '').startsWith('image/') &&
        typeof URL !== 'undefined' &&
        typeof URL.createObjectURL === 'function'
          ? URL.createObjectURL(file)
          : '';
      setPendingAttachments((prev) => [
        ...prev,
        {
          attachment_id: uploaded.attachment_id,
          name: file.name,
          content_type: uploaded.content_type,
          url: uploaded.url,
          localPreviewUrl,
        },
      ]);
    }
  };

  const handleRemovePendingAttachment = (attachmentId) => {
    setPendingAttachments((prev) => {
      const target = prev.find((item) => item.attachment_id === attachmentId);
      if (target) revokeBlobPreview(target);
      return prev.filter((item) => item.attachment_id !== attachmentId);
    });
  };

  const isDeletingMsg = (messageId) => Boolean(chat.isDeletingMessage?.(messageId));

  const handleConfirmDelete = async (msg) => {
    const msgId = msg?.message_id;
    if (!msgId || isDeletingMsg(msgId)) return;
    let errMsg = '';
    const deleted = await chat.deleteMessage(msg, {
      onError: (message) => {
        errMsg = message;
      },
    });
    if (deleted) {
      setConfirmDeleteId((prev) => (prev === msgId ? null : prev));
    } else if (errMsg) {
      toast?.error?.(errMsg);
    }
  };

  const handleSelectConversation = (convId) => {
    pendingAttachmentsRef.current.forEach(revokeBlobPreview);
    setDraftText('');
    setPendingAttachments([]);
    setEditingMessage(null);
    setEditDraft('');
    setConfirmDeleteId(null);
    setIsScrolledUp(false);
    isNearBottomRef.current = true;
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    chat.setActionError('');
    chat.setActiveConversationId(convId);
  };

  const handleSend = async (e) => {
    e?.preventDefault();
    if (!chat.activeConversation || chat.activeConversation.status !== 'ACTIVE') return;
    const trimmed = draftText.trim();
    if (!trimmed && pendingAttachments.length === 0) return;

    const sent = await chat.sendMessage({
      body: trimmed,
      attachmentIds: pendingAttachments.map((a) => a.attachment_id),
    });
    if (sent) {
      pendingAttachments.forEach(revokeBlobPreview);
      setDraftText('');
      setPendingAttachments([]);
      if (textareaRef.current) textareaRef.current.style.height = 'auto';
      chat.notifyTyping(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingMessage || !editDraft.trim()) return;
    const updated = await chat.editMessage(editingMessage, editDraft.trim());
    if (updated) {
      setEditingMessage(null);
      setEditDraft('');
    }
  };

  const activeConv = chat.activeConversation;
  const readOnlyMeta = getConversationReadOnlyMeta(activeConv?.status);
  const isReadOnly = readOnlyMeta.isReadOnly;
  const readOnlyLabel = readOnlyMeta.badge;
  const activeContextPrefix = getConversationContextPrefix(activeConv?.context?.type);
  const activeContextHref = resolveSellerContextHref(activeConv?.context);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 m-0">Tin nhắn khách hàng</h1>
          <p className="text-[13px] text-slate-500 mt-1 mb-0">
            Trả lời trực tiếp câu hỏi về sản phẩm và đơn hàng của khách mua theo thời gian thực.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
              chat.wsStatus === 'connected'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                chat.wsStatus === 'connected' ? 'bg-emerald-500' : 'bg-slate-400'
              }`}
            />
            {chat.wsStatus === 'connected' ? 'Đang kết nối trực tuyến' : 'Chế độ đồng bộ'}
          </span>
          <button
            type="button"
            onClick={() => chat.refetchConversations()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[12px] font-semibold text-slate-700 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Làm mới
          </button>
        </div>
      </div>

      {/* Main Split Card */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden flex h-[calc(100vh-230px)] min-h-[520px]">
        {/* Left Column: Inbox List */}
        <aside
          className={`${
            chat.activeConversationId ? 'hidden md:flex' : 'flex'
          } w-full md:w-[320px] border-r border-slate-200 flex-col bg-slate-50/50 shrink-0`}
        >
          <div className="p-3 border-b border-slate-200 bg-white space-y-2.5">
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Tìm khách hàng hoặc mã đơn..."
                aria-label="Tìm cuộc trò chuyện"
                className="w-full pl-9 pr-8 py-2 text-[12px] border border-slate-200 rounded-xl focus:outline-none focus:border-indigo-500 bg-slate-50"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  aria-label="Xóa từ khóa tìm kiếm"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {[
                { id: 'ALL', label: 'Tất cả' },
                { id: 'BUYER_SELLER', label: 'Hỏi đáp' },
                { id: 'ORDER_CONTEXT', label: 'Đơn hàng' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTypeFilter(tab.id)}
                  className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    typeFilter === tab.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Lọc theo trạng thái hội thoại"
                className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700"
              >
                <option value="ALL">Mọi trạng thái</option>
                <option value="ACTIVE">Đang mở</option>
                <option value="ARCHIVED">Đã lưu trữ</option>
                <option value="CLOSED">Đã đóng</option>
                <option value="BLOCKED">Đã khóa</option>
              </select>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {chat.loadingConversations && chat.conversations.length === 0 ? (
              <div className="p-6 text-center text-[12px] text-slate-500">
                Đang tải danh sách hội thoại...
              </div>
            ) : chat.conversationsError ? (
              <div className="p-5 text-center space-y-2">
                <p className="text-[12px] text-rose-600 m-0">{chat.conversationsError}</p>
                <button
                  type="button"
                  onClick={() => chat.refetchConversations()}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[12px] font-semibold cursor-pointer"
                >
                  Thử lại
                </button>
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <p className="text-[12px] text-slate-500 m-0">
                  {searchTerm.trim()
                    ? 'Không tìm thấy cuộc trò chuyện phù hợp.'
                    : 'Chưa có khách hàng nào nhắn tin cho gian hàng.'}
                </p>
                {searchTerm.trim() && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                  >
                    Xóa tìm kiếm
                  </button>
                )}
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const active = conv.conversation_id === chat.activeConversationId;
                return (
                  <button
                    key={conv.conversation_id}
                    type="button"
                    onClick={() => handleSelectConversation(conv.conversation_id)}
                    className={`w-full text-left px-3.5 py-3 transition-colors cursor-pointer ${
                      active ? 'bg-indigo-50/80' : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-bold text-slate-900 truncate flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-indigo-600 shrink-0" aria-hidden="true" />
                        <span className="truncate">{getBuyerLabel(conv, currentUserId)}</span>
                      </span>
                      {conv.unread_count > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                          {conv.unread_count}
                        </span>
                      )}
                    </div>
                    {conv.context?.label && (
                      <div className="mt-0.5 text-[11px] font-medium text-indigo-600 truncate">
                        {conv.context.type === 'ORDER' ? 'Đơn hàng: ' : 'Sản phẩm: '}
                        {conv.context.label}
                      </div>
                    )}
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <p className="text-[11px] text-slate-500 m-0 truncate">
                        {conv.last_message?.preview || 'Chưa có tin nhắn'}
                      </p>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {formatMessageTime(conv.last_message?.created_at)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Column: Thread */}
        <section
          className={`${
            chat.activeConversationId ? 'flex' : 'hidden md:flex'
          } flex-1 flex-col min-w-0`}
        >
          {!activeConv ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400 gap-2">
              <MessageCircle className="w-11 h-11 text-slate-300" aria-hidden="true" />
              <p className="text-[14px] font-semibold text-slate-600 m-0">
                Chọn một cuộc trò chuyện để phản hồi khách hàng
              </p>
            </div>
          ) : (
            <>
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => handleSelectConversation(null)}
                    aria-label="Quay lại danh sách hội thoại"
                    className="md:hidden p-1.5 rounded-lg hover:bg-slate-200 text-slate-600 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <div className="min-w-0">
                    <div className="text-[14px] font-bold text-slate-900 truncate">
                      {getBuyerLabel(activeConv, currentUserId)}
                    </div>
                    {activeConv.context?.label &&
                      (activeContextHref ? (
                        <button
                          type="button"
                          onClick={() => navigate(activeContextHref)}
                          className="inline-flex items-center gap-1 max-w-full text-[12px] text-indigo-600 hover:underline cursor-pointer truncate bg-transparent border-0 p-0"
                        >
                          <span className="truncate">
                            {activeContextPrefix ? `${activeContextPrefix}: ` : ''}
                            {activeConv.context.label}
                          </span>
                          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                        </button>
                      ) : (
                        <div className="text-[12px] text-indigo-600 truncate">
                          {activeContextPrefix ? `${activeContextPrefix}: ` : ''}
                          {activeConv.context.label}
                        </div>
                      ))}
                  </div>
                </div>
                {isReadOnly && (
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[11px] font-bold">
                    {readOnlyLabel}
                  </span>
                )}
              </div>

              {chat.isLiveRealtime && chat.wsStatus === 'disconnected' && (
                <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2 text-[12px] text-amber-800 shrink-0">
                  <span className="inline-flex items-center gap-1.5">
                    <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Mất kết nối trực tuyến — đang thử kết nối lại...</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => chat.reconnectRealtime?.()}
                    className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold text-[11px] cursor-pointer shrink-0"
                  >
                    Kết nối lại
                  </button>
                </div>
              )}

              <div className="relative flex-1 min-h-0 flex flex-col">
                <div
                  ref={scrollContainerRef}
                  onScroll={handleMessagesScroll}
                  className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/40"
                >
                  {chat.hasMoreOlder && (
                    <div className="text-center">
                      <button
                        type="button"
                        onClick={handleLoadOlderClick}
                        disabled={chat.loadingOlder}
                        className="px-3 py-1 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-600 cursor-pointer"
                      >
                        {chat.loadingOlder ? 'Đang tải...' : 'Tải tin nhắn cũ hơn'}
                      </button>
                    </div>
                  )}

                {chat.loadingMessages ? (
                  <div className="py-10 text-center text-[13px] text-slate-500">
                    Đang tải lịch sử tin nhắn...
                  </div>
                ) : chat.messagesError ? (
                  <div className="py-10 text-center space-y-2">
                    <p className="text-[13px] text-rose-600 m-0">{chat.messagesError}</p>
                    <button
                      type="button"
                      onClick={chat.reloadMessages}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[12px] font-semibold cursor-pointer"
                    >
                      Thử lại
                    </button>
                  </div>
                ) : messages.length === 0 ? (
                  <div className="py-10 text-center text-[13px] text-slate-400">
                    Chưa có tin nhắn nào trong cuộc trò chuyện này.
                  </div>
                ) : (
                  messages.map((msg, idx) => {
                    const isMine = String(msg.sender_user_id) === String(currentUserId);
                    const editable = chat.canEditMessage(msg);
                    const isEditingThis = editingMessage?.message_id === msg.message_id;
                    const currentDateKey = getMessageDateKey(msg.created_at);
                    const prevDateKey = idx > 0 ? getMessageDateKey(messages[idx - 1]?.created_at) : '';
                    const showDateSep = Boolean(currentDateKey && currentDateKey !== prevDateKey);

                    return (
                      <div key={msg.message_id || msg.client_message_id} className="space-y-1.5">
                        {showDateSep && (
                          <div className="flex items-center justify-center py-1">
                            <span className="px-2.5 py-0.5 rounded-full bg-slate-200/80 text-slate-600 text-[10px] font-semibold">
                              {formatMessageDateSeparator(msg.created_at)}
                            </span>
                          </div>
                        )}
                        <div className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                          <div
                            className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                              msg.deleted
                                ? 'bg-slate-100 text-slate-400 italic border border-slate-200'
                                : isMine
                                  ? 'bg-indigo-600 text-white rounded-br-sm'
                                  : 'bg-white text-slate-800 border border-slate-200 rounded-bl-sm'
                            }`}
                          >
                            {msg.deleted ? (
                              <span>Tin nhắn đã được thu hồi</span>
                            ) : isEditingThis ? (
                              <div className="space-y-2">
                                <input
                                  type="text"
                                  value={editDraft}
                                  onChange={(e) => setEditDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) {
                                      e.preventDefault();
                                      handleSaveEdit();
                                    } else if (e.key === 'Escape') {
                                      e.preventDefault();
                                      setEditingMessage(null);
                                      setEditDraft('');
                                    }
                                  }}
                                  autoFocus
                                  className="w-full px-2.5 py-1 rounded bg-white text-slate-900 text-[12px]"
                                />
                                <div className="flex justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMessage(null);
                                      setEditDraft('');
                                    }}
                                    className="px-2 py-0.5 rounded bg-white/20 text-[11px] cursor-pointer"
                                  >
                                    Hủy
                                  </button>
                                  <button
                                    type="button"
                                    onClick={handleSaveEdit}
                                    className="px-2 py-0.5 rounded bg-white text-indigo-700 font-bold text-[11px] cursor-pointer"
                                  >
                                    Lưu
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                {msg.body && (
                                  <p className="m-0 whitespace-pre-wrap break-words">{msg.body}</p>
                                )}
                                {Array.isArray(msg.attachments) && msg.attachments.length > 0 && (
                                  <div className="mt-2 space-y-1.5">
                                    {msg.attachments.map((att) =>
                                      String(att.content_type || '').startsWith('image/') ? (
                                        <button
                                          key={att.attachment_id}
                                          type="button"
                                          onClick={() => att.url && setLightboxImageUrl(att.url)}
                                          aria-label="Phóng to ảnh đính kèm"
                                          className="block p-0 border-0 bg-transparent cursor-pointer"
                                        >
                                          <img
                                            src={att.url}
                                            alt="Ảnh đính kèm"
                                            className="max-w-[220px] max-h-[180px] rounded-lg object-cover border border-white/20 hover:opacity-95 transition-opacity"
                                          />
                                        </button>
                                      ) : (
                                        <a
                                          key={att.attachment_id}
                                          href={att.url}
                                          target="_blank"
                                          rel="noreferrer"
                                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold underline ${
                                            isMine ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-700'
                                          }`}
                                        >
                                          <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                                          <span>{formatAttachmentMeta(att)}</span>
                                        </a>
                                      )
                                    )}
                                  </div>
                                )}
                              </>
                            )}

                            <div
                              title={formatMessageFullDateTime(msg.created_at)}
                              className={`mt-1 flex items-center justify-end gap-1.5 text-[10px] ${
                                isMine && !msg.deleted ? 'text-white/75' : 'text-slate-400'
                              }`}
                            >
                              {msg.edited_at && !msg.deleted && <span>Đã sửa</span>}
                              <span>{formatMessageTime(msg.created_at)}</span>
                              {isMine && !msg.deleted && renderDeliveryTick(msg.delivery_status)}
                            </div>
                          </div>

                          {isMine && !msg.deleted && !isEditingThis && (() => {
                            const deletingThis = isDeletingMsg(msg.message_id);
                            return (
                              <div className="mt-0.5 flex items-center gap-1.5 px-1">
                                {editable && (
                                  <button
                                    type="button"
                                    disabled={deletingThis}
                                    onClick={() => {
                                      setEditingMessage(msg);
                                      setEditDraft(msg.body || '');
                                    }}
                                    className="px-1.5 py-0.5 rounded text-[11px] text-slate-500 hover:text-indigo-600 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    <Edit3 className="w-3 h-3" aria-hidden="true" />
                                    Sửa
                                  </button>
                                )}
                                {confirmDeleteId === msg.message_id ? (
                                  <span className="inline-flex items-center gap-1.5 text-[11px]">
                                    <button
                                      type="button"
                                      disabled={deletingThis}
                                      aria-busy={deletingThis || undefined}
                                      onClick={() => handleConfirmDelete(msg)}
                                      className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-600 font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
                                    >
                                      {deletingThis && (
                                        <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                                      )}
                                      <span>{deletingThis ? 'Đang thu hồi...' : 'Xác nhận thu hồi'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={deletingThis}
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="px-1.5 py-0.5 rounded text-slate-500 hover:bg-slate-100 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                      Hủy
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={deletingThis}
                                    onClick={() => setConfirmDeleteId(msg.message_id)}
                                    className="px-1.5 py-0.5 rounded text-[11px] text-slate-500 hover:text-rose-600 hover:bg-rose-50 inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                                    Thu hồi
                                  </button>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    );
                  })
                )}

                  {chat.isOtherTyping && (
                    <div className="text-[12px] text-slate-400 italic">Khách hàng đang nhập tin nhắn...</div>
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {isScrolledUp && messages.length > 0 && (
                  <button
                    type="button"
                    onClick={scrollToBottom}
                    aria-label="Cuộn xuống tin nhắn mới nhất"
                    className="absolute bottom-3 right-4 inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-indigo-600 text-white text-[11px] font-bold shadow-md hover:bg-indigo-700 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Tin nhắn mới</span>
                  </button>
                )}
              </div>

              {chat.actionError && (
                <div className="px-4 py-2 bg-rose-50 border-t border-rose-200 flex items-center justify-between text-[12px] text-rose-700">
                  <span>{chat.actionError}</span>
                  <button
                    type="button"
                    onClick={() => chat.setActionError('')}
                    aria-label="Đóng thông báo lỗi"
                    className="cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              )}

              {pendingAttachments.length > 0 && (
                <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center gap-1.5">
                  {pendingAttachments.map((att) => (
                    <span
                      key={att.attachment_id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] text-indigo-700 font-medium"
                    >
                      {String(att.content_type || '').startsWith('image/') &&
                      (att.localPreviewUrl || att.url) ? (
                        <img
                          src={att.localPreviewUrl || att.url}
                          alt={att.name}
                          className="w-7 h-7 rounded object-cover border border-indigo-200 shrink-0"
                        />
                      ) : (
                        <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span className="max-w-[140px] truncate">{att.name}</span>
                      <button
                        type="button"
                        onClick={() => handleRemovePendingAttachment(att.attachment_id)}
                        aria-label="Gỡ tệp đính kèm"
                        className="cursor-pointer"
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                  <span className="text-[11px] text-slate-400 ml-auto">
                    {pendingAttachments.length}/{MESSAGE_MAX_ATTACHMENTS} tệp
                  </span>
                </div>
              )}

              {isReadOnly ? (
                <div className="p-3.5 border-t border-slate-200 bg-slate-50 text-center text-[12px] text-slate-500">
                  {readOnlyMeta.notice}
                </div>
              ) : (
                <form
                  onSubmit={handleSend}
                  className="p-3 border-t border-slate-200 bg-white flex items-end gap-2 shrink-0"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.gif,.pdf,.txt"
                    onChange={handlePickAttachment}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={
                      chat.uploadingAttachment ||
                      pendingAttachments.length >= MESSAGE_MAX_ATTACHMENTS
                    }
                    aria-label="Đính kèm ảnh hoặc tệp PDF"
                    title={`Đính kèm ảnh / PDF (tối đa ${MESSAGE_MAX_ATTACHMENTS} tệp, mỗi tệp <= 20MB)`}
                    className="p-2.5 rounded-xl text-slate-500 hover:text-indigo-600 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                  >
                    {chat.uploadingAttachment ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Paperclip className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                  <div className="flex-1 flex flex-col gap-1">
                    <textarea
                      ref={textareaRef}
                      rows={1}
                      value={draftText}
                      onChange={(e) => handleDraftChange(e.target.value, e.target)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) {
                          e.preventDefault();
                          handleSend();
                        }
                      }}
                      placeholder="Nhập phản hồi cho khách hàng... (Shift+Enter để xuống dòng)"
                      maxLength={MESSAGE_MAX_BODY_LENGTH}
                      className="w-full px-3.5 py-2.5 text-[13px] border border-slate-200 rounded-xl focus:outline-none focus:border-indigo-500 resize-none leading-snug max-h-[108px]"
                    />
                    {draftText.length >= 4200 && (
                      <span
                        className={`text-right text-[10px] ${
                          draftText.length >= MESSAGE_MAX_BODY_LENGTH
                            ? 'text-rose-600 font-bold'
                            : 'text-slate-400'
                        }`}
                      >
                        {draftText.length}/{MESSAGE_MAX_BODY_LENGTH}
                      </span>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={
                      chat.sending || (!draftText.trim() && pendingAttachments.length === 0)
                    }
                    aria-label="Gửi tin nhắn"
                    className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[13px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {chat.sending ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Send className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>Gửi</span>
                  </button>
                </form>
              )}
            </>
          )}
        </section>
      </div>

      {lightboxImageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xem ảnh đính kèm"
          onClick={() => setLightboxImageUrl('')}
          className="fixed inset-0 z-[120] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-[92vw] max-h-[88vh] flex flex-col items-end gap-2"
          >
            <div className="flex items-center gap-2">
              <a
                href={lightboxImageUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[12px] font-semibold no-underline"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                Mở tab mới
              </a>
              <button
                type="button"
                onClick={() => setLightboxImageUrl('')}
                aria-label="Đóng xem ảnh"
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <img
              src={lightboxImageUrl}
              alt="Ảnh đính kèm phóng to"
              className="max-w-[90vw] max-h-[80vh] rounded-xl object-contain shadow-2xl bg-slate-900"
            />
          </div>
        </div>
      )}
    </div>
  );
}
