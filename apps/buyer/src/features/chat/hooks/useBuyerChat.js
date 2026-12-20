import { useContext } from 'react';
import { BuyerChatContext } from '../contexts/buyerChatContext';

export function useBuyerChat() {
  return useContext(BuyerChatContext);
}

export default useBuyerChat;
