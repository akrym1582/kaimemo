from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

out = Path("fixtures/names")
out.mkdir(exist_ok=True)
font = ImageFont.truetype("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", 56)
for phase, shop, day, yen in [
    ("other", "あおぞら商店", 20, 340),
    ("repeat", "みどりマート", 21, 320),
]:
    image = Image.new("RGB", (700, 610), "white")
    pen = ImageDraw.Draw(image)
    for index, text in enumerate([
        shop, f"2026/11/{day} 14:10", f"牛乳1個{yen}円", "内税8%", f"合計{yen}円",
    ]):
        pen.text((28, 24 + 104 * index), text, fill="black", font=font)
    image.save(out / f"Name-{phase}.png")
