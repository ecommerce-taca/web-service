import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertCircle,
  ChevronLeft,
  Edit3,
  Star,
  Trash2,
  X,
} from 'lucide-react-native';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../src/components/ui';
import { accountListsApi } from '../../src/features/account/services/account-lists.api';
import { orderApi } from '../../src/features/orders/services/order.api';
import { isWithinReviewEditWindow } from '../../src/features/account/services/account-mapper';
import { showAlert } from '../../src/lib/alert';
import { getSafeErrorMessage } from '../../src/lib/api';
import { formatDateVi } from '../../src/lib/format';
import { safeGoBack } from '../../src/lib/navigation';
import { useAuth } from '../../src/providers/AuthProvider';
import { getUserScopeKey } from '../../src/providers/auth-session';

export default function MyReviewsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const userScopeKey = getUserScopeKey(user);

  const [activeTab, setActiveTab] = useState('submitted'); // 'submitted' | 'pending'
  const [editingReview, setEditingReview] = useState(null);
  const [editRating, setEditRating] = useState(5);
  const [editComment, setEditComment] = useState('');
  const [editError, setEditError] = useState('');

  const {
    data: reviews = [],
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['account', 'my-reviews', userScopeKey],
    queryFn: () => accountListsApi.getMyReviews(),
    enabled: Boolean(user),
  });

  const {
    data: deliveredOrdersRes,
    isLoading: isLoadingDelivered,
    isRefetching: isRefetchingDelivered,
    isError: isDeliveredError,
    error: deliveredError,
    refetch: refetchDelivered,
  } = useQuery({
    queryKey: ['account', 'pending-review-orders', userScopeKey],
    queryFn: async () => {
      const res = await orderApi.getOrders({ status: 'DELIVERED', page: 1, size: 20 });
      const rawList = Array.isArray(res?.items) ? res.items : [];
      // Live GET /orders trả summary (items: []) — hydrate tối đa 12 đơn (concurrency 4) để lọc chính xác đơn đã đánh giá
      const needsHydrate = rawList.filter(
        (o) => o?.id && (!Array.isArray(o.items) || o.items.length === 0)
      );
      if (needsHydrate.length === 0) return res;

      const toHydrate = needsHydrate.slice(0, 12);
      const detailById = new Map();
      const BATCH_SIZE = 4;
      for (let i = 0; i < toHydrate.length; i += BATCH_SIZE) {
        const chunk = toHydrate.slice(i, i + BATCH_SIZE);
        const settled = await Promise.allSettled(
          chunk.map((o) => orderApi.getOrderDetail(o.id))
        );
        settled.forEach((entry, idx) => {
          if (entry.status === 'fulfilled' && entry.value) {
            detailById.set(String(chunk[idx].id), entry.value);
          }
        });
      }

      return {
        ...res,
        items: rawList.map((o) => detailById.get(String(o.id)) || o),
      };
    },
    enabled: Boolean(user) && activeTab === 'pending',
  });

  const deliveredOrders = useMemo(() => {
    const rawOrders = Array.isArray(deliveredOrdersRes?.items)
      ? deliveredOrdersRes.items
      : [];
    if (!Array.isArray(reviews) || reviews.length === 0) return rawOrders;
    return rawOrders.filter((order) => {
      const orderId = String(order?.id || '');
      const orderReviews = reviews.filter((rv) => String(rv?.order_id || '') === orderId);
      if (orderReviews.length === 0) return true;
      const orderItems = Array.isArray(order?.items) ? order.items : [];
      if (orderItems.length === 0) return true;
      return orderItems.some(
        (it) =>
          !orderReviews.some((rv) => {
            const rvPid = String(rv?.product_id || '');
            const itPid = String(it?.productId || it?.product_id || '');
            if (rvPid && itPid && rvPid !== itPid) return false;
            const rvSku = String(rv?.sku_id || '');
            const itSku = String(it?.skuId || it?.sku_id || '');
            if (rvSku && itSku) return rvSku === itSku;
            return Boolean(rvPid && itPid && rvPid === itPid);
          })
      );
    });
  }, [deliveredOrdersRes, reviews]);

  const updateMutation = useMutation({
    mutationFn: ({ reviewId, version, rating, comment }) =>
      accountListsApi.updateReview(reviewId, { version, rating, comment }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ['account', 'my-reviews'] });
      queryClient.invalidateQueries({ queryKey: ['product', 'reviews'] });
      if (vars?.productId) {
        queryClient.invalidateQueries({ queryKey: ['product', 'detail', String(vars.productId)] });
      }
      setEditingReview(null);
      setEditError('');
    },
    onError: (err) => {
      const status = Number(err?.response?.status ?? err?.status ?? 0);
      const errCode = err?.response?.data?.error?.code || err?.response?.data?.code;
      if (status === 404 || errCode === 'REVIEW_NOT_FOUND') {
        queryClient.invalidateQueries({ queryKey: ['account', 'my-reviews'] });
        setEditingReview(null);
        showAlert(
          'Đánh giá không còn tồn tại',
          'Đánh giá này đã bị xóa trước đó nên đã được gỡ khỏi danh sách.'
        );
        return;
      }
      if (errCode === 'REVIEW_EDIT_EXPIRED') {
        queryClient.invalidateQueries({ queryKey: ['account', 'my-reviews'] });
        setEditingReview(null);
        showAlert(
          'Đã quá hạn chỉnh sửa',
          'Đánh giá này đã quá thời hạn chỉnh sửa 30 ngày.'
        );
        return;
      }
      if (status === 409 || errCode === 'REVIEW_VERSION_CONFLICT') {
        queryClient
          .fetchQuery({
            queryKey: ['account', 'my-reviews', userScopeKey],
            queryFn: () => accountListsApi.getMyReviews(),
            staleTime: 0,
          })
          .then((freshList) => {
            if (!Array.isArray(freshList)) return;
            setEditingReview((prev) => {
              if (!prev) return null;
              const latest = freshList.find(
                (r) => String(r?.review_id || '') === String(prev.review_id || '')
              );
              return latest ? { ...prev, ...latest } : null;
            });
          })
          .catch(() => {
            queryClient.invalidateQueries({ queryKey: ['account', 'my-reviews'] });
          });
      }
      setEditError(
        getSafeErrorMessage(
          err,
          'Không thể cập nhật đánh giá (có thể đã quá 30 ngày hoặc phiên bản cũ).'
        )
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: ({ reviewId, version }) =>
      accountListsApi.deleteReview(reviewId, { version }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ['account', 'my-reviews'] });
      queryClient.invalidateQueries({ queryKey: ['product', 'reviews'] });
      if (vars?.productId) {
        queryClient.invalidateQueries({ queryKey: ['product', 'detail', String(vars.productId)] });
      }
    },
    onError: (err) => {
      const status = Number(err?.response?.status ?? err?.status ?? 0);
      const errCode = err?.response?.data?.error?.code || err?.response?.data?.code;
      if (
        status === 404 ||
        status === 409 ||
        errCode === 'REVIEW_NOT_FOUND' ||
        errCode === 'REVIEW_VERSION_CONFLICT'
      ) {
        queryClient.invalidateQueries({ queryKey: ['account', 'my-reviews'] });
      }
      showAlert(
        'Không thể xóa đánh giá',
        getSafeErrorMessage(err, 'Không thể xóa đánh giá lúc này. Vui lòng thử lại.')
      );
    },
  });

  const openEditModal = (review) => {
    setEditError('');
    setEditingReview(review);
    setEditRating(Number(review.rating || 5));
    setEditComment(review.comment || '');
  };

  const handleDelete = (review) => {
    const confirmMsg =
      'Bạn chắc chắn muốn xóa đánh giá này? Hành động không thể hoàn tác.';
    const runDelete = () =>
      deleteMutation.mutate({
        reviewId: review.review_id,
        productId: review.product_id,
        version: review.version || 1,
      });

    if (
      Platform.OS === 'web' &&
      typeof window !== 'undefined' &&
      typeof window.confirm === 'function'
    ) {
      if (window.confirm(confirmMsg)) {
        runDelete();
      }
      return;
    }

    Alert.alert('Xóa đánh giá', confirmMsg, [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Xóa',
        style: 'destructive',
        onPress: runDelete,
      },
    ]);
  };

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top', 'bottom']}>
      <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
        <Pressable
          onPress={() => safeGoBack(router)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
          className="h-11 w-11 items-center justify-center rounded-control"
        >
          <ChevronLeft size={22} color="#0F172A" />
        </Pressable>
        <Text className="text-base font-bold text-taca-text-main">
          Đánh giá của tôi
        </Text>
        <View className="w-11" />
      </View>

      {user ? (
        <View className="flex-row border-b border-taca-border bg-white px-3">
          {[
            { id: 'submitted', label: `Đã đánh giá (${reviews.length})` },
            { id: 'pending', label: 'Chờ đánh giá' },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <Pressable
                key={tab.id}
                onPress={() => setActiveTab(tab.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                className={`flex-1 items-center border-b-2 py-3 ${
                  active ? 'border-taca-buyer' : 'border-transparent'
                }`}
              >
                <Text
                  className={`text-xs font-bold ${
                    active ? 'text-taca-buyer' : 'text-taca-text-muted'
                  }`}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {!user ? (
        <EmptyState
          icon={<Star size={26} color="#D97706" />}
          title="Đăng nhập để xem đánh giá của bạn"
          description="Vui lòng đăng nhập tài khoản Taca để xem và chỉnh sửa các đánh giá bạn đã gửi."
          actionLabel="Đăng nhập ngay"
          onAction={() => router.push('/(auth)/login')}
        />
      ) : activeTab === 'pending' ? (
        isLoadingDelivered ? (
          <LoadingState message="Đang tải các đơn hàng đã giao..." />
        ) : isDeliveredError ? (
          <ErrorState
            title="Không thể tải đơn chờ đánh giá"
            message={getSafeErrorMessage(deliveredError, 'Vui lòng thử lại sau.')}
            onRetry={refetchDelivered}
          />
        ) : deliveredOrders.length === 0 ? (
          <EmptyState
            icon={<Star size={26} color="#D97706" />}
            title="Chưa có đơn hàng chờ đánh giá"
            description="Các đơn hàng đã giao thành công sẽ xuất hiện tại đây để bạn đánh giá sản phẩm."
            actionLabel="Xem đơn hàng của tôi"
            onAction={() => router.push('/(tabs)/orders')}
          />
        ) : (
          <FlatList
            className="flex-1"
            data={deliveredOrders}
            keyExtractor={(order) => String(order.id)}
            contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
            refreshControl={
              <RefreshControl
                refreshing={isRefetchingDelivered}
                onRefresh={refetchDelivered}
                tintColor="#0068A0"
                colors={['#0068A0']}
              />
            }
            renderItem={({ item: order }) => (
              <View className="flex-row items-center justify-between gap-3 rounded-card border border-taca-border bg-white p-4">
                <View className="flex-1">
                  <Text numberOfLines={1} className="text-sm font-bold text-taca-text-main">
                    {order.orderNumber ? `Đơn hàng #${order.orderNumber}` : 'Đơn hàng đã giao'}
                  </Text>
                  <Text className="mt-1 text-xs text-taca-text-muted">
                    Mở chi tiết đơn hàng để chọn sản phẩm viết đánh giá.
                  </Text>
                </View>
                <Button
                  title="Đánh giá"
                  size="sm"
                  variant="outline"
                  onPress={() => router.push(`/account/order/${order.id}`)}
                />
              </View>
            )}
          />
        )
      ) : isLoading ? (
        <LoadingState message="Đang tải đánh giá của bạn..." />
      ) : isError ? (
        <ErrorState
          title="Không thể tải đánh giá"
          message={getSafeErrorMessage(error, 'Vui lòng thử lại sau.')}
          onRetry={refetch}
        />
      ) : reviews.length === 0 ? (
        <EmptyState
          icon={<Star size={26} color="#D97706" />}
          title="Bạn chưa gửi đánh giá nào"
          description="Sau khi nhận đơn hàng thành công, bạn có thể viết và chỉnh sửa đánh giá trong vòng 30 ngày."
          actionLabel="Khám phá sản phẩm"
          onAction={() => router.replace('/(tabs)')}
        />
      ) : (
        <FlatList
          className="flex-1"
          data={reviews}
          keyExtractor={(review) => String(review.review_id)}
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={refetch}
              tintColor="#0068A0"
              colors={['#0068A0']}
            />
          }
          renderItem={({ item: review }) => {
            const canEdit = isWithinReviewEditWindow(review.created_at);
            return (
              <View className="rounded-card border border-taca-border bg-white p-4">
                <View className="flex-row items-start justify-between gap-2">
                  <Pressable
                    disabled={!review.product_id}
                    onPress={() =>
                      review.product_id && router.push(`/product/${review.product_id}`)
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`Xem sản phẩm ${review.product_name || 'đã mua'}`}
                    className="flex-1"
                  >
                    <Text
                      numberOfLines={2}
                      className="text-sm font-bold text-taca-text-main"
                    >
                      {review.product_name || 'Sản phẩm đã mua'}
                    </Text>
                    {review.variant_label ? (
                      <Text className="mt-0.5 text-xs text-taca-text-muted">
                        Phân loại: {review.variant_label}
                      </Text>
                    ) : null}
                  </Pressable>

                  <View className="flex-row items-center gap-1">
                    {canEdit ? (
                      <Pressable
                        onPress={() => openEditModal(review)}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel="Sửa đánh giá"
                        className="h-9 w-9 items-center justify-center rounded-control bg-taca-surface"
                      >
                        <Edit3 size={16} color="#0068A0" />
                      </Pressable>
                    ) : null}
                    <Pressable
                      onPress={() => handleDelete(review)}
                      disabled={deleteMutation.isPending}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Xóa đánh giá"
                      className="h-9 w-9 items-center justify-center rounded-control bg-rose-50"
                    >
                      <Trash2 size={16} color="#E11D48" />
                    </Pressable>
                  </View>
                </View>

                <View className="mt-2.5 flex-row items-center gap-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star
                      key={star}
                      size={15}
                      color={star <= Number(review.rating) ? '#F59E0B' : '#CBD5E1'}
                      fill={star <= Number(review.rating) ? '#F59E0B' : 'transparent'}
                    />
                  ))}
                  <Text className="ml-2 text-xs text-taca-text-muted">
                    {formatDateVi(review.created_at)}
                  </Text>
                  {review.edited_at ? (
                    <Badge label="Đã chỉnh sửa" variant="neutral" />
                  ) : null}
                </View>

                {review.comment ? (
                  <Text className="mt-2 text-xs leading-5 text-taca-text-main">
                    {review.comment}
                  </Text>
                ) : null}

                {Array.isArray(review.media) && review.media.length > 0 ? (
                  <View className="mt-2.5 flex-row flex-wrap gap-2">
                    {review.media.map((m, mIdx) => {
                      const uri = typeof m === 'string' ? m : m?.url || '';
                      if (!uri) return null;
                      return (
                        <View
                          key={`${uri}-${mIdx}`}
                          className="h-16 w-16 overflow-hidden rounded-control bg-slate-100"
                        >
                          <Image
                            source={{ uri }}
                            style={{ width: '100%', height: '100%' }}
                            contentFit="cover"
                          />
                        </View>
                      );
                    })}
                  </View>
                ) : null}

                {review.seller_reply ? (
                  <View className="mt-2.5 rounded-control border border-taca-border bg-taca-surface p-2.5">
                    <Text className="text-[11px] font-bold text-taca-buyer">
                      Phản hồi từ gian hàng
                    </Text>
                    <Text className="mt-1 text-xs leading-4 text-taca-text-main">
                      {typeof review.seller_reply === 'string'
                        ? review.seller_reply
                        : review.seller_reply.content || ''}
                    </Text>
                  </View>
                ) : null}
              </View>
            );
          }}
        />
      )}

      {/* Edit Review Modal */}
      <Modal
        visible={Boolean(editingReview)}
        animationType="slide"
        transparent
        onRequestClose={() => setEditingReview(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          className="flex-1 justify-end bg-black/40"
        >
          <Pressable
            className="flex-1"
            accessibilityRole="button"
            accessibilityLabel="Đóng hộp chỉnh sửa đánh giá"
            onPress={() => setEditingReview(null)}
          />
          <SafeAreaView
            edges={['bottom']}
            className="max-h-[85%] rounded-t-2xl bg-white px-4 pb-6 pt-4"
          >
            <View className="flex-row items-center justify-between border-b border-taca-border pb-3">
              <Text className="text-base font-bold text-taca-text-main">
                Chỉnh sửa đánh giá
              </Text>
              <Pressable
                onPress={() => setEditingReview(null)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Đóng"
                className="h-9 w-9 items-center justify-center rounded-control bg-taca-surface"
              >
                <X size={18} color="#475569" />
              </Pressable>
            </View>

            <ScrollView
              bounces={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 8 }}
            >
              {editError ? (
                <View className="mt-3 flex-row items-start gap-2 rounded-card border border-rose-200 bg-rose-50 p-3">
                  <AlertCircle size={17} color="#E11D48" />
                  <Text className="flex-1 text-xs leading-5 text-taca-sale">
                    {editError}
                  </Text>
                </View>
              ) : null}

              <Text className="mt-4 text-xs font-semibold text-taca-text-main">
                Mức độ hài lòng
              </Text>
              <View className="mt-2 flex-row items-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Pressable
                    key={star}
                    onPress={() => setEditRating(star)}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={`Chọn ${star} sao`}
                    accessibilityState={{ selected: star <= editRating }}
                    className="p-1 active:opacity-75"
                  >
                    <Star
                      size={28}
                      color={star <= editRating ? '#F59E0B' : '#CBD5E1'}
                      fill={star <= editRating ? '#F59E0B' : 'transparent'}
                    />
                  </Pressable>
                ))}
              </View>

              <View className="mt-4 flex-row items-center justify-between">
                <Text className="text-xs font-semibold text-taca-text-main">
                  Nhận xét của bạn
                </Text>
                <Text className="text-[11px] text-taca-text-muted">
                  {editComment.length}/5000
                </Text>
              </View>
              <TextInput
                value={editComment}
                onChangeText={setEditComment}
                multiline
                maxLength={5000}
                numberOfLines={4}
                textAlignVertical="top"
                placeholder="Chia sẻ trải nghiệm thực tế về sản phẩm..."
                placeholderTextColor="#94A3B8"
                accessibilityLabel="Nhận xét sản phẩm"
                className="mt-1.5 max-h-[160px] min-h-[100px] rounded-control border border-taca-border bg-taca-surface p-3 text-sm text-taca-text-main"
              />
            </ScrollView>

            <View className="mt-3 border-t border-slate-100 pt-3">
              <Button
                title="Lưu chỉnh sửa"
                loading={updateMutation.isPending}
                onPress={() =>
                  editingReview &&
                  updateMutation.mutate({
                    reviewId: editingReview.review_id,
                    productId: editingReview.product_id,
                    version: editingReview.version || 1,
                    rating: editRating,
                    comment: editComment,
                  })
                }
              />
            </View>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}
