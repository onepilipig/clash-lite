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

// Match exact Android package IDs only. Keep the user's manual selections independent.
internal val domesticApps = mapOf(
    "com.ss.android.ugc.aweme" to "抖音",
    "com.ss.android.ugc.aweme.lite" to "抖音极速版",
    "com.smile.gifmaker" to "快手",
    "com.kuaishou.nebula" to "快手极速版",
    "tv.danmaku.bili" to "哔哩哔哩",
    "com.xingin.xhs" to "小红书",
    "com.tencent.mm" to "微信",
    "com.tencent.mobileqq" to "QQ",
    "com.eg.android.AlipayGphone" to "支付宝",
    "com.taobao.taobao" to "淘宝",
    "com.jingdong.app.mall" to "京东",
    "com.xunmeng.pinduoduo" to "拼多多",
    "com.sankuai.meituan" to "美团",
    "com.dianping.v1" to "大众点评",
    "com.autonavi.minimap" to "高德地图",
    "com.baidu.BaiduMap" to "百度地图",
    "com.tencent.qqlive" to "腾讯视频",
    "com.qiyi.video" to "爱奇艺",
    "com.netease.cloudmusic" to "网易云音乐",
    "com.tencent.qqmusic" to "QQ 音乐",
    "com.ss.android.article.news" to "今日头条",
    "com.sina.weibo" to "微博"
)

internal fun effectiveApps(mode: String, manual: List<String>, quick: List<String>): Pair<String,List<String>> {
    val bypass = quick.filter { it in domesticApps }.toSet()
    return when (mode) {
        "whitelist" -> mode to manual.distinct().filterNot { it in bypass }
        "blacklist" -> mode to (manual + bypass).distinct()
        else -> if (bypass.isEmpty()) "all" to emptyList() else "blacklist" to bypass.toList()
    }
}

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

internal fun switchModeVerified(
    previous: String, requested: String, reload: (String) -> Boolean, restore: () -> Boolean
): String? {
    if (previous == requested) return null
    try {
        if (reload(requested)) return null
    } catch (_: Exception) {
        // Restore after a failed file write, interrupted controller or timeout.
    }
    val restored = try { restore() } catch (_: Exception) { false }
    return if (restored) "切换模式失败，已恢复原模式" else "切换及恢复失败，请重新启动内核"
}

// Allowlist log summaries for export. Never export raw messages or connection targets.
internal fun privateLog(line: String): String {
    val time = Regex("""\b\d{2}:\d{2}:\d{2}\b""").find(line)?.value.orEmpty()
    val level = when {
        line.contains("level=error",true) || line.contains("level=fatal",true) -> "ERROR"
        line.contains("level=warning",true) -> "WARN"
        else -> "INFO"
    }
    val event = when {
        line.contains("timeout",true) -> "连接超时"
        line.contains("refused",true) -> "连接被拒绝"
        line.contains("reset",true) -> "连接重置"
        line.contains("dns",true) -> "DNS 事件"
        line.contains("DIRECT") -> "直连"
        line.contains("REJECT") -> "拦截"
        line.contains(" using ") -> "代理连接"
        else -> "内核运行事件"
    }
    return "$time $level $event"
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
