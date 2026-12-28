package io.github.luisknt07.smarttwincapture;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Rect;
import android.media.MediaMetadataRetriever;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.view.PixelCopy;
import android.view.Surface;
import android.view.Window;
import java.io.IOException;
import java.util.Objects;

// All recorder and output operations are serialized. A slow device skips
// frames rather than queuing copies or accumulating the movie in memory.
final class WindowRecorder {
    interface Events {
        void frame(Bitmap image, String size);
        void finished(String result);
    }
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final HandlerThread thread = new HandlerThread("SmartTwin MP4");
    private final Handler worker;
    private final Runnable nextFrame = this::copy;
    private final Window window;
    private final Rect bounds;
    private final ContentResolver files;
    private final Events events;
    private final boolean uhd;
    private MediaRecorder encoder;
    private Surface input;
    private ParcelFileDescriptor file;
    private Uri output;
    private Bitmap pixels;
    private boolean writing, done, reading, pendingStart;
    private int failures, frames;
    private long lastPreview, requested;
    private volatile boolean stopping;

    WindowRecorder(Window window, Rect bounds, boolean uhd, Events events) {
        this.window = window;
        this.bounds = bounds;
        this.files = window.getContext().getContentResolver();
        this.uhd = uhd;
        this.events = events;
        thread.start();
        worker = new Handler(thread.getLooper());
    }

    private void allocate(int longest, int shortest) {
        int w = bounds.width(), h = bounds.height();
        double ratio = Math.min(1, Math.min((double) longest / Math.max(w,h), (double) shortest / Math.min(w,h)));
        int width = ((int)(w*ratio) / 16) * 16;
        int height = ((int)(h*ratio) / 16) * 16;
        if (Math.min(width,height) < 96) throw new IllegalArgumentException();
        pixels = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
    }

    void preview() {
        worker.post(() -> {
            try {
                allocate(uhd ? 3840 : 1920, uhd ? 2160 : 1080);
                copy();
            } catch (RuntimeException | OutOfMemoryError e) {
                finish("Sin memoria o espacio de pantalla. Prueba 1080p.");
            }
        });
    }

    private void copy() {
        if (done || stopping || reading) return;
        reading = true;
        requested = SystemClock.uptimeMillis();
        try {
            // PixelCopy may adjust its source Rect for the window insets.
            PixelCopy.request(window, new Rect(bounds), pixels, this::onCopy, worker);
        } catch (RuntimeException e) {
            finish("Android no pudo copiar la vista.");
        }
    }

    private void onCopy(int result) {
        reading = false;
        if (done || stopping) return;
        if (result != PixelCopy.SUCCESS) {
            if (++failures >= 8) finish("Se perdió la vista de la aplicación.");
            else worker.postDelayed(nextFrame, 90);
            return;
        }
        failures = 0;
        if (pendingStart) {
            pendingStart = false;
            start();
            return;
        }
        try {
            long now = SystemClock.uptimeMillis();
            if (writing) {
                Canvas canvas = input.lockHardwareCanvas();
                try { canvas.drawBitmap(pixels, null, new Rect(0,0,canvas.getWidth(),canvas.getHeight()), null); }
                finally { input.unlockCanvasAndPost(canvas); }
                frames++;
            }
            if (!writing || frames == 1 || now - lastPreview >= 750) {
                lastPreview = now;
                int w = pixels.getWidth(), h = pixels.getHeight();
                float scale = Math.min(0.75f, 480f / Math.max(w,h));
                Bitmap preview = Bitmap.createScaledBitmap(pixels, Math.round(w*scale), Math.round(h*scale), true);
                ui.post(() -> events.frame(preview, w + " × " + h));
            }
            worker.postAtTime(nextFrame, requested + (writing ? 34 : 220));
        } catch (RuntimeException | OutOfMemoryError e) {
            finish("Se interrumpió la captura de imagen.");
        }
    }

    void start() {
        worker.post(() -> {
            if (done || stopping || encoder != null) return;
            // Don't resize or re-use the buffer while a preview copy owns it.
            if (reading) { pendingStart = true; return; }
            try {
                ContentValues row = new ContentValues();
                row.put(MediaStore.Video.Media.DISPLAY_NAME, "SmartTwin-" + System.currentTimeMillis() + ".mp4");
                row.put(MediaStore.Video.Media.MIME_TYPE, "video/mp4");
                row.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/SmartTwin");
                row.put(MediaStore.Video.Media.IS_PENDING, 1);
                output = Objects.requireNonNull(files.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, row));
                file = Objects.requireNonNull(files.openFileDescriptor(output, "rw"));
                // Retry at a smaller resolution if the hardware encoder rejects
                // a portrait or UHD format. Never upscale or invent pixels.
                try { configure(); }
                catch (RuntimeException | IOException rejected) {
                    releaseEncoder();
                    if (Math.max(pixels.getWidth(), pixels.getHeight()) <= 1280) throw rejected;
                    allocate(1280,720);
                    configure();
                }
                writing = true;
                worker.removeCallbacks(nextFrame);
                copy();
            } catch (RuntimeException | IOException | OutOfMemoryError e) {
                finish("No se pudo iniciar el MP4. Revisa almacenamiento y resolución.");
            }
        });
    }

    private void configure() throws IOException {
        int w = pixels.getWidth(), h = pixels.getHeight();
        MediaRecorder source = encoder = new MediaRecorder();
        source.setOnErrorListener((r,what,extra) -> {
            if (r == encoder) finish("Error del codificador de vídeo.");
        });
        source.setOnInfoListener((r,what,extra) -> {
            if (r == encoder && what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_FILESIZE_REACHED)
                finish("Se alcanzó el límite del archivo.");
        });
        source.setVideoSource(MediaRecorder.VideoSource.SURFACE);
        source.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
        source.setVideoEncoder(MediaRecorder.VideoEncoder.H264);
        source.setVideoSize(w, h);
        source.setVideoFrameRate(30);
        source.setVideoEncodingBitRate(Math.max(2000000, w*h*6));
        source.setOutputFile(file.getFileDescriptor());
        source.prepare();
        input = source.getSurface();
        source.start();
    }

    void stop() {
        stopping = true;
        worker.post(() -> finish(""));
    }
    private void releaseEncoder() {
        if (input != null) input.release();
        if (encoder != null) encoder.release();
        input = null;
        encoder = null;
    }

    private boolean readable() throws IOException {
        MediaMetadataRetriever metadata = new MediaMetadataRetriever();
        try {
            metadata.setDataSource(file.getFileDescriptor());
            String duration = metadata.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            return "yes".equals(metadata.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO))
                && duration != null && Long.parseLong(duration) > 0;
        } finally { metadata.release(); }
    }

    private void finish(String warning) {
        if (done) return;
        done = true;
        boolean saved = false;
        try {
            if (writing) {
                encoder.stop();
                if (frames >= 2 && readable()) {
                    ContentValues row = new ContentValues();
                    row.put(MediaStore.Video.Media.IS_PENDING, 0);
                    saved = files.update(output, row, null, null) == 1;
                }
            }
        } catch (RuntimeException | IOException e) {
            // A short, interrupted or invalid file stays private and is removed below.
        } finally {
            releaseEncoder();
            if (file != null) try { file.close(); } catch (IOException ignored) {}
            if (!saved && output != null) {
                try { files.delete(output, null, null); } catch (RuntimeException ignored) {}
            }
            String status = saved ? "MP4 en Películas/SmartTwin" :
                writing ? "No se pudo finalizar el MP4. Graba un poco más." : "";
            String message = (warning + " " + status).trim();
            ui.post(() -> events.finished(message));
            thread.quitSafely();
        }
    }
}
