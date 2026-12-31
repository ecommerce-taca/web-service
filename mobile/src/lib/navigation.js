/**
 * Điều hướng quay lại an toàn cho màn hình có thể mở qua deep-link / Cold Start.
 * Nếu stack rỗng (router.canGoBack() === false), chuyển về fallback thay vì gây nút Back chết.
 */
export const safeGoBack = (router, fallback = '/(tabs)') => {
  if (router?.canGoBack?.()) {
    router.back();
    return;
  }
  router?.replace?.(fallback);
};

/**
 * Đóng toàn bộ modal stack xác thực sau khi đăng nhập/đăng ký thành công,
 * giữ nguyên màn hình trước đó (VD: PDP) nếu đi qua AuthGateModal.
 */
export const dismissAuthModal = (router, fallback = '/(tabs)') => {
  if (typeof router?.dismissAll === 'function' && router?.canDismiss?.()) {
    router.dismissAll();
    return;
  }
  if (router?.canGoBack?.()) {
    router.back();
    return;
  }
  router?.replace?.(fallback);
};
