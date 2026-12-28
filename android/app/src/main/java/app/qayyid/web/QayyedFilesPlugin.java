package app.qayyid.web;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * Writing an exported file where the merchant can actually open it.
 *
 * Capacitor's Filesystem writes into the app's own Documents folder, which on Android 10+ leaves the file owned by the app
 * with mode -rw------- : a file manager can list it and then fail to open it, which is the same lie as a save that writes
 * nothing, one layer deeper. The supported place for a file another app may read is MediaStore Downloads, which is what
 * this does; it is also the folder the phone's own «Downloads» shows.
 */
@CapacitorPlugin(name = "QayyedFiles")
public class QayyedFilesPlugin extends Plugin {

  @PluginMethod
  public void saveToDownloads(PluginCall call) {
    String fileName = call.getString("fileName");
    String mimeType = call.getString("mimeType", "application/octet-stream");
    String data = call.getString("data");
    if (fileName == null || fileName.trim().isEmpty() || data == null) {
      call.reject("fileName and data are required");
      return;
    }

    byte[] bytes;
    try {
      bytes = Base64.decode(data, Base64.DEFAULT);
    } catch (Exception error) {
      call.reject("data is not valid base64");
      return;
    }

    try {
      JSObject result = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
        ? saveWithMediaStore(fileName, mimeType, bytes)
        : saveToPublicFolder(fileName, mimeType, bytes);
      call.resolve(result);
    } catch (Exception error) {
      call.reject(error.getMessage() == null ? "the file could not be written" : error.getMessage());
    }
  }

  private JSObject saveWithMediaStore(String fileName, String mimeType, byte[] bytes) throws Exception {
    ContentResolver resolver = getContext().getContentResolver();
    ContentValues values = new ContentValues();
    values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
    values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/qayyed");
    values.put(MediaStore.Downloads.IS_PENDING, 1);

    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
    if (uri == null) {
      throw new Exception("the phone refused a new download entry");
    }
    try (OutputStream stream = resolver.openOutputStream(uri)) {
      if (stream == null) {
        throw new Exception("the phone refused to open the new file");
      }
      stream.write(bytes);
      stream.flush();
    }
    ContentValues done = new ContentValues();
    done.put(MediaStore.Downloads.IS_PENDING, 0);
    resolver.update(uri, done, null, null);

    JSObject result = new JSObject();
    result.put("uri", uri.toString());
    result.put("where", "Download/qayyed");
    // The name the file really carries: MediaStore renames on a collision («name (1).pdf»), and the screen must say
    // the name that is on disk, not the name we asked for.
    result.put("fileName", displayNameOf(resolver, uri, fileName));
    return result;
  }

  /** The DISPLAY_NAME MediaStore ended up with, falling back to the name we asked for when it cannot be read. */
  private String displayNameOf(ContentResolver resolver, Uri uri, String fallback) {
    try (Cursor cursor = resolver.query(uri, new String[] { MediaStore.Downloads.DISPLAY_NAME }, null, null, null)) {
      if (cursor != null && cursor.moveToFirst()) {
        String name = cursor.getString(0);
        if (name != null && !name.isEmpty()) return name;
      }
    } catch (Exception ignored) {
      // A name we cannot read is not worth failing the save over; the caller still names the file it asked for.
    }
    return fallback;
  }

  @SuppressWarnings("deprecation")
  private JSObject saveToPublicFolder(String fileName, String mimeType, byte[] bytes) throws Exception {
    File folder = new File(
      Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
      "qayyed"
    );
    if (!folder.exists() && !folder.mkdirs()) {
      throw new Exception("the Downloads folder could not be created");
    }
    File file = new File(folder, fileName);
    try (FileOutputStream stream = new FileOutputStream(file)) {
      stream.write(bytes);
      stream.flush();
    }
    // Readable by a file manager on the older versions too: the point of the export is that it can be opened.
    //noinspection ResultOfMethodCallIgnored
    file.setReadable(true, false);

    JSObject result = new JSObject();
    result.put("uri", Uri.fromFile(file).toString());
    result.put("where", "Download/qayyed");
    result.put("fileName", file.getName());
    return result;
  }
}
