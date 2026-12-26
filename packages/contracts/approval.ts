import type { PreviewPins } from "./preview";

// This public checkout has no approved host or Google presenter. An environment
// variable, request header or Wrangler binding cannot authorize a pilot.
export function approvedPilot(): PreviewPins | null {
  return null;
}
