"""Generate a deterministic, large two-page raster flyer. Commit only gzip, expand in CI."""
import gzip
from pathlib import Path
from subprocess import check_output

objects = [b"<< /Type /Catalog /Pages 2 0 R >>",
           b"<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>"]


def stream(meta, data):
    return b"<< " + meta + b" /Length %d >>\nstream\n" % len(data) + data + b"\nendstream"


def page(width, height, blocks):
    args = ["convert", "-size", f"{width}x{height}", "xc:white", "-font",
            "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"]
    for x, y, step, pt, labels in blocks:
        for i, label in enumerate(labels):
            args += ["-fill", "#1957bf" if i == 0 else "#132848", "-pointsize", str(pt),
                     "-annotate", f"+{x}+{y+step*i}", label]
    pixels = check_output(args+["-strip", "-depth", "8", "rgb:-"])
    assert len(pixels) == width * height * 3
    n = len(objects) + 1
    objects.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {width} {height}] /Resources << /XObject << /I {n+2} 0 R >> >> /Contents {n+1} 0 R >>".encode())
    objects.append(stream(b"", f"q {width} 0 0 {height} 0 0 cm /I Do Q".encode()))
    objects.append(stream(f"/Type /XObject /Subtype /Image /Width {width} /Height {height} /ColorSpace /DeviceRGB /BitsPerComponent 8".encode(), pixels))


page(1100, 1560, [(90, 110, 155, 74, [
    "みどりマート", "フレッシュミルク", "1000ml", "税込198円",
    "北の紅茶", "1000ml", "税込268円", "本日終日", "ほかに1000円以上"])])
page(800, 1100, [
    (55, 75, 99, 60, ["水曜限定", "白桃ゼリー", "300g", "税抜178円", "税込192.24円"]),
    (30, 600, 74, 37, ["木曜限定", "赤い果実", "100gあたり", "税抜185円", "会員限定", "2パックまで"]),
    (410, 600, 74, 37, ["金曜限定", "星のパン", "5個入り", "2点で350円", "クーポン", "1500円以上"])])
pdf = bytearray(b"%PDF-1.4\n")
xref = [b"0000000000 65535 f \n"]
for i, obj in enumerate(objects, 1):
    xref.append(b"%010d 00000 n \n" % len(pdf))
    pdf.extend(b"%d 0 obj\n" % i + obj + b"\nendobj\n")
start = len(pdf)
pdf.extend(b"xref\n0 %d\n" % len(xref) + b"".join(xref))
pdf.extend(b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(xref), start))
assert 7_200_000 < len(pdf) <= 8 * 1024**2
Path("fixtures/Dense.pdf.gz").write_bytes(gzip.compress(bytes(pdf), mtime=0))
