package app.cardpick.android;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Looper;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

public class MainActivity extends Activity {
    public static final String ALLOWED_SCHEME = "https";
    public static final String ALLOWED_HOST = "personalcardpick.vercel.app";
    private static final String APP_URL = "https://personalcardpick.vercel.app/";
    private static final int FILE_CHOOSER_REQ = 2001;

    private WebView webView;
    private SmsBridge smsBridge;
    private ValueCallback<Uri[]> filePathCallback;

    /**
     * Strict exact-origin check: ONLY https://personalcardpick.vercel.app (default port or 443).
     * Never uses endsWith() to avoid subdomain/suffix spoofing (e.g. evil-personalcardpick.vercel.app).
     */
    public static boolean isAllowedOrigin(Uri uri) {
        if (uri == null) return false;
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if (scheme == null || host == null) return false;
        int port = uri.getPort();
        boolean validPort = (port == -1 || port == 443);
        return ALLOWED_SCHEME.equalsIgnoreCase(scheme)
            && ALLOWED_HOST.equalsIgnoreCase(host)
            && validPort;
    }

    public static boolean isAllowedOriginUrl(String url) {
        if (url == null || url.trim().isEmpty()) return false;
        try {
            return isAllowedOrigin(Uri.parse(url));
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Synchronously verifies that the WebView's current page origin is strictly
     * https://personalcardpick.vercel.app. Called inside every SmsBridge method before
     * returning data or performing privileged native actions.
     *
     * Note: This standalone pure-Java build compiles against android.jar without AndroidX/Gradle,
     * so we enforce exact origin gating via WebViewClient + synchronous getUrl() checks rather
     * than androidx.webkit.WebViewCompat.addWebMessageListener.
     */
    public boolean isCurrentPageAllowedOrigin() {
        if (webView == null) return false;
        if (Looper.myLooper() == Looper.getMainLooper()) {
            return isAllowedOriginUrl(webView.getUrl());
        }
        final AtomicBoolean allowed = new AtomicBoolean(false);
        final CountDownLatch latch = new CountDownLatch(1);
        try {
            runOnUiThread(() -> {
                try {
                    allowed.set(webView != null && isAllowedOriginUrl(webView.getUrl()));
                } finally {
                    latch.countDown();
                }
            });
            latch.await(1500, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
        return allowed.get();
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Explicitly disable WebView remote debugging in release builds.
        boolean isDebuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(isDebuggable);

        if (getWindow() != null) {
            getWindow().setStatusBarColor(Color.parseColor("#0A0B10"));
            getWindow().setNavigationBarColor(Color.parseColor("#0A0B10"));
        }

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0A0B10"));
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        smsBridge = new SmsBridge(
            this,
            this::isCurrentPageAllowedOrigin,
            () -> {
                if (webView != null) {
                    webView.clearCache(true);
                }
            },
            (jsonResult) -> runOnUiThread(() -> {
                if (webView != null && isAllowedOriginUrl(webView.getUrl())) {
                    String safeArg = JSONObject.quote(jsonResult);
                    webView.evaluateJavascript(
                        "window.__onCardPickNativeAuth && window.__onCardPickNativeAuth(" + safeArg + ");",
                        null
                    );
                }
            })
        );
        smsBridge.ensureAppFolder();
        webView.addJavascriptInterface(smsBridge, "CardPickNative");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (isAllowedOrigin(uri)) {
                    return false;
                }
                // Open safe external links in default browser; block javascript:/file:/content:
                String scheme = uri != null && uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
                if ("https".equals(scheme) || "http".equals(scheme) || "mailto".equals(scheme)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) {
                        // Ignore missing browser handler
                    }
                }
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                WebView webView,
                ValueCallback<Uri[]> callback,
                FileChooserParams fileChooserParams
            ) {
                if (!isAllowedOriginUrl(webView.getUrl())) {
                    callback.onReceiveValue(null);
                    return false;
                }
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                try {
                    Intent intent = fileChooserParams.createIntent();
                    startActivityForResult(intent, FILE_CHOOSER_REQ);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
            }
        });

        if (savedInstanceState == null) {
            webView.loadUrl(APP_URL);
        } else {
            webView.restoreState(savedInstanceState);
        }

        handleIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    private void handleIntent(Intent intent) {
        if (intent == null || smsBridge == null) return;
        Uri data = intent.getData();
        if (data != null && "app.cardpick.android".equals(data.getScheme())) {
            smsBridge.handleOAuthRedirect(data);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQ) {
            if (filePathCallback != null) {
                Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                filePathCallback.onReceiveValue(results);
                filePathCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
