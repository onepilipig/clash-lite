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

// All times use elapsedRealtime. This policy never wakes the device.
internal class LinkWatch {
    var epoch = 0L
        private set
    var due = Long.MAX_VALUE
        private set
    var status = "idle"
        private set
    private var failures = 0
    private var recoveries = 0
    private var earliest = 0L
    private var lastRepair = -1L

    fun reset(now: Long) {
        recoveries = 0
        earliest = 0L
        lastRepair = -1L
        invalidate(now, 1500)
    }

    fun invalidate(now: Long, wait: Long = 2000) {
        epoch++
        failures = 0
        status = "checking"
        due = now + wait
    }

    fun pause(label: String) {
        if (status != label) epoch++
        status = label
        due = Long.MAX_VALUE
        failures = 0
    }

    fun result(token: Long, now: Long, success: Boolean, visible: Boolean, auto: Boolean): Boolean {
        if (token != epoch) return false
        if (success) {
            status = "ok"
            failures = 0
            if (now - lastRepair > 900000) recoveries = 0
            due = now + if (visible) 120000 else 600000
            return false
        }
        status = "failed"
        if (++failures < 2) {
            due = now + 12000
            return false
        }
        if (!auto || now < earliest) {
            due = now + if (visible) 60000 else 300000
            return false
        }
        if (recoveries >= 2) {
            if (now - lastRepair < 900000) {
                due = now + 300000
                return false
            }
            recoveries = 0
        }
        recoveries++
        lastRepair = now
        earliest = now + 120000
        invalidate(now, 5000)
        status = "recovering"
        return true
    }
}

internal fun usableTarget(name: String) = name.isNotBlank() &&
    name.uppercase() !in setOf("DIRECT","PASS","REJECT","REJECT-DROP","COMPATIBLE","GLOBAL") &&
    name.none { it == ',' || it == '\r' || it == '\n' }

internal fun defaultTarget(base: Map<String, Any?>, fallback: Boolean): String? {
    val valid = listOf("proxy-groups","proxies").flatMap { key ->
        (base[key] as? List<*>)?.mapNotNull {
            val row = it as? Map<*,*> ?: return@mapNotNull null
            if (row["type"]?.toString()?.uppercase() in listOf("REJECT","DIRECT","PASS","REJECT-DROP")) null
            else (row["name"] as? String)?.takeIf(::usableTarget)
        }.orEmpty()
    }
    val match = (base["rules"] as? List<*>)?.firstNotNullOfOrNull {
        val parts = it.toString().split(',').map(String::trim)
        if (parts[0].equals("MATCH",true)) parts.getOrNull(1) else null
    }
    return match?.takeIf { it in valid } ?: if (fallback) valid.firstOrNull() else null
}

// Keep explicit subscription choices. Fill gaps only for known Play endpoints.
internal val playDomains = listOf("play.google.com","android.clients.google.com",
    "android.apis.google.com","play.googleapis.com","clients3.google.com","dl.google.com",
    "dl-ssl.google.com","gvt1.com","gvt2.com","gvt3.com","play-lh.googleusercontent.com",
    "play-fe.googleapis.com","play-gamma.google.com","android.googleapis.com",
    "googleplay.com","play-apps-download.googleusercontent.com")

internal fun withPlayRoutes(rules: List<*>, target: String?): List<*> {
    if (target == null || !usableTarget(target)) return rules
    val parts = rules.map { it.toString().split(',',limit=3).map(String::trim) }
    val pos = parts.indexOfFirst { it[0].uppercase() in listOf("GEOIP","GEOSITE","MATCH") }
    if (pos < 0) return rules
    val protected = parts.filter { it.size >= 3 && it[0].uppercase() in listOf("DOMAIN","DOMAIN-SUFFIX","DOMAIN-KEYWORD") }
    val extra = playDomains.filterNot { host ->
        protected.any {
            val name = it[1].lowercase()
            host == name || host.endsWith(".$name") || name.endsWith(".$host") ||
                (it[0].equals("DOMAIN-KEYWORD",true) && host.contains(name))
        }
    }.map { "DOMAIN-SUFFIX,$it,$target" }
    val result = (rules.take(pos) + extra + rules.drop(pos)).toMutableList()
    // An explicit subscription choice wins. The broad .cn shortcut alone
    // should not swallow Google's China API endpoints.
    val suffix = "googleapis.cn"
    val explicit = protected.any {
        val pattern = it[1].lowercase()
        pattern == suffix || pattern.endsWith(".$suffix") ||
            (it[0].equals("DOMAIN-KEYWORD", true) && suffix.contains(pattern))
    }
    if (!explicit) {
        val cn = parts.indexOfFirst {
            it.size >= 3 && it[0].equals("DOMAIN-SUFFIX",true) &&
                it[1].equals("cn",true) && it[2].equals("DIRECT",true)
        }
        val insert = if (cn in 0 until pos) cn else pos
        result.add(insert, "DOMAIN-SUFFIX,$suffix,$target")
    }
    return result
}

private val androidAsset = Regex("""ClashLite-Android-v([0-9]{1,3}(?:\.[0-9]{1,3}){2})\.apk""")

internal fun appVersionCode(value: String): Long {
    val components = value.removePrefix("v").split('.')
    require(components.size == 3 && components.all { it.length in 1..3 && it.all { c -> c in '0'..'9' } })
    return components.fold(0L) { n, x -> n * 1000 + x.toInt() }
}

internal fun newestAndroidVersion(assets: List<String>): String? =
    assets.mapNotNull { androidAsset.matchEntire(it)?.groupValues?.get(1) }
        .maxByOrNull(::appVersionCode)
