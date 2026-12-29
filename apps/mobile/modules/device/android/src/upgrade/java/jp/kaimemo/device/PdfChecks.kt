package jp.kaimemo.device

import android.app.Instrumentation
import android.graphics.pdf.PdfDocument
import android.os.Bundle
import java.io.ByteArrayOutputStream
import java.util.concurrent.TimeoutException

// Included only in the local-issuer x86_64 upgrade build. No fixture enters owner APKs.
class PdfChecks: Instrumentation() {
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
      finish(android.app.Activity.RESULT_OK,report)
    } catch (e:Throwable) {
      report.putString("error", e.javaClass.simpleName)
      finish(android.app.Activity.RESULT_CANCELED,report)
    }
  }
}
