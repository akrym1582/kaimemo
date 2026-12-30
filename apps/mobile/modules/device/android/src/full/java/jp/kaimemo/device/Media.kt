package jp.kaimemo.device

import expo.modules.kotlin.modules.ModuleDefinitionBuilder
import android.content.Intent
import android.app.Activity
import android.graphics.Bitmap
import expo.modules.kotlin.Promise
import expo.modules.kotlin.sharedobjects.SharedRef
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import expo.modules.kotlin.functions.Coroutine

fun ModuleDefinitionBuilder.media(device: DeviceModule) {
    val sequence=java.util.concurrent.atomic.AtomicInteger(1)
    var picker: Promise? = null
    var receipts = false
    Events("onShare")
    OnNewIntent { intent ->
      if(intent.action==Intent.ACTION_SEND){
        device.appContext.currentActivity?.intent=intent
        sequence.incrementAndGet()
        device.sendEvent("onShare")
      }
    }
    Function("shareVersion") {
      if(device.appContext.currentActivity?.intent?.action==Intent.ACTION_SEND) sequence.get() else 0
    }
    Function("clearShare") { expected:Int ->
      val activity=device.appContext.currentActivity
      if(activity?.intent?.action==Intent.ACTION_SEND && expected==sequence.get()){
        activity.intent=Intent()
        device.sendEvent("onShare")
      }
      true
    }
    AsyncFunction("flyerSource") Coroutine { selected:String?, expected:Int ->
      val activity=requireNotNull(device.appContext.currentActivity)
      val share = if(selected==null) withContext(Dispatchers.Main){
        val incoming=activity.intent
        require(incoming.action==Intent.ACTION_SEND && expected==sequence.get())
        activity.intent=Intent()
        device.sendEvent("onShare")
        require(incoming.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION != 0)
        require(incoming.type!=null && (incoming.clipData?.itemCount ?: 1)==1)
        val stream=requireNotNull(incoming.getParcelableExtra<android.net.Uri>(Intent.EXTRA_STREAM))
        incoming.clipData?.let { require(it.getItemAt(0).uri==stream) }
        incoming
      } else null
      val uri=if(share!=null) requireNotNull(share.getParcelableExtra<android.net.Uri>(Intent.EXTRA_STREAM)) else android.net.Uri.parse(requireNotNull(selected))
      withContext(Dispatchers.IO) { readFlyer(activity,uri,share?.type) }
    }
    AsyncFunction("flyerPage") Coroutine { data:String, pdf:Boolean, page:Int ->
      withContext(Dispatchers.IO) { renderFlyer(requireNotNull(device.appContext.reactContext),data,pdf,page) }
    }
    AsyncFunction("pickReceipt") { flyer: Boolean, promise: Promise ->
      val activity = requireNotNull(device.appContext.currentActivity)
      activity.runOnUiThread {
        if (picker != null) {
          promise.reject("BUSY","Picker busy",null)
        } else {
          picker = promise
          receipts = !flyer
          try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
              type = if(flyer) "*/*" else "image/*"
              addCategory(Intent.CATEGORY_OPENABLE)
              if (!flyer) putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
              putExtra(Intent.EXTRA_LOCAL_ONLY,true)
              putExtra(Intent.EXTRA_MIME_TYPES,if(flyer) arrayOf("image/png","image/jpeg","application/pdf") else arrayOf("image/png","image/jpeg"))
            }
            activity.startActivityForResult(intent, 38472)
          } catch (e: Exception) {
            picker = null
            promise.reject("PICK","Picker unavailable",null)
          }
        }
      }
    }
    OnActivityResult { _, (code, result, data) ->
      if (code == 38472) {
        val promise = picker
        picker = null
        if (result != Activity.RESULT_OK || data == null) promise?.resolve(null)
        else if (!receipts) promise?.resolve(data.data?.toString())
        else {
          // Never take persistable permissions or hold decoded bitmaps for the batch.
          val clip = data.clipData
          if (clip != null && clip.itemCount !in 1..10) {
            promise?.reject("LIMIT", "Select at most ten images", null)
          } else {
            val uris = if (clip == null) listOfNotNull(data.data)
              else (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }
            if (uris.size != (clip?.itemCount ?: 1) || uris.any { it.scheme != "content" })
              promise?.reject("INVALID", "Invalid image selection", null)
            else promise?.resolve(uris.map { it.toString() })
          }
        }
      }
    }
    AsyncFunction("sampleAsset") Coroutine { flyer: Boolean ->
      val context = requireNotNull(device.appContext.reactContext)
      require(context.packageName == "jp.kaimemo.demo" || (flyer && context.packageName == "jp.kaimemo.offline"))
      withContext(Dispatchers.IO) {
        val name = if (flyer) "Flyer.png" else "Receipt.png"
        val data = context.assets.open(name).use { it.readBytes() }
        android.util.Base64.encodeToString(data, android.util.Base64.NO_WRAP)
      }
    }
    // Crop the exact EXIF-free masked PNG the user saw. No path or external URI.
    AsyncFunction("receiptRegion") Coroutine { png: String, bounds: List<Int>, vision: Boolean ->
      withContext(Dispatchers.IO) {
        require(png.length <= 426668 && bounds.size == 4)
        val source=decodeReceipt(android.util.Base64.decode(png,android.util.Base64.NO_WRAP))
        val (l,t,r,b)=bounds
        require(source.width*source.height<=1200000 && l>=0 && t>=0 && r<=source.width && b<=source.height && r-l>=64 && b-t>=64)
        val crop=Bitmap.createBitmap(source,l,t,r-l,b-t)
        try { recognize(crop,vision) } finally {
          if(crop !== source) crop.recycle()
          source.recycle()
        }
      }
    }
    AsyncFunction("readPrepared") Coroutine { png: String ->
      withContext(Dispatchers.IO) {
        require(png.length <= 426668)
        recognize(decodeReceipt(android.util.Base64.decode(png,android.util.Base64.NO_WRAP))).getValue("raw")
      }
    }
    AsyncFunction("prepareReceipt") Coroutine { image: String, bounds: List<Int> ->
      withContext(Dispatchers.IO) { prepareReceipt(image,bounds) }
    }
    AsyncFunction("scanGallery") Coroutine { source: String, vision: Boolean ->
      withContext(Dispatchers.IO) { recognize(selectedImage(requireNotNull(device.appContext.reactContext),source),vision) }
    }
    AsyncFunction("scanPhoto") Coroutine { photo: SharedRef<Bitmap>, vision: Boolean ->
      withContext(Dispatchers.IO) { recognize(photo.ref,vision) }
    }
}
