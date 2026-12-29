"""A synthetic two-price page for the owner PDF picker, no text layer."""
from io import BytesIO
from subprocess import run
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

pdf = canvas.Canvas("fixtures/Weekly.pdf", pagesize=(550,780), invariant=True)
for rows in [
    ["みどりマート", "フレッシュミルク", "1000ml", "税込198円", "北の紅茶", "1000ml", "税込268円", "本日終日", "ほかに1000円以上"],
    ["みどりマート", "野菜ジュース", "1000ml", "税別238円", "会員限定"],
    ["みどりマート", "食パン", "2点セット", "税込350円", "土曜限定"],
]:
    args = ["convert", "-size", "1100x1560", "xc:white", "-font", "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"]
    for i, label in enumerate(rows):
        args += ["-fill", "#1957bf" if i == 0 else "#132848", "-pointsize", "74", "-annotate", f"+90+{110+155*i}", label]
    image = run(args+["-strip","-depth","8","png:-"],capture_output=True,check=True).stdout
    pdf.drawImage(ImageReader(BytesIO(image)),0,0,550,780)
    pdf.showPage()
pdf.save()
