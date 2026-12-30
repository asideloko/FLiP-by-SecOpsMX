package com.secopsmx.flip

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.util.Base64
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.OutputStream

class MainActivity : ComponentActivity() {

    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null
    private lateinit var webView: WebView
    private var pendingSaveReply: JavaScriptReplyProxy? = null
    private var pendingSaveOutput: OutputStream? = null
    private var pendingSaveExpectedBytes = 0L
    private var pendingSaveWrittenBytes = 0L
    // Evita asociar una respuesta tardía del selector con una sesión nueva.
    private var saveDestinationPickerActive = false

    private val createPdfDocument = registerForActivityResult(
        ActivityResultContracts.CreateDocument("application/pdf")
    ) { uri ->
        saveDestinationPickerActive = false
        val reply = pendingSaveReply
        if (reply == null) {
            // La sesión pudo vencer mientras el selector estaba abierto.
            // No conservar un documento vacío creado por una respuesta tardía.
            if (uri != null) {
                try { contentResolver.delete(uri, null, null) } catch (_: Exception) { /* best effort */ }
            }
            clearPendingSave()
            return@registerForActivityResult
        }
        if (uri == null) {
            reply.postMessage("cancelled")
            clearPendingSave()
            return@registerForActivityResult
        }

        try {
            pendingSaveOutput = contentResolver.openOutputStream(uri, "w")
                ?: throw IllegalStateException("Unable to open destination")
            pendingSaveWrittenBytes = 0L
            reply?.postMessage("ready")
        } catch (_: Exception) {
            reply?.postMessage("error:destination")
            clearPendingSave()
        }
    }

    private val documentPicker = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val selected = if (result.resultCode == Activity.RESULT_OK) {
            result.data?.data?.let { uri -> arrayOf(uri) }
        } else {
            null
        }

        // No registrar URI, nombre ni metadatos del documento seleccionado.
        pendingFileCallback?.onReceiveValue(selected)
        pendingFileCallback = null
    }

    private fun clearPendingSave() {
        try { pendingSaveOutput?.close() } catch (_: Exception) { /* best effort */ }
        pendingSaveOutput = null
        pendingSaveReply = null
        pendingSaveExpectedBytes = 0L
        pendingSaveWrittenBytes = 0L
    }

    private fun handlePdfSaveMessage(
        message: WebMessageCompat,
        sourceOrigin: Uri,
        isMainFrame: Boolean,
        replyProxy: JavaScriptReplyProxy
    ) {
        if (!isMainFrame || sourceOrigin.scheme != "https" ||
            sourceOrigin.host != WebViewAssetLoader.DEFAULT_DOMAIN ||
            (sourceOrigin.port != -1 && sourceOrigin.port != 443)
        ) {
            replyProxy.postMessage("error:origin")
            return
        }
        if (message.type != WebMessageCompat.TYPE_STRING) {
            replyProxy.postMessage("error:message")
            return
        }

        try {
            val payload = JSONObject(message.data ?: "")
            when (payload.optString("type")) {
                "save-start" -> {
                    if (saveDestinationPickerActive) {
                        replyProxy.postMessage("error:busy")
                        return
                    }
                    clearPendingSave()
                    val expected = payload.optLong("size", -1L)
                    if (expected <= 0L) {
                        replyProxy.postMessage("error:size")
                        return
                    }
                    val requestedName = payload.optString("filename", "documento_anotado.pdf")
                    val safeName = requestedName
                        .replace(Regex("[^A-Za-z0-9._ -]"), "_")
                        .take(120)
                        .ifBlank { "documento_anotado.pdf" }
                    pendingSaveExpectedBytes = expected
                    pendingSaveReply = replyProxy
                    saveDestinationPickerActive = true
                    try {
                        createPdfDocument.launch(safeName)
                    } catch (error: Exception) {
                        saveDestinationPickerActive = false
                        throw error
                    }
                }
                "save-chunk" -> {
                    val output = pendingSaveOutput
                        ?: throw IllegalStateException("No save destination")
                    val encoded = payload.optString("data", "")
                    if (encoded.isEmpty()) throw IllegalArgumentException("Empty chunk")
                    val chunk = Base64.decode(encoded, Base64.DEFAULT)
                    if (pendingSaveWrittenBytes + chunk.size > pendingSaveExpectedBytes) {
                        throw IllegalArgumentException("Unexpected PDF length")
                    }
                    output.write(chunk)
                    pendingSaveWrittenBytes += chunk.size
                }
                "save-finish" -> {
                    val output = pendingSaveOutput
                        ?: throw IllegalStateException("No save destination")
                    if (pendingSaveWrittenBytes != pendingSaveExpectedBytes) {
                        throw IllegalArgumentException("Incomplete PDF data")
                    }
                    output.flush()
                    output.close()
                    pendingSaveOutput = null
                    replyProxy.postMessage("complete")
                    clearPendingSave()
                }
                "save-abort" -> {
                    clearPendingSave()
                    replyProxy.postMessage("cancelled")
                }
                else -> replyProxy.postMessage("error:message")
            }
        } catch (_: Exception) {
            replyProxy.postMessage("error:write")
            clearPendingSave()
        }
    }

    private fun isTrustedAssetUrl(uri: Uri): Boolean {
        return uri.scheme == "https" &&
            uri.host == WebViewAssetLoader.DEFAULT_DOMAIN &&
            (uri.port == -1 || uri.port == 443) &&
            uri.userInfo == null &&
            uri.path?.startsWith("/assets/") == true
    }

    private fun blockedResponse(): WebResourceResponse {
        return WebResourceResponse(
            "text/plain",
            "UTF-8",
            403,
            "Blocked",
            mapOf("Cache-Control" to "no-store"),
            ByteArrayInputStream(ByteArray(0))
        )
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler(
                "/assets/",
                WebViewAssetLoader.AssetsPathHandler(this)
            )
            .build()

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true // Requerido por la interfaz y PDF.js.
            settings.domStorageEnabled = true // Solo para recordar la animación elegida (origen local aislado).
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.allowFileAccessFromFileURLs = false
            settings.allowUniversalAccessFromFileURLs = false
            settings.javaScriptCanOpenWindowsAutomatically = false
            settings.setSupportMultipleWindows(false)
            settings.setSupportZoom(false)
            settings.mediaPlaybackRequiresUserGesture = true

            if (WebViewFeature.isFeatureSupported(WebViewFeature.SAFE_BROWSING_ENABLE)) {
                WebSettingsCompat.setSafeBrowsingEnabled(settings, true)
            }

            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ): WebResourceResponse? {
                    val uri = request.url
                    if (!isTrustedAssetUrl(uri)) {
                        return blockedResponse()
                    }

                    // Si el recurso local no existe, no permitir fallback a red.
                    return assetLoader.shouldInterceptRequest(uri) ?: blockedResponse()
                }

                @Suppress("DEPRECATION")
                override fun shouldInterceptRequest(
                    view: WebView,
                    url: String
                ): WebResourceResponse? {
                    val uri = Uri.parse(url)
                    if (!isTrustedAssetUrl(uri)) {
                        return blockedResponse()
                    }
                    return assetLoader.shouldInterceptRequest(uri) ?: blockedResponse()
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest
                ): Boolean = !isTrustedAssetUrl(request.url)

                @Suppress("DEPRECATION")
                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    url: String
                ): Boolean = !isTrustedAssetUrl(Uri.parse(url))
            }

            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    pendingFileCallback?.onReceiveValue(null)
                    pendingFileCallback = filePathCallback

                    if (filePathCallback == null) {
                        return false
                    }

                    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "application/pdf"
                    }

                    return try {
                        documentPicker.launch(intent)
                        true
                    } catch (_: Exception) {
                        pendingFileCallback?.onReceiveValue(null)
                        pendingFileCallback = null
                        false
                    }
                }

                override fun onConsoleMessage(
                    consoleMessage: android.webkit.ConsoleMessage
                ): Boolean {
                    // No trasladar mensajes, rutas o datos de documentos a logcat.
                    return true
                }
            }
        }

        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(
                webView,
                "flipNative",
                setOf("https://${WebViewAssetLoader.DEFAULT_DOMAIN}"),
                WebViewCompat.WebMessageListener { _, message, sourceOrigin, isMainFrame, replyProxy ->
                    handlePdfSaveMessage(message, sourceOrigin, isMainFrame, replyProxy)
                }
            )
        }

        setContentView(webView)
        webView.loadUrl("https://${WebViewAssetLoader.DEFAULT_DOMAIN}/assets/index.html")
    }

    @Deprecated("Deprecated in Android API")
    override fun onBackPressed() {
        // La navegación está restringida al contenido local; no se necesita historial web.
        super.onBackPressed()
    }

    override fun onDestroy() {
        pendingFileCallback?.onReceiveValue(null)
        pendingFileCallback = null
        clearPendingSave()

        if (::webView.isInitialized) {
            webView.stopLoading()
            webView.loadUrl("about:blank")
            webView.destroy()
        }

        super.onDestroy()
    }
}
