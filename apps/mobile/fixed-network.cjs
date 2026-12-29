const { withMainApplication } = require("expo/config-plugins");
module.exports = function fixedNetwork(config, { origin }) {
  return withMainApplication(config, (cfg) => {
    const anchor = "super.onCreate()";
    const main = cfg.modResults;
    if (main.language !== "kt" || main.contents.split(anchor).length !== 2)
      throw Error("Unknown Android template");
    const host = origin ? new URL(origin).hostname : "127.0.0.1";
    const ports = origin ? "url.port == 443" : "(url.port == 8787 || url.port == 8788)";
    const bounds = ["regular", "local", "owner", "upgrade"].includes(process.env.EXPO_PUBLIC_MODE)
      ? ".connectTimeout(5, java.util.concurrent.TimeUnit.SECONDS).readTimeout(12, java.util.concurrent.TimeUnit.SECONDS).writeTimeout(12, java.util.concurrent.TimeUnit.SECONDS).callTimeout(15, java.util.concurrent.TimeUnit.SECONDS)"
      : "";
    const longerRead = ["owner", "upgrade"].includes(process.env.EXPO_PUBLIC_MODE)
      ? 'if (chain.request().method == "POST" && url.encodedPath.matches(Regex("/v1/families/[0-9a-f-]{36}/luna"))) chain.withReadTimeout(33, java.util.concurrent.TimeUnit.SECONDS).proceed(chain.request()) else '
      : "";
    const provider = "com.facebook.react.modules.network.OkHttpClientProvider";
    main.contents = main.contents.replace(
      anchor,
      `${anchor}
    if(android.os.Build.VERSION.SDK_INT>=30 && android.os.Process.isIsolated()) return
    ${provider}.setOkHttpClientFactory {
      ${provider}.createClientBuilder()
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)${bounds}
        // Retire idle sockets before the 15 s ledger poll races a server idle close.
        // This never interrupts an active call or retries an ambiguous operation.
        .connectionPool(okhttp3.ConnectionPool(5, 10L, java.util.concurrent.TimeUnit.SECONDS))
        .addInterceptor { chain ->
          val url = chain.request().url
          if (!(url.isHttps && url.host == "${host}" && ${ports} && url.username.isEmpty() && url.password.isEmpty())) {
            throw java.io.IOException("Unexpected origin")
          }
          ${longerRead}chain.proceed(chain.request())
        }.build()
    }`,
    );
    return cfg;
  });
};
