import { useEffect, useRef } from 'react';
import { Stack } from 'expo-router';
import { useAuth } from '../../src/providers/AuthProvider';

export default function AuthLayout() {
  const { isAuthenticated, clearPendingAuthAction } = useAuth();
  const isAuthRef = useRef(isAuthenticated);

  useEffect(() => {
    isAuthRef.current = isAuthenticated;
  }, [isAuthenticated]);

  useEffect(
    () => () => {
      if (!isAuthRef.current) {
        clearPendingAuthAction();
      }
    },
    [clearPendingAuthAction]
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
