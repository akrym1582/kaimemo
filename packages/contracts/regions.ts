import { z } from "zod";

// Coordinates are integer thousandths of the exact upright preview, not device pixels.
const edge = z.int().min(0).max(1000);
export const region = z.strictObject({ left: edge, top: edge, right: edge, bottom: edge });
export type Region = z.infer<typeof region>;
export const detection = z.strictObject({
  count: z.int().min(0).max(10),
  uncertain: z.boolean(),
  boxes: z.array(region).max(10),
});
export function checkedRegions(value: unknown, width: number, height: number) {
  const { count, boxes } = detection.parse(value);
  if (
    count !== boxes.length ||
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 64 ||
    height < 64 ||
    Math.max(width, height) > 1280 ||
    width * height > 1200000
  )
    throw Error("Dimensions");
  const pixels = boxes.map(({ left, top, right, bottom }) => {
    const l = Math.floor((left * width) / 1000),
      t = Math.floor((top * height) / 1000),
      r = Math.ceil((right * width) / 1000),
      b = Math.ceil((bottom * height) / 1000);
    if ((right - left) * (bottom - top) < 10000 || r - l < 64 || b - t < 64)
      throw Error("Tiny region");
    return [l, t, r, b];
  });
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1)) {
      if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
        throw Error("Overlap");
    }
  return pixels;
}
