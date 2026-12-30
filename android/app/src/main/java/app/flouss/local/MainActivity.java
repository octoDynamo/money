package app.flouss.local;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.graphics.Color;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    static final String ACTION_QUICK_ADD = "app.flouss.local.QUICK_ADD";
    private static final int MAX_SHARED_TEXT = 2000;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FloussPlugin.class);
        // No screenshots, no screen recording, and a blank card in Recents. (Debug builds allow
        // screenshots so the app can be tested; release builds never do.)
        if (!BuildConfig.DEBUG) {
            getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) setRecentsScreenshotEnabled(false);
        }
        super.onCreate(savedInstanceState);
        // The app is always dark: dark system bars with light icons, whatever the phone's theme.
        EdgeToEdge.enable(this, SystemBarStyle.dark(Color.BLACK), SystemBarStyle.dark(Color.BLACK));
        harden(getBridge().getWebView());
        handle(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handle(intent);
    }

    // The page is the app's own bundled files only: no file:// or content:// pages, no geolocation,
    // no Safe Browsing lookups (there's no network anyway), no saved form data.
    private static void harden(WebView webView) {
        if (webView == null) return;
        WebSettings s = webView.getSettings();
        s.setAllowFileAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setGeolocationEnabled(false);
        s.setSaveFormData(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) s.setSafeBrowsingEnabled(false);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG); // never in release
    }

    private void handle(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (ACTION_QUICK_ADD.equals(action)) {
            FloussPlugin.deliverQuickText("");
        } else if (Intent.ACTION_SEND.equals(action) && "text/plain".equals(intent.getType())) {
            CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            String clean = text == null ? "" : text.toString().replaceAll("[\\p{Cntrl}&&[^\\n\\t]]", " ").trim();
            if (clean.length() > MAX_SHARED_TEXT) clean = clean.substring(0, MAX_SHARED_TEXT);
            FloussPlugin.deliverQuickText(clean);
        } else {
            return;
        }
        // Don't handle the same intent again after a rotation or a restore.
        intent.setAction(Intent.ACTION_MAIN);
    }
}
