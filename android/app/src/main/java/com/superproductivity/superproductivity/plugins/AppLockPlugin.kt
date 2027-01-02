package com.superproductivity.superproductivity.plugins

import android.app.KeyguardManager
import android.content.Context
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_WEAK
import android.hardware.biometrics.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import androidx.annotation.RequiresApi
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * The system half of the app lock (`app-lock.service.ts`): confirms the person and
 * keeps the tasks out of the recent apps. It neither reads nor protects stored data.
 *
 * Needs Android 10, the first version whose own prompt reports missing biometrics.
 */
@CapacitorPlugin(name = "AppLock")
class AppLockPlugin : Plugin() {
    private var prompt: CancellationSignal? = null

    @PluginMethod
    fun getSupport(call: PluginCall) {
        val result = JSObject()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val support = JSObject()
            support.put("method", "biometrics")
            support.put("isReady", hasBiometrics())
            result.put("support", support)
        }
        call.resolve(result)
    }

    /** Fingerprint or face, with the PIN, pattern or password when they don't work. */
    @PluginMethod
    fun verify(call: PluginCall) {
        val reason = call.getString("reason")
        if (reason.isNullOrEmpty()) {
            call.reject("reason is required")
            return
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || !isDeviceSecure()) {
            finish(call, UNAVAILABLE)
            return
        }
        activity.runOnUiThread { ask(call, reason) }
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private fun ask(call: PluginCall, reason: String) {
        // A prompt that got lost makes way for the new one.
        prompt?.cancel()
        val signal = CancellationSignal()
        prompt = signal
        try {
            val builder = BiometricPrompt.Builder(activity).setTitle(reason)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                builder.setAllowedAuthenticators(BIOMETRIC_WEAK or DEVICE_CREDENTIAL)
            } else {
                @Suppress("DEPRECATION")
                builder.setDeviceCredentialAllowed(true)
            }
            // Face unlock opens the app without another tap.
            builder.setConfirmationRequired(false)
            builder.build().authenticate(
                signal,
                activity.mainExecutor,
                object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) =
                        finish(call, VERIFIED)

                    override fun onAuthenticationError(errorCode: Int, message: CharSequence) =
                        finish(call, resultOfError(errorCode))
                },
            )
        } catch (e: RuntimeException) {
            finish(call, ERROR)
        }
    }

    @PluginMethod
    fun setPreviewHidden(call: PluginCall) {
        val isHidden = call.getBoolean("isHidden") ?: false
        // FLAG_SECURE would do this on older versions, but it also forbids screenshots.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            activity.runOnUiThread { activity.setRecentsScreenshotEnabled(!isHidden) }
        }
        call.resolve()
    }

    private fun finish(call: PluginCall, result: String) =
        call.resolve(JSObject().put("result", result))

    private fun isDeviceSecure(): Boolean =
        (context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isDeviceSecure

    @RequiresApi(Build.VERSION_CODES.Q)
    private fun hasBiometrics(): Boolean {
        val manager = context.getSystemService(BiometricManager::class.java) ?: return false
        val status = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            manager.canAuthenticate(BIOMETRIC_WEAK)
        } else {
            @Suppress("DEPRECATION")
            manager.canAuthenticate()
        }
        return status == BiometricManager.BIOMETRIC_SUCCESS
    }

    companion object {
        internal const val VERIFIED = "verified"
        internal const val CANCELED = "canceled"
        internal const val UNAVAILABLE = "unavailable"
        internal const val ERROR = "error"

        internal fun resultOfError(errorCode: Int): String = when (errorCode) {
            BiometricPrompt.BIOMETRIC_ERROR_CANCELED,
            BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED,
            BiometricPrompt.BIOMETRIC_ERROR_TIMEOUT,
            BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT,
            BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT_PERMANENT -> CANCELED
            BiometricPrompt.BIOMETRIC_ERROR_NO_DEVICE_CREDENTIAL -> UNAVAILABLE
            else -> ERROR
        }
    }
}
