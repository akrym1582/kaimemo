"""Draw fictional slips. JPEG is stored sideways with EXIF orientation 6."""
from PIL import Image, ImageDraw, ImageFont
from pathlib import Path
canvas=Image.new('RGB',(1080,640),'#49566b')
for i,lines in enumerate([
    ['みどりマート','2026/11/02 11:25','牛乳1個260円','値引20円','内税8%','合計240円','お預り500円','お釣り260円'],
    ['あおぞら商店','2026/11/04 13:12','洗剤1個300円','外税10%','合計330円'],
    ['白波食品店','2026/11/09 16:45','りんご2個500円','外税8%','合計540円']]):
    slip=Image.new('RGB',(262,576),'white')
    pen=ImageDraw.Draw(slip)
    for j,line in enumerate(lines):
        font=ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',25 if j==1 else 32)
        pen.text((10,38+j*63),line,fill='black',font=font)
    # Distinct grayscale sentinels after 3:6:1 luma, inside adjacent bounding extents.
    marker=['#e00000','#00ee00','#ffdf00'][i]
    pen.rectangle((224,9,251,33),fill=marker)
    pen.rectangle((11,542,38,567),fill=marker)
    skew=slip.convert("RGBA").rotate(-12.6,expand=True,resample=Image.Resampling.BICUBIC)
    canvas.paste(skew,(220+i*320-skew.width//2,320-skew.height//2),skew)
out=Path('fixtures/trio')
out.mkdir(exist_ok=True)
for name,orientation,photo in [('Trio',6,canvas.transpose(Image.Transpose.ROTATE_90)),
                               ('Normal',1,canvas),('Transpose',5,canvas.transpose(Image.Transpose.TRANSPOSE))]:
    exif=Image.Exif()
    exif[274]=orientation
    photo.save(out/(name+'.jpg'),quality=95,exif=exif)
