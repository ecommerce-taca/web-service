import { useMemo, useState } from 'react';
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
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronLeft,
  Edit3,
  MapPin,
  Phone,
  Plus,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react-native';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
} from '../../src/components/ui';
import {
  formatPhoneDisplay,
  isValidVietnamesePhone,
  VN_PHONE_ERROR_MESSAGE,
} from '../../../shared/utils/phone';
import { formatAddressSummary } from '../../src/features/account/services/account-mapper';
import { showAlert } from '../../src/lib/alert';
import { safeGoBack } from '../../src/lib/navigation';
import { addressApi } from '../../src/features/account/services/address.api';
import { getSafeErrorMessage } from '../../src/lib/api';
import { useAuth } from '../../src/providers/AuthProvider';
import { getUserScopeKey } from '../../src/providers/auth-session';

const EMPTY_FORM = {
  id: null,
  recipient: '',
  phone: '',
  line1: '',
  line2: '',
  postal_code: '',
  province_code: '',
  province_name: '',
  ward_code: '',
  ward_name: '',
  is_default: false,
  was_default: false,
};

export default function AddressesScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, isAuthenticated } = useAuth();
  const userScopeKey = getUserScopeKey(user);

  const [formVisible, setFormVisible] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [pickerType, setPickerType] = useState(null); // 'province' | 'ward' | null
  const [pickerSearch, setPickerSearch] = useState('');

  const {
    data: addresses = [],
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['account', 'addresses', userScopeKey],
    queryFn: () => addressApi.getAddresses(),
    enabled: isAuthenticated,
  });

  const {
    data: provinces = [],
    isLoading: isProvincesLoading,
    isError: isProvincesError,
    refetch: refetchProvinces,
  } = useQuery({
    queryKey: ['locations', 'provinces'],
    queryFn: () => addressApi.getProvinces(),
    staleTime: 24 * 60 * 60 * 1000,
  });

  const {
    data: wards = [],
    isLoading: isWardsLoading,
    isError: isWardsError,
    refetch: refetchWards,
  } = useQuery({
    queryKey: ['locations', 'wards', form.province_code],
    queryFn: () => addressApi.getWards(form.province_code),
    enabled: Boolean(form.province_code),
    staleTime: 24 * 60 * 60 * 1000,
  });

  const saveMutation = useMutation({
    mutationFn: (payload) =>
      payload.id
        ? addressApi.updateAddress(payload.id, payload)
        : addressApi.addAddress(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['account', 'addresses'] });
      setFormVisible(false);
      setForm(EMPTY_FORM);
      setFormError('');
    },
    onError: (err) => {
      setFormError(getSafeErrorMessage(err, 'Không thể lưu địa chỉ. Vui lòng thử lại.'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => addressApi.deleteAddress(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['account', 'addresses'] });
    },
    onError: (err) => {
      showAlert(
        'Không thể xóa địa chỉ',
        getSafeErrorMessage(err, 'Không thể xóa địa chỉ này. Vui lòng thử lại.')
      );
    },
  });

  const openCreateForm = () => {
    if (addresses.length >= 20) {
      showAlert(
        'Đã đạt giới hạn địa chỉ',
        'Tài khoản chỉ lưu tối đa 20 địa chỉ nhận hàng. Vui lòng xóa bớt địa chỉ cũ trước khi thêm mới.'
      );
      return;
    }
    setFormError('');
    setForm({ ...EMPTY_FORM, is_default: addresses.length === 0, was_default: false });
    setFormVisible(true);
  };

  const openEditForm = (addr) => {
    setFormError('');
    setForm({
      id: addr.id,
      recipient: addr.recipient || '',
      phone: formatPhoneDisplay(addr.phone || ''),
      line1: addr.line1 || '',
      line2: addr.line2 || '',
      postal_code: addr.postal_code || '',
      province_code: addr.province_code || '',
      province_name: addr.province || '',
      ward_code: addr.ward_code || '',
      ward_name: addr.ward || '',
      is_default: Boolean(addr.is_default),
      was_default: Boolean(addr.is_default),
    });
    setFormVisible(true);
  };

  const handleDelete = (addr) => {
    const confirmMsg = `Bạn chắc chắn muốn xóa địa chỉ của ${addr.recipient}?`;
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.confirm === 'function') {
      if (window.confirm(confirmMsg)) {
        deleteMutation.mutate(addr.id);
      }
      return;
    }
    Alert.alert(
      'Xóa địa chỉ nhận hàng',
      confirmMsg,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Xóa',
          style: 'destructive',
          onPress: () => deleteMutation.mutate(addr.id),
        },
      ]
    );
  };

  const handleSubmitForm = () => {
    setFormError('');
    const trimmedRecipient = form.recipient.trim();
    const trimmedLine1 = form.line1.trim();
    const trimmedLine2 = form.line2.trim();
    const trimmedPostal = form.postal_code.trim();
    if (!trimmedRecipient) {
      setFormError('Vui lòng nhập tên người nhận.');
      return;
    }
    if (trimmedRecipient.length > 120) {
      setFormError('Tên người nhận không được vượt quá 120 ký tự.');
      return;
    }
    if (!form.phone.trim()) {
      setFormError('Vui lòng nhập số điện thoại nhận hàng.');
      return;
    }
    if (!isValidVietnamesePhone(form.phone.trim())) {
      setFormError(VN_PHONE_ERROR_MESSAGE);
      return;
    }
    if (!form.province_code) {
      setFormError('Vui lòng chọn Tỉnh / Thành phố.');
      return;
    }
    if (!form.ward_code) {
      setFormError('Vui lòng chọn Phường / Xã.');
      return;
    }
    if (!trimmedLine1) {
      setFormError('Vui lòng nhập số nhà, tên đường.');
      return;
    }
    if (trimmedLine1.length > 255) {
      setFormError('Địa chỉ chi tiết (dòng 1) không được vượt quá 255 ký tự.');
      return;
    }
    if (trimmedLine2.length > 255) {
      setFormError('Địa chỉ bổ sung (dòng 2) không được vượt quá 255 ký tự.');
      return;
    }
    if (trimmedPostal.length > 12) {
      setFormError('Mã bưu chính không được vượt quá 12 ký tự.');
      return;
    }
    saveMutation.mutate(form);
  };

  const pickerOptions = useMemo(() => {
    const source = pickerType === 'province' ? provinces : wards;
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return source;
    return source.filter((item) => item.name.toLowerCase().includes(q));
  }, [pickerType, provinces, wards, pickerSearch]);

  if (!isAuthenticated) {
    return (
      <SafeAreaView className="flex-1 bg-taca-surface" edges={['top', 'bottom']}>
        <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
          <Pressable
            onPress={() => safeGoBack(router, '/(tabs)/account')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            className="h-11 w-11 items-center justify-center rounded-control"
          >
            <ChevronLeft size={22} color="#0F172A" />
          </Pressable>
          <Text className="text-base font-bold text-taca-text-main">
            Sổ địa chỉ nhận hàng
          </Text>
          <View className="w-11" />
        </View>
        <EmptyState
          icon={<MapPin size={26} color="#0068A0" />}
          title="Vui lòng đăng nhập"
          description="Đăng nhập để quản lý sổ địa chỉ giao hàng của bạn."
          actionLabel="Đăng nhập ngay"
          onAction={() => router.push('/(auth)/login')}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top', 'bottom']}>
      {/* Header */}
      <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
        <Pressable
          onPress={() => safeGoBack(router, '/(tabs)/account')}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
          className="h-11 w-11 items-center justify-center rounded-control"
        >
          <ChevronLeft size={22} color="#0F172A" />
        </Pressable>
        <Text className="text-base font-bold text-taca-text-main">
          Sổ địa chỉ nhận hàng
        </Text>
        <Pressable
          onPress={openCreateForm}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Thêm địa chỉ mới"
          className="h-11 w-11 items-center justify-center rounded-control"
        >
          <Plus size={22} color={addresses.length >= 20 ? '#94A3B8' : '#0068A0'} />
        </Pressable>
      </View>

      {isLoading ? (
        <LoadingState message="Đang tải sổ địa chỉ..." />
      ) : isError ? (
        <ErrorState
          title="Không thể tải sổ địa chỉ"
          message={getSafeErrorMessage(error, 'Vui lòng thử lại sau.')}
          onRetry={refetch}
        />
      ) : addresses.length === 0 ? (
        <EmptyState
          icon={<MapPin size={26} color="#0068A0" />}
          title="Chưa có địa chỉ nhận hàng"
          description="Thêm địa chỉ mặc định để đặt hàng và tính phí vận chuyển nhanh hơn."
          actionLabel="+ Thêm địa chỉ mới"
          onAction={openCreateForm}
        />
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={refetch}
              tintColor="#0068A0"
              colors={['#0068A0']}
            />
          }
        >
          {addresses.map((addr) => (
            <View
              key={addr.id}
              className="rounded-card border border-taca-border bg-white p-4"
            >
              <View className="flex-row items-start justify-between gap-2">
                <View className="flex-1">
                  <View className="flex-row flex-wrap items-center gap-2">
                    <Text className="text-sm font-bold text-taca-text-main">
                      {addr.recipient}
                    </Text>
                    <Text className="text-xs text-taca-text-muted">|</Text>
                    <Text className="text-xs font-medium text-taca-text-muted">
                      {formatPhoneDisplay(addr.phone)}
                    </Text>
                  </View>
                  {addr.is_default ? (
                    <View className="mt-1.5">
                      <Badge label="Mặc định" variant="info" />
                    </View>
                  ) : null}
                </View>

                <View className="flex-row items-center gap-1">
                  <Pressable
                    onPress={() => openEditForm(addr)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Sửa địa chỉ"
                    className="h-9 w-9 items-center justify-center rounded-control bg-taca-surface"
                  >
                    <Edit3 size={16} color="#0068A0" />
                  </Pressable>
                  {addresses.length > 1 ? (
                    <Pressable
                      onPress={() => handleDelete(addr)}
                      disabled={deleteMutation.isPending}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Xóa địa chỉ"
                      className="h-9 w-9 items-center justify-center rounded-control bg-rose-50"
                    >
                      <Trash2 size={16} color="#E11D48" />
                    </Pressable>
                  ) : null}
                </View>
              </View>

              <Text className="mt-2.5 text-xs leading-5 text-taca-text-muted">
                {formatAddressSummary(addr)}
              </Text>
            </View>
          ))}

          <Button
            title="Thêm địa chỉ mới"
            variant="outline"
            icon={<Plus size={16} color="#0068A0" />}
            textClassName="text-taca-buyer"
            onPress={openCreateForm}
          />
        </ScrollView>
      )}

      {/* Modal Form Thêm / Sửa địa chỉ */}
      <Modal
        visible={formVisible}
        animationType="slide"
        onRequestClose={() => setFormVisible(false)}
      >
        <SafeAreaView className="flex-1 bg-white">
          <View className="h-14 flex-row items-center justify-between border-b border-taca-border px-4">
            <Text className="text-base font-bold text-taca-text-main">
              {form.id ? 'Cập nhật địa chỉ' : 'Thêm địa chỉ mới'}
            </Text>
            <Pressable
              onPress={() => setFormVisible(false)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Đóng"
              className="h-10 w-10 items-center justify-center rounded-control bg-taca-surface"
            >
              <X size={19} color="#475569" />
            </Pressable>
          </View>

          <KeyboardAvoidingView
            className="flex-1"
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          >
            <ScrollView
              className="flex-1"
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 32 }}
            >
              {formError ? (
                <View className="flex-row items-start gap-2 rounded-card border border-rose-200 bg-rose-50 p-3">
                  <AlertCircle size={17} color="#E11D48" />
                  <Text className="flex-1 text-xs leading-5 text-taca-sale">
                    {formError}
                  </Text>
                </View>
              ) : null}

              <Input
                label="Tên người nhận"
                value={form.recipient}
                onChangeText={(val) => setForm((prev) => ({ ...prev, recipient: val }))}
                placeholder="Nguyễn Minh Anh"
                leftIcon={<User size={17} color="#64748B" />}
              />

              <Input
                label="Số điện thoại"
                value={form.phone}
                onChangeText={(val) => setForm((prev) => ({ ...prev, phone: val }))}
                placeholder="0909 123 456"
                keyboardType="phone-pad"
                leftIcon={<Phone size={17} color="#64748B" />}
              />

              {/* Chọn Tỉnh / Thành phố */}
              <View>
                <Text className="mb-1.5 text-xs font-semibold text-taca-text-main">
                  Tỉnh / Thành phố
                </Text>
                <Pressable
                  onPress={() => {
                    setPickerSearch('');
                    setPickerType('province');
                  }}
                  className="h-12 flex-row items-center justify-between rounded-control border border-taca-border bg-white px-3.5"
                >
                  <Text
                    className={`text-sm ${
                      form.province_name ? 'text-taca-text-main' : 'text-slate-400'
                    }`}
                  >
                    {form.province_name || 'Chọn Tỉnh / Thành phố'}
                  </Text>
                  <ChevronDown size={18} color="#64748B" />
                </Pressable>
              </View>

              {/* Chọn Phường / Xã */}
              <View>
                <Text className="mb-1.5 text-xs font-semibold text-taca-text-main">
                  Phường / Xã
                </Text>
                <Pressable
                  onPress={() => {
                    if (!form.province_code) {
                      setFormError('Vui lòng chọn Tỉnh / Thành phố trước.');
                      return;
                    }
                    setPickerSearch('');
                    setPickerType('ward');
                  }}
                  className={`h-12 flex-row items-center justify-between rounded-control border border-taca-border px-3.5 ${
                    form.province_code ? 'bg-white' : 'bg-slate-50'
                  }`}
                >
                  <Text
                    className={`text-sm ${
                      form.ward_name ? 'text-taca-text-main' : 'text-slate-400'
                    }`}
                  >
                    {form.ward_name || 'Chọn Phường / Xã'}
                  </Text>
                  <ChevronDown size={18} color="#64748B" />
                </Pressable>
              </View>

              <Input
                label="Địa chỉ chi tiết (Số nhà, tên đường)"
                value={form.line1}
                onChangeText={(val) => setForm((prev) => ({ ...prev, line1: val }))}
                placeholder="268 Lý Thường Kiệt"
                leftIcon={<MapPin size={17} color="#64748B" />}
              />

              <Input
                label="Ghi chú tòa nhà / căn hộ (tùy chọn)"
                value={form.line2}
                onChangeText={(val) => setForm((prev) => ({ ...prev, line2: val }))}
                placeholder="Tầng 12, Block A..."
              />

              <Input
                label="Mã bưu chính (tùy chọn)"
                value={form.postal_code}
                onChangeText={(val) => setForm((prev) => ({ ...prev, postal_code: val }))}
                placeholder="VD: 700000"
                keyboardType="number-pad"
                maxLength={12}
              />

              <Pressable
                disabled={Boolean(form.id && form.was_default)}
                onPress={() => {
                  if (form.id && form.was_default) return;
                  setForm((prev) => ({ ...prev, is_default: !prev.is_default }));
                }}
                hitSlop={8}
                accessibilityRole="checkbox"
                accessibilityLabel="Đặt làm địa chỉ mặc định"
                accessibilityState={{
                  checked: Boolean(form.is_default),
                  disabled: Boolean(form.id && form.was_default),
                }}
                className="min-h-[44px] flex-row items-center gap-2.5 py-1"
              >
                <View
                  className={`h-5 w-5 items-center justify-center rounded border ${
                    form.is_default
                      ? 'border-taca-buyer bg-taca-buyer'
                      : 'border-slate-300 bg-white'
                  } ${form.id && form.was_default ? 'opacity-60' : ''}`}
                >
                  {form.is_default ? (
                    <Check size={13} color="#FFFFFF" strokeWidth={3} />
                  ) : null}
                </View>
                <Text className="text-sm font-medium text-taca-text-main">
                  Đặt làm địa chỉ nhận hàng mặc định
                </Text>
              </Pressable>
              {form.id && form.was_default ? (
                <Text className="text-xs text-taca-text-muted">
                  Hãy đặt một địa chỉ khác làm mặc định nếu muốn thay đổi.
                </Text>
              ) : null}

              <View className="pt-2">
                <Button
                  title={form.id ? 'Lưu thay đổi' : 'Thêm địa chỉ'}
                  loading={saveMutation.isPending}
                  onPress={handleSubmitForm}
                />
              </View>
            </ScrollView>
          </KeyboardAvoidingView>

          {/* Picker Overlay cho Tỉnh / Phường (tránh nested Modal gây kẹt trên iOS) */}
          {pickerType ? (
            <KeyboardAvoidingView
              behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
              className="absolute inset-0 z-50 justify-end bg-black/40"
            >
              <Pressable
                className="flex-1"
                accessibilityRole="button"
                accessibilityLabel="Đóng danh sách chọn"
                onPress={() => setPickerType(null)}
              />
              <SafeAreaView
                edges={['bottom']}
                className="max-h-[75%] rounded-t-2xl bg-white pb-6 pt-3"
              >
                <View className="flex-row items-center justify-between border-b border-taca-border px-4 pb-3">
                  <Text className="text-base font-bold text-taca-text-main">
                    {pickerType === 'province'
                      ? 'Chọn Tỉnh / Thành phố'
                      : 'Chọn Phường / Xã'}
                  </Text>
                  <Pressable
                    onPress={() => setPickerType(null)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Đóng"
                    className="h-9 w-9 items-center justify-center rounded-control bg-taca-surface"
                  >
                    <X size={18} color="#475569" />
                  </Pressable>
                </View>

                <View className="px-4 py-2.5">
                  <View className="h-10 flex-row items-center gap-2 rounded-control border border-taca-border bg-taca-surface px-3">
                    <Search size={16} color="#64748B" />
                    <TextInput
                      value={pickerSearch}
                      onChangeText={setPickerSearch}
                      placeholder="Tìm nhanh..."
                      placeholderTextColor="#94A3B8"
                      accessibilityLabel="Tìm kiếm địa danh"
                      className="flex-1 text-sm text-taca-text-main"
                    />
                  </View>
                </View>

                {(pickerType === 'province' ? isProvincesLoading : isWardsLoading) ? (
                  <View className="items-center px-4 py-10">
                    <LoadingState message="Đang tải danh sách địa danh..." />
                  </View>
                ) : (pickerType === 'province' ? isProvincesError : isWardsError) ? (
                  <View className="items-center px-4 py-8">
                    <Text className="text-center text-xs text-taca-sale">
                      Không thể tải danh sách địa danh. Vui lòng thử lại.
                    </Text>
                    <View className="mt-3 w-36">
                      <Button
                        title="Thử lại"
                        variant="outline"
                        size="sm"
                        onPress={() =>
                          pickerType === 'province'
                            ? refetchProvinces()
                            : refetchWards()
                        }
                      />
                    </View>
                  </View>
                ) : (
                  <FlatList
                    data={pickerOptions}
                    keyExtractor={(item) => item.code}
                    keyboardShouldPersistTaps="handled"
                    ListEmptyComponent={
                      <View className="items-center px-4 py-8">
                        <Text className="text-xs text-taca-text-muted">
                          Không tìm thấy địa danh phù hợp.
                        </Text>
                      </View>
                    }
                    renderItem={({ item }) => (
                      <Pressable
                        onPress={() => {
                          if (pickerType === 'province') {
                            setForm((prev) => ({
                              ...prev,
                              province_code: item.code,
                              province_name: item.name,
                              ward_code: '',
                              ward_name: '',
                            }));
                          } else {
                            setForm((prev) => ({
                              ...prev,
                              ward_code: item.code,
                              ward_name: item.name,
                            }));
                          }
                          setPickerType(null);
                        }}
                        accessibilityRole="button"
                        className="border-b border-slate-100 px-4 py-3"
                      >
                        <Text className="text-sm text-taca-text-main">{item.name}</Text>
                      </Pressable>
                    )}
                  />
                )}
              </SafeAreaView>
            </KeyboardAvoidingView>
          ) : null}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}
