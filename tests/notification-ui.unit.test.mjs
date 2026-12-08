import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const esbuild = require('../apps/buyer/node_modules/esbuild');

// Transform .jsx files in shared/ui-components on the fly for Node test runner
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      context.parentURL &&
      !context.parentURL.includes('node_modules') &&
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.(js|jsx|mjs|json|cjs)$/.test(specifier)
    ) {
      const jsCandidate = new URL(`${specifier}.js`, context.parentURL);
      if (fs.existsSync(fileURLToPath(jsCandidate))) {
        return nextResolve(`${specifier}.js`, context);
      }
      const jsxCandidate = new URL(`${specifier}.jsx`, context.parentURL);
      if (fs.existsSync(fileURLToPath(jsxCandidate))) {
        return nextResolve(`${specifier}.jsx`, context);
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.jsx')) {
      const source = fs.readFileSync(fileURLToPath(url), 'utf8');
      const transformed = esbuild.transformSync(source, {
        loader: 'jsx',
        jsx: 'automatic',
        format: 'esm',
      });
      return { format: 'module', shortCircuit: true, source: transformed.code };
    }
    return nextLoad(url, context);
  },
});

const { getGlobalToastStore, TOAST_TYPES } = await import(
  '../shared/ui-components/src/components/toastStore.js'
);
const { default: ToastProvider } = await import(
  '../shared/ui-components/src/components/ToastProvider.jsx'
);
const { useToast } = await import('../shared/ui-components/src/components/useToast.js');
const { default: AlertBanner } = await import(
  '../shared/ui-components/src/components/AlertBanner.jsx'
);
const { default: ConfirmDialog } = await import(
  '../shared/ui-components/src/components/ConfirmDialog.jsx'
);

describe('Notification UI Foundation', () => {
  beforeEach(() => {
    getGlobalToastStore().clear();
  });

  it('Toast store supports success/error/warning/info, deduplication, manual dismiss, and auto-dismiss', async () => {
    const store = getGlobalToastStore();

    const id1 = store.add({ type: TOAST_TYPES.SUCCESS, title: 'Thành công', message: 'Đã lưu thay đổi', duration: 0 });
    const id2 = store.add({ type: TOAST_TYPES.ERROR, message: 'Có lỗi xảy ra', duration: 0 });
    const id3 = store.add({ type: TOAST_TYPES.WARNING, message: 'Cảnh báo tồn kho', duration: 0 });
    const id4 = store.add({ type: TOAST_TYPES.INFO, message: 'Thông tin mới', duration: 0 });

    // Duplicate toast should return existing id without adding a duplicate entry
    const dupId = store.add({ type: TOAST_TYPES.ERROR, message: 'Có lỗi xảy ra', duration: 0 });
    assert.equal(dupId, id2);
    assert.equal(store.getSnapshot().toasts.length, 4);

    // Manual dismiss
    store.dismiss(id1);
    assert.equal(store.getSnapshot().toasts.length, 3);
    assert.ok(id3 && id4);

    // Auto-dismiss
    store.add({ type: TOAST_TYPES.INFO, message: 'Tự đóng', duration: 20 });
    assert.equal(store.getSnapshot().toasts.length, 4);
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(store.getSnapshot().toasts.length, 3);
  });

  it('Coordinates single owner across Shell and Remote ToastProviders to prevent duplicate viewports', () => {
    const store = getGlobalToastStore();
    const unregisterShell = store.registerProvider('shell-provider');
    const unregisterRemote = store.registerProvider('buyer-remote-provider');

    assert.equal(store.getSnapshot().ownerId, 'shell-provider');

    // When Shell unmounts, remote becomes owner for standalone/fallback
    unregisterShell();
    assert.equal(store.getSnapshot().ownerId, 'buyer-remote-provider');

    unregisterRemote();
    assert.equal(store.getSnapshot().ownerId, null);
  });

  it('useToast hook works standalone without throwing and renders ToastProvider notifications', () => {
    let api = null;
    function Probe() {
      api = useToast();
      return React.createElement('div', null, 'probe');
    }

    // Works even when rendered standalone
    const htmlBefore = renderToStaticMarkup(
      React.createElement(ToastProvider, null, React.createElement(Probe))
    );
    assert.match(htmlBefore, /probe/);
    assert.ok(api);

    api.toast.success('Cập nhật thành công', { duration: 0 });
    api.toast.error('Không thể kết nối', { duration: 0 });

    const snapshot = getGlobalToastStore().getSnapshot();
    assert.equal(snapshot.toasts.length, 2);
    assert.equal(snapshot.toasts[0].type, 'success');
    assert.equal(snapshot.toasts[1].type, 'error');
  });

  it('AlertBanner renders all 4 variants with accessible roles and dismiss button', () => {
    for (const variant of ['error', 'warning', 'success', 'info']) {
      const html = renderToStaticMarkup(
        React.createElement(AlertBanner, {
          variant,
          title: `Title ${variant}`,
          message: `Body ${variant}`,
          onDismiss: () => {},
        })
      );
      const expectedRole = variant === 'error' || variant === 'warning' ? 'role="alert"' : 'role="status"';
      assert.ok(html.includes(expectedRole), `Expected ${expectedRole} for ${variant}`);
      assert.match(html, new RegExp(`Title ${variant}`));
      assert.match(html, new RegExp(`Body ${variant}`));
      assert.match(html, /aria-label="Đóng cảnh báo"/);
    }
  });

  it('ConfirmDialog supports both unified props and legacy Seller props', () => {
    const unifiedHtml = renderToStaticMarkup(
      React.createElement(ConfirmDialog, {
        isOpen: true,
        onClose: () => {},
        onConfirm: () => {},
        title: 'Xóa tài liệu',
        description: 'Mô tả chuẩn',
        tone: 'danger',
      })
    );
    assert.match(unifiedHtml, /Xóa tài liệu/);
    assert.match(unifiedHtml, /Mô tả chuẩn/);

    const legacyHtml = renderToStaticMarkup(
      React.createElement(ConfirmDialog, {
        isOpen: true,
        onCancel: () => {},
        onConfirm: () => {},
        title: 'Lưu trữ sản phẩm',
        message: 'Mô tả legacy',
        confirmVariant: 'danger',
      })
    );
    assert.match(legacyHtml, /Lưu trữ sản phẩm/);
    assert.match(legacyHtml, /Mô tả legacy/);
  });
});
