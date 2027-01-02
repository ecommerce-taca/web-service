import { ActivityIndicator, Pressable, Text, View } from 'react-native';

const VARIANT_CLASSES = {
  primary: 'bg-taca-buyer active:bg-taca-buyer-hover',
  secondary: 'bg-taca-buyer-light border border-taca-buyer-border active:opacity-85',
  outline: 'bg-white border border-taca-border active:bg-taca-surface',
  ghost: 'bg-transparent active:bg-taca-surface',
  danger: 'bg-taca-sale active:opacity-90',
};

const TEXT_CLASSES = {
  primary: 'text-white',
  secondary: 'text-taca-buyer',
  outline: 'text-taca-text-main',
  ghost: 'text-taca-text-main',
  danger: 'text-white',
};

const SIZE_CLASSES = {
  sm: 'h-10 px-3.5 rounded-control',
  md: 'h-12 px-4 rounded-card',
  lg: 'h-[52px] px-5 rounded-card',
};

const TEXT_SIZE_CLASSES = {
  sm: 'text-xs',
  md: 'text-sm',
  lg: 'text-base',
};

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  icon = null,
  className = '',
  textClassName = '',
  accessibilityLabel,
}) {
  const isDisabled = disabled || loading;
  const spinnerColor = variant === 'primary' || variant === 'danger' ? '#FFFFFF' : '#0068A0';

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      hitSlop={size === 'sm' ? { top: 4, bottom: 4, left: 4, right: 4 } : undefined}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      className={`flex-row items-center justify-center ${VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary} ${SIZE_CLASSES[size] || SIZE_CLASSES.md} ${isDisabled ? 'opacity-50' : ''} ${className}`}
    >
      {loading ? (
        <ActivityIndicator size="small" color={spinnerColor} />
      ) : (
        <View className="flex-row items-center justify-center gap-2.5">
          {icon}
          <Text
            numberOfLines={1}
            className={`font-bold ${TEXT_CLASSES[variant] || TEXT_CLASSES.primary} ${TEXT_SIZE_CLASSES[size] || TEXT_SIZE_CLASSES.md} ${textClassName}`}
          >
            {title}
          </Text>
        </View>
      )}
    </Pressable>
  );
}
