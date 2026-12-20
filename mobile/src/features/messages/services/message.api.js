import { Platform } from 'react-native';
import {
  createMessageApi,
  generateMessageIdempotencyKey,
  isMessageEditable,
  resolveShopConversationParticipantId,
} from '../../../../../shared/utils/message.api';
import { MessageWsClient } from '../../../../../shared/utils/message-ws.client';
import { apiClient, isMockMode } from '../../../lib/api';
import { tokenStorage } from '../../../lib/storage';

const DEFAULT_MOBILE_WS_URL =
  Platform.OS === 'android'
    ? 'ws://10.0.2.2:8090/ws/messages'
    : 'ws://localhost:8090/ws/messages';

export const resolveMobileWsUrl = () => {
  const configuredWs = process.env.EXPO_PUBLIC_WS_URL;
  if (configuredWs && String(configuredWs).trim()) {
    return String(configuredWs).trim();
  }
  const apiUrl = process.env.EXPO_PUBLIC_API_URL;
  if (apiUrl && String(apiUrl).trim()) {
    try {
      const parsed = new URL(String(apiUrl).trim());
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${parsed.host}/ws/messages`;
    } catch {
      return DEFAULT_MOBILE_WS_URL;
    }
  }
  return DEFAULT_MOBILE_WS_URL;
};

export const createMobileMessageWsClient = () =>
  new MessageWsClient({
    getWsUrl: resolveMobileWsUrl,
    getAccessToken: () => tokenStorage.getAccessToken(),
  });

export const mobileMessageApi = createMessageApi({
  apiClient,
  isMockMode,
});

export {
  generateMessageIdempotencyKey,
  isMessageEditable,
  resolveShopConversationParticipantId,
};

export default mobileMessageApi;
