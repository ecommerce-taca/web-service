const tacaPreset = require('../shared/ui-components/tailwind-preset');

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    './app/**/*.{js,jsx,ts,tsx}',
    './src/**/*.{js,jsx,ts,tsx}',
  ],
  presets: [
    require('nativewind/preset'),
    tacaPreset,
  ],
  theme: {
    extend: {
      colors: {
        taca: {
          buyer: {
            DEFAULT: '#0068A0',
            hover: '#004E7A',
            light: '#E6F3FA',
            border: '#B3D9EE',
          },
          success: '#10A048',
          surface: '#F5F7FA',
          border: '#E4EAF1',
        },
      },
      fontFamily: {
        sans: ['PlusJakartaSans_400Regular', 'System'],
        medium: ['PlusJakartaSans_500Medium', 'System'],
        semibold: ['PlusJakartaSans_600SemiBold', 'System'],
        bold: ['PlusJakartaSans_700Bold', 'System'],
      },
    },
  },
  plugins: [],
};
