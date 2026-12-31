import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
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
import { isWithinReviewEditWindow } from '../../src/features/account/services/account-mapper';
import { getSafeErrorMessage } from '../../src/lib/api';
import { formatDateVi } from '../../src/lib/format';
import { useAuth } from '../../src/providers/AuthProvider';
import { getUserScopeKey } from '../../src/providers/auth-session';

export default function MyReviewsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const userScopeKey = getUserScopeKey(user);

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
      const errCode = err?.response?.data?.error?.code || err?.response?.data?.code;
      if (err?.response?.status === 404 || errCode === 'REVIEW_NOT_FOUND') {
        queryClient.invalidateQueries({ queryKey: ['account', 'my-reviews'] });
        setEditingReview(null);
        Alert.alert(
          'Đánh giá không còn tồn tại',
          'Đánh giá này đã bị xóa trước đó nên đã được gỡ khỏi danh sách.'
        );
        return;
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
      const errCode = err?.response?.data?.error?.code || err?.response?.data?.code;
      if (err?.response?.status === 404 || errCode === 'REVIEW_NOT_FOUND') {
        queryClient.invalidateQueries({ queryKey: ['account', 'my-reviews'] });
      }
      Alert.alert(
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
    Alert.alert(
      'Xóa đánh giá',
      'Bạn chắc chắn muốn xóa đánh giá này? Hành động không thể hoàn tác.',
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Xóa',
          style: 'destructive',
          onPress: () =>
            deleteMutation.mutate({
              reviewId: review.review_id,
              productId: review.product_id,
              version: review.version || 1,
            }),
        },
      ]
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
      <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
        <Pressable
          onPress={() => router.back()}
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

      {!user ? (
        <EmptyState
          icon={<Star size={26} color="#D97706" />}
          title="Đăng nhập để xem đánh giá của bạn"
          description="Vui lòng đăng nhập tài khoản Taca để xem và chỉnh sửa các đánh giá bạn đã gửi."
          actionLabel="Đăng nhập ngay"
          onAction={() => router.push('/(auth)/login')}
        />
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
          <SafeAreaView edges={['bottom']} className="rounded-t-2xl bg-white px-4 pb-6 pt-4">
            <View className="flex-row items-center justify-between border-b border-taca-border pb-3">
              <Text className="text-base font-bold text-taca-text-main">
                Chỉnh sửa đánh giá
              </Text>
              <Pressable
                onPress={() => setEditingReview(null)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Đóng"
                className="h-9 w-9 items-center justify-center rounded-control bg-taca-surface"
              >
                <X size={18} color="#475569" />
              </Pressable>
            </View>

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
                  className="p-1"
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
              className="mt-1.5 min-h-[100px] rounded-control border border-taca-border bg-taca-surface p-3 text-sm text-taca-text-main"
            />

            <View className="mt-5">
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
