package com.atoztukgo.driver

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.URL
import java.nio.charset.StandardCharsets
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.HttpsURLConnection
import kotlin.math.roundToInt

/**
 * Foreground Location Service keeping driver live GPS updates active while the phone screen is
 * locked/OFF or the app is backgrounded. Reuses POST /api/drivers/location and respects all
 * Android 12-15 foreground service, permission, and 401/403 stop rules.
 */
class DriverLocationService : Service() {

    private lateinit var tokenStore: SecureTokenStore
    private lateinit var fusedLocationClient: FusedLocationProviderClient
    private val mainHandler = Handler(Looper.getMainLooper())
    private val networkExecutor = Executors.newSingleThreadExecutor()
    private val postInFlight = AtomicBoolean(false)

    @Volatile
    private var lastSubmittedAtMs: Long = 0L

    @Volatile
    private var isTrackingUpdates: Boolean = false

    private val locationCallback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            if (!hasLocationPermission(this@DriverLocationService)) {
                handlePermissionRevoked()
                return
            }

            if (!tokenStore.hasTrackingIntent()) {
                stopTrackingAndService()
                return
            }

            val location = result.lastLocation ?: return
            if (!isValidCoordinateLocation(location)) {
                return
            }

            val now = System.currentTimeMillis()
            if (now - lastSubmittedAtMs < MIN_POST_GAP_MS) {
                return
            }
            if (!postInFlight.compareAndSet(false, true)) {
                // Never queue stale offline GPS coordinates while a request is in flight
                return
            }
            lastSubmittedAtMs = now

            val lat = location.latitude
            val lng = location.longitude
            val acc = if (location.hasAccuracy()) location.accuracy.roundToInt().coerceAtLeast(0) else 0

            networkExecutor.execute {
                try {
                    publishLocationFix(lat, lng, acc)
                } finally {
                    postInFlight.set(false)
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        tokenStore = SecureTokenStore(this)
        fusedLocationClient = LocationServices.getFusedLocationProviderClient(this)
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopTrackingAndService()
            return START_NOT_STICKY
        }

        if (!hasLocationPermission(this)) {
            tokenStore.clearTrackingState()
            stopTrackingAndService()
            return START_NOT_STICKY
        }

        val token = tokenStore.readDecryptedToken()
        val baseUrl = SecureTokenStore.normalizeAllowedHttpsOrigin(tokenStore.getApiBaseUrl())
        if (!tokenStore.hasTrackingIntent() || token.isNullOrEmpty() || baseUrl == null) {
            tokenStore.clearTrackingState()
            stopTrackingAndService()
            return START_NOT_STICKY
        }

        if (!startAsLocationForegroundService()) {
            tokenStore.clearTrackingState()
            stopTrackingAndService()
            return START_NOT_STICKY
        }

        startLocationUpdates()
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        stopLocationUpdates()
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        networkExecutor.shutdownNow()
        super.onDestroy()
    }

    private fun startAsLocationForegroundService(): Boolean {
        ensureNotificationChannel()

        val launchIntent = Intent(this, MainActivity::class.java).apply {
            this.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val contentIntent = PendingIntent.getActivity(this, 0, launchIntent, pendingFlags)

        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(getString(R.string.location_notification_title))
            .setContentText(getString(R.string.location_notification_text))
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(contentIntent)
            .build()

        return try {
            val fgType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
            } else {
                0
            }
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, fgType)
            true
        } catch (_: SecurityException) {
            false
        } catch (_: IllegalStateException) {
            false
        }
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(NotificationManager::class.java) ?: return
        val existing = manager.getNotificationChannel(CHANNEL_ID)
        if (existing != null) return

        val channel = NotificationChannel(
            CHANNEL_ID,
            getString(R.string.location_channel_name),
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = getString(R.string.location_channel_desc)
            setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
    }

    private fun startLocationUpdates() {
        if (isTrackingUpdates) return
        if (!hasLocationPermission(this)) {
            handlePermissionRevoked()
            return
        }

        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, GPS_INTERVAL_MS)
            .setMinUpdateIntervalMillis(GPS_MIN_UPDATE_INTERVAL_MS)
            .setMaxUpdateDelayMillis(GPS_INTERVAL_MS)
            .setWaitForAccurateLocation(false)
            .build()

        try {
            fusedLocationClient.requestLocationUpdates(
                request,
                locationCallback,
                Looper.getMainLooper()
            )
            isTrackingUpdates = true
        } catch (_: SecurityException) {
            handlePermissionRevoked()
        }
    }

    private fun stopLocationUpdates() {
        if (!isTrackingUpdates) return
        isTrackingUpdates = false
        try {
            fusedLocationClient.removeLocationUpdates(locationCallback)
        } catch (_: Exception) {
            // Ignore cleanup exceptions cleanly
        }
    }

    private fun publishLocationFix(latitude: Double, longitude: Double, accuracy: Int) {
        val token = tokenStore.readDecryptedToken()
        val baseUrl = SecureTokenStore.normalizeAllowedHttpsOrigin(tokenStore.getApiBaseUrl())
        if (!tokenStore.hasTrackingIntent() || token.isNullOrEmpty() || baseUrl == null) {
            mainHandler.post { stopTrackingAndService() }
            return
        }

        var conn: HttpsURLConnection? = null
        try {
            val endpoint = URL("$baseUrl/api/drivers/location")
            conn = (endpoint.openConnection() as? HttpsURLConnection) ?: return
            conn.requestMethod = "POST"
            conn.connectTimeout = HTTP_TIMEOUT_MS
            conn.readTimeout = HTTP_TIMEOUT_MS
            conn.doOutput = true
            conn.useCaches = false
            conn.setRequestProperty("Content-Type", "application/json")
            conn.setRequestProperty("Authorization", "Bearer $token")

            val payload = JSONObject().apply {
                put("latitude", latitude)
                put("longitude", longitude)
                put("accuracy", accuracy)
            }.toString()

            OutputStreamWriter(conn.outputStream, StandardCharsets.UTF_8).use { writer ->
                writer.write(payload)
                writer.flush()
            }

            val code = conn.responseCode
            when (code) {
                200 -> {
                    // Fresh GPS location persisted on server
                }
                401, 403 -> {
                    // Expired/invalid token OR driver blocked/offline/unapproved: stop immediately
                    tokenStore.clearTrackingState()
                    mainHandler.post { stopTrackingAndService() }
                }
                400 -> {
                    // Invalid fix: ignore and wait for next GPS reading
                }
                else -> {
                    // Ignore transient server error and wait naturally for next 15s fix
                }
            }
        } catch (_: Exception) {
            // Network unavailable/timeout: do not queue stale fixes, wait for next GPS update
        } finally {
            conn?.disconnect()
        }
    }

    private fun handlePermissionRevoked() {
        stopLocationUpdates()
        val token = tokenStore.readDecryptedToken()
        val baseUrl = SecureTokenStore.normalizeAllowedHttpsOrigin(tokenStore.getApiBaseUrl())
        tokenStore.clearTrackingState()

        if (!token.isNullOrEmpty() && baseUrl != null) {
            notifyServerOfflineOnRevoke(token, baseUrl)
        }
        stopTrackingAndService()
    }

    private fun stopTrackingAndService() {
        stopLocationUpdates()
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    companion object {
        const val ACTION_START = "com.atoztukgo.driver.action.START_TRACKING"
        const val ACTION_STOP = "com.atoztukgo.driver.action.STOP_TRACKING"

        private const val CHANNEL_ID = "atoz_driver_live_gps"
        private const val NOTIFICATION_ID = 1001

        const val GPS_INTERVAL_MS = 15_000L
        const val GPS_MIN_UPDATE_INTERVAL_MS = 10_000L
        private const val MIN_POST_GAP_MS = 8_000L
        private const val HTTP_TIMEOUT_MS = 10_000

        fun hasLocationPermission(context: Context): Boolean {
            val fine = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_FINE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
            val coarse = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_COARSE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
            return fine || coarse
        }

        private fun isValidCoordinateLocation(location: Location): Boolean {
            val lat = location.latitude
            val lng = location.longitude
            return lat.isFinite() &&
                lng.isFinite() &&
                lat >= -90.0 &&
                lat <= 90.0 &&
                lng >= -180.0 &&
                lng <= 180.0
        }

        fun notifyServerOfflineOnRevoke(token: String, baseUrl: String) {
            val safeOrigin = SecureTokenStore.normalizeAllowedHttpsOrigin(baseUrl) ?: return
            val executor = Executors.newSingleThreadExecutor()
            executor.execute {
                var conn: HttpsURLConnection? = null
                try {
                    val endpoint = URL("$safeOrigin/api/drivers/availability")
                    conn = (endpoint.openConnection() as? HttpsURLConnection) ?: return@execute
                    conn.requestMethod = "POST"
                    conn.connectTimeout = HTTP_TIMEOUT_MS
                    conn.readTimeout = HTTP_TIMEOUT_MS
                    conn.doOutput = true
                    conn.useCaches = false
                    conn.setRequestProperty("Content-Type", "application/json")
                    conn.setRequestProperty("Authorization", "Bearer $token")

                    val payload = JSONObject().put("available", false).toString()
                    OutputStreamWriter(conn.outputStream, StandardCharsets.UTF_8).use { writer ->
                        writer.write(payload)
                        writer.flush()
                    }
                    conn.responseCode
                } catch (_: Exception) {
                    // Best-effort offline notification; 60s server freshness removes driver otherwise
                } finally {
                    conn?.disconnect()
                    executor.shutdown()
                }
            }
        }
    }
}
