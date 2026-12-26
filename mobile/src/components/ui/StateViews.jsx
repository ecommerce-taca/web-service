import { ActivityIndicator, Text, View } from 'react-native';
import { AlertCircle, Inbox, RefreshCw } from 'lucide-react-native';
import { Button } from './Button';

export function LoadingState({ message = 'Đang tải dữ liệu...' }) {
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLiveRegion="polite"
      className="flex-1 items-center justify-center px-6 py-12"
    >
      <ActivityIndicator size="large" color="#0068A0" />
      <Text className="mt-3 text-sm text-taca-text-muted">{message}</Text>
    </View>
  );
}

export function EmptyState({
  icon = null,
  title = 'Chưa có dữ liệu',
  description = '',
  actionLabel,
  onAction,
}) {
  return (
    <View className="flex-1 items-center justify-center px-6 py-12">
      <View className="mb-4 h-14 w-14 items-center justify-center rounded-full bg-taca-buyer-light">
        {icon || <Inbox size={26} color="#0068A0" />}
      </View>
      <Text className="text-center text-base font-bold text-taca-text-main">
        {title}
      </Text>
      {description ? (
        <Text className="mt-1.5 text-center text-sm leading-5 text-taca-text-muted">
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <View className="mt-5 w-full max-w-[220px]">
          <Button title={actionLabel} onPress={onAction} />
        </View>
      ) : null}
    </View>
  );
}

export function ErrorState({
  title = 'Không thể tải dữ liệu',
  message = 'Đã xảy ra lỗi kết nối. Vui lòng thử lại.',
  onRetry,
  retryLabel = 'Thử lại',
}) {
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      className="flex-1 items-center justify-center px-6 py-12"
    >
      <View className="mb-4 h-14 w-14 items-center justify-center rounded-full bg-rose-50">
        <AlertCircle size={26} color="#E11D48" />
      </View>
      <Text className="text-center text-base font-bold text-taca-text-main">
        {title}
      </Text>
      <Text className="mt-1.5 text-center text-sm leading-5 text-taca-text-muted">
        {message}
      </Text>
      {onRetry ? (
        <View className="mt-5 w-full max-w-[180px]">
          <Button
            title={retryLabel}
            variant="outline"
            onPress={onRetry}
            icon={<RefreshCw size={16} color="#0F172A" />}
          />
        </View>
      ) : null}
    </View>
  );
}
