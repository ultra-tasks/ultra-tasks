package com.superproductivity.superproductivity.plugins

import android.hardware.biometrics.BiometricPrompt
import org.junit.Assert.assertEquals
import org.junit.Test

class AppLockPluginTest {
    @Test
    fun `dismissing the prompt or running out of tries keeps the app locked`() {
        listOf(
            BiometricPrompt.BIOMETRIC_ERROR_CANCELED,
            BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED,
            BiometricPrompt.BIOMETRIC_ERROR_TIMEOUT,
            BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT,
            BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT_PERMANENT,
        ).forEach { assertEquals(AppLockPlugin.CANCELED, AppLockPlugin.resultOfError(it)) }
    }

    @Test
    fun `a device without a screen lock cannot confirm anyone`() {
        assertEquals(
            AppLockPlugin.UNAVAILABLE,
            AppLockPlugin.resultOfError(BiometricPrompt.BIOMETRIC_ERROR_NO_DEVICE_CREDENTIAL),
        )
    }

    @Test
    fun `a broken sensor is an error, which offers another way in`() {
        assertEquals(
            AppLockPlugin.ERROR,
            AppLockPlugin.resultOfError(BiometricPrompt.BIOMETRIC_ERROR_HW_UNAVAILABLE),
        )
    }
}
