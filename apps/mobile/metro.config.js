const { getDefaultConfig } = require("expo/metro-config");
const config = getDefaultConfig(__dirname);
config.cacheVersion = [config.cacheVersion, process.env.EXPO_PUBLIC_MODE].join("-");
if (process.env.EXPO_PUBLIC_MODE === "demo") {
  config.resolver.resolveRequest = (ctx, name, platform) => {
    const local = require("node:path").dirname(ctx.originModulePath) === __dirname;
    const replacement =
      local && name === "./session" ? "./offline" : local && name === "./App" ? "./Demo" : name;
    return ctx.resolveRequest(ctx, replacement, platform);
  };
}
if (["manual", "preview"].includes(process.env.EXPO_PUBLIC_MODE)) {
  config.resolver.resolveRequest = (ctx, name, platform) => {
    const local = require("node:path").dirname(ctx.originModulePath) === __dirname;
    if (local && name === "./issuer" && process.env.EXPO_PUBLIC_MODE === "preview")
      return ctx.resolveRequest(ctx, "./issuer-pilot", platform);
    const replacement =
      local && name === "./App"
        ? "./Manual"
        : local && ["./Receipt", "./Offers", "./share", "expo-camera"].includes(name)
          ? "./no-media"
          : name;
    return ctx.resolveRequest(ctx, replacement, platform);
  };
}
module.exports = config;
