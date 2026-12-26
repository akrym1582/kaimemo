// Offline SQL generator for the operator only. No ID token, email or raw sub input.
import { z } from "zod";
const slot = z.union([z.literal(1), z.literal(2)]);
const hex = z.string().regex(/^[a-f0-9]{32}$/);
export function openWindow(number) {
  return `DELETE FROM enrollment WHERE expires<=unixepoch();
INSERT INTO enrollment(singleton,slot) VALUES(1,${slot.parse(number)});`;
}
export function approve(record) {
  const r = z
    .strictObject({
      slot,
      window_id: hex,
      receipt: hex,
      subject_tag: z.string().regex(/^[\w-]{43}$/),
      expires: z.int().positive(),
      consent: z.literal("verified-in-person"),
    })
    .parse(record);
  return `INSERT INTO pilot(slot,issuer,subject_tag)
SELECT slot,'https://accounts.google.com',subject_tag FROM enrollment
WHERE slot=${r.slot} AND window_id='${r.window_id}' AND receipt='${r.receipt}'
AND subject_tag='${r.subject_tag}' AND expires=${r.expires} AND expires>unixepoch();`;
}
