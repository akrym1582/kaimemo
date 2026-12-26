"""Build an image-only PDF so tests must use the real Japanese OCR pipeline."""
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from subprocess import run
from io import BytesIO

examples = [
    ["みどりマート","北の牧場","ヨーグルト","350g","税込148円","1点セット","条件なし"],
    ["あおぞら商店","青空食品","食パン","1個","税込350円","2点セット","条件なし"],
    ["みどりマート","青空食品","たまご","10個","税込198円","1点セット","土曜限定","ほかに1000円以上","1点まで"],
]
pdf = canvas.Canvas("fixtures/Flyer.pdf",pagesize=(550,780),invariant=True)
for i, example in enumerate(examples):
    args=["convert","-size","1100x1560","xc:white","-fill","#e1eeff","-draw","rectangle 0,0 1100,142",
          "-font","/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"]
    for n,line in enumerate(example+["掲載2026/12/01 08:00","開始2026/12/01 09:00","終了2027/01/31 23:59"]):
        args+=["-fill","#1957bf" if n==0 else "#a63d08" if n==4 else "#132848",
               "-pointsize","77" if n in [2,4] else "61","-annotate",f"+90+{105+125*n}",line]
    png=run(args+["-strip","-depth","8","png:-"],capture_output=True,check=True).stdout
    if not i:
        with open("fixtures/Flyer.png","wb") as file:
            file.write(png)
    pdf.drawImage(ImageReader(BytesIO(png)),0,0,550,780)
    pdf.showPage()
pdf.save()
