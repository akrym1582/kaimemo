package jp.kaimemo.device

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import android.system.Os
import android.util.Base64
import java.io.ByteArrayOutputStream


private const val maxBytes = 4*1024*1024
private val supported = setOf("application/pdf","image/jpeg","image/png")

// No cache file, even while parsing a PDF. Close the anonymous fd on all exits.
internal fun <T> pdf(data: ByteArray, read: (PdfRenderer)->T): T {
  require(Build.VERSION.SDK_INT >= 30)
  val fd = Os.memfd_create("flyer",0)
  try {
    ParcelFileDescriptor.AutoCloseOutputStream(ParcelFileDescriptor.dup(fd)).use { it.write(data) }
    Os.lseek(fd,0,0)
    ParcelFileDescriptor.dup(fd).use { copy ->
      PdfRenderer(copy).use { doc ->
        require(doc.pageCount in 1..5)
        return read(doc)
      }
    }
  } finally { Os.close(fd) }
}

internal fun readFlyer(context: Context, uri: Uri, declared: String?): Map<String,Any> {
  require(uri.scheme=="content" && !uri.authority.isNullOrBlank())
  require(uri.authority?.startsWith(context.packageName)!=true)
  require(context.checkUriPermission(uri,android.os.Process.myPid(),android.os.Process.myUid(),Intent.FLAG_GRANT_READ_URI_PERMISSION)==PackageManager.PERMISSION_GRANTED)
  val type=context.contentResolver.getType(uri)
  require(type in supported && (declared==null || declared==type))
  val bytes = ByteArrayOutputStream()
  requireNotNull(context.contentResolver.openInputStream(uri)).use { stream ->
    val buffer = ByteArray(16384)
    while(true){
      val n=stream.read(buffer)
      if(n<0) break
      require(n>0 && bytes.size()+n<=maxBytes)
      bytes.write(buffer,0,n)
    }
  }
  val data=bytes.toByteArray()
  val pages = if(type=="application/pdf"){
    require(data.size>=8 && String(data,0,5,Charsets.US_ASCII)=="%PDF-")
    if(isOwner(context)) isolatedPage(context,data,-1).first else pdf(data){ it.pageCount }
  } else {
    val bounds=android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds=true }
    android.graphics.BitmapFactory.decodeByteArray(data,0,data.size,bounds)
    require(bounds.outMimeType==type && bounds.outWidth>0 && bounds.outHeight>0 && bounds.outWidth.toLong()*bounds.outHeight<=16000000)
    1
  }
  return mapOf("data" to Base64.encodeToString(data,Base64.NO_WRAP),"pages" to pages,"pdf" to (type=="application/pdf"))
}
internal fun raster(data:ByteArray,index:Int)=pdf(data){ doc ->
    doc.openPage(index).use { page ->
      require(page.width in 1..10000 && page.height in 1..10000)
      val factor=1800f/maxOf(page.width,page.height)
      val bmp=Bitmap.createBitmap((page.width*factor).toInt(),(page.height*factor).toInt(),Bitmap.Config.ARGB_8888)
      bmp.eraseColor(Color.WHITE)
      page.render(bmp,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
      bmp
    }
  }
internal fun renderFlyer(context:Context,encoded:String, isPdf:Boolean, index:Int):Map<String,String>{
  require(encoded.length<=5600000)
  val data=Base64.decode(encoded,Base64.NO_WRAP)
  require(data.size<=maxBytes)
  val bitmap=if(isPdf) {
    if(isOwner(context)) requireNotNull(isolatedPage(context,data,index).second)
    else raster(data,index)
  } else { require(index==0); decodeReceipt(data) }
  return try { recognize(bitmap) } finally { bitmap.recycle() }
}
