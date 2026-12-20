import { useCallback, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { useAuth } from '../../auth/hooks/useAuth';
import { useChatRoom } from '../../../../../../shared/utils/useChatRoom';
import { resolveShopConversationParticipantId } from '../../../../../../shared/utils/message.api';
import { BuyerChatContext } from './buyerChatContext';

export function BuyerChatProvider({ children }) {
  const { user, openAuthModal } = useAuth();
  const currentUserId = user?.id || user?.user_id || null;
  const [isOpen, setIsOpen] = useState(false);

  const chat = useChatRoom({
    enabled: Boolean(currentUserId),
    currentUserId,
  });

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

      const existing = chat.conversations.find((c) => {
        const sameShop = c.shop?.shop_id === String(shopId);
        if (!sameShop) return false;
        if (contextType === 'ORDER' && contextId) {
          return c.type === 'ORDER_CONTEXT' && c.context?.id === String(contextId);
        }
        return c.type === 'BUYER_SELLER';
      });
      if (existing) {
        chat.setActiveConversationId(existing.conversation_id);
        return existing;
      }

      const participantId = resolveShopConversationParticipantId({
        shopId,
        sellerUserId,
      });
      if (!participantId) return null;

      const convType = contextType === 'ORDER' && contextId ? 'ORDER_CONTEXT' : 'BUYER_SELLER';
      try {
        return await chat.openOrCreateConversation({
          type: convType,
          participant_user_ids: [participantId],
          shop_id: String(shopId),
          shop_name: shopName,
          ...(contextType && contextId
            ? {
                context_type: contextType,
                context_id: String(contextId),
                context_label: contextLabel || undefined,
              }
            : {}),
        });
      } catch {
        return null;
      }
    },
    [currentUserId, openAuthModal, chat]
  );

  const value = useMemo(
    () => ({
      isOpen,
      setIsOpen,
      openChatWithShop,
      currentUserId,
      ...chat,
    }),
    [isOpen, openChatWithShop, currentUserId, chat]
  );

  return <BuyerChatContext.Provider value={value}>{children}</BuyerChatContext.Provider>;
}

BuyerChatProvider.propTypes = {
  children: PropTypes.node.isRequired,
};

export default BuyerChatProvider;
