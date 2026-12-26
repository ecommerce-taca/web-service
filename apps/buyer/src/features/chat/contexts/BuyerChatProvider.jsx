import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useAuth } from '../../auth/hooks/useAuth';
import { useChatRoom } from '../../../../../../shared/utils/useChatRoom';
import { resolveShopConversationParticipantId } from '../../../../../../shared/utils/message.api';
import { getSafeErrorMessage } from '../../../../../../shared/utils/error-normalizer';
import { BuyerChatContext } from './buyerChatContext';

export function BuyerChatProvider({ children }) {
  const { user, openAuthModal } = useAuth();
  const currentUserId = user?.id || user?.user_id || null;
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [openingConversation, setOpeningConversation] = useState(false);
  const [openConversationError, setOpenConversationError] = useState('');

  const openingInFlightRef = useRef(false);
  const lastOpenParamsRef = useRef(null);

  const chat = useChatRoom({
    enabled: Boolean(currentUserId),
    currentUserId,
    searchQuery,
  });

  useEffect(() => {
    setSearchQuery('');
    setOpenConversationError('');
    lastOpenParamsRef.current = null;
  }, [currentUserId]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleExternalOpen = (evt) => {
      if (!currentUserId) {
        openAuthModal?.();
        return;
      }
      const conversationId = evt?.detail?.conversationId;
      setIsOpen(true);
      if (conversationId) {
        chat.setActiveConversationId(String(conversationId));
        chat.refreshConversations?.();
      }
    };
    window.addEventListener('taca:buyer-chat:open', handleExternalOpen);
    return () => {
      window.removeEventListener('taca:buyer-chat:open', handleExternalOpen);
    };
  }, [currentUserId, openAuthModal, chat]);

  const openChatWithShop = useCallback(
    async ({
      shopId,
      shopName = 'Gian hàng Taca',
      sellerUserId = null,
      contextType = null,
      contextId = null,
      contextLabel = null,
    } = {}) => {
      if (!currentUserId) {
        openAuthModal?.();
        return null;
      }
      setIsOpen(true);

      if (!shopId) return null;

      const expectedType = contextType === 'ORDER' && contextId ? 'ORDER_CONTEXT' : 'BUYER_SELLER';
      const expectedCtxType = contextType && contextId ? String(contextType) : null;
      const expectedCtxId = contextType && contextId ? String(contextId) : null;

      const existing = chat.conversations.find((c) => {
        if (c.status !== 'ACTIVE') return false;
        if (c.shop?.shop_id !== String(shopId)) return false;
        if (c.type !== expectedType) return false;
        const cType = c.context?.type ? String(c.context.type) : null;
        const cId = c.context?.id ? String(c.context.id) : null;
        return cType === expectedCtxType && cId === expectedCtxId;
      });
      if (existing) {
        setOpenConversationError('');
        chat.setActiveConversationId(existing.conversation_id);
        return existing;
      }

      if (openingInFlightRef.current) return null;

      const participantId = resolveShopConversationParticipantId({
        shopId,
        sellerUserId,
      });
      if (!participantId) return null;

      const requestParams = {
        shopId,
        shopName,
        sellerUserId,
        contextType,
        contextId,
        contextLabel,
      };
      lastOpenParamsRef.current = requestParams;
      openingInFlightRef.current = true;
      setOpeningConversation(true);
      setOpenConversationError('');
      chat.setActionError('');

      try {
        return await chat.openOrCreateConversation({
          type: expectedType,
          participant_user_ids: [participantId],
          shop_id: String(shopId),
          shop_name: shopName,
          ...(expectedCtxType && expectedCtxId
            ? {
                context_type: expectedCtxType,
                context_id: expectedCtxId,
                context_label: contextLabel || undefined,
              }
            : {}),
        });
      } catch (err) {
        const msg = getSafeErrorMessage(
          err,
          'Không thể mở cuộc trò chuyện với cửa hàng. Vui lòng thử lại.'
        );
        setOpenConversationError(msg);
        chat.setActionError(msg);
        return null;
      } finally {
        openingInFlightRef.current = false;
        setOpeningConversation(false);
      }
    },
    [currentUserId, openAuthModal, chat]
  );

  const retryOpenConversation = useCallback(() => {
    if (lastOpenParamsRef.current) {
      return openChatWithShop(lastOpenParamsRef.current);
    }
    return null;
  }, [openChatWithShop]);

  const value = useMemo(
    () => ({
      isOpen,
      setIsOpen,
      searchQuery,
      setSearchQuery,
      openingConversation,
      openConversationError,
      setOpenConversationError,
      retryOpenConversation,
      openChatWithShop,
      currentUserId,
      ...chat,
    }),
    [
      isOpen,
      searchQuery,
      openingConversation,
      openConversationError,
      retryOpenConversation,
      openChatWithShop,
      currentUserId,
      chat,
    ]
  );

  return <BuyerChatContext.Provider value={value}>{children}</BuyerChatContext.Provider>;
}

BuyerChatProvider.propTypes = {
  children: PropTypes.node.isRequired,
};

export default BuyerChatProvider;
