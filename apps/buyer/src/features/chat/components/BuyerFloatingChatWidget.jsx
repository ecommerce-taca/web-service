import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  ChevronLeft,
  Edit3,
  FileText,
  Loader2,
  MessageCircle,
  Paperclip,
  RefreshCw,
  Search,
  Send,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../../auth/hooks/useAuth';
import { useBuyerChat } from '../hooks/useBuyerChat';

const formatShortTime = (iso) => {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};

const renderDeliveryTick = (status) => {
  if (status === 'READ') {
    return (
      <span className="inline-flex items-center gap-0.5 text-[10px] text-sky-200" title="Đã xem">
        <CheckCheck className="w-3 h-3" aria-hidden="true" />
        <span>Đã xem</span>
      </span>
    );
  }
  if (status === 'DELIVERED') {
    return (
      <span className="inline-flex items-center gap-0.5 text-[10px] text-white/80" title="Đã nhận">
        <CheckCheck className="w-3 h-3" aria-hidden="true" />
        <span>Đã nhận</span>
      </span>
    );
  }
  if (status === 'SENT') {
    return (
      <span className="inline-flex items-center gap-0.5 text-[10px] text-white/75" title="Đã gửi">
        <Check className="w-3 h-3" aria-hidden="true" />
        <span>Đã gửi</span>
      </span>
    );
  }
  return null;
};

export default function BuyerFloatingChatWidget() {
  const { user, openAuthModal } = useAuth();
  const chat = useBuyerChat();

  const [searchTerm, setSearchTerm] = useState('');
  const [draftText, setDraftText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState([]);
  const [editingMessage, setEditingMessage] = useState(null);
  const [editDraft, setEditDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const fileInputRef = useRef(null);
  const messagesEndRef = useRef(null);
  const lastTypingSentRef = useRef(0);

  const isOpen = Boolean(chat?.isOpen);
  const setIsOpen = chat?.setIsOpen;
  const activeConversation = chat?.activeConversation || null;
  const messages = useMemo(() => chat?.messages || [], [chat?.messages]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        setIsOpen?.(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, setIsOpen]);

  useEffect(() => {
    if (isOpen && messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [isOpen, messages.length, chat?.activeConversationId]);

  if (!chat) return null;

  const filteredConversations = (chat.conversations || []).filter((c) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    const name = String(c.shop?.shop_name || 'Gian hàng Taca').toLowerCase();
    const preview = String(c.last_message?.preview || '').toLowerCase();
    return name.includes(q) || preview.includes(q);
  });

  const handleToggleOpen = () => {
    if (!user) {
      openAuthModal?.();
      return;
    }
    setIsOpen(!isOpen);
  };

  const handleDraftChange = (val) => {
    setDraftText(val);
    const now = Date.now();
    if (val.trim() && now - lastTypingSentRef.current > 2500) {
      lastTypingSentRef.current = now;
      chat.notifyTyping(true);
    }
  };

  const handlePickAttachment = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const uploaded = await chat.uploadAttachment(file);
    if (uploaded?.attachment_id) {
      setPendingAttachments((prev) => [
        ...prev,
        {
          attachment_id: uploaded.attachment_id,
          name: file.name,
          content_type: uploaded.content_type,
          url: uploaded.url,
        },
      ]);
    }
  };

  const handleSelectConversation = (convId) => {
    setDraftText('');
    setPendingAttachments([]);
    setEditingMessage(null);
    setEditDraft('');
    setConfirmDeleteId(null);
    chat.setActionError('');
    chat.setActiveConversationId(convId);
  };

  const handleSend = async (e) => {
    e?.preventDefault();
    if (!activeConversation || activeConversation.status !== 'ACTIVE') return;
    const trimmed = draftText.trim();
    if (!trimmed && pendingAttachments.length === 0) return;

    const attachmentIds = pendingAttachments.map((a) => a.attachment_id);
    const sent = await chat.sendMessage({ body: trimmed, attachmentIds });
    if (sent) {
      setDraftText('');
      setPendingAttachments([]);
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

  const handleConfirmDelete = async (msg) => {
    await chat.deleteMessage(msg);
    setConfirmDeleteId(null);
  };

  const isReadOnly =
    Boolean(activeConversation?.status) && activeConversation.status !== 'ACTIVE';
  const readOnlyLabel =
    activeConversation?.status === 'BLOCKED' ? 'Đã bị khóa' : 'Đã đóng';

  return (
    <div className="fixed bottom-4 right-4 sm:bottom-5 sm:right-5 z-[90]">
      {!isOpen ? (
        <button
          type="button"
          onClick={handleToggleOpen}
          aria-label="Mở hộp thoại Chat với cửa hàng"
          className="relative inline-flex items-center gap-2 px-4 py-3 rounded-full bg-taca-primary hover:bg-taca-primary-hover text-white font-bold text-[14px] shadow-xl shadow-taca-primary/30 transition-transform hover:scale-[1.02] cursor-pointer"
        >
          <MessageCircle className="w-5 h-5" aria-hidden="true" />
          <span>Chat</span>
          {chat.totalUnreadCount > 0 && (
            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-taca-sale text-white text-[11px] font-extrabold flex items-center justify-center">
              {chat.totalUnreadCount > 99 ? '99+' : chat.totalUnreadCount}
            </span>
          )}
        </button>
      ) : (
        <div
          role="dialog"
          aria-modal="false"
          aria-label="Hộp thoại trò chuyện Taca"
          className="w-[min(760px,calc(100vw-24px))] h-[min(560px,calc(100vh-88px))] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Top Bar */}
          <div className="px-4 py-3 bg-taca-primary text-white flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <MessageCircle className="w-5 h-5" aria-hidden="true" />
              <span className="font-bold text-[15px]">Chat Taca</span>
              {chat.totalUnreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-[11px] font-bold">
                  {chat.totalUnreadCount} mới
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-white/85 hidden sm:inline">
                {chat.wsStatus === 'connected' ? 'Trực tuyến' : 'Chế độ đồng bộ'}
              </span>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Đóng hộp thoại chat"
                className="p-1.5 rounded-lg hover:bg-white/15 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* 2-Column Body */}
          <div className="flex-1 flex min-h-0">
            {/* Left: Conversation List */}
            <aside
              className={`${
                chat.activeConversationId ? 'hidden sm:flex' : 'flex'
              } w-full sm:w-[250px] border-r border-slate-200 flex-col bg-slate-50/50 shrink-0`}
            >
              <div className="p-2.5 border-b border-slate-200 bg-white">
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Tìm gian hàng..."
                    aria-label="Tìm cuộc trò chuyện theo gian hàng"
                    className="w-full pl-8 pr-2.5 py-1.5 text-[12px] border border-slate-200 rounded-lg focus:outline-none focus:border-taca-primary bg-slate-50"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                {chat.loadingConversations && chat.conversations.length === 0 ? (
                  <div className="p-5 text-center text-[12px] text-slate-500">
                    Đang tải cuộc trò chuyện...
                  </div>
                ) : chat.conversationsError ? (
                  <div className="p-4 text-center space-y-2">
                    <p className="text-[12px] text-rose-600 m-0">{chat.conversationsError}</p>
                    <button
                      type="button"
                      onClick={() => chat.refetchConversations()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                      Thử lại
                    </button>
                  </div>
                ) : filteredConversations.length === 0 ? (
                  <div className="p-6 text-center text-[12px] text-slate-400">
                    Chưa có cuộc trò chuyện nào. Hãy bấm &ldquo;Chat với Shop&rdquo; tại trang sản phẩm hoặc đơn hàng.
                  </div>
                ) : (
                  filteredConversations.map((conv) => {
                    const isActive = conv.conversation_id === chat.activeConversationId;
                    const shopName = conv.shop?.shop_name || 'Hỗ trợ Taca';
                    return (
                      <button
                        key={conv.conversation_id}
                        type="button"
                        onClick={() => handleSelectConversation(conv.conversation_id)}
                        className={`w-full text-left px-3 py-2.5 transition-colors cursor-pointer ${
                          isActive ? 'bg-blue-50/90' : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-bold text-slate-900 truncate flex items-center gap-1.5">
                            <Store className="w-3.5 h-3.5 text-taca-primary shrink-0" aria-hidden="true" />
                            <span className="truncate">{shopName}</span>
                          </span>
                          {conv.unread_count > 0 && (
                            <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-taca-sale text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                              {conv.unread_count}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1 mb-0 truncate">
                          {conv.last_message?.preview || 'Bắt đầu cuộc trò chuyện...'}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            </aside>

            {/* Right: Active Chat Thread */}
            <section
              className={`${
                chat.activeConversationId ? 'flex' : 'hidden sm:flex'
              } flex-1 flex-col min-w-0 bg-white`}
            >
              {!activeConversation ? (
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-slate-400 gap-2">
                  <MessageCircle className="w-10 h-10 text-slate-300" aria-hidden="true" />
                  <p className="text-[13px] font-medium text-slate-500 m-0">
                    Chọn một cuộc trò chuyện để bắt đầu nhắn tin với cửa hàng
                  </p>
                </div>
              ) : (
                <>
                  {/* Thread Header */}
                  <div className="px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50/60 shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => handleSelectConversation(null)}
                        aria-label="Quay lại danh sách hội thoại"
                        className="sm:hidden p-1 rounded-lg hover:bg-slate-200/70 text-slate-600 cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                      </button>
                      <div className="min-w-0">
                        <div className="text-[13px] font-bold text-slate-900 truncate">
                          {activeConversation.shop?.shop_name || 'Hỗ trợ Taca'}
                        </div>
                        {activeConversation.context?.label && (
                          <div className="text-[11px] text-taca-primary truncate">
                            {activeConversation.context.type === 'ORDER'
                              ? 'Đơn hàng: '
                              : activeConversation.context.type === 'PRODUCT'
                                ? 'Sản phẩm: '
                                : ''}
                            {activeConversation.context.label}
                          </div>
                        )}
                      </div>
                    </div>
                    {isReadOnly && (
                      <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold shrink-0">
                        {readOnlyLabel}
                      </span>
                    )}
                  </div>

                  {/* Messages Area */}
                  <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 bg-slate-50/40">
                    {chat.hasMoreOlder && (
                      <div className="text-center pb-1">
                        <button
                          type="button"
                          onClick={chat.loadOlderMessages}
                          disabled={chat.loadingOlder}
                          className="px-3 py-1 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-600 cursor-pointer"
                        >
                          {chat.loadingOlder ? 'Đang tải...' : 'Tải tin nhắn cũ hơn'}
                        </button>
                      </div>
                    )}

                    {chat.loadingMessages ? (
                      <div className="py-10 text-center text-[12px] text-slate-500">
                        Đang tải tin nhắn...
                      </div>
                    ) : chat.messagesError ? (
                      <div className="py-8 text-center space-y-2">
                        <p className="text-[12px] text-rose-600 m-0">{chat.messagesError}</p>
                        <button
                          type="button"
                          onClick={chat.reloadMessages}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[12px] font-semibold cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          Thử lại
                        </button>
                      </div>
                    ) : messages.length === 0 ? (
                      <div className="py-10 text-center text-[12px] text-slate-400">
                        Hãy gửi lời chào đầu tiên tới cửa hàng.
                      </div>
                    ) : (
                      messages.map((msg) => {
                        const isMine =
                          String(msg.sender_user_id) === String(chat.currentUserId);
                        const editable = chat.canEditMessage(msg);
                        const isEditingThis = editingMessage?.message_id === msg.message_id;

                        return (
                          <div
                            key={msg.message_id || msg.client_message_id}
                            className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                          >
                            <div
                              className={`max-w-[82%] rounded-2xl px-3 py-2 text-[13px] leading-relaxed ${
                                msg.deleted
                                  ? 'bg-slate-100 text-slate-400 italic border border-slate-200'
                                  : isMine
                                    ? 'bg-taca-primary text-white rounded-br-sm'
                                    : 'bg-white text-slate-800 border border-slate-200 rounded-bl-sm'
                              }`}
                            >
                              {msg.deleted ? (
                                <span>Tin nhắn đã được thu hồi</span>
                              ) : isEditingThis ? (
                                <div className="space-y-1.5">
                                  <input
                                    type="text"
                                    value={editDraft}
                                    onChange={(e) => setEditDraft(e.target.value)}
                                    className="w-full px-2 py-1 rounded bg-white text-slate-900 text-[12px]"
                                  />
                                  <div className="flex justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setEditingMessage(null)}
                                      className="px-2 py-0.5 rounded bg-white/20 text-[11px] cursor-pointer"
                                    >
                                      Hủy
                                    </button>
                                    <button
                                      type="button"
                                      onClick={handleSaveEdit}
                                      className="px-2 py-0.5 rounded bg-white text-taca-primary font-bold text-[11px] cursor-pointer"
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
                                    <div className="mt-1.5 space-y-1.5">
                                      {msg.attachments.map((att) =>
                                        String(att.content_type || '').startsWith('image/') ? (
                                          <a
                                            key={att.attachment_id}
                                            href={att.url}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="block"
                                          >
                                            <img
                                              src={att.url}
                                              alt="Ảnh đính kèm"
                                              className="max-w-[200px] max-h-[160px] rounded-lg object-cover border border-white/20"
                                            />
                                          </a>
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
                                            <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                            <span>Tệp đính kèm</span>
                                          </a>
                                        )
                                      )}
                                    </div>
                                  )}
                                </>
                              )}

                              <div
                                className={`mt-1 flex items-center justify-end gap-1.5 text-[10px] ${
                                  isMine && !msg.deleted ? 'text-white/75' : 'text-slate-400'
                                }`}
                              >
                                {msg.edited_at && !msg.deleted && <span>Đã sửa</span>}
                                <span>{formatShortTime(msg.created_at)}</span>
                                {isMine && !msg.deleted && renderDeliveryTick(msg.delivery_status)}
                              </div>
                            </div>

                            {isMine && !msg.deleted && !isEditingThis && (
                              <div className="mt-0.5 flex items-center gap-2 px-1">
                                {editable && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMessage(msg);
                                      setEditDraft(msg.body || '');
                                    }}
                                    className="text-[10px] text-slate-400 hover:text-taca-primary inline-flex items-center gap-0.5 cursor-pointer"
                                  >
                                    <Edit3 className="w-2.5 h-2.5" aria-hidden="true" />
                                    Sửa
                                  </button>
                                )}
                                {confirmDeleteId === msg.message_id ? (
                                  <span className="inline-flex items-center gap-1 text-[10px]">
                                    <button
                                      type="button"
                                      onClick={() => handleConfirmDelete(msg)}
                                      className="text-rose-600 font-bold cursor-pointer"
                                    >
                                      Xác nhận thu hồi
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="text-slate-400 cursor-pointer"
                                    >
                                      Hủy
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(msg.message_id)}
                                    className="text-[10px] text-slate-400 hover:text-rose-600 inline-flex items-center gap-0.5 cursor-pointer"
                                  >
                                    <Trash2 className="w-2.5 h-2.5" aria-hidden="true" />
                                    Thu hồi
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}

                    {chat.isOtherTyping && (
                      <div className="text-[11px] text-slate-400 italic px-1">
                        Cửa hàng đang nhập tin nhắn...
                      </div>
                    )}
                    <div ref={messagesEndRef} />
                  </div>

                  {/* Error Notice */}
                  {chat.actionError && (
                    <div className="px-3 py-1.5 bg-rose-50 border-t border-rose-200 flex items-center justify-between gap-2 text-[11px] text-rose-700">
                      <span>{chat.actionError}</span>
                      <button
                        type="button"
                        onClick={() => chat.setActionError('')}
                        aria-label="Đóng thông báo lỗi"
                        className="text-rose-500 hover:text-rose-700 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}

                  {/* Pending Attachments Bar */}
                  {pendingAttachments.length > 0 && (
                    <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-200 flex flex-wrap gap-1.5">
                      {pendingAttachments.map((att) => (
                        <span
                          key={att.attachment_id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-[11px] text-taca-primary font-medium"
                        >
                          <span className="max-w-[120px] truncate">{att.name}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingAttachments((prev) =>
                                prev.filter((item) => item.attachment_id !== att.attachment_id)
                              )
                            }
                            aria-label="Gỡ tệp đính kèm"
                            className="cursor-pointer"
                          >
                            <X className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Composer */}
                  {isReadOnly ? (
                    <div className="p-3 border-t border-slate-200 bg-slate-50 text-center text-[12px] text-slate-500">
                      {activeConversation?.status === 'BLOCKED'
                        ? 'Cuộc trò chuyện này đã bị khóa, không thể gửi tin nhắn mới.'
                        : 'Cuộc trò chuyện này đã đóng.'}
                    </div>
                  ) : (
                    <form
                      onSubmit={handleSend}
                      className="p-2.5 border-t border-slate-200 bg-white flex items-center gap-2 shrink-0"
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
                        disabled={chat.uploadingAttachment}
                        aria-label="Đính kèm ảnh hoặc tệp PDF"
                        title="Đính kèm ảnh / PDF (tối đa 20MB)"
                        className="p-2 rounded-lg text-slate-500 hover:text-taca-primary hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {chat.uploadingAttachment ? (
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Paperclip className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                      <input
                        type="text"
                        value={draftText}
                        onChange={(e) => handleDraftChange(e.target.value)}
                        placeholder="Nhập tin nhắn..."
                        maxLength={5000}
                        className="flex-1 px-3 py-2 text-[13px] border border-slate-200 rounded-xl focus:outline-none focus:border-taca-primary"
                      />
                      <button
                        type="submit"
                        disabled={
                          chat.sending || (!draftText.trim() && pendingAttachments.length === 0)
                        }
                        aria-label="Gửi tin nhắn"
                        className="p-2.5 rounded-xl bg-taca-primary hover:bg-taca-primary-hover text-white transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {chat.sending ? (
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Send className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </form>
                  )}
                </>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
