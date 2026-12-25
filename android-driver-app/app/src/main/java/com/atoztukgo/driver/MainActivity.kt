package com.atoztukgo.driver

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var tokenStore: SecureTokenStore

    private var pendingGeoOrigin: String? = null
    private var pendingGeoCallback: GeolocationPermissions.Callback? = null
    private var pendingServiceStartFromPermission = false
    private var promptedNotificationPermissionThisRun = false

    private val locationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val granted = grants[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            grants[Manifest.permission.ACCESS_COARSE_LOCATION] == true

        val origin = pendingGeoOrigin
        val callback = pendingGeoCallback
        pendingGeoOrigin = null
        pendingGeoCallback = null
        if (origin != null && callback != null) {
            val allowedOrigin = SecureTokenStore.normalizeAllowedHttpsOrigin(origin) != null
            callback.invoke(origin, granted && allowedOrigin, false)
        }

        if (pendingServiceStartFromPermission) {
            pendingServiceStartFromPermission = false
            if (granted && tokenStore.hasTrackingIntent()) {
                maybeRequestNotificationPermissionAndStartService()
            } else {
                val token = tokenStore.readDecryptedToken()
                val baseUrl = tokenStore.getApiBaseUrl()
                tokenStore.clearTrackingState()
                stopLocationService()
                if (!token.isNullOrEmpty() && baseUrl != null) {
                    DriverLocationService.notifyServerOfflineOnRevoke(token, baseUrl)
                }
            }
        }
    }

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) {
        // Notification display preference never blocks the Foreground Location Service
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        tokenStore = SecureTokenStore(this)
        webView = WebView(this)
        setContentView(webView)

        configureWebView(webView)

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (webView.canGoBack()) {
                        webView.goBack()
                    } else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            }
        )

        if (savedInstanceState == null) {
            webView.loadUrl(DASHBOARD_URL)
        } else {
            webView.restoreState(savedInstanceState)
        }
    }

    override fun onResume() {
        super.onResume()
        if (tokenStore.hasTrackingIntent() && !DriverLocationService.hasLocationPermission(this)) {
            val token = tokenStore.readDecryptedToken()
            val baseUrl = tokenStore.getApiBaseUrl()
            tokenStore.clearTrackingState()
            stopLocationService()
            if (!token.isNullOrEmpty() && baseUrl != null) {
                DriverLocationService.notifyServerOfflineOnRevoke(token, baseUrl)
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onDestroy() {
        webView.removeJavascriptInterface(BRIDGE_NAME)
        webView.destroy()
        super.onDestroy()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView(target: WebView) {
        target.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            @Suppress("DEPRECATION")
            allowFileAccessFromFileURLs = false
            @Suppress("DEPRECATION")
            allowUniversalAccessFromFileURLs = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setGeolocationEnabled(true)
        }

        target.addJavascriptInterface(AndroidDriverBridge(), BRIDGE_NAME)

        target.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return true
                val scheme = uri.scheme?.lowercase().orEmpty()

                if (scheme == "tel") {
                    val dialIntent = Intent(Intent.ACTION_DIAL, uri)
                    if (dialIntent.resolveActivity(packageManager) != null) {
                        startActivity(dialIntent)
                    }
                    return true
                }

                // Enforce HTTPS-only and keep external hosts out of the bridged WebView
                if (scheme != "https") {
                    return true
                }

                val isAllowedAppOrigin =
                    SecureTokenStore.normalizeAllowedHttpsOrigin(uri.toString()) != null
                if (isAllowedAppOrigin) {
                    return false
                }

                val externalIntent = Intent(Intent.ACTION_VIEW, uri)
                if (externalIntent.resolveActivity(packageManager) != null) {
                    startActivity(externalIntent)
                }
                return true
            }
        }

        target.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?
            ) {
                if (origin == null || callback == null) return
                val allowedOrigin = SecureTokenStore.normalizeAllowedHttpsOrigin(origin) != null
                if (!allowedOrigin) {
                    callback.invoke(origin, false, false)
                    return
                }

                if (DriverLocationService.hasLocationPermission(this@MainActivity)) {
                    callback.invoke(origin, true, false)
                } else {
                    pendingGeoOrigin = origin
                    pendingGeoCallback = callback
                    locationPermissionLauncher.launch(
                        arrayOf(
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION
                        )
                    )
                }
            }
        }
    }

    private fun maybeRequestNotificationPermissionAndStartService() {
        if (!DriverLocationService.hasLocationPermission(this) || !tokenStore.hasTrackingIntent()) {
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            !promptedNotificationPermissionThisRun &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) !=
                PackageManager.PERMISSION_GRANTED
        ) {
            promptedNotificationPermissionThisRun = true
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }

        startLocationService()
    }

    private fun startLocationService() {
        if (!DriverLocationService.hasLocationPermission(this) || !tokenStore.hasTrackingIntent()) {
            return
        }
        val intent = Intent(this, DriverLocationService::class.java).apply {
            action = DriverLocationService.ACTION_START
        }
        try {
            ContextCompat.startForegroundService(this, intent)
        } catch (_: IllegalStateException) {
            // Avoid crash if system rejects foreground start in unexpected background transition
        } catch (_: SecurityException) {
            tokenStore.clearTrackingState()
        }
    }

    private fun stopLocationService() {
        val stopIntent = Intent(this, DriverLocationService::class.java).apply {
            action = DriverLocationService.ACTION_STOP
        }
        try {
            stopService(stopIntent)
        } catch (_: Exception) {
            // Ignore cleanup errors cleanly
        }
    }

    inner class AndroidDriverBridge {

        @JavascriptInterface
        fun startTracking(token: String?, apiBaseUrl: String?) {
            runOnUiThread {
                val currentOrigin = SecureTokenStore.normalizeAllowedHttpsOrigin(webView.url)
                if (currentOrigin == null) {
                    return@runOnUiThread
                }
                if (!tokenStore.saveTrackingState(token, apiBaseUrl)) {
                    return@runOnUiThread
                }
                if (DriverLocationService.hasLocationPermission(this@MainActivity)) {
                    maybeRequestNotificationPermissionAndStartService()
                } else {
                    pendingServiceStartFromPermission = true
                    locationPermissionLauncher.launch(
                        arrayOf(
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION
                        )
                    )
                }
            }
        }

        @JavascriptInterface
        fun stopTracking() {
            runOnUiThread {
                pendingServiceStartFromPermission = false
                tokenStore.clearTrackingState()
                stopLocationService()
            }
        }
    }

    companion object {
        const val DASHBOARD_URL = "https://atoz-tukgo.onrender.com/driver-dashboard.html"
        const val BRIDGE_NAME = "AtoZAndroidDriver"
    }
}
