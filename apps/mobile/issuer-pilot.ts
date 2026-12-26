import { approvedPilot } from "../../packages/contracts/approval";
import { proposal } from "../../packages/contracts/preview";
import { mode } from "./mode";

const pins = proposal.parse(approvedPilot());
if (mode !== "preview") throw Error("Unexpected identity provider");
export const origin = pins.origin;
export function obtain(
  native: { google(id: string, nonce: string): Promise<string> },
  nonce: string,
) {
  return native.google(pins.web, nonce);
}
