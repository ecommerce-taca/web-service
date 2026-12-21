import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const useChatRoomSource = fs.readFileSync(
  path.join(repoRoot, 'shared/utils/useChatRoom.js'),
  'utf8'
);
const buyerChatSource = fs.readFileSync(
  path.join(repoRoot, 'apps/buyer/src/features/chat/components/BuyerFloatingChatWidget.jsx'),
  'utf8'
);
const sellerChatSource = fs.readFileSync(
  path.join(repoRoot, 'apps/seller/src/features/messages/pages/SellerMessagesPage.jsx'),
  'utf8'
);

describe('Message Recall Loading State & Concurrency Guards', () => {
  it('useChatRoom tracks per-message deletingMessageIds and blocks duplicate in-flight recall requests', () => {
    assert.match(useChatRoomSource, /const \[deletingMessageIds, setDeletingMessageIds\] = useState\(\{\}\);/);
    assert.match(useChatRoomSource, /const deletingIdsRef = useRef\(new Set\(\)\);/);
    assert.match(useChatRoomSource, /const isMountedRef = useRef\(true\);/);
    assert.match(useChatRoomSource, /if \(deletingIdsRef\.current\.has\(messageId\)\) return null;/);
    assert.match(
      useChatRoomSource,
      /deletingIdsRef\.current\.add\(messageId\);\s*setDeletingMessageIds/
    );
    assert.match(
      useChatRoomSource,
      /isDeletingMessage:\s*\(messageId\)\s*=>\s*Boolean\(messageId && deletingMessageIds\[messageId\]\)/
    );
  });

  it('useChatRoom guards conversation switch and unmount when recall resolves or fails', () => {
    const startIdx = useChatRoomSource.indexOf('const deleteMessage = useCallback(');
    const endIdx = useChatRoomSource.indexOf('const notifyTyping = useCallback(');
    assert.ok(startIdx > 0 && endIdx > startIdx);
    const body = useChatRoomSource.slice(startIdx, endIdx);

    assert.match(body, /const targetConvId = message\.conversation_id \|\| activeConvRef\.current;/);
    assert.match(body, /if \(!isMountedRef\.current\) return deleted \|\| null;/);
    assert.match(body, /if \(targetConvId === activeConvRef\.current\)/);
    assert.match(body, /deleted:\s*true,\s*body:\s*null,\s*attachments:\s*\[\]/);
    assert.match(body, /if \(isMountedRef\.current && targetConvId === activeConvRef\.current\)/);
    assert.match(body, /options\?\.onError\?\.\(safeMsg, err\);/);
    assert.match(body, /deletingIdsRef\.current\.delete\(messageId\);/);
  });

  it('BuyerFloatingChatWidget renders immediate spinner, Đang thu hồi..., disabled controls, and toast on error', () => {
    assert.match(buyerChatSource, /import \{ useToast \} from '@taca\/ui-components';/);
    assert.match(buyerChatSource, /if \(!msgId \|\| isDeletingMsg\(msgId\)\) return;/);
    assert.match(buyerChatSource, /toast\?\.error\?\.\(errMsg\);/);
    assert.match(buyerChatSource, /deletingThis \? 'Đang thu hồi\.\.\.' : 'Xác nhận thu hồi'/);
    assert.match(buyerChatSource, /<Loader2 className="w-3 h-3 animate-spin shrink-0"/);
    assert.match(buyerChatSource, /aria-busy=\{deletingThis \|\| undefined\}/);
    assert.match(buyerChatSource, /disabled=\{deletingThis\}/);
  });

  it('SellerMessagesPage renders immediate spinner, Đang thu hồi..., disabled controls, Escape guard, and toast on error', () => {
    assert.match(sellerChatSource, /import \{ useToast \} from '@taca\/ui-components';/);
    assert.match(sellerChatSource, /if \(!msgId \|\| isDeletingMsg\(msgId\)\) return;/);
    assert.match(sellerChatSource, /toast\?\.error\?\.\(errMsg\);/);
    assert.match(sellerChatSource, /deletingThis \? 'Đang thu hồi\.\.\.' : 'Xác nhận thu hồi'/);
    assert.match(sellerChatSource, /<Loader2 className="w-3 h-3 animate-spin shrink-0"/);
    assert.match(sellerChatSource, /aria-busy=\{deletingThis \|\| undefined\}/);
    assert.match(sellerChatSource, /if \(!chat\.isDeletingMessage\?\.\(confirmDeleteId\)\)/);
  });
});
