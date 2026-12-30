package jp.kaimemo.device

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import android.util.Base64
import androidx.exifinterface.media.ExifInterface
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.japanese.JapaneseTextRecognizerOptions
import java.io.ByteArrayOutputStream
import java.util.concurrent.TimeUnit

// Only decoded pixels cross the module boundary. Never copy a picker URI to disk.
internal fun selectedImage(context: Context, source: String): Bitmap {
  val uri = Uri.parse(source)
  require(uri.scheme == "content")
  val bytes = ByteArrayOutputStream()
  requireNotNull(context.contentResolver.openInputStream(uri)).use { stream ->
    val buffer = ByteArray(16384)
    while (true) {
      val count = stream.read(buffer)
      if (count < 0) break
      require(bytes.size() + count <= 8 * 1024 * 1024)
      bytes.write(buffer, 0, count)
    }
  }
  return decodeReceipt(bytes.toByteArray())
}

internal fun decodeReceipt(data: ByteArray): Bitmap {
  val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
  BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
  require(bounds.outMimeType in listOf("image/png", "image/jpeg"))
  require(bounds.outWidth > 0 && bounds.outHeight > 0 && bounds.outWidth.toLong() * bounds.outHeight <= 16000000)
  bounds.inJustDecodeBounds = false
  while (maxOf(bounds.outWidth,bounds.outHeight)/bounds.inSampleSize.coerceAtLeast(1) > 3200) {
    bounds.inSampleSize = bounds.inSampleSize.coerceAtLeast(1)*2
  }
  val bmp = requireNotNull(BitmapFactory.decodeByteArray(data, 0, data.size, bounds))
  val exif = ExifInterface(data.inputStream())
  val matrix = Matrix()
  if (exif.isFlipped) matrix.postScale(-1f, 1f)
  matrix.postRotate(exif.rotationDegrees.toFloat())
  return Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, matrix, true)
}

internal fun recognize(bitmap: Bitmap, vision: Boolean = false, columns:Boolean=false): Map<String,String> {
  require(bitmap.width.toLong()*bitmap.height <= 16000000)
  val scale = minOf(1f, 1800f / maxOf(bitmap.width,bitmap.height))
  val pixels = Bitmap.createScaledBitmap(bitmap,(bitmap.width*scale).toInt(),(bitmap.height*scale).toInt(),true)
  val client = TextRecognition.getClient(JapaneseTextRecognizerOptions.Builder().build())
  try {
    val lines = if(vision) emptyList() else Tasks.await(client.process(InputImage.fromBitmap(pixels,0)),30,TimeUnit.SECONDS)
      .textBlocks.flatMap { it.lines }.sortedBy { it.boundingBox?.top }
    val text = lines.joinToString("\n") { it.text }
    require(text.length <= 12000)
    val out = ByteArrayOutputStream()
    for (quality in listOf(88,70,50)) {
      out.reset()
      check(pixels.compress(Bitmap.CompressFormat.JPEG,quality,out))
      if (out.size() <= 450000) break
    }
    require(out.size() <= 450000)
    val positions = lines.joinToString(",") { (((it.boundingBox?.centerY() ?: 0)*100)/pixels.height).toString() }
    val horizontal=if(columns) mapOf("columns" to lines.joinToString(",") { line ->
      line.boundingBox?.let { "${it.left*1000/pixels.width}:${it.right*1000/pixels.width}" } ?: ""
    }) else emptyMap()
    return horizontal + mapOf("positions" to positions,"raw" to text, "image" to Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP))
  } finally {
    client.close()
  }
}

// Render only the selected pixels into a fresh metadata-free grayscale PNG.
// Rectangles in source coordinates (ten-thousandths), crop then opaque masks.
// Render from the original every time, never resample a previously edited image.
internal fun prepareReceipt(image: String, bounds: List<Int>): String {
  require(image.length <= 600000 && bounds.size in 4..84 && bounds.size%4 == 0)
  val rects = bounds.chunked(4)
  for ((l,t,r,b) in rects) require(l in 0 until r && t in 0 until b && r<=10000 && b<=10000)
  val source = decodeReceipt(Base64.decode(image,Base64.NO_WRAP))
  val (left,top,right,bottom) = rects.first()
  val x = source.width*left/10000
  val y = source.height*top/10000
  val crop = Bitmap.createBitmap(source,x,y,source.width*right/10000-x,source.height*bottom/10000-y)
  for (limit in listOf(1080,800,600,480)) {
    val scale = minOf(1f,limit.toFloat() / maxOf(crop.width,crop.height))
    val w=(crop.width*scale).toInt()
    val h=(crop.height*scale).toInt()
    require(w >= 64 && h >= 64)
    val bmp = Bitmap.createScaledBitmap(crop,w,h,true)
    // Round outwards and include an extra pixel for interpolation.
    val masks = rects.drop(1).map { (l,t,r,b) ->
      fun dx(v:Int)=(v*source.width/10000.0-x)*w/crop.width
      fun dy(v:Int)=(v*source.height/10000.0-y)*h/crop.height
      android.graphics.Rect(kotlin.math.floor(dx(l)).toInt()-1,kotlin.math.floor(dy(t)).toInt()-1,
        kotlin.math.ceil(dx(r)).toInt()+1,kotlin.math.ceil(dy(b)).toInt()+1)
    }
    pack(bmp,masks)?.let { return it }
  }
  error("Image too large")
}
private fun pack(bmp: Bitmap,masks: List<android.graphics.Rect>):String? {
  val w=bmp.width
  val h=bmp.height
  val packed=ByteArrayOutputStream()
  java.util.zip.DeflaterOutputStream(packed).use { stream ->
    val row=IntArray(w)
    val bytes=ByteArray(w+1)
    for(i in 0 until h){
      bmp.getPixels(row,0,w,0,i,w,1)

      for(j in row.indices){
        val rgb=row[j]
        bytes[j+1]=if(masks.any { it.contains(j,i) }) 0 else (((android.graphics.Color.red(rgb)*3+android.graphics.Color.green(rgb)*6+android.graphics.Color.blue(rgb))/10) and 248).toByte()
      }
      stream.write(bytes)
      if(packed.size()>320000) return null
    }
  }
  val output=ByteArrayOutputStream()
  val data=java.io.DataOutputStream(output)
  fun chunk(name:String,body:ByteArray){
    val type=name.toByteArray(Charsets.US_ASCII)
    data.writeInt(body.size)
    data.write(type)
    data.write(body)
    val crc=java.util.zip.CRC32()
    crc.update(type)
    crc.update(body)
    data.writeInt(crc.value.toInt())
  }
  data.writeInt(0x89504e47.toInt())
  data.writeInt(0x0d0a1a0a)
  chunk("IHDR",java.nio.ByteBuffer.allocate(13).putInt(w).putInt(h).put(8.toByte()).array())
  chunk("IDAT",packed.toByteArray())
  chunk("IEND",byteArrayOf())
  if(output.size()>320000) return null
  return Base64.encodeToString(output.toByteArray(),Base64.NO_WRAP)
}

// A pixel is copied only if its entire unit square is inside every clockwise
// half-plane. Evaluate the minimum cross product exactly (scale 1000, Long).
internal fun maskedReceipt(png:String, bounds:List<Int>):Bitmap {
  require(png.length<=426668 && bounds.size==8 && bounds.all {it in 0..1000})
  val source=decodeReceipt(Base64.decode(png,Base64.NO_WRAP))
  try {
    val w=source.width
    val h=source.height
    require(w in 64..1280 && h in 64..1280 && w*h<=1200000)
    val xs=LongArray(4){bounds[it*2].toLong()*w}
    val ys=LongArray(4){bounds[it*2+1].toLong()*h}
    val l=(xs.min()/1000).toInt()
    val t=(ys.min()/1000).toInt()
    val width=((xs.max()+999)/1000).toInt()-l
    val height=((ys.max()+999)/1000).toInt()-t
    require(width>=64 && height>=64)
    val dx=LongArray(4){xs[(it+1)%4]-xs[it]}
    val dy=LongArray(4){ys[(it+1)%4]-ys[it]}
    for(i in 0..3){
      val j=(i+1)%4
      require(dx[i]*dy[j]>dy[i]*dx[j])
    }
    val pixels=IntArray(width*height)
    source.getPixels(pixels,0,width,l,t,width,height)
    for(y in 0 until height) for(x in 0 until width) {
      for(i in 0..3) {
        val px=(x+l+(if(dy[i]>0) 1 else 0))*1000L
        val py=(y+t+(if(dx[i]<0) 1 else 0))*1000L
        if(dx[i]*(py-ys[i])<dy[i]*(px-xs[i])){
          pixels[y*width+x]=android.graphics.Color.WHITE
          break
        }
      }
    }
    return Bitmap.createBitmap(pixels,width,height,Bitmap.Config.ARGB_8888)
  } finally { source.recycle() }
}
