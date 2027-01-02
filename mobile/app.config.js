const deriveIosUrlScheme = () => {
  const explicit = String(process.env.EXPO_PUBLIC_GOOGLE_IOS_URL_SCHEME || '').trim();
  if (explicit) return explicit;
  const iosClientId = String(process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || '').trim();
  if (!iosClientId) return '';
  if (iosClientId.startsWith('com.googleusercontent.apps.')) {
    return iosClientId;
  }
  const suffix = '.apps.googleusercontent.com';
  if (iosClientId.endsWith(suffix)) {
    const prefix = iosClientId.slice(0, -suffix.length);
    if (prefix) return `com.googleusercontent.apps.${prefix}`;
  }
  return '';
};

module.exports = ({ config = {} } = {}) => {
  const isProductionBuild =
    process.env.EAS_BUILD_PROFILE === 'production' ||
    process.env.APP_ENV === 'production';
  const isExplicitDevBuild =
    process.env.EAS_BUILD_PROFILE === 'development' ||
    process.env.EXPO_PUBLIC_ALLOW_CLEARTEXT === 'true';
  const allowCleartextTraffic = !isProductionBuild && isExplicitDevBuild;

  let hasBuildProperties = false;
  let hasGoogleSignin = false;
  const plugins = (config.plugins || []).map((plugin) => {
    const isBuildPropsTuple = Array.isArray(plugin) && plugin[0] === 'expo-build-properties';
    const isBuildPropsString = plugin === 'expo-build-properties';
    if (isBuildPropsTuple || isBuildPropsString) {
      hasBuildProperties = true;
      const existingOpts = isBuildPropsTuple ? plugin[1] || {} : {};
      return [
        'expo-build-properties',
        {
          ...existingOpts,
          android: {
            ...(existingOpts.android || {}),
            // Chỉ cho phép HTTP cleartext ở dev/preview; production bắt buộc HTTPS
            usesCleartextTraffic: allowCleartextTraffic,
          },
        },
      ];
    }
    const isGoogleTuple =
      Array.isArray(plugin) && plugin[0] === '@react-native-google-signin/google-signin';
    const isGoogleString = plugin === '@react-native-google-signin/google-signin';
    if (isGoogleTuple || isGoogleString) {
      hasGoogleSignin = true;
    }
    return plugin;
  });

  if (!hasBuildProperties) {
    plugins.push([
      'expo-build-properties',
      {
        android: {
          usesCleartextTraffic: allowCleartextTraffic,
        },
      },
    ]);
  }

  const iosUrlScheme = deriveIosUrlScheme();
  if (!hasGoogleSignin && iosUrlScheme) {
    plugins.push([
      '@react-native-google-signin/google-signin',
      {
        iosUrlScheme,
      },
    ]);
  }

  return {
    ...config,
    plugins,
  };
};
