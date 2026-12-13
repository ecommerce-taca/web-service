import { useRouter } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ChevronRight,
  Heart,
  LogIn,
  LogOut,
  MapPin,
  ShieldCheck,
  Star,
  Store,
  Ticket,
  User,
} from 'lucide-react-native';
import { Badge, Button } from '../../src/components/ui';
import { useAuth } from '../../src/providers/AuthProvider';

const MENU_ITEMS = [
  { icon: MapPin, color: '#0068A0', title: 'Sổ địa chỉ nhận hàng', subtitle: 'Quản lý địa chỉ giao hàng mặc định' },
  { icon: Ticket, color: '#E11D48', title: 'Kho Voucher của tôi', subtitle: 'Mã giảm giá và miễn phí vận chuyển' },
  { icon: Heart, color: '#E11D48', title: 'Sản phẩm yêu thích', subtitle: 'Theo dõi giá sản phẩm đã lưu' },
  { icon: Store, color: '#4038C8', title: 'Shop đang theo dõi', subtitle: 'Cập nhật sản phẩm & ưu đãi mới' },
  { icon: Star, color: '#D97706', title: 'Đánh giá của tôi', subtitle: 'Quản lý nhận xét trong vòng 30 ngày' },
  { icon: ShieldCheck, color: '#10A048', title: 'Hồ sơ & Bảo mật mật khẩu', subtitle: 'Thông tin cá nhân và đổi mật khẩu' },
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
  const { user, isAuthenticated, logout, requireAuth } = useAuth();

  const handleMenuPress = (item) => {
    requireAuth(
      () => {},
      {
        heading: `Đăng nhập để mở ${item.title}`,
        title: item.title,
        subtitle: item.subtitle,
      }
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
      {/* Profile Hero Header matching Penpot 21 - Account & Profile Hub */}
      <View className="bg-taca-buyer px-4 pb-5 pt-4">
        <View className="flex-row items-center justify-between">
          <View className="flex-1 flex-row items-center gap-3 pr-2">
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
                  ? user?.email || user?.phone
                  : 'Đăng nhập để đồng bộ giỏ hàng & đơn mua'}
              </Text>
              {isAuthenticated ? (
                <View className="mt-1.5">
                  <Badge
                    label={user?.email_verified === false ? 'Chưa xác minh email' : 'Đã xác minh'}
                    variant={user?.email_verified === false ? 'warning' : 'success'}
                    className="bg-white"
                  />
                </View>
              ) : null}
            </View>
          </View>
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
                <ChevronRight size={17} color="#94A3B8" />
              </Pressable>
            );
          })}
        </View>

        {isAuthenticated ? (
          <Button
            title="Đăng xuất tài khoản"
            variant="outline"
            onPress={logout}
            icon={<LogOut size={17} color="#0F172A" />}
          />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
