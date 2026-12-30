import { z } from "zod";
const edge = z.int().min(0).max(1000);
const point = z.strictObject({ x: edge, y: edge });
type P = z.infer<typeof point>;
export const region = z.strictObject({ tl: point, tr: point, br: point, bl: point });
export type Region = z.infer<typeof region>;
export const corners = (b: Region) => [b.tl, b.tr, b.br, b.bl];
export const detection = z.strictObject({
  count: z.int().min(0).max(10),
  uncertain: z.boolean(),
  boxes: z.array(region).max(10),
});
const cross = (a: P, b: P, c: P) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
// Exact integer separating axes: a shared vertex or edge has no interior overlap.
const apart = (a: P[], b: P[]) =>
  a.some((p, i) => b.every((q) => cross(p, a[(i + 1) % 4], q) <= 0));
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
  const quads = boxes.map((b) => {
    const { tl, tr, br, bl } = b;
    if (tl.x >= tr.x || bl.x >= br.x || tl.y >= bl.y || tr.y >= br.y) throw Error("Corner order");
    const points = corners(b);
    const area2 = cross(tl, tr, br) + cross(tl, br, bl);
    if (area2 < 20000) throw Error("Tiny area");
    for (const [i, p] of points.entries()) {
      const q = points[(i + 1) % 4];
      const length = Math.hypot((q.x - p.x) * width, (q.y - p.y) * height);
      if (
        cross(p, q, points[(i + 2) % 4]) <= 0 ||
        length < 64000 ||
        area2 * width * height < 2 * 64000 * length
      )
        throw Error("Invalid edge");
    }
    return points;
  });
  for (const [i, a] of quads.entries())
    for (const b of quads.slice(i + 1)) if (!apart(a, b) && !apart(b, a)) throw Error("Overlap");
  // No intermediate rounding. Android tests all four pixel corners at source resolution.
  return quads.map((points) => points.flatMap((p) => [p.x, p.y]));
}

// Keep the vertex centroid of this slip fixed, even far from the image center.
export function resizeRegion(
  boxes: Region[],
  index: number,
  expand: boolean,
  width: number,
  height: number,
) {
  const points = corners(boxes[index]);
  const change = (key: "x" | "y") => {
    const center = points.reduce((sum, p) => sum + p[key], 0) / 4;
    return (v: number) => Math.round(center + (v - center) * (expand ? 1.02 : 0.98));
  };
  const x = change("x"),
    y = change("y");
  const [tl, tr, br, bl] = points.map((p) => ({ x: x(p.x), y: y(p.y) }));
  const next = boxes.slice();
  next[index] = { tl, tr, br, bl };
  checkedRegions({ count: boxes.length, uncertain: false, boxes: next }, width, height);
  return next;
}
