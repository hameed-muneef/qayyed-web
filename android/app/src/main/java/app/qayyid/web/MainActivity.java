package app.qayyid.web;

import android.os.Bundle;
import android.webkit.WebSettings;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    // Two small plugins of the app's own: whether this phone will hold an exact alarm, and writing an exported file
    // where another app can open it (MediaStore Downloads). Registered before super.onCreate, which builds the bridge.
    registerPlugin(ExactAlarmPlugin.class);
    registerPlugin(QayyedFilesPlugin.class);
    super.onCreate(savedInstanceState);
    // The app pins its own type scale (see the html rule in src/styles/base.css). The WebView applies the system
    // font size as its own text zoom on top of that, so it is set back to 100 here: a phone set to a large font
    // gets the app's standard layout, not a reflowed one.
    WebSettings settings = getBridge().getWebView().getSettings();
    settings.setTextZoom(100);
  }
}
