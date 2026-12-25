module.exports = ({ config }) => {
  const isProductionBuild =
    process.env.EAS_BUILD_PROFILE === 'production' ||
    process.env.APP_ENV === 'production';

  let hasBuildProperties = false;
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
            usesCleartextTraffic: !isProductionBuild,
          },
        },
      ];
    }
    return plugin;
  });

  if (!hasBuildProperties) {
    plugins.push([
      'expo-build-properties',
      {
        android: {
          usesCleartextTraffic: !isProductionBuild,
        },
      },
    ]);
  }

  return {
    ...config,
    plugins,
  };
};
