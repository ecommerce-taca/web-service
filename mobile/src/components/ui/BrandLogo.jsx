import { Image } from 'expo-image';
import { View } from 'react-native';

const TACA_LOGO_SOURCE = require('../../../assets/taca-logo.png');
const LOGO_ASPECT_RATIO = 204 / 46;

export function BrandLogo({ height = 28, onBluePill = false, className = '' }) {
  const width = Math.round(height * LOGO_ASPECT_RATIO);
  const logoImage = (
    <Image
      source={TACA_LOGO_SOURCE}
      style={{ width, height }}
      contentFit="contain"
      accessibilityLabel="Taca Ecommerce"
    />
  );

  if (!onBluePill) {
    return <View className={className}>{logoImage}</View>;
  }

  return (
    <View className={`rounded-control bg-white px-2.5 py-1.5 ${className}`}>
      {logoImage}
    </View>
  );
}
