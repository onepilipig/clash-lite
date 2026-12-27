package com.clashlite.app

import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec
import java.security.SecureRandom

/** Local document format CLB1. Never export the controller secret or runtime state. */
internal object LocalBackup {
    const val LIMIT = 16 * 1024 * 1024
    private val marker = "CLB1".toByteArray()

    fun transform(data: ByteArray, pass: String, encrypt: Boolean): ByteArray {
        require(pass.length in 10..256)
        val header = if (encrypt) {
            require(data.size <= LIMIT - 48)
            marker + ByteArray(28).also { SecureRandom().nextBytes(it) }
        } else {
            require(data.size in 48..LIMIT && data.copyOfRange(0, 4).contentEquals(marker))
            data.copyOfRange(0, 32)
        }
        val spec = PBEKeySpec(pass.toCharArray(), header.copyOfRange(4,20), 600000, 256)
        val key = try {
            SecretKeyFactory.getInstance("PBKDF2WithHmacSHA1").generateSecret(spec).encoded
        } finally { spec.clearPassword() }
        try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(if (encrypt) Cipher.ENCRYPT_MODE else Cipher.DECRYPT_MODE,
                SecretKeySpec(key, "AES"), GCMParameterSpec(128, header.copyOfRange(20,32)))
            cipher.updateAAD(header)
            return if (encrypt) header + cipher.doFinal(data) else cipher.doFinal(data,32,data.size-32)
        } finally { key.fill(0) }
    }
}
