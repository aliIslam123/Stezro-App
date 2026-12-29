package eg.sterzo.automobili.sterzo_mobile

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayOutputStream
import java.io.File

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "sterzo/pdf").setMethodCallHandler { call, result ->
            if (call.method != "render") return@setMethodCallHandler result.notImplemented()
            val bytes = call.argument<ByteArray>("bytes")!!
            val width = call.argument<Int>("width")!!
            Thread {
                try {
                    val pages = render(bytes, width)
                    runOnUiThread { result.success(pages) }
                } catch (e: Throwable) {
                    runOnUiThread { result.error("PDF", e.message, null) }
                }
            }.start()
        }
    }

    /** Turns the first pages of a document into pictures. The temporary copy is removed right away. */
    private fun render(bytes: ByteArray, width: Int): List<ByteArray> {
        val file = File.createTempFile("document", ".pdf", cacheDir)
        try {
            file.writeBytes(bytes)
            ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
                PdfRenderer(descriptor).use { pdf ->
                    return (0 until minOf(pdf.pageCount, 30)).map { index ->
                        pdf.openPage(index).use { page ->
                            val bitmap = Bitmap.createBitmap(width, width * page.height / page.width, Bitmap.Config.ARGB_8888)
                            bitmap.eraseColor(Color.WHITE)
                            page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                            val out = ByteArrayOutputStream()
                            bitmap.compress(Bitmap.CompressFormat.JPEG, 88, out)
                            bitmap.recycle()
                            out.toByteArray()
                        }
                    }
                }
            }
        } finally {
            file.delete()
        }
    }
}
