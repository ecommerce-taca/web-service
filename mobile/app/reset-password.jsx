import { Redirect, useLocalSearchParams } from 'expo-router';

export default function ResetPasswordDeepLinkAlias() {
  const params = useLocalSearchParams();
  const nextParams = {};
  if (typeof params.t === 'string' && params.t) nextParams.t = params.t;
  if (typeof params.token === 'string' && params.token) nextParams.token = params.token;

  return (
    <Redirect
      href={{
        pathname: '/(auth)/forgot-password',
        params: nextParams,
      }}
    />
  );
}
