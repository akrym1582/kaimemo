package jp.kaimemo.device

import android.app.Instrumentation
import android.graphics.pdf.PdfDocument
import android.os.Bundle
import java.io.ByteArrayOutputStream
import java.util.concurrent.TimeoutException

// Included only in the local-issuer x86_64 upgrade build. No fixture enters owner APKs.
class PdfChecks: Instrumentation() {
  private fun checkSlips(){
    val markers=listOf(64,136,208)
    for(name in listOf("Normal","Trio","Transpose")){
      val bitmap=decodeReceipt(targetContext.assets.open("$name.jpg").use {it.readBytes()})
      check(bitmap.width==1080 && bitmap.height==640)
      // Simulate the camera/gallery JPEG before redacting a small vertical band.
      val image=recognize(bitmap,true).getValue("image")
      val png=prepareReceipt(image,listOf(0,0,10000,10000,1850,20,2050,930))
      val clean=decodeReceipt(android.util.Base64.decode(png,android.util.Base64.NO_WRAP))
      fun at(b:android.graphics.Bitmap,x:Int,y:Int)=android.graphics.Color.red(b.getPixel(x,y))
      check(at(clean,clean.width*195/1000,clean.height*60/1000)==0)
      for(i in 0..2){
        val offset=i*296
        val quad=listOf(offset+144,16,offset+381,106,offset+265,984,offset+28,894)
        val result=maskedReceipt(png,quad)
        val left=quad.filterIndexed { n,_->n%2==0 }.min()*clean.width/1000
        val top=16*clean.height/1000
        for(j in 0..2) for((sx,sy) in listOf(382 to 82,58 to 558)){
          val x=(sx+320*j)*clean.width/1080
          val y=sy*clean.height/640
          val value=at(clean,x,y)
          check(kotlin.math.abs(value-markers[j])<=12)
          if(i==j)check(at(result,x-left,y-top)==value)
          else if(x-left in 0 until result.width)check(result.getPixel(x-left,y-top)==android.graphics.Color.WHITE)
        }
        if(i==0)check(at(result,clean.width*195/1000-left,clean.height*60/1000-top)==0)
        result.recycle()
      }
      clean.recycle()
      bitmap.recycle()
    }
  }
  override fun onCreate(arguments:Bundle?) { super.onCreate(arguments); start() }

  private fun document(count:Int):ByteArray {
    val doc=PdfDocument()
    try {
      repeat(count) { n ->
        val page=doc.startPage(PdfDocument.PageInfo.Builder(240,320,n+1).create())
        page.canvas.drawColor(android.graphics.Color.BLUE)
        doc.finishPage(page)
      }
      return ByteArrayOutputStream().also {doc.writeTo(it)}.toByteArray()
    } finally { doc.close() }
  }

  override fun onStart() {
    val report=Bundle()
    try {
      val ctx=targetContext
      check(ctx.packageName=="jp.kaimemo.manual")
      val valid=document(3)
      check(isolatedPage(ctx,valid,-1).first==3)
      val large=ByteArray(pdfLimit+1)
      check(readBounded(large.inputStream(0,pdfLimit),pdfLimit).size==pdfLimit)
      check(runCatching {readBounded(large.inputStream(),pdfLimit)}.exceptionOrNull() is IllegalArgumentException)
      check(runCatching { isolatedPage(ctx,large,-1) }.exceptionOrNull() is IllegalArgumentException)
      check(runCatching { isolatedPage(ctx,"%PDF-broken".toByteArray(),-1) }.isFailure)
      check(runCatching { isolatedPage(ctx,document(6),-1) }.isFailure)
      check(runCatching { isolatedPage(ctx,valid,0,1) }.exceptionOrNull() is TimeoutException)
      val recovered=requireNotNull(isolatedPage(ctx,valid,2).second)
      try {check(recovered.getPixel(10,10)==android.graphics.Color.BLUE)}
      finally { recovered.recycle() }
      report.putString("pdf","isolated-no-internet invalid oversized six-pages deadline recovered-page-3")
      checkSlips()
      report.putString("regions","upright rotated transpose redaction own-markers-only")
      finish(android.app.Activity.RESULT_OK,report)
    } catch (e:Throwable) {
      report.putString("error", e.javaClass.simpleName)
      finish(android.app.Activity.RESULT_CANCELED,report)
    }
  }
}
