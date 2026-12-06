package dev.studiowav.android;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Bundle;
import android.util.AtomicFile;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.webkit.WebViewAssetLoader;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/** Offline Android shell. Only packaged assets can reach the small file bridge. */
public class MainActivity extends Activity {
    private native void nativeAttach();
    private static native void nativeRequest(String id, String command, String args);
    private static native void nativeLifecycle(boolean active);
    private static native String nativeResolveFile(String token);
    private String[] permissionRequest;
    static final String ORIGIN = "https://appassets.androidplatform.net";
    static final int OPEN_FILE = 31, SAVE_FILE = 32;
    static final long MAX_FILE = 250_000_000;
    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final FileBridge bridge = new FileBridge();
    private AudioManager audio;
    private AudioFocusRequest focus;
    private boolean foreground;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        nativeAttach();
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(Color.rgb(38, 53, 62));
        getWindow().setNavigationBarColor(Color.rgb(38, 53, 62));
        audio = (AudioManager) getSystemService(AUDIO_SERVICE);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
            .setOnAudioFocusChangeListener(change -> {
                if (change < 0) { nativeLifecycle(false); dispatch("studiowav:android-pause", "null"); }
                else if (foreground) nativeLifecycle(true);
            }).build();
        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(38, 53, 62));
        // WebView does not reliably inset its HTML viewport when given padding.
        // Resize it inside a native container so system bars/keyboard cannot cover controls.
        android.widget.FrameLayout content = new android.widget.FrameLayout(this);
        content.setBackgroundColor(Color.rgb(38, 53, 62));
        content.addView(webView, new android.widget.FrameLayout.LayoutParams(-1, -1));
        content.setOnApplyWindowInsetsListener((view, insets) -> {
            int left, top, right, bottom;
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                var bars = insets.getInsets(android.view.WindowInsets.Type.systemBars()
                    | android.view.WindowInsets.Type.displayCutout() | android.view.WindowInsets.Type.ime());
                left = bars.left; top = bars.top; right = bars.right; bottom = bars.bottom;
            } else {
                left = insets.getSystemWindowInsetLeft(); top = insets.getSystemWindowInsetTop();
                right = insets.getSystemWindowInsetRight(); bottom = insets.getSystemWindowInsetBottom();
            }
            var layout = (android.widget.FrameLayout.LayoutParams) webView.getLayoutParams();
            if (layout.leftMargin != left || layout.topMargin != top || layout.rightMargin != right || layout.bottomMargin != bottom) {
                layout.setMargins(left, top, right, bottom);
                webView.setLayoutParams(layout);
            }
            return insets;
        });
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true); // SAF URIs chosen explicitly by the user.
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportZoom(false);
        webView.addJavascriptInterface(bridge, "StudioWavAndroid");
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        WebViewAssetLoader assets = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        webView.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                WebResourceResponse response = assets.shouldInterceptRequest(request.getUrl());
                if (response != null) return response;
                // No network fallback, including for unknown appassets paths.
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found", java.util.Collections.emptyMap(),
                    new ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !request.getUrl().toString().equals(ORIGIN + "/assets/web/index.html");
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try { startActivityForResult(pick, OPEN_FILE); }
                catch (Exception e) { fileCallback.onReceiveValue(null); fileCallback = null; }
                return true;
            }
        });
        setContentView(content);
        immersive();
        webView.loadUrl(ORIGIN + "/assets/web/index.html");
        if (android.os.Build.VERSION.SDK_INT >= 33)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
    }

    private void dispatch(String name, String detail) {
        runOnUiThread(() -> {
            if (!isDestroyed() && webView != null) webView.evaluateJavascript("window.dispatchEvent(new CustomEvent("
                + JSONObject.quote(name) + ",{detail:" + detail + "}))", null);
        });
    }
    /** Called from the C++ command worker; all WebView access stays on the UI thread. */
    public void nativeEvent(String name, String json) { dispatch(name, json); }
    private void immersive() {
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            var controller = getWindow().getDecorView().getWindowInsetsController();
            if (controller != null) {
                controller.setSystemBarsBehavior(android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controller.hide(android.view.WindowInsets.Type.systemBars());
            }
        } else getWindow().getDecorView().setSystemUiVisibility(android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | android.view.View.SYSTEM_UI_FLAG_FULLSCREEN | android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE | android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }
    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused); if (focused) immersive();
    }
    private void audioRequest(String id, String command, String args) {
        runOnUiThread(() -> {
            try {
                JSONObject data = new JSONObject(args);
                boolean input = (command.equals("recordStart") && !data.optString("source").equals("master"))
                    || (command.equals("configure") && !data.optString("input").isEmpty());
                if (input && checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    if (permissionRequest != null) throw new IllegalStateException("Responde al permiso de microfono pendiente.");
                    permissionRequest = new String[]{id, command, args};
                    requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO}, 71);
                } else MainActivity.nativeRequest(id, command, args);
            } catch (Exception error) {
                dispatch("studiowav:native-response", "{\"id\":" + JSONObject.quote(id) + ",\"error\":" + JSONObject.quote(error.getMessage()) + "}");
            }
        });
    }
    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request != 71 || permissionRequest == null) return;
        String[] pending = permissionRequest; permissionRequest = null;
        if (results.length > 0 && results[0] == android.content.pm.PackageManager.PERMISSION_GRANTED)
            MainActivity.nativeRequest(pending[0], pending[1], pending[2]);
        else dispatch("studiowav:native-response", "{\"id\":" + JSONObject.quote(pending[0]) + ",\"error\":\"Permiso de microfono denegado.\"}");
    }

    @Override protected void onResume() {
        super.onResume(); foreground = true;
        nativeLifecycle(true);
        if (webView != null) webView.onResume();
    }
    @Override protected void onPause() {
        foreground = false;
        nativeLifecycle(false);
        if (webView != null) webView.evaluateJavascript(
            "window.dispatchEvent(new Event('studiowav:android-pause'))", ignored -> {
                if (!foreground && !isDestroyed()) webView.onPause();
            });
        audio.abandonAudioFocusRequest(focus);
        super.onPause();
    }
    @Override protected void onDestroy() {
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        bridge.cancelCurrent();
        io.shutdown();
        if (webView != null) { webView.removeJavascriptInterface("StudioWavAndroid"); webView.destroy(); webView = null; }
        super.onDestroy();
    }
    // Android 13+ uses the registered OnBackInvokedCallback above. This override
    // serves only Android 8-12; Lint does not recognize the SDK-guarded callback.
    @android.annotation.SuppressLint("GestureBackNavigation")
    @Override public void onBackPressed() {
        handleBack();
    }
    private void handleBack() {
        // JS closes a dialog or drawer first; only explicit back with none open exits.
        webView.evaluateJavascript("window.studioWavBack ? window.studioWavBack() : false", handled -> {
            if (!"true".equals(handled)) finish();
        });
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == OPEN_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            fileCallback = null;
        }
        if (request == SAVE_FILE) {
            final String token = bridge.token();
            final File source = bridge.readyFile();
            if (token == null || source == null) return;
            if (result != RESULT_OK || data == null || data.getData() == null) {
                bridge.complete(token, "Guardado cancelado."); return;
            }
            Uri destination = data.getData();
            io.execute(() -> {
                String error = "";
                try (FileInputStream in = new FileInputStream(source);
                     OutputStream out = getContentResolver().openOutputStream(destination, "wt")) {
                    if (out == null) throw new java.io.IOException("No se pudo abrir el destino.");
                    byte[] buffer = new byte[65536];
                    for (int count; (count = in.read(buffer)) != -1;) out.write(buffer, 0, count);
                    out.flush();
                } catch (Exception e) { error = "No se pudo guardar el archivo: " + e.getMessage(); }
                bridge.complete(token, error);
            });
        }
    }

    public final class FileBridge {
        private String id, name, mime;
        private File file;
        private FileOutputStream stream;
        private long length;
        private boolean choosing;
        private boolean ownsFile = true;
        @JavascriptInterface public String platform() { return "android"; }
        @JavascriptInterface public void nativeRequest(String id, String command, String args) {
            audioRequest(id, command, args);
        }
        @JavascriptInterface public void openRecordings() {
            runOnUiThread(() -> {
                File[] takes = new File(getFilesDir(), "recordings").listFiles((dir, name) -> name.endsWith(".wav"));
                if (takes == null || takes.length == 0) {
                    android.widget.Toast.makeText(MainActivity.this, "Todavia no hay grabaciones.", android.widget.Toast.LENGTH_SHORT).show(); return;
                }
                java.util.Arrays.sort(takes, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
                String[] names = java.util.Arrays.stream(takes).map(File::getName).toArray(String[]::new);
                new android.app.AlertDialog.Builder(MainActivity.this).setTitle("Guardar una grabacion")
                    .setItems(names, (dialog, index) -> exportExisting(takes[index], takes[index].getName(), "audio/wav", false))
                    .setNegativeButton("Cerrar", null).show();
            });
        }
        @JavascriptInterface public synchronized String exportNativeFile(String token, String filename, String type) {
            try {
                File source = new File(MainActivity.nativeResolveFile(token));
                String path = source.getCanonicalPath(), cache = getCacheDir().getCanonicalPath() + File.separator;
                if (!path.startsWith(cache) || !source.isFile()) return "";
                return exportExisting(source, filename, type, true);
            } catch (Exception error) { return ""; }
        }
        private synchronized String exportExisting(File source, String filename, String type, boolean own) {
            if (id != null) return "";
            id = UUID.randomUUID().toString(); file = source; ownsFile = own; stream = null; choosing = true;
            name = filename.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
            mime = type; final String token = id;
            Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, name);
            runOnUiThread(() -> { try { startActivityForResult(save, SAVE_FILE); } catch (Exception error) { complete(token, "No se pudo abrir Archivos."); } });
            return token;
        }
        @JavascriptInterface public boolean requestAudioFocus() {
            return audio.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        }
        @JavascriptInterface public synchronized String readAutosave() {
            try {
                AtomicFile saved = new AtomicFile(new File(getFilesDir(), "project.studiowav"));
                if (saved.getBaseFile().length() > MAX_FILE) return null;
                return new String(saved.readFully(), StandardCharsets.UTF_8);
            } catch (Exception e) { return null; }
        }
        @JavascriptInterface public synchronized boolean writeAutosave(String json) {
            if (json == null || json.length() > MAX_FILE) return false;
            AtomicFile saved = new AtomicFile(new File(getFilesDir(), "project.studiowav"));
            FileOutputStream output = null;
            try {
                byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
                if (bytes.length > MAX_FILE) return false;
                output = saved.startWrite(); output.write(bytes); saved.finishWrite(output); return true;
            } catch (Exception e) { if (output != null) saved.failWrite(output); return false; }
        }
        @JavascriptInterface public synchronized String beginExport(String filename, String type) {
            if (id != null) return "";
            try {
                file = File.createTempFile("studiowav-export-", ".tmp", getCacheDir());
                ownsFile = true;
                stream = new FileOutputStream(file);
                id = UUID.randomUUID().toString();
                name = filename.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
                if (name.length() > 160) name = name.substring(name.length() - 160);
                mime = type != null && type.matches("[a-zA-Z0-9.+-]+/[a-zA-Z0-9.+-]+") ? type : "application/octet-stream";
                // DocumentsUI appends .json for application/json. Preserve our project extension.
                if (name.toLowerCase(java.util.Locale.ROOT).endsWith(".studiowav")) mime = "application/x-studiowav";
                length = 0; return id;
            } catch (Exception e) { cancelCurrent(); return ""; }
        }
        @JavascriptInterface public synchronized boolean appendExport(String token, String chunk) {
            if (!matches(token) || stream == null || chunk.length() > 131072) return false;
            try {
                byte[] bytes = Base64.decode(chunk, Base64.NO_WRAP);
                if (length + bytes.length > MAX_FILE) return false;
                stream.write(bytes); length += bytes.length; return true;
            } catch (Exception e) { return false; }
        }
        @JavascriptInterface public synchronized boolean finishExport(String token) {
            if (!matches(token) || stream == null || choosing) return false;
            try { stream.close(); stream = null; choosing = true; }
            catch (Exception e) { cancelCurrent(); return false; }
            Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(mime).putExtra(Intent.EXTRA_TITLE, name);
            runOnUiThread(() -> {
                try { startActivityForResult(save, SAVE_FILE); }
                catch (Exception e) { complete(token, "No hay un selector de archivos disponible."); }
            });
            return true;
        }
        @JavascriptInterface public synchronized void cancelExport(String token) { if (matches(token)) cancelCurrent(); }
        synchronized String token() { return id; }
        synchronized File readyFile() { return choosing ? file : null; }
        private boolean matches(String token) { return id != null && id.equals(token); }
        synchronized void cancelCurrent() {
            try { if (stream != null) stream.close(); } catch (Exception ignored) { }
            if (file != null && ownsFile) file.delete();
            file = null; stream = null; id = null; choosing = false;
        }
        synchronized void complete(String token, String error) {
            if (!matches(token)) return;
            cancelCurrent();
            dispatch("studiowav:android-export", "{\"token\":" + JSONObject.quote(token)
                + ",\"error\":" + JSONObject.quote(error) + "}");
        }
    }
}
