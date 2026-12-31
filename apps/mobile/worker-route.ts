// A literal base is supplied by the approved issuer module, never a form or deep link.
const routes = {
  GET: /^\/v1\/(me|families\/[a-f0-9-]{36}\/(members|registration|changes|product-names))$/,
  POST: /^\/(auth\/(challenge|google|refresh)|v1\/(logout|inspect|accept|families(\/[a-f0-9-]{36}\/(invite|leave|operations|luna|product-names))?))$/,
  PUT: /^\/v1\/families\/[a-f0-9-]{36}\/registration$/,
  DELETE: /^\/v1\/(devices\/[a-f0-9-]{36}|families\/[a-f0-9-]{36}\/(remove|members\/[\w-]{43}))$/,
};
export function workerRoute(origin: string, method: string, path: string, owner = false) {
  const base = owner ? origin.replace("https://kaimemo.", "https://kaimemo-regular.") : origin;
  if (
    !/^https:\/\/kaimemo-regular\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/.test(base) ||
    (owner && !origin.startsWith("https://kaimemo.")) ||
    !Object.hasOwn(routes, method) ||
    (!(owner && method === "POST" && /^\/enroll\/(challenge|request)$/.test(path)) &&
      !routes[method as keyof typeof routes].test(path))
  )
    throw Error("Unsupported Worker route");
  return origin + path;
}
export async function workerRequest(
  origin: string,
  path: string,
  options: RequestInit & { method: string },
  send = fetch,
  owner = false,
) {
  const target = workerRoute(origin, options.method, path, owner);
  const response = await send(target, { ...options, redirect: "error" });
  if (
    (response.status >= 300 && response.status < 400) ||
    response.redirected ||
    (response.url && response.url !== target)
  )
    throw Error("Unexpected Worker response");
  return response;
}
