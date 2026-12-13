import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Search as SearchIcon } from 'lucide-react-native';
import { EmptyState, Input } from '../src/components/ui';

export default function SearchScreen() {
  const router = useRouter();
  const [keyword, setKeyword] = useState('');

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
      <View className="flex-row items-center gap-2.5 border-b border-taca-border bg-white px-4 py-3">
        <View className="flex-1">
          <Input
            value={keyword}
            onChangeText={setKeyword}
            placeholder="Nhập tên sản phẩm, danh mục..."
            autoFocus
            leftIcon={<SearchIcon size={17} color="#0068A0" />}
          />
        </View>
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Hủy tìm kiếm"
          className="px-1 py-2"
        >
          <Text className="text-sm font-bold text-taca-buyer">Hủy</Text>
        </Pressable>
      </View>

      <EmptyState
        icon={<SearchIcon size={26} color="#0068A0" />}
        title="Tìm kiếm & Bộ lọc động"
        description="Gợi ý từ khóa tức thì, lịch sử tìm kiếm và bộ lọc động sẽ được hoàn thiện ở Phase 3."
      />
    </SafeAreaView>
  );
}
