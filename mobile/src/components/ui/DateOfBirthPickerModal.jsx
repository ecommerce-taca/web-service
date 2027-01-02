import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Calendar, Check, X } from 'lucide-react-native';
import { Button } from './Button';

const MIN_YEAR = Math.max(1900, new Date().getFullYear() - 120);
const DECADE_SHORTCUTS = [
  { label: '2000s', year: 2000, min: 2000, max: 2009 },
  { label: '1990s', year: 1995, min: 1990, max: 1999 },
  { label: '1980s', year: 1985, min: 1980, max: 1989 },
  { label: '1970s', year: 1975, min: 1970, max: 1979 },
  { label: '1960s', year: 1965, min: 1960, max: 1969 },
];
const ITEM_HEIGHT = 44;

export function getDaysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

export function parseIsoDate(isoString, fallbackYear = 1999) {
  const raw = typeof isoString === 'string' ? isoString.trim().split('T')[0] : '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) {
    return { year: fallbackYear, month: 1, day: 1 };
  }
  const year = Number(match[1]);
  const month = Math.min(12, Math.max(1, Number(match[2])));
  const maxDay = getDaysInMonth(year, month);
  const day = Math.min(maxDay, Math.max(1, Number(match[3])));
  return { year, month, day };
}

export function formatIsoDate({ year, month, day }) {
  const safeMaxDay = getDaysInMonth(year, month);
  const clampedDay = Math.min(safeMaxDay, Math.max(1, day));
  const mm = String(month).padStart(2, '0');
  const dd = String(clampedDay).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

export function formatDisplayDateVi(isoString) {
  const raw = typeof isoString === 'string' ? isoString.trim().split('T')[0] : '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) return '';
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function PickerColumn({ label, options, selectedValue, onSelect, scrollRef }) {
  return (
    <View className="flex-1">
      <Text className="mb-2 text-center text-xs font-semibold text-taca-text-muted">
        {label}
      </Text>
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        className="h-52 rounded-control border border-taca-border bg-taca-surface/60"
        contentContainerStyle={{ paddingVertical: 6, paddingHorizontal: 4 }}
      >
        {options.map((opt) => {
          const active = opt.value === selectedValue;
          const spokenLabel =
            label === 'Tháng'
              ? `Tháng ${opt.value}`
              : `${label} ${opt.label}`;
          return (
            <Pressable
              key={opt.value}
              onPress={() => onSelect(opt.value)}
              accessibilityRole="button"
              accessibilityLabel={spokenLabel}
              accessibilityState={{ selected: active }}
              className={`h-11 flex-row items-center justify-center rounded-lg px-1.5 active:opacity-75 ${
                active ? 'bg-taca-buyer' : 'bg-transparent'
              }`}
            >
              <Text
                className={`text-sm ${
                  active
                    ? 'font-bold text-white'
                    : 'font-medium text-taca-text-main'
                }`}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

export function DateOfBirthPickerModal({
  visible,
  value,
  onClose,
  onConfirm,
  onClear,
}) {
  const cutoff = useMemo(() => {
    const now = new Date();
    return {
      year: now.getUTCFullYear() - 14,
      month: now.getUTCMonth() + 1,
      day: now.getUTCDate(),
    };
  }, []);
  const maxYear = cutoff.year;
  const initialParts = useMemo(
    () => parseIsoDate(value, Math.min(1999, maxYear)),
    [value, maxYear]
  );

  const [selectedYear, setSelectedYear] = useState(initialParts.year);
  const [selectedMonth, setSelectedMonth] = useState(initialParts.month);
  const [selectedDay, setSelectedDay] = useState(initialParts.day);
  const [syncedValue, setSyncedValue] = useState(value);
  const [wasVisible, setWasVisible] = useState(visible);

  if (visible && (!wasVisible || syncedValue !== value)) {
    const next = parseIsoDate(value, Math.min(1999, maxYear));
    setSelectedYear(Math.min(maxYear, Math.max(MIN_YEAR, next.year)));
    setSelectedMonth(next.month);
    setSelectedDay(next.day);
    setSyncedValue(value);
    setWasVisible(true);
  } else if (!visible && wasVisible) {
    setWasVisible(false);
  }

  const dayScrollRef = useRef(null);
  const monthScrollRef = useRef(null);
  const yearScrollRef = useRef(null);

  useEffect(() => {
    if (!visible) return undefined;
    const timer = setTimeout(() => {
      const dayIdx = Math.max(0, selectedDay - 1);
      const monthIdx = Math.max(0, selectedMonth - 1);
      const yearIdx = Math.max(0, maxYear - selectedYear);
      dayScrollRef.current?.scrollTo({ y: Math.max(0, (dayIdx - 1) * ITEM_HEIGHT), animated: false });
      monthScrollRef.current?.scrollTo({ y: Math.max(0, (monthIdx - 1) * ITEM_HEIGHT), animated: false });
      yearScrollRef.current?.scrollTo({ y: Math.max(0, (yearIdx - 1) * ITEM_HEIGHT), animated: false });
    }, 60);
    return () => clearTimeout(timer);
  }, [visible, selectedDay, selectedMonth, selectedYear, maxYear]);

  const yearOptions = useMemo(() => {
    const list = [];
    for (let y = maxYear; y >= MIN_YEAR; y -= 1) {
      list.push({ value: y, label: String(y) });
    }
    return list;
  }, [maxYear]);

  const maxAllowedMonth = selectedYear === cutoff.year ? cutoff.month : 12;
  const effectiveMonth = Math.min(selectedMonth, maxAllowedMonth);

  const monthOptions = useMemo(
    () =>
      Array.from({ length: maxAllowedMonth }, (_, idx) => ({
        value: idx + 1,
        label: `Th${idx + 1}`,
      })),
    [maxAllowedMonth]
  );

  const monthDays = getDaysInMonth(selectedYear, effectiveMonth);
  const maxDays =
    selectedYear === cutoff.year && effectiveMonth === cutoff.month
      ? Math.min(monthDays, cutoff.day)
      : monthDays;
  const effectiveDay = Math.min(selectedDay, maxDays);

  const dayOptions = useMemo(
    () =>
      Array.from({ length: maxDays }, (_, idx) => ({
        value: idx + 1,
        label: String(idx + 1).padStart(2, '0'),
      })),
    [maxDays]
  );

  const handleJumpDecade = (targetYear) => {
    const clamped = Math.min(maxYear, Math.max(MIN_YEAR, targetYear));
    setSelectedYear(clamped);
    const index = maxYear - clamped;
    if (yearScrollRef.current?.scrollTo) {
      yearScrollRef.current.scrollTo({
        y: Math.max(0, (index - 1) * ITEM_HEIGHT),
        animated: true,
      });
    }
  };

  const handleConfirm = () => {
    const iso = formatIsoDate({
      year: selectedYear,
      month: effectiveMonth,
      day: effectiveDay,
    });
    onConfirm?.(iso);
    onClose?.();
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View className="flex-1 justify-end bg-black/45">
        <Pressable
          className="flex-1"
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Đóng hộp chọn ngày sinh"
        />
        <SafeAreaView edges={['bottom']} className="rounded-t-2xl bg-white pb-6 pt-4">
          {/* Header */}
          <View className="flex-row items-center justify-between border-b border-taca-border px-4 pb-3">
            <View className="flex-row items-center gap-2">
              <Calendar size={18} color="#0068A0" />
              <View>
                <Text className="text-base font-bold text-taca-text-main">
                  Chọn ngày sinh
                </Text>
                <Text className="text-xs font-medium text-taca-buyer">
                  {String(effectiveDay).padStart(2, '0')} tháng {effectiveMonth},{' '}
                  {selectedYear}
                </Text>
              </View>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Đóng"
              className="h-9 w-9 items-center justify-center rounded-full bg-taca-surface"
            >
              <X size={18} color="#475569" />
            </Pressable>
          </View>

          {/* Quick Decade Jump */}
          <View className="px-4 pt-3">
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {DECADE_SHORTCUTS.map((item) => {
                const inDecade =
                  selectedYear >= item.min && selectedYear <= item.max;
                return (
                  <Pressable
                    key={item.label}
                    onPress={() => handleJumpDecade(item.year)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Chọn thập niên ${item.label}`}
                    accessibilityState={{ selected: inDecade }}
                    className={`rounded-full border px-3 py-1.5 ${
                      inDecade
                        ? 'border-taca-buyer bg-taca-buyer-light'
                        : 'border-taca-border bg-white'
                    }`}
                  >
                    <Text
                      className={`text-xs font-semibold ${
                        inDecade ? 'text-taca-buyer' : 'text-taca-text-muted'
                      }`}
                    >
                      Thập niên {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {/* 3-Column Picker */}
          <View className="mt-3 flex-row gap-2.5 px-4">
            <PickerColumn
              label="Ngày"
              options={dayOptions}
              selectedValue={effectiveDay}
              onSelect={setSelectedDay}
              scrollRef={dayScrollRef}
            />
            <PickerColumn
              label="Tháng"
              options={monthOptions}
              selectedValue={effectiveMonth}
              onSelect={setSelectedMonth}
              scrollRef={monthScrollRef}
            />
            <PickerColumn
              label="Năm"
              options={yearOptions}
              selectedValue={selectedYear}
              onSelect={setSelectedYear}
              scrollRef={yearScrollRef}
            />
          </View>

          {/* Footer Actions */}
          <View className="mt-4 flex-row items-center gap-2.5 px-4">
            {value && onClear ? (
              <View className="w-28">
                <Button
                  title="Xóa"
                  variant="outline"
                  onPress={() => {
                    onClear();
                    onClose?.();
                  }}
                />
              </View>
            ) : null}
            <View className="flex-1">
              <Button
                title="Xác nhận ngày sinh"
                icon={<Check size={16} color="#FFFFFF" />}
                onPress={handleConfirm}
              />
            </View>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

export default DateOfBirthPickerModal;
