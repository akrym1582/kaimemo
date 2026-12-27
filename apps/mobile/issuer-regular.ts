import { approvedRegular, regularPins } from "../../packages/contracts/regular";
import { applicationId } from "expo-application";
const pins = regularPins.parse(approvedRegular());
if (applicationId !== pins.package) throw Error("Wrong Android package");
export const origin = pins.origin;
export function obtain(
  native: { google(id: string, nonce: string): Promise<string> },
  nonce: string,
) {
  if (!/^[\w-]{43}$/.test(nonce)) throw Error("Invalid challenge");
  return native.google(pins.web, nonce);
}
