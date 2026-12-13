const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '..');
const sharedRoot = path.resolve(monorepoRoot, 'shared');
const rootNodeModules = path.resolve(monorepoRoot, 'node_modules');

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const config = getDefaultConfig(projectRoot);

// Cho phép Metro đọc trực tiếp shared/utils và shared/ui-components/tailwind-preset.js
config.watchFolders = [sharedRoot];

// Ưu tiên mobile/node_modules và chặn tuyệt đối root monorepo node_modules (tránh xung đột React 18 Web vs React 19 RN)
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules')];

const rootNodeModulesRegex = new RegExp(`^${escapeRegex(rootNodeModules)}[\\\\/].*`);
const existingBlockList = config.resolver.blockList;
if (Array.isArray(existingBlockList)) {
  config.resolver.blockList = [...existingBlockList, rootNodeModulesRegex];
} else if (existingBlockList) {
  config.resolver.blockList = [existingBlockList, rootNodeModulesRegex];
} else {
  config.resolver.blockList = [rootNodeModulesRegex];
}

module.exports = withNativeWind(config, { input: './global.css' });
