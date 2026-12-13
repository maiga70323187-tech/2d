/* Pixanim pour Android : coquille native autour de l'application web (dossier assets/www).
   - Les fichiers sont servis depuis l'APK sous https://appassets.androidplatform.net/ (origine sécurisée :
     stockage IndexedDB, micro, enregistrement vidéo).
   - Pont « PixanimAndroid » : enregistrement des films et sauvegardes dans Téléchargements/Pixanim, partage.
   - Sélecteur de fichiers, autorisation du micro, bouton retour. Aucune donnée n'est envoyée sur Internet. */
package app.pixanim;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    static final String START = "https://" + HOST + "/index.html";
    static final int BG = 0xFF1E1E20;
    static final int REQ_FILE = 1, REQ_MIC = 2, REQ_STORAGE = 3, REQ_CAMERA = 4;

    WebView web;
    ValueCallback<Uri[]> fileCb;
    Uri captureUri;
    PermissionRequest pendingMic;
    final Map<String, Out> outs = Collections.synchronizedMap(new HashMap<String, Out>());
    int seq = 0;

    static class Out { OutputStream os; Uri uri; File file; String mime; }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Window w = getWindow();
        w.setStatusBarColor(BG);
        w.setNavigationBarColor(BG);
        web = new WebView(this);
        web.setBackgroundColor(BG);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        web.addJavascriptInterface(new Bridge(), "PixanimAndroid");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        setContentView(web);
        web.loadUrl(START);
    }

    @Override protected void onPause() { super.onPause(); if (web != null) web.onPause(); }
    @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); }
    @Override protected void onDestroy() { if (web != null) { web.destroy(); web = null; } super.onDestroy(); }

    /* Retour : l'application ferme d'abord ce qui est ouvert (panneau, feuille, écran), sinon passe en arrière-plan */
    @Override
    public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("(window.PA&&PA.back)?PA.back():false", new ValueCallback<String>() {
            @Override public void onReceiveValue(String v) { if (!"true".equals(v)) moveTaskToBack(true); }
        });
    }

    /* ---------- Fichiers de l'application (assets/www) ---------- */
    class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!HOST.equals(u.getHost())) return null;
            String path = u.getPath();
            if (path == null || path.length() < 2) path = "/index.html";
            Map<String, String> h = new HashMap<String, String>();
            h.put("Cache-Control", "no-cache");
            h.put("Access-Control-Allow-Origin", "*");
            try {
                InputStream in = getAssets().open("www" + path);
                String mime = mime(path);
                return new WebResourceResponse(mime, mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json") || mime.contains("svg") ? "utf-8" : null, 200, "OK", h, in);
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", h, new ByteArrayInputStream(new byte[0]));
            }
        }

        // API 24 (minSdk) : absente de l'android.jar 23 de compilation, d'où l'absence d'@Override ; appelée à l'exécution
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (HOST.equals(u.getHost())) return false;
            String sc = u.getScheme();
            if ("blob".equals(sc) || "data".equals(sc) || "about".equals(sc)) return false;
            try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) { /* aucun navigateur */ }
            return true;
        }
    }

    static String mime(String p) {
        String l = p.toLowerCase();
        if (l.endsWith(".html")) return "text/html";
        if (l.endsWith(".js")) return "application/javascript";
        if (l.endsWith(".css")) return "text/css";
        if (l.endsWith(".json")) return "application/json";
        if (l.endsWith(".webmanifest")) return "application/manifest+json";
        if (l.endsWith(".svg")) return "image/svg+xml";
        if (l.endsWith(".png")) return "image/png";
        if (l.endsWith(".jpg") || l.endsWith(".jpeg")) return "image/jpeg";
        if (l.endsWith(".ttf")) return "font/ttf";
        if (l.endsWith(".woff2")) return "font/woff2";
        if (l.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    /* ---------- Sélecteur de fichiers et micro ---------- */
    class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (fileCb != null) fileCb.onReceiveValue(null);
            fileCb = cb;
            List<String> types = new ArrayList<String>();
            boolean any = false;
            String[] acc = p.getAcceptTypes();
            if (acc != null) for (String a : acc) for (String t : a.split(",")) {
                t = t.trim();
                if (t.isEmpty()) continue;
                if (t.startsWith(".")) any = true; // extension (.json, .svg…) : les gestionnaires de fichiers les typent mal, on montre tout
                else if (!types.contains(t)) types.add(t);
            }
            // « Photo » (<input capture>) : appareil photo, la prise de vue est rangée dans Images/Pixanim (Android 10+)
            boolean image = types.isEmpty() || any; for (String t : types) if (t.startsWith("image/")) image = true;
            if (p.isCaptureEnabled() && image && Build.VERSION.SDK_INT >= 29) {
                try {
                    ContentValues cv = new ContentValues();
                    cv.put("_display_name", "Pixanim_" + System.currentTimeMillis() + ".jpg");
                    cv.put("mime_type", "image/jpeg");
                    cv.put("relative_path", Environment.DIRECTORY_PICTURES + "/Pixanim");
                    captureUri = getContentResolver().insert(Uri.parse("content://media/external/images/media"), cv);
                    if (captureUri != null) {
                        Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                        cam.putExtra(MediaStore.EXTRA_OUTPUT, captureUri);
                        cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivityForResult(cam, REQ_CAMERA);
                        return true;
                    }
                } catch (Exception e) { dropCapture(); /* pas d'appareil photo : galerie */ }
            }
            Intent i = new Intent(Intent.ACTION_GET_CONTENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            if (any || types.isEmpty()) i.setType("*/*");
            else if (types.size() == 1) i.setType(types.get(0));
            else { i.setType("*/*"); i.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0])); }
            if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            try { startActivityForResult(Intent.createChooser(i, "Choisir un fichier"), REQ_FILE); }
            catch (ActivityNotFoundException e) { fileCb = null; return false; }
            return true;
        }

        @Override
        public void onPermissionRequest(final PermissionRequest r) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    boolean audio = false;
                    for (String res : r.getResources()) if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) audio = true;
                    if (!audio) { r.deny(); return; }
                    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
                        r.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
                    else { pendingMic = r; requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, REQ_MIC); }
                }
            });
        }
    }

    void dropCapture() {
        if (captureUri != null) { try { getContentResolver().delete(captureUri, null, null); } catch (Exception e) { /* ignoré */ } captureUri = null; }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_CAMERA) {
            if (fileCb != null) fileCb.onReceiveValue(res == RESULT_OK && captureUri != null ? new Uri[] { captureUri } : null);
            if (res != RESULT_OK) dropCapture(); else captureUri = null;
            fileCb = null;
            return;
        }
        if (req == REQ_FILE) {
            if (fileCb == null) return;
            Uri[] out = null;
            if (res == RESULT_OK && data != null) {
                ClipData cd = data.getClipData();
                if (cd != null && cd.getItemCount() > 0) {
                    out = new Uri[cd.getItemCount()];
                    for (int k = 0; k < out.length; k++) out[k] = cd.getItemAt(k).getUri();
                } else if (data.getData() != null) out = new Uri[] { data.getData() };
            }
            fileCb.onReceiveValue(out);
            fileCb = null;
            return;
        }
        super.onActivityResult(req, res, data);
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        if (req == REQ_MIC && pendingMic != null) {
            if (res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED) pendingMic.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
            else pendingMic.deny();
            pendingMic = null;
        }
    }

    /* ---------- Enregistrement et partage des fichiers créés ---------- */
    void share(final Uri uri, final String mime) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                Intent s = new Intent(Intent.ACTION_SEND);
                s.setType(mime);
                s.putExtra(Intent.EXTRA_STREAM, uri);
                s.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try { startActivity(Intent.createChooser(s, "Partager")); } catch (Exception e) { /* aucune appli */ }
            }
        });
    }

    class Bridge {
        /* Ouvre un nouveau fichier ; renvoie un identifiant, « perm » si l'accès au stockage doit d'abord être accordé, ou "" en cas d'échec */
        @JavascriptInterface
        public String begin(String name, String mime) {
            try {
                String m = mime == null ? "" : mime.split(";")[0].trim();
                if (m.isEmpty()) m = "application/octet-stream";
                String safe = name == null || name.trim().isEmpty() ? "pixanim" : name.replaceAll("[\\\\/:*?\"<>|]", "_");
                Out o = new Out();
                o.mime = m;
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues v = new ContentValues();
                    v.put("_display_name", safe);
                    v.put("mime_type", m);
                    v.put("relative_path", Environment.DIRECTORY_DOWNLOADS + "/Pixanim");
                    v.put("is_pending", 1);
                    o.uri = getContentResolver().insert(Uri.parse("content://media/external/downloads"), v);
                    if (o.uri == null) return "";
                    o.os = getContentResolver().openOutputStream(o.uri);
                } else {
                    if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                        runOnUiThread(new Runnable() { @Override public void run() { requestPermissions(new String[] { Manifest.permission.WRITE_EXTERNAL_STORAGE }, REQ_STORAGE); } });
                        return "perm";
                    }
                    File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Pixanim");
                    if (!dir.isDirectory() && !dir.mkdirs()) return "";
                    File f = new File(dir, safe);
                    int dot = safe.lastIndexOf('.'), n = 1;
                    while (f.exists()) { f = new File(dir, dot > 0 ? safe.substring(0, dot) + " (" + n + ")" + safe.substring(dot) : safe + " (" + n + ")"); n++; }
                    o.file = f;
                    o.os = new FileOutputStream(f);
                }
                String id;
                synchronized (outs) { id = "f" + (++seq); }
                outs.put(id, o);
                return id;
            } catch (Exception e) { return ""; }
        }

        @JavascriptInterface
        public boolean append(String id, String b64) {
            Out o = outs.get(id);
            if (o == null) return false;
            try { o.os.write(Base64.decode(b64, Base64.DEFAULT)); return true; } catch (Exception e) { return false; }
        }

        @JavascriptInterface
        public void cancel(String id) {
            Out o = outs.remove(id);
            if (o == null) return;
            try { o.os.close(); } catch (Exception e) { /* ignoré */ }
            try { if (o.uri != null) getContentResolver().delete(o.uri, null, null); if (o.file != null) o.file.delete(); } catch (Exception e) { /* ignoré */ }
        }

        /* Termine le fichier ; renvoie l'emplacement lisible (ou "" en cas d'échec) et ouvre le partage si demandé */
        @JavascriptInterface
        public String finish(String id, boolean doShare) {
            final Out o = outs.remove(id);
            if (o == null) return "";
            try {
                o.os.close();
                if (o.uri != null) {
                    ContentValues v = new ContentValues();
                    v.put("is_pending", 0);
                    getContentResolver().update(o.uri, v, null, null);
                    if (doShare) share(o.uri, o.mime);
                } else {
                    final boolean sh = doShare;
                    MediaScannerConnection.scanFile(MainActivity.this, new String[] { o.file.getAbsolutePath() }, new String[] { o.mime },
                        new MediaScannerConnection.OnScanCompletedListener() {
                            @Override public void onScanCompleted(String path, Uri uri) { if (sh && uri != null) share(uri, o.mime); }
                        });
                }
                return "Téléchargements › Pixanim";
            } catch (Exception e) { return ""; }
        }

        @JavascriptInterface
        public String version() { return "1.0"; }
    }
}
