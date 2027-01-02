import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { useAuth } from '../../src/providers/AuthProvider';

export default function AuthLayout() {
  const { clearPendingAuthActionIfGuest } = useAuth();

  useEffect(
    () => () => {
      clearPendingAuthActionIfGuest();
    },
    [clearPendingAuthActionIfGuest]
  );

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: '#FFFFFF' },
      }}
    >
      <Stack.Screen name="login" />
      <Stack.Screen name="register" />
      <Stack.Screen name="forgot-password" />
      <Stack.Screen name="verify-email" />
    </Stack>
  );
}
