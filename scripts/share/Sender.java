package jp.kaimemo.fixture;

import android.app.Activity;
import android.os.*;
import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import java.io.*;

// Separate, disposable Android identity. Only packaged synthetic assets can be shared.
public class Sender extends Activity {
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    String kind=getIntent().getStringExtra("kind");
    Uri uri=Uri.parse("content://jp.kaimemo.fixture.docs/"+("png".equals(getIntent().getStringExtra("kind"))?"Flyer.png":"Flyer.pdf"));
    Intent intent=new Intent(Intent.ACTION_SEND).setPackage("jp.kaimemo.e2e")
        .setType("mime".equals(kind)?"image/jpeg":getContentResolver().getType(uri)).putExtra(Intent.EXTRA_STREAM,uri)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_SINGLE_TOP);
    if(!"denied".equals(kind))intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    if("mismatch".equals(kind))uri=Uri.parse("content://jp.kaimemo.fixture.docs/Flyer.png");
    intent.setClipData(ClipData.newUri(getContentResolver(),"synthetic",uri));
    startActivity(intent);
    finish();
  }
  public static class Source extends ContentProvider {
    public boolean onCreate(){return true;}
    public String getType(Uri uri){return "/Flyer.png".equals(uri.getPath())?"image/png":"application/pdf";}
    public ParcelFileDescriptor openFile(Uri uri,String mode) throws FileNotFoundException {
      if(!"r".equals(mode)||!("/Flyer.pdf".equals(uri.getPath())||"/Flyer.png".equals(uri.getPath())))throw new FileNotFoundException();
      File f=new File(getContext().getCacheDir(),uri.getLastPathSegment());
      try(InputStream in=getContext().getAssets().open(f.getName());OutputStream out=new FileOutputStream(f)){
        byte[] b=new byte[8192];int n;
        while((n=in.read(b))>0) out.write(b,0,n);
      }catch(IOException e){throw new FileNotFoundException();}
      return ParcelFileDescriptor.open(f,ParcelFileDescriptor.MODE_READ_ONLY);
    }
    public Cursor query(Uri u,String[] p,String s,String[] a,String o){return null;}
    public int delete(Uri u,String s,String[] a){return 0;}
    public Uri insert(Uri u,ContentValues v){return null;}
    public int update(Uri u,ContentValues v,String s,String[] a){return 0;}
  }
}
