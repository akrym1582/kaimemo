package jp.kaimemo.device

import android.app.Service
import android.content.*
import android.graphics.Bitmap
import android.os.*
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit

// API 30+. No URI grant, storage or network permission crosses the process boundary.
internal fun isOwner(ctx:Context)=ctx.packageName in setOf("jp.kaimemo.preview","jp.kaimemo.manual")

class PdfSandbox: Service() {
  override fun onBind(intent:Intent):IBinder {
    check(Process.isIsolated())
    return Messenger(Handler(Looper.getMainLooper()){ request ->
      try {
        val input=requireNotNull(request.data.getParcelable<SharedMemory>("input"))
        val data=input.use {
          require(it.size in 8..pdfLimit)
          val buf=it.mapReadOnly()
          try { ByteArray(it.size).also { out -> buf.get(out) } }
          finally { SharedMemory.unmap(buf) }
        }
        val answer=Message.obtain()
        if(request.arg1 == -1){
          answer.arg1=pdf(data){it.pageCount}
          request.replyTo.send(answer)
        } else {
          val bmp=raster(data,request.arg1)
          try {
            SharedMemory.create("pixels",bmp.byteCount).use {
              val buf=it.mapReadWrite()
              try { bmp.copyPixelsToBuffer(buf) } finally { SharedMemory.unmap(buf) }
              answer.arg1=bmp.width
              answer.arg2=bmp.height
              answer.data.putParcelable("output",it)
              request.replyTo.send(answer)
            }
          } finally { bmp.recycle() }
        }
      } catch(_:Exception){ runCatching { request.replyTo.send(Message.obtain()) } }
      true
    }).binder
  }
}

// Only bounded pixel planes are decoded in the application process.
private val active=java.util.concurrent.atomic.AtomicBoolean()
internal fun isolatedPage(context:Context,bytes:ByteArray,index:Int,timeoutMs:Long=15000):Pair<Int,Bitmap?> {
  check(active.compareAndSet(false,true))
  try {return renderIsolated(context,bytes,index,timeoutMs)} finally {active.set(false)}
}
private fun renderIsolated(context:Context,bytes:ByteArray,index:Int,timeoutMs:Long=15000):Pair<Int,Bitmap?> {
  require(Build.VERSION.SDK_INT>=30 && index in -1..4)
  require(bytes.size in 8..pdfLimit && timeoutMs in 1..15000)
  val ctx=context.applicationContext
  val replies=ArrayBlockingQueue<Message>(1)
  val callback=Messenger(Handler(Looper.getMainLooper()){ replies.offer(Message.obtain(it).apply { sendingUid=it.sendingUid });true })
  val connection=object:ServiceConnection {
    override fun onServiceConnected(name:ComponentName, service:IBinder) {
      try {
        SharedMemory.create("source",bytes.size).use {
          val buf=it.mapReadWrite()
          try { buf.put(bytes) } finally { SharedMemory.unmap(buf) }
          val m=Message.obtain()
          m.data.putParcelable("input",it)
          m.arg1=index
          m.replyTo=callback
          Messenger(service).send(m)
        }
      } catch(_:Exception){replies.offer(Message.obtain())}
    }
    override fun onServiceDisconnected(name:ComponentName){replies.offer(Message.obtain())}
  }
  // Each parse gets a fresh instance: a hung renderer cannot pin the next request.
  val instance="page"+java.util.UUID.randomUUID().toString().replace("-","")
  check(ctx.bindIsolatedService(Intent(ctx,PdfSandbox::class.java),Context.BIND_AUTO_CREATE,instance,ctx.mainExecutor,connection))
  try {
    val r=replies.poll(timeoutMs,TimeUnit.MILLISECONDS) ?: throw java.util.concurrent.TimeoutException()
    check(r.sendingUid>=0 && r.sendingUid!=Process.myUid())
    check(ctx.checkPermission(android.Manifest.permission.INTERNET,-1,r.sendingUid)==android.content.pm.PackageManager.PERMISSION_DENIED)
    if(index==-1){require(r.arg1 in 1..5);return r.arg1 to null}
    require(r.arg1 in 1..1800 && r.arg2 in 1..1800)
    val bmp=Bitmap.createBitmap(r.arg1,r.arg2,Bitmap.Config.ARGB_8888)
    requireNotNull(r.data.getParcelable<SharedMemory>("output")).use {
      require(it.size==bmp.byteCount)
      val buf=it.mapReadOnly()
      try { bmp.copyPixelsFromBuffer(buf) } finally { SharedMemory.unmap(buf) }
    }
    return 0 to bmp
  } finally {ctx.unbindService(connection)}
}
