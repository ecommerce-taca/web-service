import { Platform } from 'react-native';
import { File as ExpoFile } from 'expo-file-system';
import { sha256Bytes } from '../../../../../shared/utils/file-hash';
import {
  MESSAGE_ALLOWED_MIME_TYPES,
  MESSAGE_MAX_ATTACHMENTS,
  MESSAGE_MAX_ATTACHMENT_BYTES,
  MESSAGE_MAX_BODY_LENGTH,
  createMessageApi,
  formatAttachmentMeta,
  formatMessageDateSeparator,
  formatMessageTime,
  generateMessageIdempotencyKey,
  getConversationContextPrefix,
  getConversationReadOnlyMeta,
  getMessageDateKey,
  isMessageEditable,
  mergeMessagesBySequence,
  resolveShopConversationParticipantId,
} from '../../../../../shared/utils/message.core';
import { MessageWsClient } from '../../../../../shared/utils/message-ws.client';
import { apiClient, isMockMode } from '../../../lib/api';
import { tokenStorage } from '../../../lib/storage';

const DEFAULT_MOBILE_WS_URL =
  Platform.OS === 'android'
    ? 'ws://10.0.2.2:8090/ws/messages'
    : 'ws://localhost:8090/ws/messages';

const EXT_TO_MIME = Object.freeze({
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  txt: 'text/plain',
});

let cachedMobileUserId = null;

export const setMobileMessageCurrentUserId = (userId) => {
  cachedMobileUserId = userId ? String(userId) : null;
};

export const resolveMobileAssetMimeType = (asset = {}) => {
  const rawMime = String(asset.mimeType || asset.file?.type || '').trim().toLowerCase();
  if (rawMime === 'image/jpg') return 'image/jpeg';
  if (MESSAGE_ALLOWED_MIME_TYPES[rawMime]) return rawMime;

  const candidateName = String(asset.fileName || asset.name || asset.uri || '').split('?')[0];
  const ext = candidateName.includes('.') ? candidateName.split('.').pop().toLowerCase() : '';
  return EXT_TO_MIME[ext] || rawMime;
};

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
    refreshAccessToken:
      typeof apiClient?.refreshAccessToken === 'function'
        ? (failedToken) => apiClient.refreshAccessToken(failedToken)
        : null,
  });

export const mobileMessageApi = createMessageApi({
  apiClient,
  isMockMode,
  getCurrentUserId: () => cachedMobileUserId,
});

/**
 * Tải tệp đính kèm từ Expo ImagePicker / DocumentPicker theo đúng luồng 3 bước SHA-256 của BE.
 */
export const uploadMobileAttachment = async (conversationId, asset, { signal } = {}) => {
  if (!conversationId || !asset) {
    throw new Error('Thiếu tệp đính kèm để tải lên.');
  }

  const contentType = resolveMobileAssetMimeType(asset);
  const displayName = asset.fileName || asset.name || 'Tệp đính kèm';

  if (asset.file) {
    const uploaded = await mobileMessageApi.uploadAttachmentFlow(conversationId, {
      file: asset.file,
      contentType,
      sizeBytes: asset.file.size ?? asset.fileSize ?? asset.size,
      signal,
    });
    return {
      ...uploaded,
      name: displayName,
      previewUri: asset.uri || uploaded?.url || '',
    };
  }

  if (!asset.uri) {
    throw new Error('Không thể đọc đường dẫn tệp đính kèm.');
  }

  const fileRes = await fetch(asset.uri);
  if (!fileRes.ok) {
    throw new Error('Không thể đọc dữ liệu tệp từ thiết bị.');
  }

  // Trên React Native (iOS/Android), Blob.arrayBuffer() & FileReader.readAsArrayBuffer chưa được hỗ trợ;
  // đọc bytes trực tiếp qua expo-file-system để tính SHA-256 chuẩn FIPS 180-4 trước khi upload.
  let computedSha256 = '';
  let byteLength = 0;
  if (Platform.OS !== 'web') {
    try {
      const nativeFile = new ExpoFile(asset.uri);
      const bytes = await nativeFile.bytes();
      if (bytes && bytes.length > 0) {
        byteLength = bytes.length;
        computedSha256 = sha256Bytes(bytes);
      }
    } catch {
      // Fallback sang Response.arrayBuffer() nếu runtime hỗ trợ
    }
  }
  if (!computedSha256 && typeof fileRes.clone === 'function') {
    try {
      const buf = await fileRes.clone().arrayBuffer();
      if (buf && buf.byteLength > 0) {
        byteLength = buf.byteLength;
        computedSha256 = sha256Bytes(new Uint8Array(buf));
      }
    } catch {
      // Để uploadAttachmentFlow dùng fallback mặc định trên Web
    }
  }

  const blob = await fileRes.blob();
  const resolvedSize = Number(byteLength || blob.size || asset.fileSize || asset.size || 0);

  let uploaded;
  try {
    uploaded = await mobileMessageApi.uploadAttachmentFlow(conversationId, {
      file: blob,
      contentType,
      sizeBytes: resolvedSize,
      ...(computedSha256 ? { sha256: computedSha256 } : {}),
      signal,
    });
  } finally {
    if (typeof blob?.close === 'function') {
      blob.close();
    }
  }

  return {
    ...uploaded,
    name: displayName,
    previewUri: asset.uri || uploaded?.url || '',
  };
};

export {
  MESSAGE_ALLOWED_MIME_TYPES,
  MESSAGE_MAX_ATTACHMENTS,
  MESSAGE_MAX_ATTACHMENT_BYTES,
  MESSAGE_MAX_BODY_LENGTH,
  formatAttachmentMeta,
  formatMessageDateSeparator,
  formatMessageTime,
  generateMessageIdempotencyKey,
  getConversationContextPrefix,
  getConversationReadOnlyMeta,
  getMessageDateKey,
  isMessageEditable,
  mergeMessagesBySequence,
  resolveShopConversationParticipantId,
};

export default mobileMessageApi;
