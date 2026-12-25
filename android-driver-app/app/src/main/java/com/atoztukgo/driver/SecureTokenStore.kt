package com.atoztukgo.driver

import android.content.Context
import android.net.Uri
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Stores driver tracking state in private app preferences with the JWT
 * encrypted at rest using Android Keystore (AES-256-GCM, zero external deps).
 */
class SecureTokenStore(context: Context) {

    private val prefs = context.applicationContext.getSharedPreferences(
        PREFS_NAME,
        Context.MODE_PRIVATE
    )

    fun saveTrackingState(token: String?, apiBaseUrl: String?): Boolean {
        val cleanToken = token?.trim().orEmpty()
        val normalizedOrigin = normalizeAllowedHttpsOrigin(apiBaseUrl)
        if (!isPlausibleJwt(cleanToken) || normalizedOrigin == null) {
            return false
        }

        val encrypted = encryptToken(cleanToken) ?: return false
        prefs.edit()
            .putString(KEY_ENC_TOKEN, encrypted.ciphertextB64)
            .putString(KEY_ENC_IV, encrypted.ivB64)
            .putString(KEY_API_BASE_URL, normalizedOrigin)
            .putBoolean(KEY_TRACKING_INTENT, true)
            .apply()
        return true
    }

    fun clearTrackingState() {
        prefs.edit()
            .remove(KEY_ENC_TOKEN)
            .remove(KEY_ENC_IV)
            .remove(KEY_API_BASE_URL)
            .putBoolean(KEY_TRACKING_INTENT, false)
            .apply()
    }

    fun hasTrackingIntent(): Boolean {
        return prefs.getBoolean(KEY_TRACKING_INTENT, false) &&
            !prefs.getString(KEY_ENC_TOKEN, null).isNullOrEmpty() &&
            !prefs.getString(KEY_API_BASE_URL, null).isNullOrEmpty()
    }

    fun getApiBaseUrl(): String? {
        return prefs.getString(KEY_API_BASE_URL, null)
    }

    fun readDecryptedToken(): String? {
        val cipherB64 = prefs.getString(KEY_ENC_TOKEN, null) ?: return null
        val ivB64 = prefs.getString(KEY_ENC_IV, null) ?: return null
        return try {
            val secretKey = getOrCreateAesKey() ?: return null
            val cipher = Cipher.getInstance(TRANSFORMATION)
            val spec = GCMParameterSpec(GCM_TAG_BITS, Base64.decode(ivB64, Base64.NO_WRAP))
            cipher.init(Cipher.DECRYPT_MODE, secretKey, spec)
            val plainBytes = cipher.doFinal(Base64.decode(cipherB64, Base64.NO_WRAP))
            String(plainBytes, StandardCharsets.UTF_8)
        } catch (_: Exception) {
            null
        }
    }

    private data class EncryptedPayload(val ciphertextB64: String, val ivB64: String)

    private fun encryptToken(plainToken: String): EncryptedPayload? {
        return try {
            val secretKey = getOrCreateAesKey() ?: return null
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, secretKey)
            val cipherBytes = cipher.doFinal(plainToken.toByteArray(StandardCharsets.UTF_8))
            EncryptedPayload(
                ciphertextB64 = Base64.encodeToString(cipherBytes, Base64.NO_WRAP),
                ivB64 = Base64.encodeToString(cipher.iv, Base64.NO_WRAP)
            )
        } catch (_: Exception) {
            null
        }
    }

    private fun getOrCreateAesKey(): SecretKey? {
        return try {
            val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
            val existing = keyStore.getKey(KEY_ALIAS, null) as? SecretKey
            if (existing != null) return existing

            val keyGen = KeyGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_AES,
                ANDROID_KEYSTORE
            )
            val spec = KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(AES_KEY_BITS)
                .build()
            keyGen.init(spec)
            keyGen.generateKey()
        } catch (_: Exception) {
            null
        }
    }

    companion object {
        private const val PREFS_NAME = "atoz_driver_secure_prefs"
        private const val KEY_ENC_TOKEN = "enc_driver_token"
        private const val KEY_ENC_IV = "enc_driver_iv"
        private const val KEY_API_BASE_URL = "api_base_url"
        private const val KEY_TRACKING_INTENT = "tracking_intent"

        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val KEY_ALIAS = "atoz_tukgo_driver_jwt_key"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val AES_KEY_BITS = 256
        private const val GCM_TAG_BITS = 128

        const val ALLOWED_HOST = "atoz-tukgo.onrender.com"

        fun normalizeAllowedHttpsOrigin(rawUrl: String?): String? {
            val candidate = rawUrl?.trim().orEmpty()
            if (candidate.isEmpty()) return null
            val uri = try {
                Uri.parse(candidate)
            } catch (_: Exception) {
                return null
            }
            val scheme = uri.scheme?.lowercase() ?: return null
            val host = uri.host?.lowercase() ?: return null
            if (scheme != "https" || host != ALLOWED_HOST) {
                return null
            }
            return if (uri.port != -1) {
                "https://$host:${uri.port}"
            } else {
                "https://$host"
            }
        }

        private fun isPlausibleJwt(token: String): Boolean {
            if (token.isEmpty()) return false
            val parts = token.split('.')
            return parts.size == 3 && parts.all { it.isNotEmpty() }
        }
    }
}
