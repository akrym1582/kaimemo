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

internal fun recognize(bitmap: Bitmap): Map<String,String> {
  require(bitmap.width.toLong()*bitmap.height <= 16000000)
  val scale = minOf(1f, 1800f / maxOf(bitmap.width,bitmap.height))
  val pixels = Bitmap.createScaledBitmap(bitmap,(bitmap.width*scale).toInt(),(bitmap.height*scale).toInt(),true)
  val client = TextRecognition.getClient(JapaneseTextRecognizerOptions.Builder().build())
  try {
    val result = Tasks.await(client.process(InputImage.fromBitmap(pixels,0)),30,TimeUnit.SECONDS)
    val lines = result.textBlocks.flatMap { it.lines }.sortedBy { it.boundingBox?.top }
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
    return mapOf("positions" to positions,"raw" to text, "image" to Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP))
  } finally {
    client.close()
  }
}
