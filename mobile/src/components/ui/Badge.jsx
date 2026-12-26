import { Text, View } from 'react-native';

const BADGE_VARIANTS = {
  buyer: 'bg-taca-buyer-light text-taca-buyer',
  brand: 'bg-taca-buyer-light text-taca-buyer',
  info: 'bg-sky-50 text-sky-700',
  danger: 'bg-rose-50 text-taca-sale',
  sale: 'bg-rose-50 text-taca-sale',
  success: 'bg-emerald-50 text-taca-success',
  warning: 'bg-amber-50 text-taca-warning',
  neutral: 'bg-slate-100 text-taca-text-muted',
};

export function Badge({ label, variant = 'buyer', className = '', textClassName = '' }) {
  const styles = BADGE_VARIANTS[variant] || BADGE_VARIANTS.buyer;
  const [bgClass, textClass] = styles.split(' ');

  return (
    <View className={`self-start rounded-pill px-2.5 py-1 ${bgClass} ${className}`}>
      <Text className={`text-[11px] font-semibold ${textClass} ${textClassName}`}>{label}</Text>
    </View>
  );
}
