package com.clashlite.app

import java.io.File
import java.io.RandomAccessFile

internal class RestartPolicy {
    private var attempts = 0
    private var next = 0L
    val exhausted get() = attempts >= 5

    fun reset() {
        attempts = 0
        next = 0L
    }

    fun ready(now: Long) = !exhausted && now >= next

    fun attempted(now: Long) {
        next = now + (1500L shl attempts++)
    }
}

// 内核以 O_APPEND 打开日志，原地截断可保留正在使用的句柄。
internal fun rotateLog(file: File) {
    val limit = 5L * 1024 * 1024
    if (file.length() < limit) return
    RandomAccessFile(file, "rw").use { log ->
        file.resolveSibling("core.log.1").outputStream().use { out ->
            log.channel.transferTo(log.length() - limit, limit, out.channel)
        }
        log.setLength(0)
    }
}
