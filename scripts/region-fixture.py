"""Draw fictional slips. JPEG is stored sideways with EXIF orientation 6."""
from PIL import Image, ImageDraw, ImageFont
from pathlib import Path
canvas=Image.new('RGB',(1080,640),'#49566b')
for i,lines in enumerate([
    ['みどりマート','2026/11/02 11:25','牛乳1個260円','値引20円','内税8%','合計240円','お預り500円','お釣り260円'],
    ['あおぞら商店','2026/11/04 13:12','洗剤1個300円','外税10%','合計330円'],
    ['みどりマート','2026/11/09 16:45','りんご2個500円','外税8%','合計540円']]):
    slip=Image.new('RGB',(322,570),'white')
    pen=ImageDraw.Draw(slip)
    for j,line in enumerate(lines):
        font=ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',31 if j==1 else 39)
        pen.text((14,10+j*67),line,fill='black',font=font)
    canvas.paste(slip.rotate([0,1,-1][i],resample=Image.Resampling.BICUBIC,fillcolor="white"),(19+i*361,33))
exif=Image.Exif()
exif[274]=6
canvas.transpose(Image.Transpose.ROTATE_90).save(Path("fixtures/Trio.jpg"),quality=95,exif=exif)
