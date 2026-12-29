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


private const val imageLimit = 4*1024*1024
internal const val pdfLimit = 8*1024*1024
private fun limit(ctx:Context,pdf:Boolean)=if(pdf && isOwner(ctx)) pdfLimit else imageLimit

// Stream length is authoritative, not provider metadata. A stuck provider cannot
// start more readers. The single slot is released only after its stream closes.
private val reading=java.util.concurrent.atomic.AtomicBoolean()
internal fun readBounded(input:java.io.InputStream, maxBytes:Int):ByteArray {
  val bytes=ByteArrayOutputStream()
  val buffer=ByteArray(16384)
  while(true) {
    if(Thread.currentThread().isInterrupted) throw InterruptedException()
    val n=input.read(buffer,0,minOf(buffer.size,maxBytes-bytes.size()+1))
    if(n<0) return bytes.toByteArray()
    require(n>0 && bytes.size()+n<=maxBytes)
    bytes.write(buffer,0,n)
  }
}
private fun readSource(ctx:Context, uri:Uri, pdf:Boolean):ByteArray {
  val task=java.util.concurrent.FutureTask<ByteArray> {
    requireNotNull(ctx.contentResolver.openInputStream(uri)).use { readBounded(it,limit(ctx,pdf)) }
  }
  check(reading.compareAndSet(false,true))
  kotlin.concurrent.thread(name="flyer-reader",isDaemon=true) {
    try {task.run()} finally {reading.set(false)}
  }
  return try {task.get(15,java.util.concurrent.TimeUnit.SECONDS)} finally {task.cancel(true)}
}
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
  val data=readSource(context.applicationContext,uri,type=="application/pdf")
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
      require(minOf(page.width,page.height)*factor>=1f)
      val bmp=Bitmap.createBitmap((page.width*factor).toInt(),(page.height*factor).toInt(),Bitmap.Config.ARGB_8888)
      bmp.eraseColor(Color.WHITE)
      page.render(bmp,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
      bmp
    }
  }
private val rendering=java.util.concurrent.atomic.AtomicBoolean()
internal fun renderFlyer(context:Context,encoded:String, isPdf:Boolean, index:Int):Map<String,String>{
  check(rendering.compareAndSet(false,true))
  try {return singlePage(context,encoded,isPdf,index)} finally {rendering.set(false)}
}
private fun singlePage(context:Context,encoded:String, isPdf:Boolean,index:Int):Map<String,String>{
  val maxBytes=limit(context,isPdf)
  require(encoded.length<=4*((maxBytes+2)/3))
  val data=Base64.decode(encoded,Base64.NO_WRAP)
  require(data.size<=maxBytes)
  val bitmap=if(isPdf) {
    if(isOwner(context)) requireNotNull(isolatedPage(context,data,index).second)
    else raster(data,index)
  } else { require(index==0); decodeReceipt(data) }
  return try { recognize(bitmap,columns=isOwner(context)) } finally { bitmap.recycle() }
}
