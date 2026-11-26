/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  // Homebrew watchman is optional and often broken; jest's crawler is fast enough here.
  watchman: false,
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
};
