// Metro replacement for manual builds. Never open a picker or subscribe to intents.
export function useShare() {
  return { version: 0 };
}
export function useCameraPermissions() {
  return [null];
}
export function CameraView() {
  throw Error("Unsupported camera");
}
export function Offers() {
  throw Error("Unsupported offers");
}
export function Receipt() {
  throw Error("Unsupported receipt");
}
