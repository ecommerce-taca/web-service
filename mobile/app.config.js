module.exports = ({ config }) => {
  const isProductionBuild =
    process.env.EAS_BUILD_PROFILE === 'production' ||
    process.env.APP_ENV === 'production';

  const plugins = (config.plugins || []).map((plugin) => {
    if (Array.isArray(plugin) && plugin[0] === 'expo-build-properties') {
      return [
        'expo-build-properties',
        {
          ...plugin[1],
          android: {
            ...(plugin[1]?.android || {}),
            // Chỉ cho phép HTTP cleartext ở dev/preview; production bắt buộc HTTPS
            usesCleartextTraffic: !isProductionBuild,
          },
        },
      ];
    }
    return plugin;
  });

  return {
    ...config,
    plugins,
  };
};
