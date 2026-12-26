// Metro substitutes this module for the entire HTTP and identity client in demo builds.
export class Denied extends Error {}
export class Missing extends Error {}
export class Conflict extends Error {}
export class Reauthenticate extends Error {}
export function identity(): never {
  throw Error("Offline demo");
}
export async function api() {
  return identity();
}
export async function forget() {
  return identity();
}
