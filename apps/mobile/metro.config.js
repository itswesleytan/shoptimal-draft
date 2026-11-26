// Learn more: https://docs.expo.dev/versions/v58.0.0/sdk/sqlite/#web-setup
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// expo-sqlite on web (the trip store, expo-sqlite/kv-store) loads SQLite as WebAssembly.
config.resolver.assetExts.push('wasm');

// SharedArrayBuffer for expo-sqlite on web needs these headers. Dev server only: a hosted
// web build must send the same two headers from its web server.
config.server.enhanceMiddleware = (middleware) => (req, res, next) => {
  res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  middleware(req, res, next);
};

module.exports = config;
