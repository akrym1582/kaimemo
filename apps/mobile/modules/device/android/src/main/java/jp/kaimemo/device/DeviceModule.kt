package jp.kaimemo.device

import android.content.Intent
import android.app.Activity
import android.graphics.Bitmap
import expo.modules.kotlin.Promise
import expo.modules.kotlin.sharedobjects.SharedRef
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.math.BigInteger
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec

class DeviceModule : Module() {
  @Volatile private var sequence=1
  private var picker: Promise? = null
  private val alias = "kaimemo.dpop.v1"
  private fun store() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
  private fun encode(bytes: ByteArray) =
    Base64.encodeToString(bytes, Base64.NO_WRAP or Base64.NO_PADDING or Base64.URL_SAFE)

  private fun fixed(value: BigInteger): ByteArray {
    require(value.signum() > 0 && value.bitLength() <= 256)
    return (ByteArray(32) + value.toByteArray()).takeLast(32).toByteArray()
  }

  // Android returns a DER sequence. JOSE ES256 requires two 32-byte unsigned integers.
  private fun joseSignature(der: ByteArray): ByteArray {
    val input = der.inputStream()
    require(input.read() == 0x30 && input.read() == input.available())
    fun integer(): ByteArray {
      require(input.read() == 2)
      val length = input.read()
      require(length in 1..33)
      val bytes = ByteArray(length)
      require(input.read(bytes) == length)
      return fixed(BigInteger(bytes))
    }
    val raw = integer() + integer()
    require(input.available() == 0)
    return raw
  }

  override fun definition() = ModuleDefinition {
    Name("KaimemoDevice")
    Events("onShare")
    OnNewIntent { intent ->
      if(intent.action==Intent.ACTION_SEND){
        appContext.currentActivity?.intent=intent
        sequence++
        sendEvent("onShare")
      }
    }
    Function("shareVersion") {
      if(appContext.currentActivity?.intent?.action==Intent.ACTION_SEND) sequence else 0
    }
    Function("clearShare") { expected:Int ->
      val activity=appContext.currentActivity
      if(activity?.intent?.action==Intent.ACTION_SEND && expected==sequence){
        activity.intent=Intent()
        sendEvent("onShare")
      }
      true
    }
    AsyncFunction("flyerSource") Coroutine { selected:String?, expected:Int ->
      val activity=requireNotNull(appContext.currentActivity)
      val share = if(selected==null) withContext(Dispatchers.Main){
        val incoming=activity.intent
        require(incoming.action==Intent.ACTION_SEND && expected==sequence)
        activity.intent=Intent()
        sendEvent("onShare")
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
      withContext(Dispatchers.IO) { renderFlyer(data,pdf,page) }
    }
    AsyncFunction("pickReceipt") { flyer: Boolean, promise: Promise ->
      val activity = requireNotNull(appContext.currentActivity)
      activity.runOnUiThread {
        if (picker != null) {
          promise.reject("BUSY","Picker busy",null)
        } else {
          picker = promise
          try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
              type = if(flyer) "*/*" else "image/*"
              addCategory(Intent.CATEGORY_OPENABLE)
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
        promise?.resolve(if (result == Activity.RESULT_OK) data?.data?.toString() else null)
      }
    }
    AsyncFunction("sampleAsset") Coroutine { flyer: Boolean ->
      val context = requireNotNull(appContext.reactContext)
      require(context.packageName == "jp.kaimemo.demo")
      withContext(Dispatchers.IO) {
        val name = if (flyer) "Flyer.png" else "Receipt.png"
        val data = context.assets.open(name).use { it.readBytes() }
        android.util.Base64.encodeToString(data, android.util.Base64.NO_WRAP)
      }
    }
    AsyncFunction("scanGallery") Coroutine { source: String ->
      withContext(Dispatchers.IO) { recognize(selectedImage(requireNotNull(appContext.reactContext),source)) }
    }
    AsyncFunction("scanPhoto") Coroutine { photo: SharedRef<Bitmap> ->
      withContext(Dispatchers.IO) { recognize(photo.ref) }
    }
    AsyncFunction("eraseRegistration") { scope: String ->
      require(scope.matches(Regex("[a-f0-9]{64}")))
      val dir = java.io.File(requireNotNull(appContext.reactContext).filesDir, "SQLite")
      for (suffix in listOf("", "-journal", "-wal", "-shm")) {
        val file = java.io.File(dir, "$scope.db$suffix")
        check(!file.exists() || file.delete())
      }
      true
    }
    AsyncFunction("key") { create: Boolean ->
      val keys = store()
      if (!keys.containsAlias(alias)) {
        check(create) { "Reauthentication required" }
        val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN)
          .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
          .setDigests(KeyProperties.DIGEST_SHA256)
          .setUserAuthenticationRequired(false)
          .build()
        KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore").apply {
          initialize(spec)
          generateKeyPair()
        }
      }
      val privateKey = keys.getKey(alias, null) as PrivateKey
      val info = KeyFactory.getInstance("EC", "AndroidKeyStore").getKeySpec(privateKey, KeyInfo::class.java)
      check(!info.isUserAuthenticationRequired && privateKey.encoded == null)
      val point = (keys.getCertificate(alias).publicKey as ECPublicKey).w
      mapOf("x" to encode(fixed(point.affineX)), "y" to encode(fixed(point.affineY)),
        "hardware" to info.isInsideSecureHardware)
    }
    AsyncFunction("sign") { input: String ->
      val signer = Signature.getInstance("SHA256withECDSA")
      signer.initSign(store().getKey(alias, null) as PrivateKey)
      signer.update(input.toByteArray(Charsets.US_ASCII))
      encode(joseSignature(signer.sign()))
    }
    AsyncFunction("google") Coroutine { clientId: String, nonce: String ->
      val activity = requireNotNull(appContext.currentActivity)
      val option = GetGoogleIdOption.Builder().setServerClientId(clientId)
        .setFilterByAuthorizedAccounts(false).setNonce(nonce).build()
      val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
      val credential = CredentialManager.create(activity).getCredential(activity, request).credential
      require(credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL)
      GoogleIdTokenCredential.createFrom(credential.data).idToken
    }
  }
}
