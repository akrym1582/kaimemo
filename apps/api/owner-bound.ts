// Fallback to the published model input maximum until a narrower upper
// bound includes the complete Azure Chat request for this exact modality.
// Do not derive it from a secret, a mean observed usage or another model.
export function inputCeiling(_mode: "text" | "image"): number {
  return 922_000;
}
