import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AlertCircle, CheckCircle2, ChevronLeft, Star } from 'lucide-react-native';
import { Button, EmptyState, ErrorState } from '../../src/components/ui';
import { orderApi } from '../../src/features/orders/services/order.api';
import { REVIEW_COMMENT_MAX_LENGTH } from '../../src/features/orders/services/order-mapper';
import { getSafeErrorMessage } from '../../src/lib/api';
import { safeGoBack } from '../../src/lib/navigation';
import { useAuth } from '../../src/providers/AuthProvider';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const RATING_LABELS = {
  1: 'Rất tệ',
  2: 'Chưa hài lòng',
  3: 'Bình thường',
  4: 'Hài lòng',
  5: 'Tuyệt vời',
};

export default function WriteReviewScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();

  const orderId = typeof params.orderId === 'string' ? params.orderId : '';
  const rawOrderNumber =
    typeof params.orderNumber === 'string' ? params.orderNumber.trim() : '';
  const displayOrderNumber =
    rawOrderNumber && !UUID_REGEX.test(rawOrderNumber) ? rawOrderNumber : '';
  const productId = typeof params.productId === 'string' ? params.productId : '';
  const skuId = typeof params.skuId === 'string' ? params.skuId : '';
  const productName =
    typeof params.productName === 'string' ? params.productName : 'Sản phẩm đã mua';
  const variantLabel =
    typeof params.variantLabel === 'string' ? params.variantLabel : '';
  const shopName = typeof params.shopName === 'string' ? params.shopName : '';

  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [alreadyReviewed, setAlreadyReviewed] = useState(false);

  const submitMutation = useMutation({
    mutationFn: () =>
      orderApi.submitProductReview(productId, {
        orderId,
        skuId,
        rating,
        comment,
        productName,
        variantLabel,
        shopName,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['account', 'my-reviews'] });
      queryClient.invalidateQueries({ queryKey: ['account', 'pending-review-orders'] });
      queryClient.invalidateQueries({ queryKey: ['product', 'reviews', productId] });
      queryClient.invalidateQueries({ queryKey: ['product', 'detail', String(productId)] });
      setSubmitted(true);
    },
    onError: (err) => {
      const errCode = String(
        err?.response?.data?.error?.code || err?.response?.data?.code || ''
      )
        .trim()
        .toUpperCase();
      if (errCode === 'REVIEW_ALREADY_EXISTS') {
        queryClient.invalidateQueries({ queryKey: ['account', 'my-reviews'] });
        queryClient.invalidateQueries({ queryKey: ['account', 'pending-review-orders'] });
        setAlreadyReviewed(true);
        setSubmitted(true);
        return;
      }
      setErrorMsg(
        getSafeErrorMessage(
          err,
          'Không thể gửi đánh giá (đảm bảo đơn hàng đã giao thành công và chưa từng đánh giá).'
        )
      );
    },
  });

  const handleSubmit = () => {
    setErrorMsg('');
    if (!orderId || !productId || !skuId) {
      setErrorMsg('Thiếu thông tin sản phẩm hoặc đơn hàng hợp lệ để đánh giá.');
      return;
    }
    submitMutation.mutate();
  };

  if (!isAuthenticated) {
    return (
      <SafeAreaView className="flex-1 bg-taca-surface" edges={['top', 'bottom']}>
        <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            className="h-11 w-11 items-center justify-center rounded-control"
          >
            <ChevronLeft size={22} color="#0F172A" />
          </Pressable>
          <Text className="text-base font-bold text-taca-text-main">
            Đánh giá sản phẩm
          </Text>
          <View className="h-11 w-11" />
        </View>
        <EmptyState
          title="Đăng nhập để viết đánh giá"
          description="Vui lòng đăng nhập tài khoản Taca đã mua hàng để gửi đánh giá sản phẩm."
          actionLabel="Đăng nhập ngay"
          onAction={() => router.push('/(auth)/login')}
        />
      </SafeAreaView>
    );
  }

  if (!orderId || !productId || !skuId) {
    return (
      <SafeAreaView className="flex-1 bg-taca-surface" edges={['top', 'bottom']}>
        <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
          <Pressable
            onPress={() => safeGoBack(router, '/(tabs)/orders')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            className="h-11 w-11 items-center justify-center rounded-control"
          >
            <ChevronLeft size={22} color="#0F172A" />
          </Pressable>
          <Text className="text-base font-bold text-taca-text-main">
            Viết đánh giá sản phẩm
          </Text>
          <View className="w-11" />
        </View>
        <ErrorState
          title="Thiếu thông tin đánh giá"
          message="Vui lòng mở trang đánh giá từ mục Chi tiết đơn hàng đã giao thành công."
          retryLabel="Xem đơn hàng"
          onRetry={() => router.replace('/(tabs)/orders')}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top', 'bottom']}>
      <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
        <Pressable
          onPress={() => safeGoBack(router, '/(tabs)/orders')}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
          className="h-11 w-11 items-center justify-center rounded-control"
        >
          <ChevronLeft size={22} color="#0F172A" />
        </Pressable>
        <Text className="text-base font-bold text-taca-text-main">
          Viết đánh giá sản phẩm
        </Text>
        <View className="w-11" />
      </View>

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 32 }}
        >
          {submitted ? (
            <View className="items-center rounded-card border border-taca-border bg-white p-6">
              <View className="h-16 w-16 items-center justify-center rounded-full bg-emerald-50">
                <CheckCircle2 size={36} color="#10A048" />
              </View>
              <Text className="mt-4 text-lg font-bold text-taca-text-main">
                {alreadyReviewed
                  ? 'Bạn đã đánh giá sản phẩm này'
                  : 'Cảm ơn bạn đã đánh giá!'}
              </Text>
              <Text className="mt-1.5 text-center text-xs leading-5 text-taca-text-muted">
                {alreadyReviewed
                  ? 'Sản phẩm trong đơn hàng này đã được bạn đánh giá trước đó. Bạn có thể xem hoặc chỉnh sửa trong mục Đánh giá của tôi.'
                  : 'Nhận xét của bạn đã được ghi nhận và có thể chỉnh sửa trong vòng 30 ngày tại mục Đánh giá của tôi.'}
              </Text>
              <View className="mt-5 w-full gap-2.5">
                <Button
                  title="Xem đánh giá của tôi"
                  onPress={() => router.replace('/account/reviews')}
                />
                <Button
                  title="Quay lại đơn hàng"
                  variant="outline"
                  onPress={() => safeGoBack(router, '/(tabs)/orders')}
                />
              </View>
            </View>
          ) : (
            <>
              <View className="rounded-card border border-taca-border bg-white p-4">
                <Text className="text-sm font-bold text-taca-text-main">
                  {productName}
                </Text>
                {variantLabel ? (
                  <Text className="mt-1 text-xs text-taca-text-muted">
                    Phân loại: {variantLabel}
                  </Text>
                ) : null}
                {displayOrderNumber ? (
                  <Text className="mt-0.5 text-[11px] text-slate-400">
                    Đơn hàng #{displayOrderNumber}
                  </Text>
                ) : null}
              </View>

              {errorMsg ? (
                <View className="flex-row items-start gap-2 rounded-card border border-rose-200 bg-rose-50 p-3">
                  <AlertCircle size={17} color="#E11D48" />
                  <Text className="flex-1 text-xs leading-5 text-taca-sale">
                    {errorMsg}
                  </Text>
                </View>
              ) : null}

              <View className="items-center rounded-card border border-taca-border bg-white p-5">
                <Text className="text-sm font-bold text-taca-text-main">
                  Chất lượng sản phẩm thế nào?
                </Text>
                <View className="mt-3 flex-row items-center gap-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Pressable
                      key={star}
                      onPress={() => setRating(star)}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel={`Đánh giá ${star} sao`}
                      className="p-1"
                    >
                      <Star
                        size={34}
                        color={star <= rating ? '#F59E0B' : '#CBD5E1'}
                        fill={star <= rating ? '#F59E0B' : 'transparent'}
                      />
                    </Pressable>
                  ))}
                </View>
                <Text className="mt-2 text-xs font-bold text-amber-600">
                  {RATING_LABELS[rating]}
                </Text>
              </View>

              <View className="rounded-card border border-taca-border bg-white p-4">
                <View className="flex-row items-center justify-between">
                  <Text className="text-xs font-semibold text-taca-text-main">
                    Chia sẻ cảm nhận của bạn (tùy chọn)
                  </Text>
                  <Text className="text-[11px] text-slate-400">
                    {comment.length}/{REVIEW_COMMENT_MAX_LENGTH}
                  </Text>
                </View>
                <TextInput
                  value={comment}
                  onChangeText={(val) =>
                    setComment(val.slice(0, REVIEW_COMMENT_MAX_LENGTH))
                  }
                  multiline
                  maxLength={REVIEW_COMMENT_MAX_LENGTH}
                  numberOfLines={5}
                  textAlignVertical="top"
                  placeholder="Sản phẩm đóng gói cẩn thận, chất lượng đúng mô tả..."
                  placeholderTextColor="#94A3B8"
                  className="mt-2 min-h-[120px] rounded-control border border-taca-border bg-taca-surface p-3 text-sm text-taca-text-main"
                />
              </View>

              <Button
                title="Gửi đánh giá"
                loading={submitMutation.isPending}
                onPress={handleSubmit}
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
