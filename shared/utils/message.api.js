import defaultApiClient, {
  isMockMode as defaultIsMockMode,
} from './api-client';
import { createMessageApi as createCoreMessageApi } from './message.core.js';

export {
  MESSAGE_ALLOWED_MIME_TYPES,
  MESSAGE_EDIT_WINDOW_MS,
  MESSAGE_MAX_ATTACHMENTS,
  MESSAGE_MAX_ATTACHMENT_BYTES,
  MESSAGE_MAX_BODY_LENGTH,
  computeSha256Hex,
  formatAttachmentMeta,
  formatAttachmentSize,
  formatMessageDateSeparator,
  formatMessageFullDateTime,
  formatMessageTime,
  generateMessageIdempotencyKey,
  getConversationContextPrefix,
  getConversationReadOnlyMeta,
  getMessageDateKey,
  isMessageEditable,
  mergeMessagesBySequence,
  resolveShopConversationParticipantId,
} from './message.core.js';

export function createMessageApi({
  apiClient = defaultApiClient,
  isMockMode = defaultIsMockMode,
  getCurrentUserId = () => null,
} = {}) {
  return createCoreMessageApi({ apiClient, isMockMode, getCurrentUserId });
}

export const messageApi = createMessageApi({
  getCurrentUserId: () => {
    if (typeof localStorage === 'undefined') return null;
    try {
      const user = JSON.parse(localStorage.getItem('taca_user') || 'null');
      return user?.id || user?.user_id || null;
    } catch {
      return null;
    }
  },
});

export default messageApi;
