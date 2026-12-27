const { getDefaultConfig } = require("expo/metro-config");
const config = getDefaultConfig(__dirname);
config.cacheVersion = [config.cacheVersion, process.env.EXPO_PUBLIC_MODE].join("-");
if (["demo", "offline"].includes(process.env.EXPO_PUBLIC_MODE)) {
  config.resolver.resolveRequest = (ctx, name, platform) => {
    const local = require("node:path").dirname(ctx.originModulePath) === __dirname;
    const replacement =
      local && name === "./session" ? "./offline" : local && name === "./App" ? "./Demo" : name;
    return ctx.resolveRequest(ctx, replacement, platform);
  };
}
if (["manual", "preview", "regular", "local"].includes(process.env.EXPO_PUBLIC_MODE)) {
  config.resolver.resolveRequest = (ctx, name, platform) => {
    const local = require("node:path").dirname(ctx.originModulePath) === __dirname;
    if (local && ["regular", "local"].includes(process.env.EXPO_PUBLIC_MODE)) {
      if (name === "./App") return ctx.resolveRequest(ctx, "./Regular", platform);
      if (name === "./samples") return ctx.resolveRequest(ctx, "./no-samples", platform);
      if (process.env.EXPO_PUBLIC_MODE === "regular") {
        if (name === "./issuer") return ctx.resolveRequest(ctx, "./issuer-regular", platform);
        if (name === "./copy") return ctx.resolveRequest(ctx, "./regular-copy", platform);
      }
    }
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
