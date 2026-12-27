package com.clashlite.app

import java.io.File
import java.io.RandomAccessFile

internal fun validSubscriptionUrl(value: String): Boolean = runCatching {
    val url = java.net.URL(value)
    url.protocol in listOf("http", "https") && url.host.isNotBlank() &&
        !url.authority.endsWith(":") && (url.port == -1 || url.port in 1..65535) &&
        !url.authority.endsWith(":-1") && value.none { it.isWhitespace() || it.code < 32 || it == '\\' }
}.getOrDefault(false)

internal fun validAppSelection(mode: String, count: Int) = mode != "whitelist" || count > 0

internal fun safeRedirect(source: String, location: String): String {
    val current = java.net.URL(source)
    val next = java.net.URL(current, location)
    require(validSubscriptionUrl(next.toString()) &&
        next.userInfo == null && (current.protocol != "https" || next.protocol == "https")) {
        "已拒绝不安全的重定向"
    }
    return next.toString()
}

// One outstanding activity result per operation. Late results cannot complete a retry.
internal class RequestSlot<T> {
    companion object {
        private var last = 2000
        @Synchronized private fun nextCode(): Int {
            last = if (last >= 65534) 2000 else last + 1
            return last
        }
    }
    private var code = -1
    private var pending: java.util.concurrent.CompletableFuture<T>? = null
    private var closed = false

    @Synchronized fun begin(): Int? {
        if (closed || pending != null) return null
        code = nextCode()
        pending = java.util.concurrent.CompletableFuture()
        return code
    }

    @Synchronized fun active(id: Int) = id == code && pending?.isDone == false

    @Synchronized fun complete(id: Int, value: T): Boolean =
        id == code && pending?.complete(value) == true

    @Synchronized fun close() {
        closed = true
        pending?.cancel(false)
        pending = null
    }

    fun await(id: Int, seconds: Long): T? {
        val task = synchronized(this) { if (id == code) pending else null } ?: return null
        return try {
            task.get(seconds, java.util.concurrent.TimeUnit.SECONDS)
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            null
        } catch (_: java.util.concurrent.TimeoutException) {
            null
        } catch (_: java.util.concurrent.CancellationException) {
            null
        } finally {
            synchronized(this) { if (pending === task) pending = null }
        }
    }
}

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
