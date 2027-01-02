import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { AlertCircle, Eye, EyeOff } from 'lucide-react-native';

export function Input({
  label,
  value,
  onChangeText,
  placeholder,
  error,
  helperText,
  leftIcon = null,
  rightIcon = null,
  secureTextEntry = false,
  showPasswordToggle = false,
  keyboardType = 'default',
  autoCapitalize = 'none',
  editable = true,
  className = '',
  inputClassName = '',
  onFocus,
  onBlur,
  accessibilityLabel,
  accessibilityState,
  ...rest
}) {
  const [focused, setFocused] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);

  const isPasswordHidden = secureTextEntry && !passwordVisible;
  const borderClass = error
    ? 'border-taca-sale'
    : focused
      ? 'border-taca-buyer'
      : 'border-taca-border';

  return (
    <View className={`w-full ${className}`}>
      {label ? (
        <Text className="mb-1.5 text-[13px] font-semibold text-slate-700">
          {label}
        </Text>
      ) : null}

      <View
        className={`h-12 flex-row items-center rounded-[10px] border bg-white px-3.5 ${borderClass} ${!editable ? 'bg-taca-surface opacity-70' : ''}`}
      >
        {leftIcon ? <View className="mr-2.5">{leftIcon}</View> : null}
        <TextInput
          {...rest}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor="#94A3B8"
          secureTextEntry={isPasswordHidden}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          editable={editable}
          accessibilityLabel={accessibilityLabel || label || placeholder}
          accessibilityState={{ disabled: !editable, ...(accessibilityState || {}) }}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          className={`flex-1 font-sans text-sm text-taca-text-main ${inputClassName}`}
        />
        {showPasswordToggle && secureTextEntry ? (
          <Pressable
            onPress={() => setPasswordVisible((prev) => !prev)}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={passwordVisible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
            className="ml-2 p-1"
          >
            {passwordVisible ? (
              <EyeOff size={18} color="#64748B" />
            ) : (
              <Eye size={18} color="#64748B" />
            )}
          </Pressable>
        ) : rightIcon ? (
          <View className="ml-2">{rightIcon}</View>
        ) : null}
      </View>

      {error ? (
        <View className="mt-1.5 flex-row items-center gap-1">
          <AlertCircle size={13} color="#E11D48" />
          <Text className="flex-1 text-xs text-taca-sale">{error}</Text>
        </View>
      ) : helperText ? (
        <Text className="mt-1 text-xs text-taca-text-muted">{helperText}</Text>
      ) : null}
    </View>
  );
}
