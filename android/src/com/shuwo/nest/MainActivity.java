package com.shuwo.nest;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.text.TextUtils;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/** Single-activity WebView shell around the embedded Nest server. */
public class MainActivity extends Activity {
    private static final int FILE_CHOOSER_REQ = 1001;
    private static final int NOTIF_PERM_REQ = 1002;
    static volatile boolean isAlive = false;

    private WebView webView;
    private FrameLayout rootView;
    private FrameLayout browserOverlay;
    private WebView browserWebView;
    private TextView browserTitle;
    private TextView splashView;
    private UpdateHelper updateHelper;
    private ValueCallback<Uri[]> filePathCallback;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private boolean pageShown = false;
    private boolean backChecking = false;
    private boolean notifAsked = false;
    private String pendingOpenKind = "";
    private int previousOrientation = -1;
    private boolean orientationSaved = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        isAlive = true;
        getWindow().setBackgroundDrawableResource(android.R.color.black);
        getWindow().setStatusBarColor(Color.parseColor("#0c1310"));
        getWindow().setNavigationBarColor(Color.parseColor("#0c1310"));
        setUiActive(true);
        NestPush.ensureRegistered(getApplicationContext());
        handleIntent(getIntent());

        rootView = new FrameLayout(this);
        rootView.setBackgroundColor(Color.parseColor("#0c1310"));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0c1310"));
        webView.setVisibility(View.INVISIBLE);
        rootView.addView(webView, new FrameLayout.LayoutParams(-1, -1));

        splashView = new TextView(this);
        splashView.setText("🐭 鼠窝 Nest\n\n正在生火…");
        splashView.setTextColor(Color.parseColor("#c8f560"));
        splashView.setTextSize(17.0f);
        splashView.setGravity(17);
        splashView.setLineSpacing(8.0f, 1.1f);
        splashView.setPadding(48, 48, 48, 48);
        splashView.setTextIsSelectable(true);
        rootView.addView(splashView, new FrameLayout.LayoutParams(-1, -1));
        setContentView(rootView);

        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            rootView.setOnApplyWindowInsetsListener(this::applyInsets);
            rootView.requestApplyInsets();
        }

        configureWebView();
        updateHelper = new UpdateHelper(this);
        webView.addJavascriptInterface(new UpdateBridge(), "NestUpdate");
        webView.addJavascriptInterface(new PushBridge(), "NestPush");
        startServerAndLoad();
    }

    private WindowInsets applyInsets(View view, WindowInsets insets) {
        Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
        view.setPadding(0, bars.top, 0, bars.bottom);
        return insets;
    }

    private void setUiActive(boolean active) {
        try {
            getSharedPreferences("nest_notify_prefs", 0)
                    .edit()
                    .putBoolean("ui_active", active)
                    .apply();
        } catch (Exception ignored) {
        }
    }

    private void startNestService() {
        try {
            startForegroundService(new Intent(this, NestNotifyService.class));
        } catch (Exception ignored) {
        }
    }

    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);
        settings.setSafeBrowsingEnabled(false);
        WebView.setWebContentsDebuggingEnabled(false);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request == null ? null : request.getUrl();
                return handleNavigation(url == null ? "" : url.toString());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleNavigation(url);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (pageShown) {
                    return;
                }
                pageShown = true;
                splashView.setVisibility(View.GONE);
                webView.setVisibility(View.VISIBLE);
                requestNotifPermissionOnce();
                flushPendingOpen();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request == null || !request.isForMainFrame() || request.getUrl() == null) {
                    return;
                }
                String url = request.getUrl().toString();
                if (url.startsWith(NestCore.BASE) || url.startsWith("http://localhost:38678")) {
                    showBootError("页面打不开，鼠窝服务可能没起来。\n\n"
                            + String.valueOf(error.getDescription()) + "\n\n" + NestCore.tailLog(MainActivity.this));
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                showFullscreen(view, callback);
            }

            @Override
            public void onHideCustomView() {
                hideFullscreen();
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (filePathCallback != null) {
                    try {
                        filePathCallback.onReceiveValue(null);
                    } catch (Exception ignored) {
                    }
                    filePathCallback = null;
                }
                filePathCallback = callback;
                try {
                    Intent intent = params.createIntent();
                    if (intent == null) {
                        intent = new Intent(Intent.ACTION_GET_CONTENT);
                    }
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    if (intent.getType() == null) {
                        intent.setType("image/*");
                    }
                    if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    }
                    startActivityForResult(Intent.createChooser(intent, "选择照片"), FILE_CHOOSER_REQ);
                    return true;
                } catch (Exception ignored) {
                    filePathCallback = null;
                    return false;
                }
            }
        });
    }

    private void requestNotifPermissionOnce() {
        if (notifAsked) {
            return;
        }
        notifAsked = true;
        if (Build.VERSION.SDK_INT >= 33) {
            try {
                if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") != 0) {
                    requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, NOTIF_PERM_REQ);
                }
            } catch (Exception ignored) {
            }
        }
    }

    private void handleIntent(Intent intent) {
        if (intent == null) {
            return;
        }
        String open = intent.getStringExtra("nest_open");
        if (open == null || open.isEmpty()) {
            return;
        }
        pendingOpenKind = open;
        intent.removeExtra("nest_open");
    }

    private void flushPendingOpen() {
        if (pendingOpenKind == null || pendingOpenKind.isEmpty() || webView == null) {
            return;
        }
        String kind = pendingOpenKind;
        pendingOpenKind = "";
        try {
            String safe = kind.replace("'", "");
            webView.evaluateJavascript(
                    "(function(){try{if(window.__nestOpenNotify){window.__nestOpenNotify('" + safe
                            + "');return true;}}catch(e){}return false;})()",
                    null);
        } catch (Exception ignored) {
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
        if (pageShown) {
            flushPendingOpen();
        }
    }

    private boolean handleNavigation(String url) {
        if (url == null || url.isEmpty()
                || url.startsWith(NestCore.BASE)
                || url.startsWith("http://localhost:38678")
                || url.startsWith("about:")
                || url.startsWith("data:")
                || url.startsWith("blob:")
                || url.startsWith("javascript:")) {
            return false;
        }
        if (url.startsWith("http://") || url.startsWith("https://")) {
            openInAppBrowser(url);
            return true;
        }
        // 其他外部协议（intent/market/tel 等）也留在软件内，不跳系统应用
        return true;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void ensureBrowserOverlay() {
        if (browserOverlay != null) {
            return;
        }
        LinearLayout wrap = new LinearLayout(this);
        wrap.setOrientation(LinearLayout.VERTICAL);
        wrap.setBackgroundColor(Color.parseColor("#0c1310"));
        wrap.setClickable(true);
        wrap.setFocusable(true);

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(Color.parseColor("#101915"));
        bar.setPadding(dp(6), dp(6), dp(6), dp(6));

        TextView back = new TextView(this);
        back.setText("‹");
        back.setTextColor(Color.parseColor("#e9f1ea"));
        back.setTextSize(26);
        back.setGravity(Gravity.CENTER);
        back.setOnClickListener(v -> handleBrowserBack());
        bar.addView(back, new LinearLayout.LayoutParams(dp(42), dp(42)));

        browserTitle = new TextView(this);
        browserTitle.setTextColor(Color.parseColor("#e9f1ea"));
        browserTitle.setTextSize(14);
        browserTitle.setSingleLine(true);
        browserTitle.setEllipsize(TextUtils.TruncateAt.END);
        browserTitle.setPadding(dp(4), 0, dp(4), 0);
        bar.addView(browserTitle, new LinearLayout.LayoutParams(0, dp(42), 1f));

        TextView close = new TextView(this);
        close.setText("×");
        close.setTextColor(Color.parseColor("#a8b8ae"));
        close.setTextSize(22);
        close.setGravity(Gravity.CENTER);
        close.setOnClickListener(v -> closeBrowserOverlay());
        bar.addView(close, new LinearLayout.LayoutParams(dp(42), dp(42)));
        wrap.addView(bar, new LinearLayout.LayoutParams(-1, dp(52)));

        browserWebView = new WebView(this);
        browserWebView.setBackgroundColor(Color.parseColor("#0c1310"));
        WebSettings bs = browserWebView.getSettings();
        bs.setJavaScriptEnabled(true);
        bs.setDomStorageEnabled(true);
        bs.setDatabaseEnabled(true);
        bs.setMediaPlaybackRequiresUserGesture(false);
        bs.setLoadWithOverviewMode(true);
        bs.setUseWideViewPort(true);
        bs.setSupportMultipleWindows(false);
        bs.setJavaScriptCanOpenWindowsAutomatically(false);
        bs.setAllowFileAccess(false);
        bs.setAllowContentAccess(true);
        bs.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(browserWebView, true);
        browserWebView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request == null ? null : request.getUrl();
                return handleBrowserNavigation(u == null ? "" : u.toString());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleBrowserNavigation(url);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (!TextUtils.isEmpty(view.getTitle())) {
                    browserTitle.setText(view.getTitle());
                }
            }
        });
        browserWebView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onReceivedTitle(WebView view, String title) {
                if (!TextUtils.isEmpty(title)) {
                    browserTitle.setText(title);
                }
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                showFullscreen(view, callback);
            }

            @Override
            public void onHideCustomView() {
                hideFullscreen();
            }
        });
        wrap.addView(browserWebView, new LinearLayout.LayoutParams(-1, 0, 1f));

        browserOverlay = new FrameLayout(this);
        browserOverlay.setBackgroundColor(Color.parseColor("#0c1310"));
        browserOverlay.setClickable(true);
        browserOverlay.addView(wrap, new FrameLayout.LayoutParams(-1, -1));
        browserOverlay.setVisibility(View.GONE);
        rootView.addView(browserOverlay, new FrameLayout.LayoutParams(-1, -1));
    }

    private boolean handleBrowserNavigation(String url) {
        if (url == null || url.isEmpty()) {
            return false;
        }
        String lower = url.toLowerCase();
        if (lower.startsWith("http://") || lower.startsWith("https://")
                || lower.startsWith("about:") || lower.startsWith("data:") || lower.startsWith("blob:")) {
            return false;
        }
        // 页面里的自定义协议也留在内置浏览器里，不拉起外部 App
        return true;
    }

    private void openInAppBrowser(String rawUrl) {
        String url = rawUrl == null ? "" : rawUrl.trim();
        if (!(url.startsWith("http://") || url.startsWith("https://"))) {
            return;
        }
        ensureBrowserOverlay();
        String title = url;
        try {
            Uri uri = Uri.parse(url);
            if (!TextUtils.isEmpty(uri.getHost())) {
                title = uri.getHost();
            }
        } catch (Exception ignored) {
        }
        browserTitle.setText(title);
        browserOverlay.setVisibility(View.VISIBLE);
        browserOverlay.bringToFront();
        browserWebView.onResume();
        browserWebView.loadUrl(url);
    }

    private void handleBrowserBack() {
        if (browserWebView != null && browserWebView.canGoBack()) {
            browserWebView.goBack();
            return;
        }
        closeBrowserOverlay();
    }

    private void closeBrowserOverlay() {
        if (browserOverlay == null) {
            return;
        }
        try {
            if (browserWebView != null) {
                browserWebView.stopLoading();
                browserWebView.loadUrl("about:blank");
                browserWebView.onPause();
            }
        } catch (Exception ignored) {
        }
        browserOverlay.setVisibility(View.GONE);
        rootView.requestFocus();
    }

    private void applyFullscreenFlags() {
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_FULLSCREEN);
        getWindow().getDecorView().setSystemUiVisibility(5894);
    }

    private void showFullscreen(View view, WebChromeClient.CustomViewCallback callback) {
        if (customView != null) {
            try {
                callback.onCustomViewHidden();
            } catch (Exception ignored) {
            }
            return;
        }
        customView = view;
        customViewCallback = callback;
        if (!orientationSaved) {
            previousOrientation = getRequestedOrientation();
            orientationSaved = true;
        }
        ((FrameLayout) getWindow().getDecorView()).addView(view, new FrameLayout.LayoutParams(-1, -1));
        webView.setVisibility(View.GONE);
        splashView.setVisibility(View.GONE);
        applyFullscreenFlags();
        try {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        } catch (Exception ignored) {
        }
    }

    private void hideFullscreen() {
        if (customView == null) {
            return;
        }
        try {
            ((FrameLayout) getWindow().getDecorView()).removeView(customView);
        } catch (Exception ignored) {
        }
        customView = null;
        WebChromeClient.CustomViewCallback callback = customViewCallback;
        customViewCallback = null;
        if (callback != null) {
            try {
                callback.onCustomViewHidden();
            } catch (Exception ignored) {
            }
        }
        getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_FULLSCREEN);
        getWindow().getDecorView().setSystemUiVisibility(0);
        if (orientationSaved) {
            orientationSaved = false;
            try {
                int target = previousOrientation == -1 ? ActivityInfo.SCREEN_ORIENTATION_PORTRAIT : previousOrientation;
                setRequestedOrientation(target);
            } catch (Exception ignored) {
            }
        }
        if (pageShown) {
            webView.setVisibility(View.VISIBLE);
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (customView == null) {
            return;
        }
        applyFullscreenFlags();
        try {
            ViewGroup.LayoutParams params = customView.getLayoutParams();
            if (params != null) {
                params.width = -1;
                params.height = -1;
                customView.setLayoutParams(params);
            }
            customView.requestLayout();
            getWindow().getDecorView().requestLayout();
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && customView != null) {
            applyFullscreenFlags();
        }
    }

    private void startServerAndLoad() {
        new Thread(this::bootServer, "nest-boot").start();
    }

    private void bootServer() {
        try {
            NestCore.ensureServer(getApplicationContext());
            boolean ready = NestCore.waitForServer(35000L);
            runOnUiThread(() -> onServerReady(ready));
        } catch (Throwable error) {
            String detail = error.getClass().getSimpleName() + ": " + error.getMessage();
            runOnUiThread(() -> onBootError(detail));
        }
    }

    private void onServerReady(boolean ready) {
        if (ready) {
            splashView.setText("🐭 鼠窝 Nest\n\n正在进窝…");
            startNestService();
            webView.loadUrl(NestCore.BASE);
        } else {
            showBootError("鼠窝服务启动失败。\n\n" + NestCore.tailLog(this));
        }
    }

    private void onBootError(String detail) {
        showBootError("鼠窝启动出错：\n\n" + detail + "\n\n" + NestCore.tailLog(this));
    }

    private void showBootError(String message) {
        pageShown = false;
        webView.setVisibility(View.INVISIBLE);
        splashView.setVisibility(View.VISIBLE);
        splashView.setText(message);
    }

    @Override
    public void onBackPressed() {
        if (customView != null) {
            hideFullscreen();
            return;
        }
        if (browserOverlay != null && browserOverlay.getVisibility() == View.VISIBLE) {
            handleBrowserBack();
            return;
        }
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        if (backChecking) {
            return;
        }
        backChecking = true;
        webView.evaluateJavascript(
                "(function(){try{return !!(window.__nestHandleBack && window.__nestHandleBack());}catch(e){return false;}})()",
                value -> {
                    backChecking = false;
                    boolean handled = value != null && value.contains("true");
                    if (!handled) {
                        if (webView != null && webView.canGoBack()) {
                            webView.goBack();
                        } else {
                            finish();
                        }
                    }
                });
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            onBackPressed();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    public void onResume() {
        super.onResume();
        isAlive = true;
        setUiActive(true);
        if (updateHelper != null) {
            updateHelper.onResume();
        }
        if (webView != null) {
            webView.onResume();
        }
        if (browserWebView != null && browserOverlay != null && browserOverlay.getVisibility() == View.VISIBLE) {
            browserWebView.onResume();
        }
    }

    @Override
    public void onPause() {
        setUiActive(false);
        if (updateHelper != null) {
            updateHelper.onPause();
        }
        if (webView != null) {
            webView.onPause();
        }
        if (browserWebView != null) {
            browserWebView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQ) {
            if (filePathCallback == null) {
                return;
            }
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null && data.getClipData().getItemCount() > 0) {
                    int count = data.getClipData().getItemCount();
                    result = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        result[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    result = new Uri[]{data.getData()};
                }
            }
            filePathCallback.onReceiveValue(result);
            filePathCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    protected void onDestroy() {
        isAlive = false;
        setUiActive(false);
        if (updateHelper != null) {
            updateHelper.destroy();
            updateHelper = null;
        }
        try {
            if (customView != null) {
                hideFullscreen();
            }
        } catch (Exception ignored) {
        }
        try {
            if (filePathCallback != null) {
                filePathCallback.onReceiveValue(null);
                filePathCallback = null;
            }
        } catch (Exception ignored) {
        }
        if (!NestNotifyService.isRunning()) {
            NestCore.stopNode();
        }
        if (browserWebView != null) {
            try {
                browserWebView.stopLoading();
                browserWebView.removeAllViews();
                browserWebView.destroy();
            } catch (Exception ignored) {
            }
            browserWebView = null;
        }
        if (webView != null) {
            try {
                webView.stopLoading();
                webView.removeAllViews();
                webView.destroy();
            } catch (Exception ignored) {
            }
            webView = null;
        }
        super.onDestroy();
    }

    private class UpdateBridge {
        private UpdateBridge() {
        }

        @JavascriptInterface
        public void downloadAndInstall(String apkUrl, String sha256, String versionName, int versionCode) {
            if (MainActivity.this.updateHelper != null) {
                MainActivity.this.updateHelper.downloadAndInstall(apkUrl, sha256, versionName, versionCode);
            }
        }

        @JavascriptInterface
        public String getDownloadStatus() {
            UpdateHelper helper = MainActivity.this.updateHelper;
            return helper == null ? "{\"hasState\":false,\"phase\":\"idle\"}" : helper.getDownloadStatus();
        }

        @JavascriptInterface
        public String getAppVersion() {
            UpdateHelper helper = MainActivity.this.updateHelper;
            return helper == null ? "{}" : helper.getAppVersion();
        }

        @JavascriptInterface
        public void cancelDownload() {
            UpdateHelper helper = MainActivity.this.updateHelper;
            if (helper != null) {
                helper.cancelDownload();
            }
        }

        @JavascriptInterface
        public void dismissUpdate() {
            UpdateHelper helper = MainActivity.this.updateHelper;
            if (helper != null) {
                helper.dismissUpdate();
            }
        }

        @JavascriptInterface
        public void openInstallSettings() {
            UpdateHelper helper = MainActivity.this.updateHelper;
            if (helper != null) {
                helper.openInstallSettings();
            }
        }

        @JavascriptInterface
        public void openInApp(String url) {
            final String target = url == null ? "" : url.trim();
            if (!(target.startsWith("http://") || target.startsWith("https://"))) {
                return;
            }
            runOnUiThread(() -> MainActivity.this.openInAppBrowser(target));
        }
    }

    private class PushBridge {
        private PushBridge() {
        }

        @JavascriptInterface
        public void configure(String appId, String appKey, String alias) {
            NestPush.configure(MainActivity.this, appId, appKey, alias);
        }

        @JavascriptInterface
        public void setAlias(String alias) {
            NestPush.setAlias(MainActivity.this, alias);
        }

        @JavascriptInterface
        public void disable() {
            NestPush.disable(MainActivity.this);
        }

        @JavascriptInterface
        public String getStatus() {
            return NestPush.statusJson(MainActivity.this);
        }
    }
}