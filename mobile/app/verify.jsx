import { Redirect, useLocalSearchParams } from 'expo-router';

export default function VerifyEmailDeepLinkAlias() {
  const params = useLocalSearchParams();
  const nextParams = {};
  if (typeof params.t === 'string' && params.t) nextParams.t = params.t;
  if (typeof params.token === 'string' && params.token) nextParams.token = params.token;
  if (typeof params.email === 'string' && params.email) nextParams.email = params.email;

  return (
    <Redirect
      href={{
        pathname: '/(auth)/verify-email',
        params: nextParams,
      }}
    />
  );
}
