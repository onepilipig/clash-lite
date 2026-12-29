package com.clashlite.app

import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.util.Base64
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import org.yaml.snakeyaml.DumperOptions
import org.yaml.snakeyaml.LoaderOptions
import org.yaml.snakeyaml.Yaml
import org.yaml.snakeyaml.constructor.SafeConstructor
import org.yaml.snakeyaml.representer.Representer
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.ServerSocket
import java.net.URI
import java.net.URL
import java.net.URLDecoder
import java.net.URLEncoder
import java.security.SecureRandom
import java.util.LinkedHashMap
import java.util.UUID
import android.os.SystemClock.elapsedRealtime
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

object Core {
    private const val TAG = "ClashLite"

    private val MODES = setOf("rule", "global", "direct")
    private val THEMES = setOf("light", "dark", "system")
    private val APP_PROXY_MODES = setOf("all", "blacklist", "whitelist")
    private val GROUP_TYPES = setOf("Selector", "URLTest", "Fallback", "LoadBalance", "Relay", "Compatible", "Pass")
    private const val DELAY_URL = "https://www.gstatic.com/generate_204"
    private const val BACKUP_URL = "https://www.cloudflare.com/cdn-cgi/trace"
    private const val AUTO_UPDATE_INTERVAL = 24 * 3600L

    private val GEODATA_SOURCES = listOf(
        "geoip.metadb" to "https://github.com/MetaCubeX/meta-rules-dat/releases/latest/download/geoip.metadb",
        "geosite.dat" to "https://github.com/MetaCubeX/meta-rules-dat/releases/latest/download/geosite.dat",
        "Country.mmdb" to "https://github.com/MetaCubeX/meta-rules-dat/releases/latest/download/country.mmdb"
    )
    private val GEODATA_TRACKED = listOf("Country.mmdb", "geoip.metadb", "geosite.dat", "ASN.mmdb")

    private val STRIP_KEYS = listOf(
        "port", "socks-port", "redir-port", "tproxy-port", "listener", "listeners",
        "external-controller-unix", "external-controller-pipe", "external-controller-cors",
        "external-controller-tls", "external-ui", "external-ui-url", "external-ui-name",
        "tun", "mixed-port", "interface-name", "routing-mark", "ebpf", "iptables", "ip6tables"
    )

    private val SIMPLE_RULES_HEAD = listOf(
        "IP-CIDR,127.0.0.0/8,DIRECT,no-resolve",
        "IP-CIDR,10.0.0.0/8,DIRECT,no-resolve",
        "IP-CIDR,172.16.0.0/12,DIRECT,no-resolve",
        "IP-CIDR,192.168.0.0/16,DIRECT,no-resolve",
        "DOMAIN-SUFFIX,cn,DIRECT",
        "GEOIP,CN,DIRECT"
    )

    private val FAKE_IP_FILTER = listOf(
        "*.lan",
        "*.local",
        "*.localhost",
        "localhost.ptlogin2.qq.com",
        "localhost.sec.qq.com",
        "*.msftconnecttest.com",
        "*.msftncsi.com",
        "captive.apple.com",
        "connectivitycheck.gstatic.com",
        "connectivitycheck.platform.hicloud.com",
        "detectportal.firefox.com",
        "time.*.com",
        "time.*.gov",
        "time.*.edu.cn",
        "time.*.apple.com",
        "time-ios.apple.com",
        "ntp.*.com",
        "*.ntp.org.cn",
        "+.pool.ntp.org",
        "stun.*.*",
        "stun.*.*.*",
        "+.stun.*.*",
        "+.stun.*.*.*",
        "*.mcdn.bilivideo.cn",
        "lens.l.google.com",
        "*.srv.nintendo.net",
        "*.stun.playstation.net",
        "xbox.*.microsoft.com",
        "*.xboxlive.com"
    )

    private val lock = Any()
    private val initialized = AtomicBoolean(false)
    private lateinit var appContext: Context
    lateinit var dataDir: File
        private set
    lateinit var profilesDir: File
        private set
    lateinit var runtimeDir: File
        private set
    lateinit var logsDir: File
        private set
    private lateinit var settingsFile: File
    private lateinit var indexFile: File

    private val settings = JSONObject()
    private val index = JSONObject()
    @Volatile private var corePid = 0
    private var wantCore = false
    @Volatile
    var coreAlive = false
        private set
    @Volatile
    var coreVersion = ""
        private set
    @Volatile
    var vpnActive = false
        private set
    @Volatile
    private var coreHasTun = false
    @Volatile
    private var tunFd = -1
    private var connectedAt = 0L
    @Volatile
    private var uiVisible = false
    private var proxiesRaw = JSONObject()
    @Volatile
    private var snapGroups = JSONArray()
    private var sessionUp = 0L
    private var sessionDown = 0L
    private val traffic = JSONObject().put("up", 0L).put("down", 0L).put("up_rate", 0.0).put("down_rate", 0.0)
    private val pts = ArrayDeque<List<Int>>()
    private val activeConnsMap = LinkedHashMap<String, JSONObject>()
    private val closedConns = ArrayDeque<JSONObject>()
    private var statConn = 0
    private var statTcp = 0
    private var statUdp = 0
    private var lastUp = -1L
    private var lastDown = -1L
    private var lastTick = 0L
    // Device-wide core traffic, independent from any imported server quota.
    private val usageStore by lazy { appContext.getSharedPreferences("mobile_usage", Context.MODE_PRIVATE) }
    private var monthKey = ""
    private var monthBytes = 0L
    private var flushedAt = 0L
    private var dirtyUsage = false
    private val utcMonth = java.text.SimpleDateFormat("yyyy-MM", java.util.Locale.US).apply {
        timeZone = java.util.TimeZone.getTimeZone("UTC")
    }
    private fun updateUsageLocked(now: Long, delta: Long = 0, flush: Boolean = false) {
        val key = utcMonth.format(java.util.Date(now))
        if (key != monthKey) {
            monthKey = key
            monthBytes = if (usageStore.getString("month", "") == key) usageStore.getLong("bytes", 0) else 0
        }
        if (delta > 0) {
            monthBytes += delta
            dirtyUsage = true
        }
        if (dirtyUsage && (flush || elapsedRealtime() - flushedAt >= 30000L || flushedAt == 0L)) {
            usageStore.edit().putString("month", key).putLong("bytes", monthBytes).apply()
            dirtyUsage = false
            flushedAt = elapsedRealtime()
        }
    }
    private var lastProxiesRefresh = 0L
    private var coreStartedAt = 0L
    private val retries = RestartPolicy()
    private var lastSample = -10000L
    private var logCheck = 0L
    private val vpnEvents = Executors.newSingleThreadExecutor()
    private var lastAutoCheck = 0L
    private val samplerStarted = AtomicBoolean(false)

    // ---------------- YAML helpers ----------------

    private fun newYamlLoader(): Yaml {
        val opts = LoaderOptions().apply {
            codePointLimit = 10 * 1024 * 1024
            maxAliasesForCollections = 200
        }
        return Yaml(SafeConstructor(opts))
    }

    private fun newYamlDumper(): Yaml {
        val dumpOpts = DumperOptions().apply {
            defaultFlowStyle = DumperOptions.FlowStyle.BLOCK
            isAllowUnicode = true
            indent = 2
            width = 4096
        }
        val rep = Representer(dumpOpts)
        return Yaml(rep, dumpOpts)
    }

    @Suppress("UNCHECKED_CAST")
    private fun loadYamlMap(text: String): MutableMap<String, Any?>? {
        return try {
            val cleaned = text.removePrefix("\uFEFF")
            val obj = newYamlLoader().load<Any?>(cleaned)
            if (obj is Map<*, *>) {
                val out = LinkedHashMap<String, Any?>()
                for ((k, v) in obj) {
                    if (k != null) out[k.toString()] = v
                }
                out
            } else {
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    // ---------------- init / persistence ----------------

    @Synchronized
    fun init(ctx: Context) {
        if (!initialized.compareAndSet(false, true)) return
        appContext = ctx.applicationContext
        val base = File(appContext.filesDir, "data")
        dataDir = base
        profilesDir = File(base, "profiles")
        runtimeDir = File(base, "runtime")
        logsDir = File(base, "logs")
        profilesDir.mkdirs()
        runtimeDir.mkdirs()
        logsDir.mkdirs()
        settingsFile = File(base, "settings.json")
        indexFile = File(profilesDir, "index.json")
        loadSettings()
        loadIndex()
    }

    private fun loadSettings() {
        val defaults = JSONObject()
            .put("mixed_port", 7897)
            .put("controller_port", 9097)
            .put("secret", "")
            .put("mode", "rule")
            .put("allow_lan", false)
            .put("auto_start", false)
            .put("close_to_tray", true)
            .put("start_hidden", false)
            .put("auto_update", true)
            .put("core_tag", "")
            .put("simple_rules", false)
            .put("reconnect", true)
            .put("health_check", true)
            .put("play_assist", true)
            .put("ipv6", true)
            .put("dns_mode", "auto")
            .put("interval", 0)
            .put("domestic_bypass", JSONArray())
            .put("system_proxy", false)
            .put("theme", "light")
            .put("custom_rules", JSONArray())
            .put("app_proxy_mode", "all")
            .put("app_proxy_list", JSONArray())
        val keys = defaults.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            settings.put(k, defaults.get(k))
        }
        try {
            if (settingsFile.exists()) {
                val disk = JSONObject(settingsFile.readText())
                val it = disk.keys()
                while (it.hasNext()) {
                    val k = it.next()
                    if (defaults.has(k)) settings.put(k, disk.get(k))
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "读取设置失败: ${e.message}")
        }
        if (settings.optInt("mixed_port", 0) !in 1024..65535) settings.put("mixed_port", 7897)
        if (settings.optInt("controller_port", 0) !in 1024..65535) settings.put("controller_port", 9097)
        if (settings.optString("dns_mode") !in setOf("auto", "cloudflare", "google")) settings.put("dns_mode", "auto")
        if (settings.optInt("interval") !in setOf(0,1,6,12,24,48)) settings.put("interval", 0)
        if (!MODES.contains(settings.optString("mode"))) settings.put("mode", "rule")
        if (!THEMES.contains(settings.optString("theme"))) settings.put("theme", "light")
        if (!APP_PROXY_MODES.contains(settings.optString("app_proxy_mode"))) settings.put("app_proxy_mode", "all")
        if (settings.optJSONArray("custom_rules") == null) settings.put("custom_rules", JSONArray())
        if (settings.optJSONArray("app_proxy_list") == null) settings.put("app_proxy_list", JSONArray())
        if (settings.optString("secret").isEmpty()) {
            val bytes = ByteArray(16)
            SecureRandom().nextBytes(bytes)
            settings.put("secret", bytes.joinToString("") { "%02x".format(it) })
        }
        settings.put("system_proxy", false)
        saveSettings()
    }

    private fun saveSettings(): Boolean {
        try {
            val tmp = File(settingsFile.parentFile, "settings.tmp")
            tmp.writeText(settings.toString(2))
            check(tmp.renameTo(settingsFile))
            return true
        } catch (e: Exception) {
            Log.w(TAG, "保存设置失败: ${e.message}")
            return false
        }
    }

    private fun loadIndex() {
        index.put("active", JSONObject.NULL)
        index.put("items", JSONArray())
        try {
            if (indexFile.exists()) {
                val disk = JSONObject(indexFile.readText())
                if (disk.optJSONArray("items") != null) {
                    index.put("items", disk.getJSONArray("items"))
                    index.put("active", if (disk.isNull("active")) JSONObject.NULL else disk.get("active"))
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "读取订阅索引失败: ${e.message}")
        }
    }

    private fun saveIndex() {
        try {
            val tmp = File(indexFile.parentFile, "index.tmp")
            tmp.writeText(index.toString(2))
            if (!tmp.renameTo(indexFile)) {
                indexFile.writeText(index.toString(2))
                tmp.delete()
            }
        } catch (e: Exception) {
            Log.w(TAG, "保存订阅索引失败: ${e.message}")
        }
    }

    private fun activeId(): String? {
        if (index.isNull("active")) return null
        val a = index.optString("active")
        return if (a.isEmpty()) null else a
    }

    private fun findItem(pid: String): JSONObject? {
        val items = index.optJSONArray("items") ?: return null
        for (i in 0 until items.length()) {
            val it = items.optJSONObject(i) ?: continue
            if (it.optString("id") == pid) return it
        }
        return null
    }

    private fun activeItem(): JSONObject? {
        val aid = activeId() ?: return null
        return findItem(aid)
    }

    fun hasActiveProfile(): Boolean = synchronized(lock) { activeItem() != null }

    private fun failVpn() {
        stopVpnDirect()
        android.os.Handler(android.os.Looper.getMainLooper()).post {
            android.widget.Toast.makeText(appContext, "代理内核启动失败，正在断开 VPN", android.widget.Toast.LENGTH_LONG).show()
        }
    }

    fun stopVpnDirect() {
        if (!initialized.get()) return
        try {
            appContext.startService(Intent(appContext, ClashVpnService::class.java).setAction(ClashVpnService.ACTION_STOP))
        } catch (e: Exception) {
            Log.e(TAG, "停止 VPN 服务失败: ${e.message}")
            try {
                appContext.stopService(Intent(appContext, ClashVpnService::class.java))
            } catch (_: Exception) {
            }
        }
    }

    private val watch = LinkWatch()
    private val healthWorker = Executors.newSingleThreadExecutor()
    private val probing = AtomicBoolean(false)
    private val networkVersion = java.util.concurrent.atomic.AtomicLong()
    @Volatile private var hasNetwork = true
    @Volatile private var stopping = false
    @Volatile private var notificationText = "正在检查连接"
    private var seenNetwork = -1L
    private var lastHealthTick = 0L
    private var interactive = false
    private var lastHealthAt = 0L
    private var lastProbeAt = 0L
    private val recoveryLog = ArrayDeque<String>()

    // Called from the platform callback. Never wait for the controller on this thread.
    fun networkChanged(available: Boolean) {
        hasNetwork = available
        networkVersion.incrementAndGet()
    }

    fun notificationSummary(): String = notificationText

    private fun statusText() = when (watch.status) {
        "ok" -> "外网可用"
        "offline" -> "等待网络"
        "failed" -> "外网检测失败"
        "recovering" -> "正在重连"
        "direct" -> "直连模式"
        "unselected" -> "请检查代理出口"
        "disabled" -> "VPN 已开启"
        else -> "正在检测"
    }

    private fun noteHealth(text: String) {
        if (recoveryLog.size >= 30) recoveryLog.removeFirst()
        val stamp = java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.ROOT).format(java.util.Date())
        recoveryLog.addLast("$stamp [VPN] $text")
    }

    private fun selectedEndpoint(name: String): String {
        var key = name
        val seen = mutableSetOf<String>()
        while (seen.add(key)) {
            val row = proxiesRaw.optJSONObject(key) ?: return ""
            val type = row.optString("type").lowercase()
            if (type in setOf("direct","reject","rejectdrop","pass")) return "DIRECT"
            val next = row.optString("now")
            if (next.isBlank()) return key
            key = next
        }
        return ""
    }

    private var routingGroup = ""
    private var playGroup = ""
    private fun wrongExit(): Boolean {
        val key = if (settings.optString("mode") == "global") "GLOBAL" else routingGroup
        // An intentional direct-only subscription is not a dead WireGuard tunnel.
        return key.isNotEmpty() && selectedEndpoint(key) == "DIRECT"
    }

    private fun healthTick() = synchronized(lock) {
        if (!vpnActive || stopping || !coreAlive || !coreHasTun || !wantCore) return@synchronized
        val now = elapsedRealtime()
        val net = networkVersion.get()
        val screenOn = appContext.getSystemService(android.os.PowerManager::class.java)?.isInteractive == true
        val resumed = lastHealthTick > 0 && (now - lastHealthTick > 45000 ||
            (screenOn && !interactive && now - lastProbeAt > 60000L))
        interactive = screenOn
        lastHealthTick = now
        val before = watch.status
        if (seenNetwork != net || resumed) {
            if (seenNetwork >= 0) noteHealth(if (resumed) "唤醒后检查网络" else "底层网络变化")
            seenNetwork = net
            watch.invalidate(now)
        }
        when {
            !hasNetwork -> watch.pause("offline")
            settings.optString("mode") == "direct" -> watch.pause("direct")
            wrongExit() -> watch.pause("unselected")
            !settings.optBoolean("health_check",true) -> watch.pause("disabled")
            watch.due == Long.MAX_VALUE -> watch.invalidate(now)
        }
        if (before != watch.status || notificationText == "正在检查连接") refreshVpnNotification()
        if (now < watch.due || !probing.compareAndSet(false,true)) return@synchronized
        val token = watch.epoch
        val pid = corePid
        val fd = tunFd
        val port = settings.optInt("mixed_port",7897)
        healthWorker.execute {
            try {
                val good = MobileTools.checkPath(port)
                synchronized(lock) result@{
                    if (token != watch.epoch || net != networkVersion.get() || fd != tunFd ||
                        pid != corePid || !vpnActive || stopping || !wantCore || !coreAlive || !hasNetwork) return@result
                    lastProbeAt = elapsedRealtime()
                    lastHealthAt = System.currentTimeMillis()
                    val previous = watch.status
                    val repair = watch.result(token, elapsedRealtime(), good, uiVisible,
                        settings.optBoolean("reconnect",true) &&
                            (settings.optString("mode") == "global" || routingGroup.isNotBlank()))
                    if (previous != watch.status) {
                        noteHealth(statusText())
                        refreshVpnNotification()
                    }
                    if (repair) {
                        // Replace sockets and WireGuard session while retaining Android's VPN fd.
                        val failure = runCatching { startCoreLocked() }.getOrElse { "failed" }
                        if (failure != null) {
                            noteHealth("重连未完成，等待内核重试")
                            wantCore = true
                        } else {
                            noteHealth("已重建代理内核，等待复检")
                        }
                    }
                }
            } finally {
                probing.set(false)
            }
        }
    }

    private fun quickPackages(): List<String> {
        val a = settings.optJSONArray("domestic_bypass") ?: return emptyList()
        return (0 until a.length()).map { a.optString(it) }.filter { it in domesticApps }.distinct()
    }

    fun getAppProxyConfig(): Pair<String, List<String>> {
        synchronized(lock) {
            val mode = settings.optString("app_proxy_mode", "all")
            val arr = settings.optJSONArray("app_proxy_list") ?: JSONArray()
            val list = ArrayList<String>(arr.length())
            for (i in 0 until arr.length()) {
                val s = arr.optString(i)
                if (s.isNotBlank()) list.add(s)
            }
            return effectiveApps(mode, list, quickPackages())
        }
    }

    // ---------------- mihomo REST ----------------

    private fun api(method: String, path: String, body: JSONObject? = null, timeoutMs: Int = 3000): JSONObject {
        val port: Int
        val secret: String
        synchronized(lock) {
            port = settings.optInt("controller_port", 9097)
            secret = settings.optString("secret")
        }
        val conn = URL("http://127.0.0.1:$port$path").openConnection(Proxy.NO_PROXY) as HttpURLConnection
        try {
            conn.requestMethod = method
            conn.connectTimeout = timeoutMs
            conn.readTimeout = timeoutMs
            conn.useCaches = false
            conn.setRequestProperty("Authorization", "Bearer $secret")
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json")
                conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = try {
                stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            } catch (_: Exception) {
                ""
            }
            if (code !in 200..299) throw RuntimeException("HTTP $code $text")
            return if (text.isBlank()) JSONObject() else JSONObject(text)
        } finally {
            conn.disconnect()
        }
    }

    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8").replace("+", "%20")

    private fun lastDelay(p: JSONObject?): Int? {
        val hist = p?.optJSONArray("history") ?: return null
        if (hist.length() == 0) return null
        val last = hist.optJSONObject(hist.length() - 1) ?: return null
        val time = last.optString("time")
        if (time.isNotEmpty()) for (url in listOf(DELAY_URL, BACKUP_URL)) {
            val log = p.optJSONObject("extra")?.optJSONObject(url)?.optJSONArray("history") ?: continue
            val entry = log.optJSONObject(log.length() - 1) ?: continue
            if (entry.optString("time") == time) return entry.optInt("delay", 0)
        }
        if (!last.has("delay") || last.isNull("delay")) return null
        return last.optInt("delay", 0)
    }

    private fun nullIfMissing(o: JSONObject, key: String): Any {
        if (!o.has(key) || o.isNull(key)) return JSONObject.NULL
        val v = o.get(key)
        return v ?: JSONObject.NULL
    }

    private fun buildGroupObj(name: String, p: JSONObject, proxies: JSONObject): JSONObject {
        val all = p.optJSONArray("all") ?: JSONArray()
        val items = JSONArray()
        for (i in 0 until all.length()) {
            val n = all.optString(i)
            val q = proxies.optJSONObject(n) ?: JSONObject()
            val type = q.optString("type", "")
            items.put(
                JSONObject()
                    .put("name", n)
                    .put("type", type)
                    .put("delay", lastDelay(q) ?: JSONObject.NULL)
                    .put("selected", n == p.optString("now", ""))
                    .put("leaf", !GROUP_TYPES.contains(type))
            )
        }
        return JSONObject()
            .put("name", name)
            .put("type", p.optString("type", ""))
            .put("selectable", p.optString("type", "") == "Selector")
            .put("is_global", name == "GLOBAL")
            .put("now", nullIfMissing(p, "now"))
            .put("items", items)
    }

    private fun refreshProxies() {
        val pid = corePid
        try {
            val raw = api("GET", "/proxies", null, 2000)
            val proxies = raw.optJSONObject("proxies") ?: return
            val globalObj = proxies.optJSONObject("GLOBAL")
            val orderedNames = ArrayList<String>()
            val seen = HashSet<String>()

            // 依照 GLOBAL.all 还原 YAML 配置文件中的策略组原始顺序
            val globalAll = globalObj?.optJSONArray("all")
            if (globalAll != null) {
                for (i in 0 until globalAll.length()) {
                    val n = globalAll.optString(i)
                    if (n == "GLOBAL" || seen.contains(n)) continue
                    val p = proxies.optJSONObject(n) ?: continue
                    if (p.optJSONArray("all") != null) {
                        seen.add(n)
                        orderedNames.add(n)
                    }
                }
            }
            val it = proxies.keys()
            while (it.hasNext()) {
                val n = it.next()
                if (n == "GLOBAL" || seen.contains(n)) continue
                val p = proxies.optJSONObject(n) ?: continue
                if (p.optJSONArray("all") != null) {
                    seen.add(n)
                    orderedNames.add(n)
                }
            }

            val groups = JSONArray()
            for (n in orderedNames) {
                val p = proxies.optJSONObject(n) ?: continue
                groups.put(buildGroupObj(n, p, proxies))
            }
            if (globalObj != null && globalObj.optJSONArray("all") != null) {
                groups.put(buildGroupObj("GLOBAL", globalObj, proxies))
            }

            // 统计实际节点数（兼容 proxy-providers）
            var leafCount = 0
            val it2 = proxies.keys()
            while (it2.hasNext()) {
                val n = it2.next()
                val p = proxies.optJSONObject(n) ?: continue
                if (p.optJSONArray("all") != null) continue
                val tp = p.optString("type", "")
                if (tp !in setOf("Direct", "Reject", "RejectDrop", "Compatible", "Pass")) leafCount++
            }

            synchronized(lock) {
                if (pid != corePid || !coreAlive) return
                proxiesRaw = proxies
                snapGroups = groups
                lastProxiesRefresh = System.currentTimeMillis()
                val item = activeItem()
                if (item != null && leafCount > 0 && item.optInt("provider_count", 0) > 0) {
                    item.put("node_count", leafCount)
                }
            }
        } catch (_: Exception) {
            // 内核暂不可达时保持旧快照
        }
    }

    // ---------------- profile parsing (SnakeYAML + URI list) ----------------

    private fun decodeB64(raw: String): String {
        val cleaned = raw.replace(Regex("\\s+"), "").replace('-', '+').replace('_', '/')
        val pad = (4 - cleaned.length % 4) % 4
        return String(Base64.decode(cleaned + "=".repeat(pad), Base64.DEFAULT), Charsets.UTF_8)
    }

    private fun parseQuery(query: String?): Map<String, String> {
        val out = HashMap<String, String>()
        if (query.isNullOrBlank()) return out
        for (pair in query.split('&')) {
            val idx = pair.indexOf('=')
            if (idx > 0) {
                val k = URLDecoder.decode(pair.substring(0, idx), "UTF-8")
                val v = URLDecoder.decode(pair.substring(idx + 1), "UTF-8")
                out[k] = v
            }
        }
        return out
    }

    private fun parseUriNode(line: String, idx: Int): MutableMap<String, Any?>? {
        val s = line.trim()
        val sep = s.indexOf("://")
        if (sep <= 0) return null
        val scheme = s.substring(0, sep).lowercase()
        return try {
            when (scheme) {
                "vmess" -> {
                    val data = JSONObject(decodeB64(s.substring(8)))
                    val node = LinkedHashMap<String, Any?>()
                    node["name"] = data.optString("ps", "vmess-$idx").trim().ifEmpty { "vmess-$idx" }
                    node["type"] = "vmess"
                    node["server"] = data.getString("add")
                    node["port"] = data.optInt("port", data.optString("port", "443").toInt())
                    node["uuid"] = data.getString("id")
                    node["alterId"] = data.optInt("aid", 0)
                    node["cipher"] = data.optString("scy", "auto").ifEmpty { "auto" }
                    node["udp"] = true
                    val tls = data.optString("tls", "").lowercase()
                    if (tls == "tls" || tls == "1" || tls == "true") {
                        node["tls"] = true
                        val sni = data.optString("sni", "")
                        if (sni.isNotEmpty()) node["servername"] = sni
                    }
                    when (data.optString("net", "tcp").lowercase()) {
                        "ws" -> {
                            node["network"] = "ws"
                            val ws = LinkedHashMap<String, Any?>()
                            ws["path"] = data.optString("path", "/").ifEmpty { "/" }
                            val host = data.optString("host", "")
                            if (host.isNotEmpty()) ws["headers"] = mapOf("Host" to host)
                            node["ws-opts"] = ws
                        }
                        "grpc" -> {
                            node["network"] = "grpc"
                            val p = data.optString("path", "")
                            if (p.isNotEmpty()) node["grpc-opts"] = mapOf("grpc-service-name" to p)
                        }
                    }
                    node
                }
                "ss" -> {
                    val uri = URI(s)
                    val name = (uri.fragment?.let { URLDecoder.decode(it, "UTF-8") } ?: "").trim().ifEmpty { "ss-$idx" }
                    var host = uri.host
                    var port = uri.port
                    val cipher: String
                    val password: String
                    if (host.isNullOrEmpty() || port <= 0) {
                        val body = s.substring(5).substringBefore('#').substringBefore('?')
                        val dec = decodeB64(body)
                        val m = Regex("^([^:]+):(.+)@([^:]+):(\\d+)$").find(dec) ?: return null
                        cipher = m.groupValues[1]
                        password = m.groupValues[2]
                        host = m.groupValues[3]
                        port = m.groupValues[4].toInt()
                    } else {
                        val ui = uri.rawUserInfo ?: return null
                        if (ui.contains(':')) {
                            cipher = URLDecoder.decode(ui.substringBefore(':'), "UTF-8")
                            password = URLDecoder.decode(ui.substringAfter(':'), "UTF-8")
                        } else {
                            val dec = decodeB64(URLDecoder.decode(ui, "UTF-8"))
                            if (!dec.contains(':')) return null
                            cipher = dec.substringBefore(':')
                            password = dec.substringAfter(':')
                        }
                    }
                    LinkedHashMap<String, Any?>().apply {
                        put("name", name)
                        put("type", "ss")
                        put("server", host)
                        put("port", port)
                        put("cipher", cipher)
                        put("password", password)
                        put("udp", true)
                    }
                }
                "trojan" -> {
                    val uri = URI(s)
                    val host = uri.host ?: return null
                    val port = if (uri.port > 0) uri.port else return null
                    val pass = uri.userInfo ?: return null
                    val qs = parseQuery(uri.rawQuery)
                    val name = (uri.fragment?.let { URLDecoder.decode(it, "UTF-8") } ?: "").trim().ifEmpty { "trojan-$idx" }
                    LinkedHashMap<String, Any?>().apply {
                        put("name", name)
                        put("type", "trojan")
                        put("server", host)
                        put("port", port)
                        put("password", pass)
                        put("udp", true)
                        val sni = qs["sni"] ?: qs["peer"] ?: ""
                        if (sni.isNotEmpty()) put("sni", sni)
                        if (qs["allowInsecure"] in setOf("1", "true") || qs["insecure"] in setOf("1", "true")) {
                            put("skip-cert-verify", true)
                        }
                        if (qs["type"] == "ws") {
                            put("network", "ws")
                            val ws = LinkedHashMap<String, Any?>()
                            ws["path"] = qs["path"] ?: "/"
                            val h = qs["host"] ?: ""
                            if (h.isNotEmpty()) ws["headers"] = mapOf("Host" to h)
                            put("ws-opts", ws)
                        }
                    }
                }
                "vless" -> {
                    val uri = URI(s)
                    val host = uri.host ?: return null
                    val port = if (uri.port > 0) uri.port else return null
                    val uuid = uri.userInfo ?: return null
                    val qs = parseQuery(uri.rawQuery)
                    val sec = (qs["security"] ?: "").lowercase()
                    val name = (uri.fragment?.let { URLDecoder.decode(it, "UTF-8") } ?: "").trim().ifEmpty { "vless-$idx" }
                    LinkedHashMap<String, Any?>().apply {
                        put("name", name)
                        put("type", "vless")
                        put("server", host)
                        put("port", port)
                        put("uuid", uuid)
                        put("udp", true)
                        put("tls", sec == "tls" || sec == "reality")
                        if (!qs["flow"].isNullOrEmpty()) put("flow", qs["flow"])
                        if (!qs["sni"].isNullOrEmpty()) put("servername", qs["sni"])
                        if (!qs["fp"].isNullOrEmpty()) put("client-fingerprint", qs["fp"])
                        if (sec == "reality") {
                            put("reality-opts", mapOf("public-key" to (qs["pbk"] ?: ""), "short-id" to (qs["sid"] ?: "")))
                        }
                        when ((qs["type"] ?: "tcp").lowercase()) {
                            "ws" -> {
                                put("network", "ws")
                                val ws = LinkedHashMap<String, Any?>()
                                ws["path"] = qs["path"] ?: "/"
                                val h = qs["host"] ?: ""
                                if (h.isNotEmpty()) ws["headers"] = mapOf("Host" to h)
                                put("ws-opts", ws)
                            }
                            "grpc" -> {
                                put("network", "grpc")
                                val sn = qs["serviceName"] ?: ""
                                if (sn.isNotEmpty()) put("grpc-opts", mapOf("grpc-service-name" to sn))
                            }
                        }
                    }
                }
                "hysteria2", "hy2" -> {
                    val uri = URI(s)
                    val host = uri.host ?: return null
                    val port = if (uri.port > 0) uri.port else return null
                    val pass = uri.userInfo ?: return null
                    val qs = parseQuery(uri.rawQuery)
                    val name = (uri.fragment?.let { URLDecoder.decode(it, "UTF-8") } ?: "").trim().ifEmpty { "hy2-$idx" }
                    LinkedHashMap<String, Any?>().apply {
                        put("name", name)
                        put("type", "hysteria2")
                        put("server", host)
                        put("port", port)
                        put("password", pass)
                        if (!qs["sni"].isNullOrEmpty()) put("sni", qs["sni"])
                        if (qs["insecure"] in setOf("1", "true")) put("skip-cert-verify", true)
                        if (!qs["obfs"].isNullOrEmpty()) {
                            put("obfs", qs["obfs"])
                            if (!qs["obfs-password"].isNullOrEmpty()) put("obfs-password", qs["obfs-password"])
                        }
                    }
                }
                else -> null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun tryConvertUriList(text: String): Pair<MutableMap<String, Any?>, String>? {
        val lines = text.lines().map { it.trim() }.filter { it.isNotEmpty() }
        if (lines.isEmpty()) return null
        val proxies = ArrayList<MutableMap<String, Any?>>()
        val seen = HashSet<String>()
        for ((i, ln) in lines.withIndex()) {
            val nd = parseUriNode(ln, i + 1) ?: continue
            val base = (nd["name"]?.toString() ?: "node-${i + 1}").ifEmpty { "node-${i + 1}" }
            var nm = base
            var k = 2
            while (seen.contains(nm)) {
                nm = "$base #$k"
                k++
            }
            seen.add(nm)
            nd["name"] = nm
            proxies.add(nd)
        }
        if (proxies.isEmpty()) return null
        val names = proxies.map { it["name"].toString() }
        val cfg = LinkedHashMap<String, Any?>().apply {
            put("proxies", proxies)
            put(
                "proxy-groups", listOf(
                    linkedMapOf("name" to "Proxy", "type" to "select", "proxies" to (listOf("Auto") + names + listOf("DIRECT"))),
                    linkedMapOf("name" to "Auto", "type" to "url-test", "proxies" to names, "url" to DELAY_URL, "interval" to 300)
                )
            )
            put("rules", SIMPLE_RULES_HEAD + "MATCH,Proxy")
        }
        return cfg to newYamlDumper().dump(cfg)
    }

    private fun isValidClashConfig(cfg: Map<String, Any?>?): Boolean {
        if (cfg == null) return false
        val p = cfg["proxies"]
        val pp = cfg["proxy-providers"]
        return (p is List<*> && p.isNotEmpty()) || (pp is Map<*, *> && pp.isNotEmpty())
    }

    private fun extractStats(cfg: Map<String, Any?>): JSONObject {
        val proxies = cfg["proxies"] as? List<*> ?: emptyList<Any>()
        val providers = cfg["proxy-providers"] as? Map<*, *> ?: emptyMap<Any, Any>()
        val rules = cfg["rules"] as? List<*> ?: emptyList<Any>()
        val groupsRaw = cfg["proxy-groups"] as? List<*> ?: emptyList<Any>()
        val groups = ArrayList<String>()
        for (g in groupsRaw) {
            if (g is Map<*, *>) {
                val nm = g["name"]?.toString()
                if (!nm.isNullOrBlank()) groups.add(nm)
            }
        }
        val ga = JSONArray()
        for (g in groups.take(6)) ga.put(g)
        return JSONObject()
            .put("node_count", proxies.size)
            .put("provider_count", providers.size)
            .put("rule_count", rules.size)
            .put("group_count", groups.size)
            .put("groups", ga)
    }

    private fun parseProfileText(rawIn: String): Pair<String, JSONObject> {
        var raw = rawIn.removePrefix("\uFEFF")
        var cfg = loadYamlMap(raw)
        if (!isValidClashConfig(cfg)) {
            val conv = tryConvertUriList(raw)
            if (conv != null) {
                cfg = conv.first
                raw = conv.second
            } else {
                try {
                    val decoded = decodeB64(raw).removePrefix("\uFEFF")
                    val cfg2 = loadYamlMap(decoded)
                    if (isValidClashConfig(cfg2)) {
                        cfg = cfg2
                        raw = decoded
                    } else {
                        val conv2 = tryConvertUriList(decoded)
                        if (conv2 != null) {
                            cfg = conv2.first
                            raw = conv2.second
                        }
                    }
                } catch (_: Exception) {
                }
            }
        }
        if (!isValidClashConfig(cfg) || cfg == null) {
            throw IllegalArgumentException("不是有效的 Clash 订阅（未找到 proxies 配置）")
        }
        return raw to extractStats(cfg)
    }

    private fun parseUserinfo(hdr: String?): JSONObject? {
        if (hdr.isNullOrBlank()) return null
        val out = JSONObject()
        var any = false
        for (part in hdr.split(';')) {
            val idx = part.indexOf('=')
            if (idx <= 0) continue
            val k = part.substring(0, idx).trim().lowercase()
            if (k in setOf("upload", "download", "total", "expire")) {
                val v = part.substring(idx + 1).trim().toDoubleOrNull()?.toLong()
                if (v != null) {
                    out.put(k, v)
                    any = true
                }
            }
        }
        return if (any) out else null
    }

    private fun nameFromCd(cd: String): String {
        if (cd.isEmpty()) return ""
        try {
            val m1 = Regex("filename\\*\\s*=\\s*(?:UTF-8|utf-8)''([^;]+)").find(cd)
            if (m1 != null) {
                try {
                    return URLDecoder.decode(m1.groupValues[1], "UTF-8").trim()
                } catch (_: Exception) {
                }
            }
            val m2 = Regex("filename\\s*=\\s*\"?([^\";]+)\"?").find(cd)
            if (m2 != null) {
                val raw = m2.groupValues[1]
                return try {
                    String(raw.toByteArray(Charsets.ISO_8859_1), Charsets.UTF_8).trim()
                } catch (_: Exception) {
                    raw.trim()
                }
            }
        } catch (_: Exception) {
        }
        return ""
    }

    private fun cleanCustomRules(raw: String): List<String> {
        val out = ArrayList<String>()
        for (ln in raw.lines()) {
            var s = ln.trim()
            if (s.isEmpty() || s.startsWith("#")) continue
            if (s.startsWith("- ")) s = s.substring(2).trim().trim('\'', '"')
            if (s.contains(',')) out.add(s)
        }
        return out
    }

    private fun currentCustomRulesLocked(): List<String> {
        val arr = settings.optJSONArray("custom_rules") ?: return emptyList()
        val out = ArrayList<String>(arr.length())
        for (i in 0 until arr.length()) {
            val s = arr.optString(i).trim()
            if (s.isNotEmpty() && s.contains(',')) out.add(s)
        }
        return out
    }

    // ---------------- core lifecycle ----------------

    private fun copyGeodata() {
        try {
            val dst = File(runtimeDir, "Country.mmdb")
            if (dst.exists()) return
            appContext.assets.open("Country.mmdb").use { input ->
                dst.outputStream().use { out -> input.copyTo(out) }
            }
        } catch (e: Exception) {
            Log.w(TAG, "复制 GeoIP 失败: ${e.message}")
        }
    }

    private fun hasTunFd(): Boolean = vpnActive && tunFd >= 3

    private fun ensureControllerPortLocked(): Int {
        val mixed = settings.optInt("mixed_port", 7897)
        val cur = settings.optInt("controller_port", 9097)
        if (cur != mixed && cur in 1024..65535 && portFree(cur, "127.0.0.1")) return cur
        for (cand in 9097..9199) {
            if (cand != mixed && portFree(cand, "127.0.0.1")) {
                Log.i(TAG, "控制端口 $cur 不可用，自动切换至 $cand")
                settings.put("controller_port", cand)
                saveSettings()
                return cand
            }
        }
        val ephemeral = try {
            ServerSocket().use { s ->
                s.bind(InetSocketAddress("127.0.0.1", 0))
                s.localPort
            }
        } catch (_: Exception) {
            9097
        }
        settings.put("controller_port", ephemeral)
        saveSettings()
        return ephemeral
    }

    @Suppress("UNCHECKED_CAST")
    private fun buildRuntimeConfig(): String? {
        val item = activeItem() ?: return "尚未导入订阅"
        val src = File(profilesDir, item.optString("file"))
        if (!src.exists()) return "订阅文件丢失，请重新导入"
        val baseText = try {
            src.readText()
        } catch (_: Exception) {
            return "订阅文件读取失败"
        }
        val base = loadYamlMap(baseText) ?: return "订阅文件 YAML 解析失败"
        if (!isValidClashConfig(base)) return "订阅内容不是有效的 Clash 配置（缺少 proxies）"

        val cfg = LinkedHashMap<String, Any?>(base)
        for (k in STRIP_KEYS) cfg.remove(k)

        val mixedPort = settings.optInt("mixed_port", 7897)
        val allowLan = settings.optBoolean("allow_lan", false)
        val mode = settings.optString("mode", "rule")
        val ctrlPort = settings.optInt("controller_port", 9097)
        val secret = settings.optString("secret")

        cfg["mixed-port"] = mixedPort
        cfg["allow-lan"] = allowLan
        cfg["bind-address"] = if (allowLan) "*" else "127.0.0.1"
        cfg["mode"] = mode
        cfg["log-level"] = "info"
        cfg["external-controller"] = "127.0.0.1:$ctrlPort"
        cfg["secret"] = secret
        cfg.putIfAbsent("unified-delay", true)
        cfg.putIfAbsent("tcp-concurrent", true)
        cfg.putIfAbsent("geo-auto-update", false)
        cfg["find-process-mode"] = "off"

        val prof = LinkedHashMap<String, Any?>()
        (cfg["profile"] as? Map<*, *>)?.forEach { (k, v) -> if (k != null) prof[k.toString()] = v }
        prof["store-selected"] = true
        prof["store-fake-ip"] = true
        cfg["profile"] = prof

        // Android 端统一配置 fake-ip DNS 并补齐标准 fake-ip-filter 防止局域网/NTP/联网检测异常
        val dns = LinkedHashMap<String, Any?>()
        dns["enable"] = true
        dns["listen"] = "${if (allowLan) "0.0.0.0" else "127.0.0.1"}:1053"
        val v6 = settings.optBoolean("ipv6", true)
        cfg["ipv6"] = v6
        dns["ipv6"] = v6
        dns["enhanced-mode"] = "fake-ip"
        dns["fake-ip-range"] = "198.18.0.1/16"
        dns["fake-ip-filter"] = FAKE_IP_FILTER
        dns["default-nameserver"] = listOf("223.5.5.5", "119.29.29.29")
        dns["nameserver"] = when (settings.optString("dns_mode")) {
            "cloudflare" -> listOf("https://1.1.1.1/dns-query", "https://1.0.0.1/dns-query")
            "google" -> listOf("https://dns.google/dns-query")
            else -> listOf("https://dns.alidns.com/dns-query", "https://doh.pub/dns-query")
        }
        cfg["dns"] = dns

        cfg["tun"] = if (hasTunFd()) {
            linkedMapOf(
                "enable" to true,
                "stack" to "gvisor",
                "auto-route" to false,
                "auto-detect-interface" to false,
                "dns-hijack" to listOf("any:53", "tcp://any:53"),
                "file-descriptor" to tunFd
            )
        } else {
            linkedMapOf("enable" to false)
        }

        val simple = settings.optBoolean("simple_rules", false)
        val target = defaultTarget(base,simple)
        routingGroup = target.orEmpty()
        val baseRules: List<Any?> = if (simple) {
            cfg.remove("rule-providers")
            cfg.remove("sub-rules")
            if (target == null) return "精简分流需要可用的代理组或节点"
            SIMPLE_RULES_HEAD + "MATCH,$target"
        } else {
            (cfg["rules"] as? List<*>)?.toList() ?: emptyList()
        }
        val custom = currentCustomRulesLocked()
        val assist = settings.optBoolean("play_assist",true)
        val activeRules = if (assist && mode == "rule") withPlayRoutes(baseRules,target) else baseRules
        cfg["rules"] = custom + activeRules
        playGroup = (custom + activeRules).firstNotNullOfOrNull { line ->
            val p = line.toString().split(',').map(String::trim)
            if (p.size >= 3 && p[0].equals("DOMAIN-SUFFIX",true) &&
                p[1] in listOf("play.google.com","google.com","gvt1.com")) p[2] else null
        } ?: routingGroup
        if (assist && mode == "rule" && settings.optString("dns_mode","auto") == "auto" &&
            playGroup == target && usableTarget(playGroup) && '#' !in playGroup && '&' !in playGroup) {
            val group = URLEncoder.encode(playGroup,"UTF-8").replace("+","%20")
            val policy = linkedMapOf<String,Any>()
            for (domain in listOf("gvt1.com","gvt2.com","play.google.com","play.googleapis.com","dl.google.com")) {
                policy["+.$domain"] = listOf("https://1.1.1.1/dns-query#$group","https://8.8.8.8/dns-query#$group")
            }
            dns["nameserver-policy"] = policy
            dns["proxy-server-nameserver"] = dns["nameserver"]!!
        }

        runtimeDir.mkdirs()
        File(runtimeDir, "config.yaml").writeText(newYamlDumper().dump(cfg))
        return null
    }

    private fun tailCoreLog(): String {
        return try {
            val f = File(logsDir, "core.log")
            if (!f.exists()) return ""
            val len = f.length()
            val n = minOf(len, 1024L).toInt()
            val bytes = ByteArray(n)
            RandomAccessFile(f, "r").use { raf ->
                raf.seek(len - n)
                raf.readFully(bytes)
            }
            val lines = String(bytes, Charsets.UTF_8)
                .replace("\r", "").split('\n').filter { it.isNotBlank() }
            lines.lastOrNull()?.trim() ?: ""
        } catch (_: Exception) {
            ""
        }
    }

    private fun stopCoreProc() {
        val pid = corePid
        corePid = 0
        activeConnsMap.clear()
        lastSample = -10000L
        coreAlive = false
        coreHasTun = false
        if (pid > 0) {
            try {
                Native.killPid(pid, 15)
            } catch (_: Exception) {
            }
            val deadline = System.currentTimeMillis() + 3000
            while (System.currentTimeMillis() < deadline) {
                if (Native.isAlive(pid) == 0) return
                try {
                    Thread.sleep(50)
                } catch (_: InterruptedException) {
                }
            }
            try {
                Native.killPid(pid, 9)
            } catch (_: Exception) {
            }
            Native.isAlive(pid)
        }
    }

    private fun applySelected(item: JSONObject?) {
        val sel = item?.optJSONObject("selected") ?: return
        var changed = false
        val keys = sel.keys()
        while (keys.hasNext()) {
            val gname = keys.next()
            val nname = sel.optString(gname)
            val grp = findGroup(gname) ?: continue
            if (!grp.optBoolean("selectable")) continue
            var exists = false
            val items = grp.optJSONArray("items") ?: continue
            for (i in 0 until items.length()) {
                if (items.optJSONObject(i)?.optString("name") == nname) {
                    exists = true
                    break
                }
            }
            if (!exists) continue
            try {
                api("PUT", "/proxies/${enc(gname)}", JSONObject().put("name", nname), 2000)
                changed = true
            } catch (e: Exception) {
                Log.w(TAG, "恢复选中节点失败 $gname: ${e.message}")
            }
        }
        item.remove("selected")
        saveIndex()
        if (changed) refreshProxies()
    }

    /** 需在 synchronized(lock) 内调用。返回 null 表示成功，否则返回错误信息。 */
    private fun startCoreLocked(): String? {
        val tag = settings.optString("core_tag")
        if (tag.isNotEmpty()) {
            try {
                val pack = CorePack.installed(appContext)
                if (pack?.first == tag && launchCore(pack.second) == null && coreVersion == tag) return null
            } catch (e: Exception) {
                Log.w(TAG, "独立内核不可用", e)
            }
            settings.put("core_tag", "")
            saveSettings()
            Log.w(TAG, "已切回内置内核")
        }
        return launchCore(File(appContext.applicationInfo.nativeLibraryDir, "libmihomo.so"))
    }

    fun checkCoreUpdate(): JSONObject {
        val current = synchronized(lock) { settings.optString("core_tag") }
        return CorePack.checkUpdate(appContext, current, ::downloadBinary)
    }

    fun switchCore(tag: String): JSONObject = synchronized(lock) {
        if (tag.isNotEmpty() && CorePack.installed(appContext)?.first != tag) {
            return@synchronized err("请先安装对应版本的内核包")
        }
        if (activeItem() == null) return@synchronized err("请先导入订阅以验证内核启动")
        settings.put("core_tag", tag)
        retries.reset()
        val failure = startCoreLocked()
        if (failure != null) return@synchronized err(failure)
        if (tag != settings.optString("core_tag")) return@synchronized err("独立内核启动失败，已恢复内置内核")
        saveSettings()
        JSONObject().put("ok", true)
    }

    private fun launchCore(bin: File): String? {
        stopCoreProc()
        wantCore = false
        if (!bin.exists()) return "缺少内核文件"
        ensureControllerPortLocked()
        val err = buildRuntimeConfig()
        if (err != null) return err
        copyGeodata()
        val cfgFile = File(runtimeDir, "config.yaml")
        val logFile = File(logsDir, "core.log")
        runCatching { rotateLog(logFile) }.onFailure { Log.w(TAG, "日志轮转失败", it) }
        val argv = arrayOf(bin.absolutePath, "-d", runtimeDir.absolutePath, "-f", cfgFile.absolutePath)
        val pid = try {
            Native.launchCore(if (hasTunFd()) tunFd else -1, bin.absolutePath, runtimeDir.absolutePath, argv, logFile.absolutePath)
        } catch (e: Throwable) {
            return "内核启动失败: ${e.message}"
        }
        if (pid <= 0) return "内核启动失败: fork 错误 $pid"
        corePid = pid
        val deadline = elapsedRealtime() + 10000
        var ready = false
        while (elapsedRealtime() < deadline) {
            if (Native.isAlive(pid) == 0) break
            try {
                val v = api("GET", "/version", null, 600)
                // /version can respond before mihomo has applied the profile.
                val global = api("GET", "/proxies/GLOBAL", null, 800)
                if (v.optString("version").isNotBlank() && (global.optJSONArray("all")?.length() ?: 0) > 0 &&
                    api("GET", "/configs", null, 800).optString("mode").equals(settings.optString("mode","rule"), true)) {
                    coreVersion = v.optString("version")
                    ready = true
                    break
                }
            } catch (_: Exception) {
                // The controller can still be starting.
            }
            Thread.sleep(150)
        }
        if (!ready) {
            val tail = tailCoreLog()
            stopCoreProc()
            return "内核启动失败" + (if (tail.isNotEmpty()) "：$tail" else "")
        }
        coreAlive = true
        wantCore = true
        coreHasTun = hasTunFd()
        watch.invalidate(elapsedRealtime())
        lastHealthAt = 0L
        coreStartedAt = elapsedRealtime()
        lastUp = -1
        lastDown = -1
        lastTick = 0
        proxiesRaw = JSONObject()
        snapGroups = JSONArray()
        refreshProxies()
        applySelected(activeItem())
        Log.i(TAG, "内核已启动 version=$coreVersion mixed=${settings.optInt("mixed_port")} ctrl=${settings.optInt("controller_port")} tun=$coreHasTun")
        return null
    }

    /** 优先通过 mihomo PUT /configs?force=true 热重载配置，不可用时自动退回重启内核。 */
    private fun reloadCoreLocked(): String? {
        if (!coreAlive || corePid <= 0 || Native.isAlive(corePid) == 0) {
            return startCoreLocked()
        }
        val err = buildRuntimeConfig()
        if (err != null) return err
        copyGeodata()
        val cfgFile = File(runtimeDir, "config.yaml")
        try {
            api("PUT", "/configs?force=true", JSONObject().put("path", cfgFile.absolutePath), 6000)
        } catch (e: Exception) {
            Log.i(TAG, "热重载失败 (${e.message})，回退到重启内核")
            return startCoreLocked()
        }
        refreshProxies()
        applySelected(activeItem())
        watch.invalidate(elapsedRealtime())
        Log.i(TAG, "内核配置已热重载（无需重启进程）")
        return null
    }

    fun restartCore(): JSONObject {
        synchronized(lock) {
            retries.reset()
            val err = startCoreLocked()
            return if (err == null) JSONObject().put("ok", true)
            else JSONObject().put("ok", false).put("error", err)
        }
    }

    private fun resetRuntimeStats() {
        statConn = 0
        statTcp = 0
        statUdp = 0
        lastUp = -1
        lastDown = -1
        lastTick = 0
        traffic.put("up_rate", 0.0).put("down_rate", 0.0)
        pts.addLast(listOf(0, 0))
        while (pts.isNotEmpty() && pts.size > 60) pts.removeFirst()
    }

    fun setUiVisible(visible: Boolean): JSONObject {
        val returning = visible && !uiVisible
        uiVisible = visible
        if (returning && vpnActive) vpnEvents.execute {
            synchronized(lock) {
                if (vpnActive && (lastHealthAt == 0L || elapsedRealtime() - lastProbeAt >= 60000L))
                    watch.invalidate(elapsedRealtime(), 300)
            }
        }
        if (!visible) vpnEvents.execute {
            synchronized(lock) { updateUsageLocked(System.currentTimeMillis(), flush = true) }
        }
        return JSONObject().put("ok", true)
    }

    private fun tick() {
        val now = elapsedRealtime()
        val needProxies: Boolean
        val pid: Int
        synchronized(lock) {
            pid = corePid
            if (!wantCore) {
                if (vpnActive && !coreAlive) stopVpnDirect()
                return
            }
            if (pid <= 0 || Native.isAlive(pid) == 0) {
                coreAlive = false
                resetRuntimeStats()
                if (!settings.optBoolean("reconnect", true)) {
                    wantCore = false
                    if (vpnActive) failVpn()
                    return
                }
                if (retries.ready(now)) {
                    val err = try {
                        startCoreLocked()
                    } catch (e: Exception) {
                        e.toString()
                    }
                    retries.attempted(elapsedRealtime())
                    if (err == null) return
                    Log.e(TAG, "内核自动重启失败: $err")
                    wantCore = true
                }
                if (retries.exhausted) {
                    wantCore = false
                    if (vpnActive) failVpn()
                }
                return
            }
            if (now - coreStartedAt >= 60000L) retries.reset()
            if (!uiVisible && now - lastSample < 10000L) return
            lastSample = now
            needProxies = uiVisible && System.currentTimeMillis() - lastProxiesRefresh >= 10000L
        }

        // 网络请求在锁外执行，避免阻塞 getState() 与 UI 桥接调用
        val c = try {
            api("GET", "/connections", null, 1200)
        } catch (_: Exception) {
            synchronized(lock) {
                pts.addLast(listOf(0, 0))
                while (pts.size > 60) pts.removeFirst()
                traffic.put("up_rate", 0.0).put("down_rate", 0.0)
            }
            return
        }

        val nowT = System.currentTimeMillis()
        val down = c.optLong("downloadTotal", 0)
        val up = c.optLong("uploadTotal", 0)
        val conns = c.optJSONArray("connections") ?: JSONArray()
        var tcp = 0
        for (i in 0 until conns.length()) {
            val m = conns.optJSONObject(i)?.optJSONObject("metadata")
            if (m != null && m.optString("network") == "tcp") tcp++
        }

        synchronized(lock) {
            if (!coreAlive || pid != corePid) return
            // 追踪已关闭的历史连接（最多保留 100 条）
            val curMap = LinkedHashMap<String, JSONObject>()
            for (i in 0 until conns.length()) {
                val x = conns.optJSONObject(i) ?: continue
                val cid = x.optString("id")
                if (cid.isNotEmpty()) {
                    val prev = activeConnsMap[cid]
                    val delta = x.optLong("download") - (prev?.optLong("download") ?: x.optLong("download"))
                    x.put("rate", if (lastTick > 0 && nowT > lastTick) delta.coerceAtLeast(0)*1000.0/(nowT-lastTick) else 0)
                    if (uiVisible && curMap.size < 100 && vpnActive) {
                        val label = prev?.optString("appLabel") ?: MobileTools.owner(appContext, x)
                        x.put("appLabel", label)
                    }
                    curMap[cid] = x
                }
            }
            if (activeConnsMap.isNotEmpty()) {
                for ((cid, prev) in activeConnsMap) {
                    if (!curMap.containsKey(cid)) {
                        val snap = JSONObject(prev.toString()).put("closedAt", nowT)
                        closedConns.addFirst(snap)
                        while (closedConns.size > 100) closedConns.removeLast()
                    }
                }
            }
            activeConnsMap.clear()
            activeConnsMap.putAll(curMap)

            statConn = conns.length()
            statTcp = tcp
            statUdp = statConn - tcp
            var dr = 0.0
            var ur = 0.0
            if (lastUp >= 0 && lastTick > 0 && nowT > lastTick) {
                if (down >= lastDown && up >= lastUp) {
                    val dt = (nowT - lastTick) / 1000.0
                    dr = (down - lastDown) / dt
                    ur = (up - lastUp) / dt
                }
            }
            if (vpnActive && coreHasTun) {
                val rx = if (lastDown < 0 || down < lastDown) down else down - lastDown
                val tx = if (lastUp < 0 || up < lastUp) up else up - lastUp
                sessionUp += tx
                sessionDown += rx
                updateUsageLocked(nowT, rx + tx)
            }
            lastUp = up
            lastDown = down
            lastTick = nowT
            traffic.put("up", if (vpnActive) sessionUp else up).put("down", if (vpnActive) sessionDown else down).put("up_rate", ur).put("down_rate", dr)
            pts.addLast(listOf(Math.round(ur).toInt(), Math.round(dr).toInt()))
            while (pts.size > 60) pts.removeFirst()
        }

        if (needProxies) refreshProxies()
        maybeAutoUpdate()
    }

    private fun maybeAutoUpdate() {
        val now = System.currentTimeMillis()
        if (now - lastAutoCheck < 1800_000L) return
        lastAutoCheck = now
        val item: JSONObject?
        val enabled: Boolean
        synchronized(lock) {
            enabled = settings.optBoolean("auto_update", true)
            item = activeItem()?.let { JSONObject(it.toString()) }
        }
        if (!enabled || item == null) return
        if (item.optString("source") != "url" || item.optString("url").isEmpty()) return
        val ivHours = synchronized(lock) { settings.optInt("interval", 0) }.takeIf { it > 0 } ?: item.optInt("update_interval", 0)
        val intervalSec = if (ivHours > 0) ivHours * 3600L else AUTO_UPDATE_INTERVAL
        if (now / 1000.0 - item.optDouble("updated_at", 0.0) < intervalSec) return
        Thread({
            try {
                updateProfile(pid = item.optString("id"))
            } catch (e: Exception) {
                Log.w(TAG, "自动更新订阅失败: ${e.message}")
            }
        }, "auto-update").start()
    }

    private fun startSampler() {
        if (!samplerStarted.compareAndSet(false, true)) return
        val t = Thread({
            while (true) {
                val t0 = System.currentTimeMillis()
                try {
                    tick()
                    healthTick()
                    if (elapsedRealtime() >= logCheck) {
                        logCheck = elapsedRealtime() + 15000L
                        rotateLog(File(logsDir, "core.log"))
                    }
                } catch (e: Exception) {
                    Log.d(TAG, "sampler 异常: ${e.message}")
                }
                val spent = System.currentTimeMillis() - t0
                val interval = if (uiVisible || !coreAlive) 1000L else 2000L
                try {
                    Thread.sleep(maxOf(200L, interval - spent))
                } catch (_: InterruptedException) {
                }
            }
        }, "clash-sampler")
        t.isDaemon = true
        t.start()
    }

    fun startup() {
        synchronized(lock) {
            if (activeItem() != null && !coreAlive) {
                val err = startCoreLocked()
                if (err != null) Log.e(TAG, "启动时内核启动失败: $err")
            }
        }
        startSampler()
    }

    // ---------------- VPN hooks (FD 生命周期全程受 lock 保护，消除快速开关竞态) ----------------

    fun onVpnEstablished(fd: Int) {
        stopping = false
        startSampler()
        vpnEvents.execute {
            var oldToClose = -1
            synchronized(lock) {
                if (tunFd >= 3 && tunFd != fd) {
                    oldToClose = tunFd
                }
                if (!vpnActive) {
                    connectedAt = elapsedRealtime()
                    sessionUp = 0L
                    sessionDown = 0L
                    traffic.put("up", 0L).put("down", 0L)
                }
                watch.reset(elapsedRealtime())
                lastHealthTick = 0L
                seenNetwork = -1L
                vpnActive = true
                tunFd = fd
                retries.reset()
                val err = try { startCoreLocked() } catch (e: Exception) { e.toString() }
                if (err != null) {
                    Log.e(TAG, "VPN 启动后内核切换 TUN 失败: $err")
                    failVpn()
                } else refreshVpnNotification()
            }
            if (oldToClose >= 3) {
                try {
                    Native.closeFd(oldToClose)
                } catch (_: Exception) {
                }
            }
        }
    }

    fun onVpnStopped(fdToClose: Int = -1) {
        if (fdToClose == tunFd || fdToClose < 0) stopping = true
        vpnEvents.execute {
            var closeFd = -1
            synchronized(lock) {
                // 仅当未建立更新的 VPN 会话时才切回无 TUN 模式并关闭对应 fd
                if (fdToClose < 0 || tunFd == fdToClose) {
                    vpnActive = false
                    watch.pause("idle")
                    closeFd = if (fdToClose >= 3) fdToClose else tunFd
                    tunFd = -1
                    retries.reset()
                    if (activeItem() != null) {
                        val err = try { startCoreLocked() } catch (e: Exception) { e.toString() }
                        if (err != null) Log.e(TAG, "VPN 关闭后内核恢复失败: $err")
                    }
                } else if (fdToClose >= 3) {
                    closeFd = fdToClose
                }
            }
            if (closeFd >= 3) {
                try {
                    Native.closeFd(closeFd)
                } catch (_: Exception) {
                }
            }
        }
    }

    private fun refreshVpnNotification() {
        if (!vpnActive || !initialized.get() || stopping) return
        synchronized(lock) {
            val label = when (settings.optString("mode")) {
                "direct" -> "直连模式"
                "global" -> "全局模式"
                else -> "规则模式"
            }
            notificationText = if (label == "直连模式") label else "$label · "+statusText()
        }
        try {
            appContext.startService(Intent(appContext, ClashVpnService::class.java).setAction(ClashVpnService.ACTION_REFRESH))
        } catch (_: Exception) {
        }
    }

    // ---------------- state / proxies ----------------

    private fun pickCurrentNodeLocked(): JSONObject? {
        val groups = snapGroups
        val mode = settings.optString("mode", "rule")
        var grp: JSONObject? = null
        if (mode == "global") {
            for (i in 0 until groups.length()) {
                val g = groups.optJSONObject(i) ?: continue
                if (g.optBoolean("is_global")) {
                    grp = g
                    break
                }
            }
        } else {
            for (i in 0 until groups.length()) {
                val g = groups.optJSONObject(i) ?: continue
                if (g.optBoolean("is_global")) continue
                if (g.optBoolean("selectable")) {
                    grp = g
                    break
                }
                if (grp == null) grp = g
            }
        }
        if (grp == null || grp.isNull("now")) return null
        val now = grp.optString("now")
        var it: JSONObject? = null
        val items = grp.optJSONArray("items") ?: JSONArray()
        for (i in 0 until items.length()) {
            val x = items.optJSONObject(i) ?: continue
            if (x.optString("name") == now) {
                it = x
                break
            }
        }
        var delay: Any = if (it != null && it.has("delay") && !it.isNull("delay")) it.get("delay") else JSONObject.NULL
        if (delay == JSONObject.NULL) {
            val ld = lastDelay(proxiesRaw.optJSONObject(now))
            if (ld != null) delay = ld
        }
        return JSONObject()
            .put("group", grp.optString("name"))
            .put("name", now)
            .put("type", it?.optString("type", "") ?: "")
            .put("delay", delay)
    }

    private val appVersion by lazy {
        appContext.packageManager.getPackageInfo(appContext.packageName, 0).versionName.orEmpty()
    }

    fun getState(): JSONObject {
        synchronized(lock) {
            updateUsageLocked(System.currentTimeMillis())
            val st = settings
            val cur = pickCurrentNodeLocked()
            var profile: Any = JSONObject.NULL
            val item = activeItem()
            if (item != null) {
                val p = JSONObject()
                p.put("id", item.optString("id"))
                p.put("name", item.optString("name"))
                p.put("source", item.optString("source", "file"))
                p.put("node_count", item.optInt("node_count", 0))
                p.put("provider_count", item.optInt("provider_count", 0))
                p.put("rule_count", item.optInt("rule_count", 0))
                p.put("group_count", item.optInt("group_count", 0))
                p.put("groups", item.optJSONArray("groups") ?: JSONArray())
                p.put("updated_at", item.optLong("updated_at", 0))
                if (!item.isNull("userinfo")) p.put("userinfo", item.optJSONObject("userinfo") ?: JSONObject.NULL)
                profile = p
            }
            val running = coreAlive && corePid > 0 && Native.isAlive(corePid) != 0
            val tr = JSONObject()
                .put("up", traffic.optLong("up", 0))
                .put("down", traffic.optLong("down", 0))
                .put("up_rate", traffic.optDouble("up_rate", 0.0))
                .put("down_rate", traffic.optDouble("down_rate", 0.0))
            val pa = JSONArray()
            for (pt in pts) {
                pa.put(JSONArray().put(pt[0]).put(pt[1]))
            }
            tr.put("points", pa)
            return JSONObject()
                .put("core_tag", settings.optString("core_tag"))
                .put("core_bundled", CorePack.BUNDLED)
                .put("app_version", appVersion)
                .put("core_running", running)
                .put("core_version", if (running) coreVersion else "")
                .put("mode", st.optString("mode", "rule"))
                .put("connected_seconds", if (vpnActive) (elapsedRealtime() - connectedAt) / 1000 else 0)
                .put("system_proxy", vpnActive)
                .put("link_state", if (vpnActive && (!running || !coreHasTun)) "failed" else watch.status)
                .put("link_checked",lastHealthAt)
                .put("play_direct", st.optString("mode") == "rule" && playGroup.isNotBlank() &&
                    selectedEndpoint(playGroup) == "DIRECT")
                .put("mixed_port", st.optInt("mixed_port", 7897))
                .put("controller_port", st.optInt("controller_port", 9097))
                .put("profile", profile)
                .put("current_node", cur ?: JSONObject.NULL)
                .put("traffic", tr)
                .put("mobile_month", monthKey)
                .put("mobile_bytes", monthBytes)
                .put("conn_count", statConn)
                .put("tcp", statTcp)
                .put("udp", statUdp)
                .put("platform", "android")
                .put(
                    "settings", JSONObject()
                        .put("allow_lan", st.optBoolean("allow_lan", false))
                        .put("auto_start", st.optBoolean("auto_start"))
                        .put("reconnect", st.optBoolean("reconnect", true))
                        .put("health_check", st.optBoolean("health_check", true))
                        .put("play_assist", st.optBoolean("play_assist", true))
                        .put("ipv6", st.optBoolean("ipv6", true))
                        .put("dns_mode", st.optString("dns_mode", "auto"))
                        .put("interval", st.optInt("interval", 0))
                        .put("close_to_tray", true)
                        .put("start_hidden", false)
                        .put("auto_update", st.optBoolean("auto_update", true))
                        .put("simple_rules", st.optBoolean("simple_rules", false))
                        .put("theme", st.optString("theme", "light"))
                        .put("custom_rule_count", (st.optJSONArray("custom_rules")?.length() ?: 0))
                        .put("app_proxy_mode", st.optString("app_proxy_mode", "all"))
                        .put("app_proxy_list", st.optJSONArray("app_proxy_list") ?: JSONArray())
                        .put("domestic_bypass", JSONArray(quickPackages()))
                        .put("data_dir", dataDir.absolutePath)
                )
        }
    }

    fun getProxies(): JSONObject {
        if (snapGroups.length() == 0 && coreAlive) refreshProxies()
        val snap = snapGroups
        val groups = JSONArray()
        for (i in 0 until snap.length()) {
            val g = snap.optJSONObject(i) ?: continue
            val items = JSONArray()
            val src = g.optJSONArray("items") ?: JSONArray()
            for (j in 0 until src.length()) {
                val it = src.optJSONObject(j) ?: continue
                items.put(
                    JSONObject()
                        .put("name", it.optString("name"))
                        .put("type", it.optString("type", ""))
                        .put("delay", nullIfMissing(it, "delay"))
                        .put("selected", it.optBoolean("selected", false))
                        .put("leaf", it.optBoolean("leaf", false))
                )
            }
            groups.put(
                JSONObject()
                    .put("name", g.optString("name"))
                    .put("type", g.optString("type", ""))
                    .put("selectable", g.optBoolean("selectable"))
                    .put("is_global", g.optBoolean("is_global"))
                    .put("now", nullIfMissing(g, "now"))
                    .put("items", items)
            )
        }
        return JSONObject().put("groups", groups)
    }

    private fun findGroup(name: String): JSONObject? {
        val snap = snapGroups
        for (i in 0 until snap.length()) {
            val g = snap.optJSONObject(i) ?: continue
            if (g.optString("name") == name) return g
        }
        return null
    }

    fun selectProxy(group: String, name: String): JSONObject {
        try {
            if (!coreAlive) return err("内核未运行")
            val grp = findGroup(group) ?: return err("分组不存在")
            if (!grp.optBoolean("selectable")) return err("该分组为自动选择，无法手动切换")
            var exists = false
            val items = grp.optJSONArray("items") ?: JSONArray()
            for (i in 0 until items.length()) {
                if (items.optJSONObject(i)?.optString("name") == name) {
                    exists = true
                    break
                }
            }
            if (!exists) return err("节点不在该分组中")
            if (group == "GLOBAL" && settings.optString("mode") == "global" && !usableTarget(selectedEndpoint(name)))
                return err("全局模式下请选择有效的代理出口")
            api("PUT", "/proxies/${enc(group)}", JSONObject().put("name", name))
            refreshProxies()
            synchronized(lock) { watch.invalidate(elapsedRealtime()) }
            refreshVpnNotification()
            return JSONObject().put("ok", true)
        } catch (e: Exception) {
            return err("切换失败: ${e.message}")
        }
    }

    private fun testOne(name: String, url: String = DELAY_URL): Int {
        return try {
            val q = "timeout=3000&url=${enc(url)}&expected=${if (url == DELAY_URL) 204 else 200}"
            val r = api("GET", "/proxies/${enc(name)}/delay?$q", null, 4500)
            r.optInt("delay", 0)
        } catch (_: Exception) {
            0
        }
    }

    fun testNodeDelay(name: String): JSONObject {
        return try {
            if (!coreAlive) return err("内核未运行")
            val delay = testOne(name).takeIf { it > 0 } ?: testOne(name, BACKUP_URL)
            refreshProxies()
            JSONObject().put("ok", true).put("delay", delay)
        } catch (e: Exception) {
            err("测速失败: ${e.message}")
        }
    }

    fun testDelay(groupName: String): JSONObject {
        try {
            if (!coreAlive) return err("内核未运行")
            val grp = findGroup(groupName) ?: return err("分组不存在")
            val names = ArrayList<String>()
            val items = grp.optJSONArray("items") ?: JSONArray()
            for (i in 0 until items.length()) {
                val it = items.optJSONObject(i) ?: continue
                if (it.optBoolean("leaf")) names.add(it.optString("name"))
            }
            if (names.isEmpty()) return err("没有可测速的节点")
            val delays = JSONObject()
            // 优先使用 mihomo 原生分组并发测速接口
            var usedNative = false
            try {
                val q = "timeout=3000&url=${enc(DELAY_URL)}&expected=204"
                val res = api("GET", "/group/${enc(groupName)}/delay?$q", null, 8000)
                if (res.length() > 0) {
                    for (n in names) delays.put(n, res.optInt(n, 0))
                    usedNative = true
                }
            } catch (_: Exception) {
            }
            val retry = names.filter { delays.optInt(it, 0) <= 0 }
            if (retry.isNotEmpty()) {
                val pool = Executors.newFixedThreadPool(minOf(8, retry.size))
                try {
                    val futs = retry.map { n -> pool.submit<Pair<String, Int>> {
                        val primary = if (usedNative) 0 else testOne(n)
                        n to (primary.takeIf { it > 0 } ?: testOne(n, BACKUP_URL))
                    } }
                    for (f in futs) {
                        val (n, d) = f.get()
                        delays.put(n, d)
                    }
                } finally {
                    pool.shutdownNow()
                }
            }
            refreshProxies()
            return JSONObject().put("ok", true).put("delays", delays)
                .put("failed", names.count { delays.optInt(it, 0) <= 0 })
        } catch (e: Exception) {
            return err("测速失败: ${e.message}")
        }
    }

    // cmfa rejects PATCH /configs. Start fresh on the retained TUN descriptor to
    // retire pre-switch TCP/UDP sessions, resolver cache and WireGuard sockets.
    fun setMode(mode: String, simple: Boolean? = null): JSONObject = synchronized(lock) {
        if (!MODES.contains(mode)) return@synchronized err("无效的模式")
        if (!coreAlive) return@synchronized err("内核未运行")
        val previous = settings.optString("mode","rule")
        val oldSimple = settings.optBoolean("simple_rules",false)
        val targetSimple = simple ?: oldSimple
        if (mode == previous && oldSimple == targetSimple) return@synchronized JSONObject().put("ok",true)
        if (mode == "global" && !usableTarget(selectedEndpoint("GLOBAL")))
            return@synchronized err("请先在全局出口选择有效代理")
        fun apply(m: String, useSimple: Boolean): Boolean {
            settings.put("mode",m).put("simple_rules",useSimple)
            return startCoreLocked() == null &&
                api("GET","/configs").optString("mode").equals(m,true) &&
                (m != "global" || usableTarget(selectedEndpoint("GLOBAL"))) &&
                (!vpnActive || coreHasTun) && saveSettings()
        }
        val failure = switchModeVerified("$previous/$oldSimple", "$mode/$targetSimple",
            { apply(mode,targetSimple) }, {
                val restored = runCatching { apply(previous,oldSimple) }.getOrDefault(false)
                if (!restored && vpnActive) wantCore = true
                noteHealth(if (restored) "模式切换失败，已回退" else "模式恢复失败")
                restored
            })
        if (failure != null) return@synchronized err(failure)
        noteHealth("模式已切换，旧连接已清理")
        refreshVpnNotification()
        JSONObject().put("ok",true)
    }

    // ---------------- providers / connections / rules / logs ----------------

    fun getProviders(): JSONObject {
        if (!coreAlive) return JSONObject().put("providers", JSONArray())
        return try {
            val r = api("GET", "/providers/proxies", null, 2500)
            val raw = r.optJSONObject("providers") ?: JSONObject()
            val out = JSONArray()
            val it = raw.keys()
            while (it.hasNext()) {
                val name = it.next()
                val p = raw.optJSONObject(name) ?: continue
                if (p.optString("vehicleType") == "Compatible") continue
                out.put(
                    JSONObject()
                        .put("name", name)
                        .put("count", p.optJSONArray("proxies")?.length() ?: 0)
                        .put("vehicle", p.optString("vehicleType", ""))
                        .put("updated_at", p.optString("updatedAt", ""))
                        .put("userinfo", p.optJSONObject("subscriptionInfo") ?: JSONObject.NULL)
                )
            }
            JSONObject().put("providers", out)
        } catch (_: Exception) {
            JSONObject().put("providers", JSONArray())
        }
    }

    fun updateProvider(name: String): JSONObject {
        return try {
            if (!coreAlive) return err("内核未运行")
            api("PUT", "/providers/proxies/${enc(name)}", null, 20000)
            refreshProxies()
            JSONObject().put("ok", true)
        } catch (e: Exception) {
            err("更新节点集失败: ${e.message}")
        }
    }

    fun getConnections(): JSONObject = synchronized(lock) {
        JSONObject()
            .put("connections", if (coreAlive) JSONArray(activeConnsMap.values) else JSONArray())
            .put("closed", JSONArray(closedConns))
            .put("downloadTotal", if (coreAlive) traffic.optLong("down") else 0L)
            .put("uploadTotal", if (coreAlive) traffic.optLong("up") else 0L)
    }

    fun clearClosedConnections(): JSONObject {
        synchronized(lock) {
            closedConns.clear()
        }
        return JSONObject().put("ok", true)
    }

    fun closeAllConnections(): JSONObject {
        if (!coreAlive) return JSONObject().put("ok", true)
        return try {
            api("DELETE", "/connections")
            JSONObject().put("ok", true)
        } catch (e: Exception) {
            err("操作失败: ${e.message}")
        }
    }

    fun closeConnection(cid: String): JSONObject {
        if (!coreAlive) return JSONObject().put("ok", true)
        return try {
            api("DELETE", "/connections/${enc(cid)}")
            JSONObject().put("ok", true)
        } catch (e: Exception) {
            err("操作失败: ${e.message}")
        }
    }

    fun getRules(): JSONObject {
        if (!coreAlive) return JSONObject().put("rules", JSONArray())
        return try {
            val r = api("GET", "/rules", null, 3000)
            JSONObject().put("rules", r.optJSONArray("rules") ?: JSONArray())
        } catch (_: Exception) {
            JSONObject().put("rules", JSONArray())
        }
    }

    fun getCustomRules(): JSONObject {
        synchronized(lock) {
            return JSONObject().put("rules", settings.optJSONArray("custom_rules") ?: JSONArray())
        }
    }

    fun setCustomRules(text: String): JSONObject {
        if (text.length > 262144) return err("自定义规则过长")
        val invalid = text.lineSequence().map { it.trim() }
            .filter { it.isNotBlank() && !it.startsWith("#") }
            .any { ',' !in it || it.startsWith(',') || it.endsWith(',') }
        if (invalid) return err("规则格式不完整，原规则未修改")
        val cleaned = cleanCustomRules(text)
        val arr = JSONArray()
        for (r in cleaned) arr.put(r)
        synchronized(lock) {
            val old = settings.optJSONArray("custom_rules") ?: JSONArray()
            settings.put("custom_rules", arr)
            saveSettings()
            if (activeItem() != null) {
                val e = reloadCoreLocked()
                if (e != null) {
                    settings.put("custom_rules", old)
                    saveSettings()
                    reloadCoreLocked()
                    return err(e)
                }
            }
            return JSONObject().put("ok", true).put("count", cleaned.size)
        }
    }

    // ---------------- geodata management ----------------

    fun getGeodataStatus(): JSONObject {
        val arr = JSONArray()
        for (name in GEODATA_TRACKED) {
            val f = File(runtimeDir, name)
            if (f.exists()) {
                arr.put(
                    JSONObject()
                        .put("name", name)
                        .put("exists", true)
                        .put("size", f.length())
                        .put("updated_at", f.lastModified() / 1000L)
                )
            } else {
                arr.put(JSONObject().put("name", name).put("exists", false).put("size", 0).put("updated_at", 0))
            }
        }
        return JSONObject().put("files", arr)
    }

    private fun downloadBinary(url: String, limit: Int = 40 * 1024 * 1024): ByteArray {
        val canProxy: Boolean
        val port: Int
        synchronized(lock) {
            canProxy = coreAlive
            port = settings.optInt("mixed_port", 7897)
        }
        val proxies = if (canProxy) {
            listOf(Proxy(Proxy.Type.HTTP, InetSocketAddress("127.0.0.1", port)), Proxy.NO_PROXY)
        } else {
            listOf(Proxy.NO_PROXY)
        }
        var lastErr: Exception? = null
        for (proxy in proxies) {
            try {
                var cur = url
                var hops = 0
                while (true) {
                    val conn = URL(cur).openConnection(proxy) as HttpURLConnection
                    try {
                        conn.requestMethod = "GET"
                        conn.connectTimeout = 30000
                        conn.readTimeout = 30000
                        conn.instanceFollowRedirects = false
                        conn.setRequestProperty("User-Agent", "clash.meta (clash-lite/0.1)")
                        conn.setRequestProperty("Accept", "*/*")
                        val code = conn.responseCode
                        if (code in 300..399) {
                            val loc = conn.getHeaderField("Location")
                            conn.disconnect()
                            if (loc != null && hops < 5) {
                                cur = safeRedirect(cur, loc)
                                hops++
                                continue
                            }
                            throw RuntimeException("重定向过多")
                        }
                        if (code !in 200..299) throw RuntimeException("HTTP $code")
                        val bytes = conn.inputStream.use { readLimited(it, limit) }
                        if (bytes.size > limit) throw RuntimeException("文件超过上限")
                        if (bytes.size < 1024) throw RuntimeException("下载文件异常过小")
                        return bytes
                    } finally {
                        try {
                            conn.disconnect()
                        } catch (_: Exception) {
                        }
                    }
                }
            } catch (e: Exception) {
                lastErr = e
            }
        }
        throw lastErr ?: RuntimeException("下载失败")
    }

    fun updateGeodata(): JSONObject {
        runtimeDir.mkdirs()
        val updated = JSONArray()
        val errors = ArrayList<String>()
        for ((fname, url) in GEODATA_SOURCES) {
            try {
                val raw = downloadBinary(url)
                val tmp = File(runtimeDir, "$fname.tmp")
                tmp.writeBytes(raw)
                val dst = File(runtimeDir, fname)
                if (!tmp.renameTo(dst)) {
                    dst.writeBytes(raw)
                    tmp.delete()
                }
                updated.put(fname)
            } catch (e: Exception) {
                errors.add("$fname: ${e.message ?: e.javaClass.simpleName}")
            }
        }
        if (updated.length() == 0) {
            return err("Geo 数据库更新失败: " + errors.joinToString("; "))
        }
        if (coreAlive) {
            try {
                api("POST", "/configs/geo", JSONObject(), 8000)
            } catch (_: Exception) {
                synchronized(lock) { reloadCoreLocked() }
            }
        }
        val errArr = JSONArray()
        for (e in errors) errArr.put(e)
        return JSONObject().put("ok", true).put("updated", updated).put("errors", errArr)
    }

    fun getLogs(limitIn: Int = 300): JSONObject {
        val limit = limitIn.coerceIn(20, 1000)
        val f = File(logsDir, "core.log")
        if (!f.exists()) return JSONObject().put("lines", JSONArray())
        return try {
            val len = f.length()
            val n = minOf(len, 256L * 1024L).toInt()
            val bytes = ByteArray(n)
            RandomAccessFile(f, "r").use { raf ->
                raf.seek(len - n)
                raf.readFully(bytes)
            }
            val lines = String(bytes, Charsets.UTF_8)
                .replace("\r", "").split('\n').filter { it.isNotBlank() }
            val out = JSONArray()
            val events = synchronized(lock) { recoveryLog.toList() }
            for (ln in (lines.takeLast(limit) + events).takeLast(limit)) out.put(ln)
            JSONObject().put("lines", out)
        } catch (e: Exception) {
            JSONObject().put("lines", JSONArray()).put("error", e.message ?: "读取失败")
        }
    }

    fun clearLogs(): JSONObject {
        return try {
            val f = File(logsDir, "core.log")
            RandomAccessFile(f, "rw").use { it.setLength(0) }
            synchronized(lock) { recoveryLog.clear() }
            JSONObject().put("ok", true)
        } catch (e: Exception) {
            err("清空日志失败: ${e.message}")
        }
    }

    // ---------------- per-app proxy ----------------

    fun getInstalledApps(): JSONObject {
        return try {
            val pm = appContext.packageManager
            val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
            val resolved = pm.queryIntentActivities(intent, 0)
            val seen = HashSet<String>()
            val list = ArrayList<Triple<String, String, Boolean>>()
            for (ri in resolved) {
                val pkg = ri.activityInfo?.packageName ?: continue
                if (pkg == appContext.packageName || !seen.add(pkg)) continue
                val label = ri.loadLabel(pm)?.toString()?.trim().takeUnless { it.isNullOrEmpty() } ?: pkg
                val isSys = ((ri.activityInfo?.applicationInfo?.flags ?: 0) and ApplicationInfo.FLAG_SYSTEM) != 0
                list.add(Triple(pkg, label, isSys))
            }
            list.sortWith(compareBy<Triple<String, String, Boolean>> { it.third }.thenBy { it.second.lowercase() })
            val arr = JSONArray()
            for ((pkg, label, isSys) in list) {
                arr.put(JSONObject().put("pkg", pkg).put("name", label).put("system", isSys)
                    .put("domestic", domesticApps[pkg] ?: ""))
            }
            JSONObject().put("apps", arr)
        } catch (e: Exception) {
            JSONObject().put("apps", JSONArray()).put("error", e.message ?: "读取应用列表失败")
        }
    }

    fun setAppProxy(mode: String, pkgs: JSONArray, quick: JSONArray? = null): JSONObject {
        if (!APP_PROXY_MODES.contains(mode)) return err("无效的分应用模式")
        val clean = JSONArray()
        val seen = HashSet<String>()
        for (i in 0 until pkgs.length()) {
            val p = pkgs.optString(i).trim()
            if (p.isNotEmpty() && p != appContext.packageName && seen.add(p)) clean.put(p)
        }
        val selected = if (quick == null) synchronized(lock) { quickPackages() } else
            (0 until quick.length()).map { quick.optString(it) }.distinct()
        if (selected.any { it !in domesticApps }) return err("不支持的快捷绕过应用")
        val effective = effectiveApps(mode, seen.toList(), selected)
        if (mode == "whitelist" && effective.second.none { pkg ->
                runCatching { appContext.packageManager.getApplicationInfo(pkg, 0) }.isSuccess
            }) return err("绕过后没有应用可进入 VPN，请先调整「仅代理所选」")
        val oldFd: Int
        synchronized(lock) {
            val previous = getAppProxyConfig()
            oldFd = if (vpnActive && (previous.first != effective.first ||
                    previous.second.toSet() != effective.second.toSet())) tunFd else -1
            val oldMode = settings.optString("app_proxy_mode", "all")
            val oldList = settings.optJSONArray("app_proxy_list")
            val oldQuick = settings.optJSONArray("domestic_bypass")
            settings.put("app_proxy_mode", mode)
            settings.put("app_proxy_list", clean)
            settings.put("domestic_bypass", JSONArray(selected))
            if (!saveSettings()) {
                settings.put("app_proxy_mode", oldMode)
                settings.put("app_proxy_list", oldList)
                settings.put("domestic_bypass", oldQuick)
                return err("保存失败，请检查存储空间。已保留原设置")
            }
        }
        if (oldFd >= 3) {
            try {
                appContext.startService(Intent(appContext, ClashVpnService::class.java).setAction(ClashVpnService.ACTION_REBUILD))
                val until = elapsedRealtime() + 16000
                while (elapsedRealtime() < until) {
                    if (synchronized(lock) { vpnActive && tunFd != oldFd && coreAlive && coreHasTun })
                        return JSONObject().put("ok", true)
                    if (!vpnActive) break
                    Thread.sleep(120)
                }
            } catch (_: Exception) {
                Log.w(TAG, "重建 VPN 接口失败")
            }
            return err("设置已保存，未确认 VPN 重连成功，请检查连接并手动重连")
        }
        return JSONObject().put("ok", true)
    }

    // ---------------- vpn on/off ----------------

    fun setSystemProxy(on: Boolean): JSONObject {
        if (on) {
            val act = MainActivity.current ?: return err("界面不可用")
            if (vpnActive && coreAlive && coreHasTun) {
                return JSONObject().put("ok", true).put("system_proxy", true)
            }
            if (!act.requestVpnStart()) return err("需要授予 VPN 权限")
            val deadline = System.currentTimeMillis() + 15000
            while (System.currentTimeMillis() < deadline) {
                if (vpnActive && coreAlive && coreHasTun) {
                    return JSONObject().put("ok", true).put("system_proxy", true)
                }
                try {
                    Thread.sleep(120)
                } catch (_: InterruptedException) {
                }
            }
            return err(if (!vpnActive) "VPN 启动失败" else "内核切换至 TUN 失败")
        } else {
            if (!vpnActive) return JSONObject().put("ok", true).put("system_proxy", false)
            stopVpnDirect()
            val deadline = System.currentTimeMillis() + 8000
            while (System.currentTimeMillis() < deadline) {
                if (!vpnActive && !coreHasTun && (activeItem() == null || coreAlive)) {
                    return JSONObject().put("ok", true).put("system_proxy", false)
                }
                try {
                    Thread.sleep(120)
                } catch (_: InterruptedException) {
                }
            }
            return err("关闭 VPN 超时，请重试")
        }
    }

    // ---------------- settings / port ----------------

    private fun portFree(port: Int, host: String = "127.0.0.1"): Boolean {
        return try {
            ServerSocket().use { s ->
                s.bind(InetSocketAddress(host, port))
                true
            }
        } catch (_: Exception) {
            false
        }
    }

    fun setPort(port: Int): JSONObject {
        if (port !in 1024..65535) return err("端口需在 1024 ~ 65535 之间")
        synchronized(lock) {
            val old = settings.optInt("mixed_port", 7897)
            val ctrl = settings.optInt("controller_port", 9097)
            if (port == ctrl) return err("端口 $port 与控制端口冲突")
            val bindHost = if (settings.optBoolean("allow_lan", false)) "0.0.0.0" else "127.0.0.1"
            if (port != old && (!portFree(port, "127.0.0.1") || !portFree(port, bindHost))) {
                return err("端口 $port 已被占用")
            }
            settings.put("mixed_port", port)
            saveSettings()
            if (activeItem() != null) {
                val e = startCoreLocked()
                if (e != null) {
                    settings.put("mixed_port", old)
                    saveSettings()
                    startCoreLocked()
                    return err(e)
                }
            }
            return JSONObject().put("ok", true).put("mixed_port", port)
        }
    }

    fun setTheme(theme: String): JSONObject {
        val t = theme.trim().lowercase()
        if (!THEMES.contains(t)) return err("无效的主题")
        synchronized(lock) {
            settings.put("theme", t)
            saveSettings()
        }
        return JSONObject().put("ok", true).put("theme", t)
    }

    fun setSetting(key: String, value: Boolean): JSONObject {
        if (key !in setOf("health_check","play_assist","allow_lan", "auto_start", "reconnect", "ipv6", "auto_update", "close_to_tray", "start_hidden", "simple_rules")) {
            return err("未知设置项")
        }
        synchronized(lock) {
            val old = settings.optBoolean(key)
            if (key == "health_check" || key == "reconnect") watch.invalidate(elapsedRealtime())
            settings.put(key, value)
            if (!saveSettings()) {
                settings.put(key, old)
                return err("无法保存设置")
            }
            if (key in setOf("simple_rules", "ipv6", "play_assist") && activeItem() != null) {
                val e = reloadCoreLocked()
                if (e != null) {
                    settings.put(key, old)
                    saveSettings()
                    reloadCoreLocked()
                    return err(e)
                }
            } else if (key == "allow_lan" && activeItem() != null) {
                val e = startCoreLocked()
                if (e != null) {
                    settings.put(key, old)
                    saveSettings()
                    startCoreLocked()
                    return err(e)
                }
            }
            return JSONObject().put("ok", true)
        }
    }

    fun openDataDir(): JSONObject = JSONObject().put("ok", true)

    // ---------------- profiles ----------------

    private fun nowSec(): Long = System.currentTimeMillis() / 1000

    /* readNBytes 需要 API 33，minSdk 24 用通用循环替代，最多读 limit+1 字节（用于判断超限）。 */
    internal fun readLimited(input: InputStream, limit: Int): ByteArray {
        val out = ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        while (out.size() <= limit) {
            val n = input.read(buf, 0, minOf(buf.size, limit + 1 - out.size()))
            if (n < 0) break
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }

    private data class DownloadResult(val text: String, val cd: String, val userinfo: JSONObject?, val updateInterval: Int)

    private fun downloadOnce(url: String, proxy: Proxy): DownloadResult {
        var cur = url
        var hops = 0
        while (true) {
            val conn = URL(cur).openConnection(proxy) as HttpURLConnection
            try {
                conn.requestMethod = "GET"
                conn.connectTimeout = 20000
                conn.readTimeout = 20000
                conn.instanceFollowRedirects = false
                conn.setRequestProperty("User-Agent", "clash.meta (clash-lite/0.1)")
                conn.setRequestProperty("Accept", "*/*")
                val code = conn.responseCode
                if (code in 300..399) {
                    val loc = conn.getHeaderField("Location")
                    conn.disconnect()
                    if (loc != null && hops < 4) {
                        cur = safeRedirect(cur, loc)
                        hops++
                        continue
                    }
                    throw RuntimeException("重定向过多")
                }
                if (code !in 200..299) throw RuntimeException("HTTP $code")
                val cd = conn.getHeaderField("Content-Disposition") ?: ""
                val ui = parseUserinfo(conn.getHeaderField("Subscription-Userinfo"))
                val iv = conn.getHeaderField("profile-update-interval")?.trim()?.toIntOrNull() ?: 0
                val bytes = conn.inputStream.use { readLimited(it, 8 * 1024 * 1024) }
                if (bytes.size > 8 * 1024 * 1024) throw RuntimeException("订阅内容超过 8MB 上限")
                return DownloadResult(String(bytes, Charsets.UTF_8), cd, ui, iv)
            } finally {
                try {
                    conn.disconnect()
                } catch (_: Exception) {
                }
            }
        }
    }

    /** 下载订阅；默认先直连，失败且内核运行时自动通过本地混合代理重试。 */
    private fun download(url: String, useProxy: Boolean? = null): DownloadResult {
        val canProxy: Boolean
        val port: Int
        synchronized(lock) {
            canProxy = coreAlive
            port = settings.optInt("mixed_port", 7897)
        }
        val localProxy = Proxy(Proxy.Type.HTTP, InetSocketAddress("127.0.0.1", port))
        if (useProxy == true && canProxy) {
            return downloadOnce(url, localProxy)
        }
        return try {
            downloadOnce(url, Proxy.NO_PROXY)
        } catch (e: Exception) {
            if (useProxy == false || !canProxy) throw e
            Log.i(TAG, "直连下载订阅失败 (${e.message})，自动通过本地代理 127.0.0.1:$port 重试")
            downloadOnce(url, localProxy)
        }
    }

    private fun addProfile(
        name: String,
        source: String,
        url: String,
        text: String,
        stats: JSONObject,
        selected: JSONObject? = null,
        userinfo: JSONObject? = null,
        updateInterval: Int = 0
    ): JSONObject {
        synchronized(lock) {
            val pid = UUID.randomUUID().toString().replace("-", "").substring(0, 8)
            val fname = "$pid.yaml"
            val dst = File(profilesDir, fname)
            dst.writeText(text)
            val oldActive = if (index.isNull("active")) JSONObject.NULL else index.get("active")
            val item = JSONObject()
                .put("id", pid).put("name", name).put("source", source).put("url", url)
                .put("file", fname).put("updated_at", nowSec())
            val keys = stats.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                item.put(k, stats.get(k))
            }
            if (selected != null) item.put("selected", selected)
            if (userinfo != null) item.put("userinfo", userinfo)
            if (updateInterval > 0) item.put("update_interval", updateInterval)
            index.getJSONArray("items").put(item)
            index.put("active", pid)
            saveIndex()
            val err = reloadCoreLocked()
            if (err != null) {
                // 完整回滚：删除失败项并恢复原可用订阅
                val items = index.getJSONArray("items")
                val kept = JSONArray()
                for (i in 0 until items.length()) {
                    val x = items.optJSONObject(i) ?: continue
                    if (x.optString("id") != pid) kept.put(x)
                }
                index.put("items", kept)
                index.put("active", oldActive)
                saveIndex()
                try {
                    dst.delete()
                } catch (_: Exception) {
                }
                if (oldActive != JSONObject.NULL) reloadCoreLocked()
                return err(err)
            }
            return JSONObject().put("ok", true).put("id", pid)
        }
    }

    fun importProfileUrl(urlIn: String, nameIn: String, useProxy: Boolean? = null): JSONObject {
        val url = urlIn.trim()
        if (!validSubscriptionUrl(url)) {
            return err("请检查订阅链接的协议、主机和端口")
        }
        val dl = try {
            download(url, useProxy)
        } catch (e: Exception) {
            return err("下载订阅失败: ${e.message ?: e.javaClass.simpleName}")
        }
        val (text, stats) = try {
            parseProfileText(dl.text)
        } catch (e: Exception) {
            return err(e.message ?: "不是有效的 Clash 订阅")
        }
        var name = nameIn.trim()
        if (name.isEmpty()) name = nameFromCd(dl.cd)
        if (name.isEmpty()) {
            name = try {
                URL(url).host ?: "订阅"
            } catch (_: Exception) {
                "订阅"
            }
        }
        if (name.isEmpty()) name = "订阅"
        return addProfile(name.take(64), "url", url, text, stats, userinfo = dl.userinfo, updateInterval = dl.updateInterval)
    }

    fun importProfileText(suggestedName: String, raw: String): JSONObject {
        return try {
            val (text, stats) = parseProfileText(raw)
            var name = suggestedName.trim()
            for (suf in listOf(".yaml", ".yml")) {
                if (name.lowercase().endsWith(suf)) name = name.dropLast(suf.length)
            }
            if (name.isEmpty()) name = "本地配置"
            addProfile(name.take(64), "file", "", text, stats)
        } catch (e: Exception) {
            err("导入失败: ${e.message}")
        }
    }

    fun updateProfile(pid: String, useProxy: Boolean? = null): JSONObject {
        val url: String
        synchronized(lock) {
            val item = findItem(pid) ?: return err("订阅不存在")
            if (item.optString("source") != "url" || item.optString("url").isEmpty()) {
                return err("本地文件订阅无法在线更新，请重新导入")
            }
            url = item.optString("url")
        }
        val dl = try {
            download(url, useProxy)
        } catch (e: Exception) {
            return err("下载订阅失败: ${e.message ?: e.javaClass.simpleName}")
        }
        val (text, stats) = try {
            parseProfileText(dl.text)
        } catch (e: Exception) {
            return err(e.message ?: "不是有效的 Clash 订阅")
        }
        synchronized(lock) {
            val cur = findItem(pid) ?: return err("订阅不存在")
            if (cur.optString("url") != url || cur.optString("source") != "url") {
                return err("订阅链接已变更，请重新更新")
            }
            val target = File(profilesDir, cur.optString("file"))
            val oldText = if (target.exists()) target.readText() else ""
            val oldSnapshot = JSONObject(cur.toString())
            target.writeText(text)
            val keys = stats.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                cur.put(k, stats.get(k))
            }
            cur.put("updated_at", nowSec())
            if (dl.userinfo != null) cur.put("userinfo", dl.userinfo)
            if (dl.updateInterval > 0) cur.put("update_interval", dl.updateInterval)
            saveIndex()
            if (activeId() == pid) {
                val e = reloadCoreLocked()
                if (e != null) {
                    target.writeText(oldText)
                    val curKeys = ArrayList<String>()
                    val itk = cur.keys()
                    while (itk.hasNext()) curKeys.add(itk.next())
                    for (k in curKeys) cur.remove(k)
                    val itOld = oldSnapshot.keys()
                    while (itOld.hasNext()) {
                        val k = itOld.next()
                        cur.put(k, oldSnapshot.get(k))
                    }
                    saveIndex()
                    reloadCoreLocked()
                    return err(e)
                }
            }
            return JSONObject().put("ok", true)
        }
    }

    fun editProfile(pid: String, nameIn: String, urlIn: String = ""): JSONObject {
        val name = nameIn.trim().take(64)
        val url = urlIn.trim()
        if (name.isEmpty()) return err("名称不能为空")
        synchronized(lock) {
            val item = findItem(pid) ?: return err("订阅不存在")
            if (url.isNotEmpty()) {
                if (!validSubscriptionUrl(url)) {
                    return err("请检查订阅链接的协议、主机和端口")
                }
                if (item.optString("url") != url) {
                    item.remove("userinfo")
                    item.remove("update_interval")
                }
                item.put("url", url)
                item.put("source", "url")
            }
            item.put("name", name)
            saveIndex()
        }
        return JSONObject().put("ok", true)
    }

    fun selectProfile(pid: String): JSONObject {
        synchronized(lock) {
            findItem(pid) ?: return err("订阅不存在")
            val old = if (index.isNull("active")) JSONObject.NULL else index.get("active")
            index.put("active", pid)
            saveIndex()
            val e = reloadCoreLocked()
            if (e != null) {
                index.put("active", old)
                saveIndex()
                if (old != JSONObject.NULL) reloadCoreLocked()
                return err(e)
            }
            refreshVpnNotification()
            return JSONObject().put("ok", true)
        }
    }

    fun deleteProfile(pid: String): JSONObject {
        synchronized(lock) {
            val item = findItem(pid) ?: return err("订阅不存在")
            val items = index.getJSONArray("items")
            val kept = JSONArray()
            for (i in 0 until items.length()) {
                val x = items.optJSONObject(i) ?: continue
                if (x.optString("id") != pid) kept.put(x)
            }
            index.put("items", kept)
            try {
                File(profilesDir, item.optString("file")).delete()
            } catch (_: Exception) {
            }
            val wasActive = activeId() == pid
            if (wasActive) {
                index.put("active", if (kept.length() > 0) kept.getJSONObject(0).optString("id") else JSONObject.NULL)
            }
            saveIndex()
            if (wasActive) {
                if (activeId() != null) {
                    val e = startCoreLocked()
                    if (e != null) return err(e)
                } else {
                    wantCore = false
                    stopCoreProc()
                    snapGroups = JSONArray()
                    proxiesRaw = JSONObject()
                    resetRuntimeStats()
                    // 没有内核接收时不能让 TUN 继续接管流量，否则整机断网（不依赖 Activity 是否存活）
                    if (vpnActive) stopVpnDirect()
                }
            }
            return JSONObject().put("ok", true)
        }
    }

    fun setOption(key: String, value: String): JSONObject = synchronized(lock) {
        val prior = settings.opt(key)
        when (key) {
            "interval" -> {
                val hours = value.toIntOrNull() ?: return@synchronized err("无效的更新间隔")
                if (hours !in listOf(0,1,6,12,24,48)) return@synchronized err("无效的更新间隔")
                settings.put(key, hours)
            }
            "dns_mode" -> {
                if (value !in setOf("auto","cloudflare","google")) return@synchronized err("无效的 DNS")
                val old = settings.optString(key,"auto")
                settings.put(key, value)
                if (activeItem() != null && reloadCoreLocked() != null) {
                    settings.put(key,old)
                    reloadCoreLocked()
                    return@synchronized err("DNS 设置失败，已恢复原设置")
                }
            }
            else -> return@synchronized err("未知选项")
        }
        if (!saveSettings()) {
            settings.put(key,prior)
            if (key == "dns_mode" && activeItem() != null) reloadCoreLocked()
            return@synchronized err("保存设置失败")
        }
        JSONObject().put("ok",true)
    }

    fun checkApp(): JSONObject {
        val releases = JSONArray(String(downloadBinary(
            "https://api.github.com/repos/onepilipig/clash-lite/releases?per_page=20", 4 shl 20)))
        val names = mutableListOf<String>()
        for (i in 0 until releases.length()) {
            val release = releases.getJSONObject(i)
            if (release.optBoolean("draft") || release.optBoolean("prerelease")) continue
            val assets = release.optJSONArray("assets") ?: continue
            for (j in 0 until assets.length()) {
                val asset = assets.getJSONObject(j)
                if (asset.optString("state") == "uploaded" && asset.optLong("size") > 0)
                    names.add(asset.optString("name"))
            }
        }
        val latest = newestAndroidVersion(names) ?: return err("近期发布中未找到带版本号的 Android 主应用")
        return JSONObject().put("version","v$latest")
            .put("available",appVersionCode(latest) > appVersionCode(appVersion))
    }

    fun backupContent(): ByteArray = synchronized(lock) {
        val profiles = JSONArray()
        val list = index.getJSONArray("items")
        require(list.length() in 1..100)
        var size = 0L
        for (i in 0 until list.length()) {
            val item = list.getJSONObject(i)
            val file = File(profilesDir, item.getString("file"))
            require(file.canonicalFile.parentFile == profilesDir.canonicalFile)
            size += file.length()
            require(size <= 8 * 1024 * 1024)
            profiles.put(JSONObject().put("name", item.getString("name")).put("content", file.readText())
                .put("url", item.optString("url")))
        }
        JSONObject().put("profiles", profiles).put("rules",getCustomRules().getJSONArray("rules")).toString().toByteArray()
    }

    // Merge as inactive profiles. Never overwrite a subscription or change the active tunnel.
    fun restoreContent(bytes: ByteArray): JSONObject {
        val backup = JSONObject(String(bytes))
        val list = backup.getJSONArray("profiles")
        require(list.length() in 1..100)
        val items = (0 until list.length()).map { i ->
            val p = list.getJSONObject(i)
            val url = p.optString("url")
            require(url.isEmpty() || validSubscriptionUrl(url))
            val (text, stats) = parseProfileText(p.getString("content"))
            val id = UUID.randomUUID().toString()
            val item = stats.put("id",id).put("file","$id.yaml").put("name","恢复 · " + p.getString("name").take(58))
                .put("url",url).put("source",if (url.isBlank()) "file" else "url").put("updated_at",nowSec())
            item to text
        }
        synchronized(lock) {
            val dest = index.getJSONArray("items")
            val old = dest.length()
            val created = mutableListOf<File>()
            try {
                for ((item,text) in items) {
                    val file = File(profilesDir,item.getString("file"))
                    check(file.createNewFile())
                    created.add(file)
                    file.writeText(text)
                    dest.put(item)
                }
                val tmp = File(profilesDir, "restore.tmp")
                try {
                    tmp.writeText(index.toString(2))
                    check(tmp.renameTo(indexFile))
                } finally { tmp.delete() }
            } catch (e: Exception) {
                while (dest.length()>old) dest.remove(dest.length()-1)
                created.forEach { it.delete() }
                throw e
            }
        }
        return JSONObject().put("ok",true).put("count",items.size).put("rules",backup.optJSONArray("rules") ?: JSONArray())
    }

    fun getProfiles(): JSONObject {
        synchronized(lock) {
            val aid = activeId()
            val out = JSONArray()
            val items = index.optJSONArray("items") ?: JSONArray()
            for (i in 0 until items.length()) {
                val it = items.optJSONObject(i) ?: continue
                val obj = JSONObject()
                    .put("id", it.optString("id"))
                    .put("name", it.optString("name"))
                    .put("source", it.optString("source", "file"))
                    .put("has_url", it.optString("url").isNotBlank())
                    .put("node_count", it.optInt("node_count", 0))
                    .put("provider_count", it.optInt("provider_count", 0))
                    .put("rule_count", it.optInt("rule_count", 0))
                    .put("updated_at", it.optLong("updated_at", 0))
                    .put("active", it.optString("id") == aid)
                if (!it.isNull("userinfo")) obj.put("userinfo", it.optJSONObject("userinfo") ?: JSONObject.NULL)
                out.put(obj)
            }
            return JSONObject().put("profiles", out)
        }
    }

    private fun err(msg: String): JSONObject = JSONObject().put("ok", false).put("error", msg)
}
