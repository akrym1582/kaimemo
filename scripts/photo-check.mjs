// Synthetic Vision.png only. Use the device's actual canvas layout, then
// check the final rendered PNG, not the rubber-band overlay in the editor.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { PNG } from "pngjs";
import assert from "node:assert/strict";

if (process.argv[2] === "gesture") {
  const adb = (...args) => execFileSync("adb", args, { encoding: "utf8" });
  adb("shell", "uiautomator", "dump", "/sdcard/canvas.xml");
  const xml = adb("exec-out", "cat", "/sdcard/canvas.xml");
  const node = xml.split("<node ").find((s) => s.includes('content-desc="加工する写真"'));
  assert(node);
  const [x, y, r, b] = node
    .match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
    .slice(1)
    .map(Number);
  assert(Math.abs((r - x) / (b - y) - 910 / 1150) < 0.01);
  const at = (u, v) => [String(Math.round(x + u * (r - x))), String(Math.round(y + v * (b - y)))];
  adb("shell", "input", "swipe", ...at(0.025, 0.81), ...at(0.68, 0.936), "850");
} else {
  const after = PNG.sync.read(readFileSync("photo-redacted.png"));
  const before = PNG.sync.read(readFileSync("photo-original.png"));
  const { width: w, height: h } = after;
  function ink(img, x, y) {
    return img.data[(y * w + x) * 4] < 24;
  }
  const bands = [];
  for (let y = 0; y < h; y++) {
    let start = 0;
    for (let x = 0; x < w; x++) {
      if (!ink(after, x, y)) start = x + 1;
      if (x - start > w * 0.3) {
        bands.push(y);
        break;
      }
    }
  }
  assert(bands.length > 50);
  // Vision.png spans 910 x 1150. Both previews use the same 310dp box.
  const height = (310 * 443) / 160;
  const left = (w - (height * 910) / 1150) / 2,
    top = bands[0] - 0.81 * height;
  function region(img, u0, v0, u1, v1) {
    let dark = 0,
      total = 0;
    for (let y = Math.round(top + height * v0); y < top + height * v1; y++)
      for (
        let x = Math.round(left + ((height * 910) / 1150) * u0);
        x < left + ((height * 910) / 1150) * u1;
        x++
      ) {
        total++;
        if (ink(img, x, y)) dark++;
      }
    return { dark, total };
  }
  const line = (img) => region(img, 0.055, 0.837, 0.59, 0.918);
  const masked = line(after),
    unmasked = line(before);
  assert.equal(masked.dark, masked.total);
  assert(unmasked.dark > 100 && unmasked.dark < unmasked.total / 2);
  const total = (img) => region(img, 0.04, 0.71, 0.53, 0.795);
  assert(total(after).dark > 100);
  assert.deepEqual(total(after), total(before));
  console.log({ unmasked, masked, total: total(after) });
}
