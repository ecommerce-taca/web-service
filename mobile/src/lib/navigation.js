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
