import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Home, Package, ShoppingCart, User, Zap } from 'lucide-react-native';
import { useCart } from '../../src/features/cart/hooks/useCart';
import { usePendingPaymentOrderCount } from '../../src/features/orders/hooks/useOrders';

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const { totalBadgeCount } = useCart();
  const { pendingPaymentCount } = usePendingPaymentOrderCount();
  const bottomPadding = Math.max(insets.bottom, 10);
  const cartBadge =
    totalBadgeCount > 0 ? (totalBadgeCount > 99 ? '99+' : totalBadgeCount) : undefined;
  const orderBadge =
    pendingPaymentCount > 0
      ? pendingPaymentCount > 99
        ? '99+'
        : pendingPaymentCount
      : undefined;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: '#0068A0',
        tabBarInactiveTintColor: '#64748B',
        tabBarStyle: {
          backgroundColor: '#FFFFFF',
          borderTopColor: '#E4EAF1',
          height: 58 + bottomPadding,
          paddingBottom: bottomPadding,
          paddingTop: 6,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontFamily: 'PlusJakartaSans_600SemiBold',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Trang chủ',
          tabBarIcon: ({ color, size }) => <Home size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="deals"
        options={{
          title: 'Ưu đãi',
          tabBarIcon: ({ color, size }) => <Zap size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="cart"
        options={{
          title: 'Giỏ hàng',
          tabBarBadge: cartBadge,
          tabBarBadgeStyle: {
            backgroundColor: '#E11D48',
            color: '#FFFFFF',
            fontSize: 10,
            fontFamily: 'PlusJakartaSans_700Bold',
          },
          tabBarIcon: ({ color, size }) => <ShoppingCart size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="orders"
        options={{
          title: 'Đơn hàng',
          tabBarBadge: orderBadge,
          tabBarBadgeStyle: {
            backgroundColor: '#D97706',
            color: '#FFFFFF',
            fontSize: 10,
            fontFamily: 'PlusJakartaSans_700Bold',
          },
          tabBarIcon: ({ color, size }) => <Package size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: 'Tài khoản',
          tabBarIcon: ({ color, size }) => <User size={size} color={color} />,
        }}
      />
    </Tabs>
  );
}
