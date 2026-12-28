package io.github.luisknt07.smarttwincapture;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.pm.ActivityInfo;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.webkit.*;
import android.widget.*;

// The toolbar is a sibling of the WebView, outside the copied rectangle.
// No JavascriptInterface, file access, screen sharing or background capture.
public final class CaptureActivity extends Activity {
    private static final String ORIGIN = "https://luisknt07.github.io";
    private static final String ROOT = ORIGIN + "/webxr-simulator/";
    private static final int GREEN = 0xff83e4cb;
    private WebView web;
    private LinearLayout bar;
    private Button action, cancel;
    private TextView info;
    private ImageView preview;
    private WebMessagePort channel;
    private WindowRecorder recorder;
    private boolean framing, recording, foreground;
    private AlertDialog enlarged;
    private int generation;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(0xff092b36);
        root.setFitsSystemWindows(true);
        web = new WebView(this);
        root.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        bar = new LinearLayout(this);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(6), 0, dp(6), 0);
        preview = new ImageView(this);
        preview.setContentDescription("Ampliar la vista que se grabará");
        preview.setOnClickListener(v -> enlarge());
        bar.addView(preview, dp(74), -1);
        info = new TextView(this);
        info.setTextColor(Color.WHITE);
        info.setGravity(Gravity.CENTER);
        info.setTextSize(12);
        bar.addView(info, new LinearLayout.LayoutParams(0, -2, 1));
        action = button("Grabar", GREEN);
        action.setOnClickListener(v -> {
            if (recording) end();
            else if (framing && recorder != null && foreground) {
                recording = true;
                cancel.setVisibility(View.GONE);
                action.setText("●  Detener");
                action.setBackgroundColor(0xffff8189);
                info.setText("Iniciando…");
                recorder.start();
            }
        });
        cancel = button("×", 0xffdae8ee);
        cancel.setContentDescription("Cancelar");
        cancel.setOnClickListener(v -> end());
        root.addView(bar, -1, dp(80));
        bar.setVisibility(View.GONE);
        setContentView(root);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " SmartTwinCapture/1");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                if (!req.isForMainFrame()) return false;
                return !trusted(req.getUrl().toString());
            }
            @Override public void onPageStarted(WebView view, String url, Bitmap icon) {
                disconnect();
                end();
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (channel != null || !trusted(url) || !trusted(view.getUrl())) return;
                WebMessagePort[] pair = web.createWebMessageChannel();
                channel = pair[0];
                channel.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                    @Override public void onMessage(WebMessagePort port, WebMessage msg) {
                        if (channel != pair[0] || !trusted(web.getUrl())) return;
                        String data = msg.getData();
                        if (!"preview-hd".equals(data) && !"preview-uhd".equals(data)) return;
                        if (!foreground || framing || recorder != null) {
                            notifyPage("closed");
                            return;
                        }
                        prepare("preview-uhd".equals(data));
                    }
                });
                web.postWebMessage(new WebMessage("smarttwin-camera-v1",
                    new WebMessagePort[]{pair[1]}), Uri.parse(ORIGIN));
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame() && !isFinishing()) {
                    new AlertDialog.Builder(CaptureActivity.this).setMessage("No se pudo abrir el simulador. Comprueba la conexión.")
                        .setPositiveButton("Reintentar", (d,i) -> web.loadUrl(ROOT + "#demostracion"))
                        .setNegativeButton("Salir", (d,i) -> finish()).show();
                }
            }
        });
        web.addOnLayoutChangeListener((v,l,t,r,b,oldL,oldT,oldR,oldB) -> {
            if (recorder != null && framing && (r-l != oldR-oldL || b-t != oldB-oldT)) end();
        });
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
            android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        web.loadUrl(ROOT + "?camera=1#demostracion");
    }

    private static boolean trusted(String url) {
        if (url == null || !url.startsWith(ROOT)) return false;
        String path = Uri.parse(url).getEncodedPath();
        return "/webxr-simulator/".equals(path) || "/webxr-simulator/index.html".equals(path);
    }

    private int dp(int n) { return Math.round(getResources().getDisplayMetrics().density * n); }
    private Button button(String text, int color) {
        Button b = new Button(this);
        b.setText(text);
        b.setTextSize(14);
        b.setAllCaps(false);
        b.setTextColor(0xff092b36);
        b.setBackgroundColor(color);
        b.setMinWidth(0);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(text.equals("×") ? dp(46) : dp(98), dp(48));
        params.leftMargin = dp(5);
        bar.addView(b, params);
        return b;
    }

    private void enlarge() {
        if (preview.getDrawable() == null || !framing || recording) return;
        ImageView image = new ImageView(this);
        image.setImageDrawable(preview.getDrawable());
        image.setAdjustViewBounds(true);
        enlarged = new AlertDialog.Builder(this).setTitle("Fotograma de la grabación")
            .setView(image).setPositiveButton("Volver", null).show();
        enlarged.setOnDismissListener(d -> enlarged = null);
    }

    private void prepare(boolean uhd) {
        framing = true;
        int id = ++generation;
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LOCKED);
        notifyPage("preview");
        action.setBackgroundColor(GREEN);
        action.setText("Grabar");
        action.setEnabled(false);
        cancel.setVisibility(View.VISIBLE);
        info.setText("Preparando…");
        bar.setVisibility(View.VISIBLE);
        // Wait for the resized WebView. Use window coordinates, excluding
        // app chrome and system insets, even on edge-to-edge devices.
        bar.postOnAnimation(() -> bar.postOnAnimation(() -> {
            if (generation != id || !framing) return;
            int[] xy = new int[2];
            web.getLocationInWindow(xy);
            Rect bounds = new Rect(xy[0], xy[1], xy[0]+web.getWidth(), xy[1]+web.getHeight());
            recorder = new WindowRecorder(getWindow(), bounds, uhd, new WindowRecorder.Events() {
                @Override public void frame(Bitmap image, String size) {
                    if (!framing || generation != id) return;
                    preview.setImageBitmap(image);
                    if (!recording) {
                        info.setText(size + "\nSin audio");
                        action.setEnabled(true);
                    } else info.setText("● Grabando\n" + size);
                }
                @Override public void finished(String result) {
                    if (id == generation) reset(result);
                }
            });
            recorder.preview();
        }));
    }

    private void end() {
        if (!framing) return;
        framing = false;
        action.setEnabled(false);
        cancel.setVisibility(View.GONE);
        info.setText(recording ? "Guardando…" : "");
        if (recorder != null) recorder.stop();
        else reset("");
    }

    private void reset(String result) {
        ++generation;
        recorder = null;
        framing = recording = false;
        if (isDestroyed()) return;
        if (enlarged != null) enlarged.dismiss();
        preview.setImageDrawable(null);
        bar.setVisibility(View.GONE);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        notifyPage("closed");
        if (!result.isEmpty()) Toast.makeText(this, result, Toast.LENGTH_LONG).show();
    }

    private void notifyPage(String status) {
        if (channel != null) channel.postMessage(new WebMessage(status));
    }
    private void disconnect() {
        if (channel != null) channel.close();
        channel = null;
    }
    private void goBack() {
        if (recorder != null || framing) end();
        else if (web.canGoBack()) web.goBack();
        else finish();
    }
    @Override public void onBackPressed() { goBack(); }
    @Override protected void onResume() { super.onResume(); foreground = true; web.onResume(); }
    @Override protected void onPause() {
        foreground = false;
        end();
        web.onPause();
        super.onPause();
    }
    @Override protected void onDestroy() {
        disconnect();
        end();
        web.destroy();
        super.onDestroy();
    }
}
