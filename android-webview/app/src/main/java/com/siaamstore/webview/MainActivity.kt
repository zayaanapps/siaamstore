package com.siaamstore.webview

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.view.Gravity
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicInteger

class MainActivity : AppCompatActivity() {

    companion object {
        private const val CHANNEL_UPDATES = "siaam_updates"
        private const val CHANNEL_ALERTS = "siaam_alerts"
        private const val CHANNEL_DOWNLOADS = "siaam_downloads"
        private const val UPDATE_NOTIFICATION_ID = 1001
        private const val GITHUB_LATEST_RELEASE_API =
            "https://api.github.com/repos/zayaanapps/siaamstore/releases/latest"
    }

    private lateinit var webView: WebView
    private lateinit var offlineView: LinearLayout
    private var pendingPermissionRequest: PermissionRequest? = null
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private val nextNotificationId = AtomicInteger(2000)
    private var pendingBridgeNotification: (() -> Unit)? = null
    private var awaitingExternalGoogleAuth = false
    private var pendingAuthTokens: Pair<String, String>? = null
    private var isWebPageLoaded = false

    private val appUrl: String by lazy { BuildConfig.WEB_APP_URL }
    private val appHost: String? by lazy { Uri.parse(appUrl).host }

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val req = pendingPermissionRequest
        pendingPermissionRequest = null
        if (req != null) {
            if (granted) {
                req.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
            } else {
                req.deny()
            }
        }
    }

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val action = pendingBridgeNotification
        pendingBridgeNotification = null
        if (granted && action != null) {
            action.invoke()
        }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback
        filePathCallback = null
        if (callback == null) return@registerForActivityResult
        if (result.resultCode == Activity.RESULT_OK && result.data != null) {
            val clipData = result.data?.clipData
            val uris = if (clipData != null) {
                Array(clipData.itemCount) { i -> clipData.getItemAt(i).uri }
            } else {
                result.data?.data?.let { arrayOf(it) }
            }
            callback.onReceiveValue(uris)
        } else {
            callback.onReceiveValue(null)
        }
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun getAppVersionName(): String = BuildConfig.VERSION_NAME

        @JavascriptInterface
        fun getAppVersionCode(): Int = BuildConfig.VERSION_CODE

        @JavascriptInterface
        fun openExternalUrl(url: String) {
            runOnUiThread {
                launchExternal(url)
            }
        }

        @JavascriptInterface
        fun startGoogleSignIn(): Boolean {
            runOnUiThread {
                launchGoogleAuthCustomTab()
            }
            return true
        }

        @JavascriptInterface
        fun hasNotificationPermission(): Boolean = isNotificationPermissionGranted()

        @JavascriptInterface
        fun requestNotificationPermission() {
            runOnUiThread {
                ensureNotificationPermission()
            }
        }

        @JavascriptInterface
        fun showNotification(title: String, message: String, channel: String) {
            runOnUiThread {
                val resolvedChannel = when (channel.lowercase()) {
                    "updates" -> CHANNEL_UPDATES
                    "downloads" -> CHANNEL_DOWNLOADS
                    else -> CHANNEL_ALERTS
                }
                showAppNotification(
                    title = title.ifBlank { getString(R.string.app_name) },
                    message = message,
                    channelId = resolvedChannel,
                    actionUrl = null,
                    fixedId = null
                )
            }
        }

        @JavascriptInterface
        fun showUpdateNotification(title: String, message: String, downloadUrl: String) {
            runOnUiThread {
                showAppNotification(
                    title = title.ifBlank { "Siaam Store Update Available" },
                    message = message,
                    channelId = CHANNEL_UPDATES,
                    actionUrl = downloadUrl.takeIf { it.isNotBlank() },
                    fixedId = UPDATE_NOTIFICATION_ID
                )
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        createNotificationChannels()
        ensureNotificationPermission()

        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#F4FAF8"))
        }

        webView = WebView(this)
        offlineView = buildOfflineView()
        offlineView.visibility = View.GONE

        root.addView(
            webView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        root.addView(
            offlineView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )

        setContentView(root)
        configureWebView()

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })

        handleIncomingAuthIntent(intent)

        if (savedInstanceState == null) {
            webView.loadUrl(appUrl)
            checkForApkUpdateInBackground()
        } else {
            webView.restoreState(savedInstanceState)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingAuthIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        if (awaitingExternalGoogleAuth) {
            Handler(Looper.getMainLooper()).postDelayed({
                if (awaitingExternalGoogleAuth) {
                    awaitingExternalGoogleAuth = false
                    notifyGoogleAuthCanceled(null)
                }
            }, 400)
        }
    }

    private fun launchGoogleAuthCustomTab() {
        val baseUrl = appUrl.trimEnd('/')
        val authUrl = "$baseUrl/?apk_google_auth=1"
        awaitingExternalGoogleAuth = true
        try {
            val colorParams = CustomTabColorSchemeParams.Builder()
                .setToolbarColor(Color.parseColor("#00965E"))
                .build()
            val customTabsIntent = CustomTabsIntent.Builder()
                .setShowTitle(true)
                .setDefaultColorSchemeParams(colorParams)
                .build()
            customTabsIntent.launchUrl(this, Uri.parse(authUrl))
        } catch (_: Exception) {
            launchExternal(authUrl)
        }
    }

    private fun handleIncomingAuthIntent(incomingIntent: Intent?) {
        val uri = incomingIntent?.data ?: return
        if (uri.scheme != "siaamstore" || uri.host != "auth") return

        awaitingExternalGoogleAuth = false
        incomingIntent.data = null

        if (uri.getQueryParameter("canceled") == "1") {
            notifyGoogleAuthCanceled(null)
            return
        }

        val idToken = uri.getQueryParameter("id_token") ?: ""
        val accessToken = uri.getQueryParameter("access_token") ?: ""
        if (idToken.isBlank() && accessToken.isBlank()) {
            notifyGoogleAuthCanceled("Google Sign-In did not return an authentication token.")
            return
        }

        pendingAuthTokens = Pair(idToken, accessToken)
        deliverPendingGoogleAuthToWebView()
    }

    private fun deliverPendingGoogleAuthToWebView() {
        val tokens = pendingAuthTokens ?: return
        if (!::webView.isInitialized || !isWebPageLoaded) return
        val quotedId = JSONObject.quote(tokens.first)
        val quotedAccess = JSONObject.quote(tokens.second)
        val js = """
            (function() {
              if (typeof window.__siaamCompleteApkGoogleAuth === 'function') {
                window.__siaamCompleteApkGoogleAuth($quotedId, $quotedAccess);
                return 'delivered';
              }
              window.__siaamPendingApkGoogleAuth = { idToken: $quotedId, accessToken: $quotedAccess };
              return 'queued';
            })();
        """.trimIndent()
        runOnUiThread {
            webView.evaluateJavascript(js) { result ->
                if (result == "\"delivered\"" || result == "\"queued\"") {
                    pendingAuthTokens = null
                }
            }
        }
    }

    private fun notifyGoogleAuthCanceled(reason: String?) {
        if (!::webView.isInitialized) return
        val quotedReason = if (reason.isNullOrBlank()) "undefined" else JSONObject.quote(reason)
        val js = "if (typeof window.__siaamCancelApkGoogleAuth === 'function') { window.__siaamCancelApkGoogleAuth($quotedReason); }"
        runOnUiThread {
            webView.evaluateJavascript(js, null)
        }
    }

    private fun createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(NotificationManager::class.java) ?: return

        val updates = NotificationChannel(
            CHANNEL_UPDATES,
            "App Updates",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Notifications when a new Siaam Store APK update is released"
        }

        val alerts = NotificationChannel(
            CHANNEL_ALERTS,
            "Store & Stock Alerts",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Low stock alerts and important store notifications"
        }

        val downloads = NotificationChannel(
            CHANNEL_DOWNLOADS,
            "Downloads & Exports",
            NotificationManager.IMPORTANCE_DEFAULT
        ).apply {
            description = "Status notifications for downloaded files and updates"
        }

        manager.createNotificationChannels(listOf(updates, alerts, downloads))
    }

    private fun isNotificationPermissionGranted(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
    }

    private fun ensureNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !isNotificationPermissionGranted()) {
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    private fun showAppNotification(
        title: String,
        message: String,
        channelId: String,
        actionUrl: String?,
        fixedId: Int?
    ) {
        if (message.isBlank()) return

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !isNotificationPermissionGranted()) {
            pendingBridgeNotification = {
                showAppNotification(title, message, channelId, actionUrl, fixedId)
            }
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            return
        }

        val tapIntent = if (!actionUrl.isNullOrBlank()) {
            Intent(Intent.ACTION_VIEW, Uri.parse(actionUrl)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
        } else {
            Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
        }

        val notifId = fixedId ?: nextNotificationId.incrementAndGet()
        val pendingIntent = PendingIntent.getActivity(
            this,
            notifId,
            tapIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = NotificationCompat.Builder(this, channelId)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setColor(Color.parseColor("#00965E"))
            .setContentTitle(title)
            .setContentText(message)
            .setStyle(NotificationCompat.BigTextStyle().bigText(message))
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .setPriority(
                if (channelId == CHANNEL_DOWNLOADS) {
                    NotificationCompat.PRIORITY_DEFAULT
                } else {
                    NotificationCompat.PRIORITY_HIGH
                }
            )

        try {
            NotificationManagerCompat.from(this).notify(notifId, builder.build())
        } catch (_: SecurityException) {
            // Permission revoked by user at OS level
        }
    }

    private fun checkForApkUpdateInBackground() {
        Thread {
            try {
                val url = URL(GITHUB_LATEST_RELEASE_API)
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 7000
                    readTimeout = 7000
                    setRequestProperty("Accept", "application/vnd.github+json")
                    setRequestProperty("User-Agent", "SiaamStoreAPK/${BuildConfig.VERSION_NAME}")
                }
                if (conn.responseCode != 200) return@Thread

                val body = conn.inputStream.bufferedReader().use { it.readText() }
                conn.disconnect()

                val json = JSONObject(body)
                val tag = json.optString("tag_name", "").trim().removePrefix("v").removePrefix("V")
                if (tag.isBlank() || compareVersions(tag, BuildConfig.VERSION_NAME) <= 0) {
                    return@Thread
                }

                var downloadUrl = json.optString("html_url", "")
                val assets = json.optJSONArray("assets")
                if (assets != null) {
                    for (i in 0 until assets.length()) {
                        val asset = assets.optJSONObject(i) ?: continue
                        val name = asset.optString("name", "")
                        if (name.equals("app-release.apk", ignoreCase = true) ||
                            name.endsWith(".apk", ignoreCase = true)
                        ) {
                            val assetUrl = asset.optString("browser_download_url", "")
                            if (assetUrl.isNotBlank()) {
                                downloadUrl = assetUrl
                                break
                            }
                        }
                    }
                }

                runOnUiThread {
                    showAppNotification(
                        title = "Siaam Store Update Available (v$tag)",
                        message = "A newer Android APK version (v$tag) is ready. Tap to download and install.",
                        channelId = CHANNEL_UPDATES,
                        actionUrl = downloadUrl.takeIf { it.isNotBlank() },
                        fixedId = UPDATE_NOTIFICATION_ID
                    )
                }
            } catch (_: Exception) {
                // Silent network fallback
            }
        }.start()
    }

    private fun compareVersions(a: String, b: String): Int {
        val partsA = a.substringBefore("-").split(".").map { it.toIntOrNull() ?: 0 }
        val partsB = b.substringBefore("-").split(".").map { it.toIntOrNull() ?: 0 }
        val len = maxOf(partsA.size, partsB.size)
        for (i in 0 until len) {
            val va = partsA.getOrElse(i) { 0 }
            val vb = partsB.getOrElse(i) { 0 }
            if (va > vb) return 1
            if (va < vb) return -1
        }
        return 0
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        with(webView.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = true
            allowContentAccess = true
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(true)
            loadWithOverviewMode = true
            useWideViewPort = true
            cacheMode = WebSettings.LOAD_DEFAULT
            userAgentString = "$userAgentString SiaamStoreAPK/${BuildConfig.VERSION_NAME}"
        }

        webView.addJavascriptInterface(AndroidBridge(), "SiaamStoreAndroid")

        webView.setDownloadListener { url, _, _, _, _ ->
            if (!url.isNullOrBlank() && !url.startsWith("blob:")) {
                if (isNotificationPermissionGranted()) {
                    val fileName = Uri.parse(url).lastPathSegment?.takeIf { it.isNotBlank() } ?: "file"
                    showAppNotification(
                        title = getString(R.string.app_name),
                        message = "Opening download: $fileName",
                        channelId = CHANNEL_DOWNLOADS,
                        actionUrl = url,
                        fixedId = null
                    )
                }
                launchExternal(url)
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return false
                val scheme = uri.scheme?.lowercase() ?: return false
                if (scheme == "tel" || scheme == "mailto" || scheme == "whatsapp" || scheme == "intent") {
                    launchExternal(uri.toString())
                    return true
                }
                val urlStr = uri.toString()
                if (urlStr.lowercase().endsWith(".apk") || uri.host?.contains("github.com") == true) {
                    launchExternal(urlStr)
                    return true
                }
                return false
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                offlineView.visibility = View.GONE
                webView.visibility = View.VISIBLE
                if (!url.isNullOrBlank() && url != "about:blank") {
                    isWebPageLoaded = true
                    deliverPendingGoogleAuthToWebView()
                }
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    webView.visibility = View.GONE
                    offlineView.visibility = View.VISIBLE
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                runOnUiThread {
                    val wantsCamera = request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)
                    if (!wantsCamera) {
                        request.deny()
                        return@runOnUiThread
                    }
                    val hasCamera = ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.CAMERA
                    ) == PackageManager.PERMISSION_GRANTED
                    if (hasCamera) {
                        request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
                    } else {
                        pendingPermissionRequest = request
                        cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                    }
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback
                return try {
                    val intent = fileChooserParams?.createIntent()
                        ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "*/*"
                        }
                    fileChooserLauncher.launch(intent)
                    true
                } catch (_: Exception) {
                    this@MainActivity.filePathCallback = null
                    false
                }
            }

            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                val tempWebView = WebView(this@MainActivity)
                tempWebView.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(
                        v: WebView?,
                        req: WebResourceRequest?
                    ): Boolean {
                        val url = req?.url ?: return true
                        val host = url.host
                        val urlStr = url.toString()
                        if (host != null && (host.endsWith("accounts.google.com") || (host.endsWith("firebaseapp.com") && urlStr.contains("/__/auth/handler")))) {
                            launchGoogleAuthCustomTab()
                        } else if (host != null && host == appHost) {
                            webView.loadUrl(urlStr)
                        } else {
                            launchExternal(urlStr)
                        }
                        return true
                    }
                }
                transport.webView = tempWebView
                resultMsg.sendToTarget()
                return true
            }
        }
    }

    private fun buildOfflineView(): LinearLayout {
        val density = resources.displayMetrics.density
        val pad = (24 * density).toInt()
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#F4FAF8"))
            setPadding(pad, pad, pad, pad)

            addView(TextView(context).apply {
                text = "Siaam Store"
                textSize = 22f
                setTextColor(Color.parseColor("#064E3B"))
                gravity = Gravity.CENTER
            })

            addView(TextView(context).apply {
                text = "No internet connection.\nPlease check your network and try again."
                textSize = 14f
                setTextColor(Color.parseColor("#475569"))
                gravity = Gravity.CENTER
                setPadding(0, (12 * density).toInt(), 0, (20 * density).toInt())
            })

            addView(Button(context).apply {
                text = "Retry"
                setBackgroundColor(Color.parseColor("#00965E"))
                setTextColor(Color.WHITE)
                setOnClickListener {
                    offlineView.visibility = View.GONE
                    webView.visibility = View.VISIBLE
                    webView.loadUrl(appUrl)
                }
            })
        }
    }

    private fun launchExternal(url: String) {
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        } catch (_: Exception) {
            // No handler installed
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }
}
