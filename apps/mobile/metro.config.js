const { getDefaultConfig } = require("expo/metro-config");
const config = getDefaultConfig(__dirname);
config.cacheVersion = [config.cacheVersion, process.env.EXPO_PUBLIC_MODE].join("-");
module.exports = config;
