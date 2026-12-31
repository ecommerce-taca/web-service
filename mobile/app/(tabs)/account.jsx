import { useRouter } from 'expo-router';
import { Alert, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Bell,
  ChevronRight,
  Heart,
  LogIn,
  LogOut,
  MapPin,
  MessageCircle,
  ShieldCheck,
  Star,
  Store,
  Ticket,
  User,
} from 'lucide-react-native';
import { formatPhoneDisplay } from '../../../shared/utils/phone';
import { Badge, Button } from '../../src/components/ui';
import { useUnreadChatCount } from '../../src/features/messages/hooks/useUnreadChatCount';
import { useUnreadNotificationCount } from '../../src/features/notifications/hooks/useNotifications';
import { useAuth } from '../../src/providers/AuthProvider';

const MENU_ITEMS = [
  { icon: MapPin, color: '#0068A0', title: 'Sổ địa chỉ nhận hàng', subtitle: 'Quản lý địa chỉ giao hàng mặc định', route: '/account/addresses' },
  { icon: Bell, color: '#0068A0', title: 'Trung tâm thông báo', subtitle: 'Đơn hàng, thanh toán và cài đặt nhận tin', route: '/notifications' },
  { icon: MessageCircle, color: '#0068A0', title: 'Tin nhắn với cửa hàng', subtitle: 'Trò chuyện trực tiếp về sản phẩm & đơn hàng', route: '/messages' },
  { icon: Heart, color: '#E11D48', title: 'Sản phẩm yêu thích', subtitle: 'Theo dõi giá sản phẩm đã lưu', route: '/account/wishlist' },
  { icon: Store, color: '#4038C8', title: 'Shop đang theo dõi', subtitle: 'Cập nhật sản phẩm & ưu đãi mới', route: '/account/following' },
  { icon: Star, color: '#D97706', title: 'Đánh giá của tôi', subtitle: 'Quản lý nhận xét trong vòng 30 ngày', route: '/account/reviews' },
  { icon: ShieldCheck, color: '#10A048', title: 'Hồ sơ & Bảo mật mật khẩu', subtitle: 'Thông tin cá nhân và đổi mật khẩu', route: '/account/profile' },
  { icon: Ticket, color: '#E11D48', title: 'Kho Voucher của tôi', subtitle: 'Mã giảm giá và miễn phí vận chuyển', route: '/account/vouchers' },
];

const getInitials = (name, email) => {
  const source = (name || email || 'T').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
};

export default function AccountScreen() {
  const router = useRouter();
  const { user, isAuthenticated, isLoggingOut, logout, requireAuth } = useAuth();
  const { unreadChatCount } = useUnreadChatCount();
  const { unreadCount: unreadNotifCount } = useUnreadNotificationCount();

  const handleMenuPress = (item) => {
    requireAuth(
      () => {
        if (item.route) {
          router.push(item.route);
        }
      },
      {
        heading: `Đăng nhập để mở ${item.title}`,
        title: item.title,
        subtitle: item.subtitle,
      }
    );
  };

  const handleLogoutPress = () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.confirm === 'function') {
      if (window.confirm('Bạn có chắc chắn muốn đăng xuất khỏi tài khoản hiện tại?')) {
        logout();
      }
      return;
    }
    Alert.alert(
      'Đăng xuất tài khoản',
      'Bạn có chắc chắn muốn đăng xuất khỏi tài khoản hiện tại?',
      [
        { text: 'Hủy', style: 'cancel' },
        { text: 'Đăng xuất', style: 'destructive', onPress: () => logout() },
      ]
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
      {/* Profile Hero Header matching Penpot 21 - Account & Profile Hub */}
      <View className="bg-taca-buyer px-4 pb-5 pt-4">
        <View className="flex-row items-center justify-between">
          <Pressable
            onPress={() => {
              if (isAuthenticated) {
                router.push('/account/profile');
              } else {
                router.push('/(auth)/login');
              }
            }}
            accessibilityRole="button"
            accessibilityLabel={
              isAuthenticated ? 'Mở hồ sơ cá nhân' : 'Đăng nhập tài khoản'
            }
            className="flex-1 flex-row items-center gap-3 pr-2"
          >
            <View className="h-14 w-14 items-center justify-center rounded-full bg-white">
              {isAuthenticated ? (
                <Text className="text-lg font-bold text-taca-buyer">
                  {getInitials(user?.full_name || user?.name, user?.email)}
                </Text>
              ) : (
                <User size={26} color="#0068A0" />
              )}
            </View>
            <View className="flex-1">
              <Text numberOfLines={1} className="text-base font-bold text-white">
                {isAuthenticated
                  ? user?.full_name || user?.name || user?.email
                  : 'Chào mừng đến với Taca'}
              </Text>
              <Text numberOfLines={1} className="mt-0.5 text-xs text-sky-100">
                {isAuthenticated
                  ? user?.email || formatPhoneDisplay(user?.phone)
                  : 'Đăng nhập để đồng bộ giỏ hàng & đơn mua'}
              </Text>
              {isAuthenticated ? (
                <View className="mt-1.5 flex-row items-center">
                  {user?.email_verified === false ? (
                    <Pressable
                      onPress={(e) => {
                        e?.stopPropagation?.();
                        router.push({
                          pathname: '/(auth)/verify-email',
                          params: { email: user?.email || '' },
                        });
                      }}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel="Xác minh địa chỉ email ngay"
                    >
                      <Badge
                        label="Chưa xác minh email · Xác minh ngay"
                        variant="warning"
                        className="bg-white"
                      />
                    </Pressable>
                  ) : (
                    <Badge
                      label="Đã xác minh"
                      variant="success"
                      className="bg-white"
                    />
                  )}
                </View>
              ) : null}
            </View>
            {isAuthenticated ? <ChevronRight size={18} color="#BAE6FD" /> : null}
          </Pressable>
        </View>

        {!isAuthenticated ? (
          <View className="mt-4 flex-row gap-2.5">
            <View className="flex-1">
              <Button
                title="Đăng nhập"
                variant="outline"
                size="sm"
                onPress={() => router.push('/(auth)/login')}
                icon={<LogIn size={15} color="#0068A0" />}
                textClassName="text-taca-buyer"
              />
            </View>
            <View className="flex-1">
              <Button
                title="Đăng ký"
                variant="secondary"
                size="sm"
                onPress={() => router.push('/(auth)/register')}
              />
            </View>
          </View>
        ) : null}
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, gap: 14 }}>
        {/* Account Menu Card */}
        <View className="rounded-card border border-taca-border bg-white px-3.5 py-1.5">
          {MENU_ITEMS.map((item, idx) => {
            const IconComp = item.icon;
            return (
              <Pressable
                key={item.title}
                onPress={() => handleMenuPress(item)}
                accessibilityRole="button"
                accessibilityLabel={item.title}
                className={`flex-row items-center justify-between py-3 ${idx > 0 ? 'border-t border-slate-100' : ''}`}
              >
                <View className="flex-1 flex-row items-center gap-3 pr-2">
                  <View className="h-9 w-9 items-center justify-center rounded-control bg-taca-surface">
                    <IconComp size={18} color={item.color} />
                  </View>
                  <View className="flex-1">
                    <Text className="text-[13px] font-semibold text-taca-text-main">
                      {item.title}
                    </Text>
                    <Text className="mt-0.5 text-[11px] text-taca-text-muted">
                      {isAuthenticated ? item.subtitle : 'Đăng nhập để xem'}
                    </Text>
                  </View>
                </View>
                <View className="flex-row items-center gap-2">
                  {item.route === '/messages' && isAuthenticated && unreadChatCount > 0 ? (
                    <View className="min-w-[20px] items-center justify-center rounded-full bg-taca-danger px-1.5 py-0.5">
                      <Text className="text-[10px] font-bold text-white">
                        {unreadChatCount > 99 ? '99+' : unreadChatCount}
                      </Text>
                    </View>
                  ) : null}
                  {item.route === '/notifications' && isAuthenticated && unreadNotifCount > 0 ? (
                    <View className="min-w-[20px] items-center justify-center rounded-full bg-taca-danger px-1.5 py-0.5">
                      <Text className="text-[10px] font-bold text-white">
                        {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                      </Text>
                    </View>
                  ) : null}
                  <ChevronRight size={17} color="#94A3B8" />
                </View>
              </Pressable>
            );
          })}
        </View>

        {isAuthenticated ? (
          <Button
            title="Đăng xuất tài khoản"
            variant="outline"
            loading={isLoggingOut}
            disabled={isLoggingOut}
            onPress={handleLogoutPress}
            icon={<LogOut size={17} color="#0F172A" />}
          />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
