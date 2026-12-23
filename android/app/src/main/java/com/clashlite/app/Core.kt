package com.clashlite.app

import android.content.Context
import android.util.Base64
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.net.URLDecoder
import java.net.URLEncoder
import java.security.SecureRandom
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

object Core {
    private const val TAG = "ClashLite"

    private val MODES = setOf("rule", "global", "direct")
    private val GROUP_TYPES = setOf("Selector", "URLTest", "Fallback", "LoadBalance", "Relay", "Compatible", "Pass")
    private const val DELAY_URL = "http://www.gstatic.com/generate_204"
    private const val AUTO_UPDATE_INTERVAL = 24 * 3600L

    private val MANAGED_KEYS = setOf(
        "port", "socks-port", "redir-port", "tproxy-port", "listener", "listeners",
        "external-controller", "external-controller-tls", "external-ui", "external-ui-url", "external-ui-name",
        "secret", "mixed-port", "allow-lan", "bind-address", "mode", "log-level", "tun", "profile",
        "geodata-mode", "geo-auto-update", "find-process-mode", "dns",
        "interface-name", "routing-mark", "ebpf", "tcp-concurrent", "unified-delay", "iptables", "ip6tables"
    )

    private val lock = Any()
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
    private var corePid = 0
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
    private var proxiesRaw = JSONObject()
    @Volatile
    private var snapGroups = JSONArray()
    private val traffic = JSONObject().put("up", 0L).put("down", 0L).put("up_rate", 0.0).put("down_rate", 0.0)
    private val pts = ArrayDeque<List<Int>>()
    private var statConn = 0
    private var statTcp = 0
    private var statUdp = 0
    private var lastUp = -1L
    private var lastDown = -1L
    private var lastTick = 0L
    private var lastRestartAt = 0L
    private var lastAutoCheck = 0L
    private val samplerStarted = AtomicBoolean(false)

    // ---------------- init / persistence ----------------

    fun init(ctx: Context) {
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
            .put("mixed_port", 7897).put("controller_port", 9097).put("secret", "")
            .put("mode", "rule").put("allow_lan", false).put("auto_start", false)
            .put("close_to_tray", true).put("start_hidden", false).put("auto_update", true)
            .put("simple_rules", false).put("system_proxy", false)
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
        if (settings.optInt("mixed_port", 0) !in 1..65535) settings.put("mixed_port", 7897)
        if (settings.optInt("controller_port", 0) !in 1..65535) settings.put("controller_port", 9097)
        if (!MODES.contains(settings.optString("mode"))) settings.put("mode", "rule")
        if (settings.optString("secret").isEmpty()) {
            val bytes = ByteArray(16)
            SecureRandom().nextBytes(bytes)
            settings.put("secret", bytes.joinToString("") { "%02x".format(it) })
        }
        settings.put("system_proxy", false)
        saveSettings()
    }

    private fun saveSettings() {
        try {
            val tmp = File(settingsFile.parentFile, "settings.tmp")
            tmp.writeText(settings.toString(2))
            tmp.renameTo(settingsFile)
        } catch (e: Exception) {
            Log.w(TAG, "保存设置失败: ${e.message}")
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
            tmp.renameTo(indexFile)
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

    // ---------------- mihomo REST ----------------

    private fun api(method: String, path: String, body: JSONObject? = null, timeoutMs: Int = 3000): JSONObject {
        val port = settings.optInt("controller_port", 9097)
        val conn = URL("http://127.0.0.1:$port$path").openConnection() as HttpURLConnection
        try {
            conn.requestMethod = method
            conn.connectTimeout = timeoutMs
            conn.readTimeout = timeoutMs
            conn.useCaches = false
            conn.setRequestProperty("Authorization", "Bearer " + settings.optString("secret"))
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json")
                conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = try {
                stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            } catch (e: Exception) {
                ""
            }
            if (code !in 200..299) throw RuntimeException("HTTP $code $text")
            return if (text.isBlank()) JSONObject() else JSONObject(text)
        } finally {
            conn.disconnect()
        }
    }

    /** HttpURLConnection 不支持 PATCH，用原始 Socket 发一条 HTTP/1.1 请求。 */
    private fun apiPatch(path: String, body: JSONObject, timeoutMs: Int = 3000): JSONObject {
        val port = settings.optInt("controller_port", 9097)
        val payload = body.toString().toByteArray(Charsets.UTF_8)
        Socket().use { s ->
            s.connect(InetSocketAddress("127.0.0.1", port), timeoutMs)
            s.soTimeout = timeoutMs
            val head = "PATCH $path HTTP/1.1\r\n" +
                "Host: 127.0.0.1:$port\r\n" +
                "Authorization: Bearer ${settings.optString("secret")}\r\n" +
                "Content-Type: application/json\r\n" +
                "Content-Length: ${payload.size}\r\n" +
                "Connection: close\r\n\r\n"
            val out = s.getOutputStream()
            out.write(head.toByteArray(Charsets.UTF_8))
            out.write(payload)
            out.flush()
            val raw = s.getInputStream().readBytes().toString(Charsets.UTF_8)
            val idx = raw.indexOf("\r\n\r\n")
            val header = if (idx >= 0) raw.substring(0, idx) else raw
            val respBody = if (idx >= 0) raw.substring(idx + 4) else ""
            val status = header.lineSequence().firstOrNull() ?: ""
            val code = status.split(" ").getOrNull(1)?.toIntOrNull() ?: 0
            if (code !in 200..299) throw RuntimeException("HTTP $status")
            return if (respBody.isBlank()) JSONObject() else JSONObject(respBody)
        }
    }

    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8").replace("+", "%20")

    private fun lastDelay(p: JSONObject?): Int? {
        val hist = p?.optJSONArray("history") ?: return null
        if (hist.length() == 0) return null
        val last = hist.optJSONObject(hist.length() - 1) ?: return null
        if (!last.has("delay") || last.isNull("delay")) return null
        return last.optInt("delay", 0)
    }

    private fun nullIfMissing(o: JSONObject, key: String): Any {
        if (!o.has(key) || o.isNull(key)) return JSONObject.NULL
        val v = o.get(key)
        return if (v == null) JSONObject.NULL else v
    }

    private fun refreshProxies() {
        try {
            val raw = api("GET", "/proxies", null, 2000)
            val proxies = raw.optJSONObject("proxies") ?: return
            proxiesRaw = proxies
            val groups = JSONArray()
            val it = proxies.keys()
            while (it.hasNext()) {
                val name = it.next()
                if (name == "GLOBAL") continue
                val p = proxies.optJSONObject(name) ?: continue
                val all = p.optJSONArray("all") ?: continue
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
                groups.put(
                    JSONObject()
                        .put("name", name)
                        .put("type", p.optString("type", ""))
                        .put("selectable", p.optString("type", "") == "Selector")
                        .put("now", nullIfMissing(p, "now"))
                        .put("items", items)
                )
            }
            snapGroups = groups
        } catch (e: Exception) {
            // 内核暂不可达时保持旧快照
        }
    }

    // ---------------- profile parsing ----------------

    private fun hasProxies(t: String): Boolean =
        Regex("(?m)^(proxies|proxy-providers)\\s*:").containsMatchIn(t) || t.contains("\"proxies\"")

    private fun analyze(text: String): JSONObject {
        var block = ""
        var proxies = 0
        var rules = 0
        val groups = ArrayList<String>()
        val topRe = Regex("^([A-Za-z0-9_-]+):")
        val dashRe = Regex("^\\s*-")
        val nameRe = Regex("name:\\s*['\"]?([^'\"#,}\\s][^'\"#},]*)")
        var blockIndent = -1
        for (rawLine in text.lines()) {
            val line = rawLine.trimEnd()
            if (line.isEmpty()) continue
            val top = topRe.find(line)
            if (top != null) {
                block = top.groupValues[1]
                blockIndent = -1
                continue
            }
            if (!dashRe.containsMatchIn(line)) continue
            // 只统计该块第一层列表项，避免把节点内嵌套列表误计为节点/规则
            val indent = line.length - line.trimStart().length
            if (blockIndent < 0) blockIndent = indent
            if (indent != blockIndent) continue
            when (block) {
                "proxies" -> proxies++
                "rules" -> rules++
                "proxy-groups" -> {
                    val m = nameRe.find(line)
                    if (m != null) groups.add(m.groupValues[1].trim())
                }
            }
        }
        val out = JSONObject()
            .put("node_count", proxies)
            .put("rule_count", rules)
            .put("group_count", groups.size)
        val ga = JSONArray()
        for (g in groups.take(6)) ga.put(g)
        out.put("groups", ga)
        return out
    }

    private fun parseProfileText(rawIn: String): Pair<String, JSONObject> {
        var raw = rawIn
        if (!hasProxies(raw)) {
            try {
                val cleaned = raw.replace(Regex("\\s+"), "")
                val decoded = String(Base64.decode(cleaned, Base64.DEFAULT), Charsets.UTF_8)
                if (hasProxies(decoded)) raw = decoded
            } catch (_: Exception) {
            }
        }
        if (!hasProxies(raw)) throw IllegalArgumentException("不是有效的 Clash 订阅（未找到 proxies 配置）")
        return raw to analyze(raw)
    }

    private fun applyOverrides(text: String, extra: String, extraManaged: Set<String> = emptySet()): String {
        val sb = StringBuilder()
        var skipping = false
        val topRe = Regex("^([A-Za-z0-9_-]+):")
        for (line in text.lines()) {
            val top = topRe.find(line)
            if (top != null) skipping = MANAGED_KEYS.contains(top.groupValues[1]) || extraManaged.contains(top.groupValues[1])
            if (!skipping) sb.append(line).append('\n')
        }
        sb.append(extra)
        return sb.toString()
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

    private val SIMPLE_RULES_HEAD = listOf(
        "IP-CIDR,127.0.0.0/8,DIRECT,no-resolve",
        "IP-CIDR,10.0.0.0/8,DIRECT,no-resolve",
        "IP-CIDR,172.16.0.0/12,DIRECT,no-resolve",
        "IP-CIDR,192.168.0.0/16,DIRECT,no-resolve",
        "DOMAIN-SUFFIX,cn,DIRECT",
        "GEOIP,CN,DIRECT"
    )

    /** 极简规则去向：沿用订阅原 MATCH 的目标，缺失时退回第一个策略组名，再退回 DIRECT。 */
    private fun simpleRuleTarget(baseText: String): String {
        val matchRe = Regex("^\\s*-\\s*['\"]?MATCH\\s*,\\s*([^,'\"#]+)", RegexOption.IGNORE_CASE)
        var target = ""
        for (line in baseText.lines()) {
            val m = matchRe.find(line)
            if (m != null) target = m.groupValues[1].trim()
        }
        if (target.isNotEmpty()) return target
        val topRe = Regex("^[A-Za-z0-9_-]+:")
        val nameRe = Regex("^\\s*-\\s*name\\s*:\\s*(.+)$")
        var inGroups = false
        for (line in baseText.lines()) {
            if (topRe.containsMatchIn(line)) {
                inGroups = line.startsWith("proxy-groups:")
            } else if (inGroups) {
                val m = nameRe.find(line)
                if (m != null) return m.groupValues[1].trim().trim('\'', '"')
            }
        }
        return "DIRECT"
    }

    private fun simpleRulesYaml(baseText: String): String {
        val rules = SIMPLE_RULES_HEAD + ("MATCH," + simpleRuleTarget(baseText))
        return "rules:\n" + rules.joinToString("\n") { "  - " + JSONObject.quote(it) } + "\n"
    }

    private fun buildRuntimeConfig(): String? {
        val item = activeItem() ?: return "尚未导入订阅"
        val src = File(profilesDir, item.optString("file"))
        if (!src.exists()) return "订阅文件丢失，请重新导入"
        val baseText = try {
            src.readText()
        } catch (e: Exception) {
            return "订阅文件读取失败"
        }
        if (!hasProxies(baseText)) return "订阅内容不是有效的 Clash 配置（缺少 proxies）"
        val mixedPort = settings.optInt("mixed_port", 7897)
        val allowLan = settings.optBoolean("allow_lan", false)
        val mode = settings.optString("mode", "rule")
        val ctrlPort = settings.optInt("controller_port", 9097)
        val secret = settings.optString("secret")
        val tunBlock = if (hasTunFd()) {
            "tun:\n" +
                "  enable: true\n" +
                "  stack: gvisor\n" +
                "  auto-route: false\n" +
                "  auto-detect-interface: false\n" +
                "  dns-hijack:\n" +
                "    - any:53\n" +
                "  file-descriptor: $tunFd\n"
        } else {
            "tun:\n  enable: false\n"
        }
        val overrides = buildString {
            append("mixed-port: $mixedPort\n")
            append("allow-lan: $allowLan\n")
            append("bind-address: ${if (allowLan) "'*'" else "127.0.0.1"}\n")
            append("mode: $mode\n")
            append("log-level: info\n")
            append("external-controller: 127.0.0.1:$ctrlPort\n")
            append("secret: \"$secret\"\n")
            append("profile:\n  store-selected: true\n  store-fake-ip: true\n")
            append("geodata-mode: false\n")
            append("geo-auto-update: false\n")
            append("find-process-mode: off\n")
            append("dns:\n")
            append("  enable: true\n")
            append("  listen: ${if (allowLan) "0.0.0.0" else "127.0.0.1"}:1053\n")
            append("  ipv6: false\n")
            append("  enhanced-mode: fake-ip\n")
            append("  fake-ip-range: 198.18.0.1/16\n")
            append("  default-nameserver:\n    - 223.5.5.5\n    - 119.29.29.29\n")
            append("  nameserver:\n    - https://dns.alidns.com/dns-query\n    - https://doh.pub/dns-query\n")
            append(tunBlock)
        }
        val simple = settings.optBoolean("simple_rules", false)
        val extraManaged = if (simple) setOf("rules", "rule-providers", "sub-rules") else emptySet()
        val fullOverrides = if (simple) overrides + simpleRulesYaml(baseText) else overrides
        runtimeDir.mkdirs()
        File(runtimeDir, "config.yaml").writeText(applyOverrides(baseText, fullOverrides, extraManaged))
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
        } catch (e: Exception) {
            ""
        }
    }

    private fun stopCoreProc() {
        val pid = corePid
        corePid = 0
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
            var grp: JSONObject? = null
            for (i in 0 until snapGroups.length()) {
                val g = snapGroups.optJSONObject(i) ?: continue
                if (g.optString("name") == gname) {
                    grp = g
                    break
                }
            }
            if (grp == null || !grp.optBoolean("selectable")) continue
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
        stopCoreProc()
        wantCore = false
        val bin = File(appContext.applicationInfo.nativeLibraryDir, "libmihomo.so")
        if (!bin.exists()) return "缺少内核文件"
        val err = buildRuntimeConfig()
        if (err != null) return err
        copyGeodata()
        val cfgFile = File(runtimeDir, "config.yaml")
        val logFile = File(logsDir, "core.log")
        if (logFile.length() > 5 * 1024 * 1024) {
            val bak = File(logsDir, "core.log.1")
            bak.delete()
            logFile.renameTo(bak)
        }
        val argv = arrayOf(bin.absolutePath, "-d", runtimeDir.absolutePath, "-f", cfgFile.absolutePath)
        val pid = try {
            Native.launchCore(if (hasTunFd()) tunFd else -1, bin.absolutePath, runtimeDir.absolutePath, argv, logFile.absolutePath)
        } catch (e: Throwable) {
            return "内核启动失败: ${e.message}"
        }
        if (pid <= 0) return "内核启动失败: fork 错误 $pid"
        corePid = pid
        val deadline = System.currentTimeMillis() + 10000
        var ready = false
        while (System.currentTimeMillis() < deadline) {
            if (Native.isAlive(pid) == 0) break
            try {
                val v = api("GET", "/version", null, 600)
                coreVersion = v.optString("version", "")
                ready = true
                break
            } catch (_: Exception) {
                try {
                    Thread.sleep(150)
                } catch (_: InterruptedException) {
                }
            }
        }
        if (!ready) {
            val tail = tailCoreLog()
            stopCoreProc()
            return "内核启动失败" + (if (tail.isNotEmpty()) "：$tail" else "")
        }
        coreAlive = true
        wantCore = true
        coreHasTun = hasTunFd()
        lastUp = -1
        lastDown = -1
        lastTick = 0
        refreshProxies()
        applySelected(activeItem())
        Log.i(TAG, "内核已启动 version=$coreVersion mixed=${settings.optInt("mixed_port")} tun=$coreHasTun")
        return null
    }

    fun restartCore(): JSONObject {
        synchronized(lock) {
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

    private fun tick() {
        synchronized(lock) {
            val pid = corePid
            if (wantCore && pid > 0 && Native.isAlive(pid) == 0) {
                Log.w(TAG, "内核异常退出，自动重启")
                coreAlive = false
                val now = System.currentTimeMillis()
                if (now - lastRestartAt < 1500) return
                lastRestartAt = now
                val err = startCoreLocked()
                if (err != null) Log.e(TAG, "内核自动重启失败: $err")
                return
            }
            val running = wantCore && pid > 0 && Native.isAlive(pid) != 0 && coreAlive
            if (!running) {
                coreAlive = false
                resetRuntimeStats()
                return
            }
            val c = try {
                api("GET", "/connections", null, 1200)
            } catch (e: Exception) {
                pts.addLast(listOf(0, 0))
                while (pts.size > 60) pts.removeFirst()
                traffic.put("up_rate", 0.0).put("down_rate", 0.0)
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
            lastUp = up
            lastDown = down
            lastTick = nowT
            traffic.put("up", up).put("down", down).put("up_rate", ur).put("down_rate", dr)
            pts.addLast(listOf(Math.round(ur).toInt(), Math.round(dr).toInt()))
            while (pts.size > 60) pts.removeFirst()
            refreshProxies()
        }
        // 订阅下载可能耗时数十秒，必须在锁外执行，避免阻塞界面桥接调用
        maybeAutoUpdate()
    }

    private fun maybeAutoUpdate() {
        val now = System.currentTimeMillis()
        if (now - lastAutoCheck < 1800_000L) return
        lastAutoCheck = now
        if (!settings.optBoolean("auto_update", true)) return
        val item = activeItem() ?: return
        if (item.optString("source") != "url" || item.optString("url").isEmpty()) return
        if (now / 1000.0 - item.optDouble("updated_at", 0.0) < AUTO_UPDATE_INTERVAL) return
        try {
            updateProfile(pid = item.optString("id"))
        } catch (e: Exception) {
            Log.w(TAG, "自动更新订阅失败: ${e.message}")
        }
    }

    private fun startSampler() {
        if (!samplerStarted.compareAndSet(false, true)) return
        val t = Thread({
            while (true) {
                val t0 = System.currentTimeMillis()
                try {
                    tick()
                } catch (e: Exception) {
                    Log.d(TAG, "sampler 异常: ${e.message}")
                }
                val spent = System.currentTimeMillis() - t0
                try {
                    Thread.sleep(maxOf(200L, 1000L - spent))
                } catch (_: InterruptedException) {
                }
            }
        }, "clash-sampler")
        t.isDaemon = true
        t.start()
    }

    fun startup() {
        copyGeodata()
        synchronized(lock) {
            if (activeItem() != null) {
                val err = startCoreLocked()
                if (err != null) Log.e(TAG, "启动时内核启动失败: $err")
            }
        }
        startSampler()
    }

    // ---------------- VPN hooks ----------------

    fun onVpnEstablished(fd: Int) {
        vpnActive = true
        tunFd = fd
        Thread({
            synchronized(lock) {
                if (activeItem() != null) {
                    val err = startCoreLocked()
                    if (err != null) Log.e(TAG, "VPN 启动后内核切换 TUN 失败: $err")
                }
            }
        }, "vpn-core-up").start()
    }

    fun onVpnStopped() {
        vpnActive = false
        Thread({
            synchronized(lock) {
                if (activeItem() != null) {
                    val err = startCoreLocked()
                    if (err != null) Log.e(TAG, "VPN 关闭后内核恢复失败: $err")
                }
                val fd = tunFd
                tunFd = -1
                if (fd >= 3) {
                    try {
                        Native.closeFd(fd)
                    } catch (_: Exception) {
                    }
                }
            }
        }, "vpn-core-down").start()
    }

    // ---------------- state / proxies ----------------

    fun getState(): JSONObject {
        synchronized(lock) {
            val st = settings
            val groups = snapGroups
            var cur: JSONObject? = null
            var grp: JSONObject? = null
            for (i in 0 until groups.length()) {
                val g = groups.optJSONObject(i) ?: continue
                if (g.optBoolean("selectable")) {
                    grp = g
                    break
                }
                if (grp == null) grp = g
            }
            if (grp != null && !grp.isNull("now")) {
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
                cur = JSONObject()
                    .put("group", grp.optString("name"))
                    .put("name", now)
                    .put("type", it?.optString("type", "") ?: "")
                    .put("delay", delay)
            }
            var profile: Any = JSONObject.NULL
            val item = activeItem()
            if (item != null) {
                val p = JSONObject()
                p.put("id", item.optString("id"))
                p.put("name", item.optString("name"))
                p.put("source", item.optString("source", "file"))
                p.put("node_count", item.optInt("node_count", 0))
                p.put("rule_count", item.optInt("rule_count", 0))
                p.put("group_count", item.optInt("group_count", 0))
                p.put("groups", item.optJSONArray("groups") ?: JSONArray())
                p.put("updated_at", item.optLong("updated_at", 0))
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
                .put("core_running", running)
                .put("core_version", if (running) coreVersion else "")
                .put("mode", st.optString("mode", "rule"))
                .put("system_proxy", vpnActive)
                .put("mixed_port", st.optInt("mixed_port", 7897))
                .put("profile", profile)
                .put("current_node", cur ?: JSONObject.NULL)
                .put("traffic", tr)
                .put("conn_count", statConn)
                .put("tcp", statTcp)
                .put("udp", statUdp)
                .put("platform", "android")
                .put(
                    "settings", JSONObject()
                        .put("allow_lan", st.optBoolean("allow_lan", false))
                        .put("auto_start", false)
                        .put("close_to_tray", true)
                        .put("start_hidden", false)
                        .put("auto_update", st.optBoolean("auto_update", true))
                        .put("simple_rules", st.optBoolean("simple_rules", false))
                        .put("data_dir", dataDir.absolutePath)
                )
        }
    }

    fun getProxies(): JSONObject {
        if (snapGroups.length() == 0 && coreAlive) refreshProxies()
        val groups = JSONArray()
        for (i in 0 until snapGroups.length()) {
            val g = snapGroups.optJSONObject(i) ?: continue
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
                )
            }
            groups.put(
                JSONObject()
                    .put("name", g.optString("name"))
                    .put("type", g.optString("type", ""))
                    .put("selectable", g.optBoolean("selectable"))
                    .put("now", nullIfMissing(g, "now"))
                    .put("items", items)
            )
        }
        return JSONObject().put("groups", groups)
    }

    private fun findGroup(name: String): JSONObject? {
        for (i in 0 until snapGroups.length()) {
            val g = snapGroups.optJSONObject(i) ?: continue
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
            api("PUT", "/proxies/${enc(group)}", JSONObject().put("name", name))
            refreshProxies()
            return JSONObject().put("ok", true)
        } catch (e: Exception) {
            return err("切换失败: ${e.message}")
        }
    }

    private fun testOne(name: String): Int {
        return try {
            val q = "timeout=3000&url=${enc(DELAY_URL)}"
            val r = api("GET", "/proxies/${enc(name)}/delay?$q", null, 4500)
            r.optInt("delay", 0)
        } catch (_: Exception) {
            0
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
            val pool = Executors.newFixedThreadPool(8)
            try {
                val futs = names.map { n -> pool.submit<Pair<String, Int>> { n to testOne(n) } }
                for (f in futs) {
                    val (n, d) = f.get()
                    delays.put(n, d)
                }
            } finally {
                pool.shutdownNow()
            }
            refreshProxies()
            return JSONObject().put("ok", true).put("delays", delays)
        } catch (e: Exception) {
            return err("测速失败: ${e.message}")
        }
    }

    fun setMode(mode: String): JSONObject {
        if (!MODES.contains(mode)) return err("无效的模式")
        try {
            if (!coreAlive) return err("内核未运行")
            apiPatch("/configs", JSONObject().put("mode", mode))
            settings.put("mode", mode)
            saveSettings()
            return JSONObject().put("ok", true)
        } catch (e: Exception) {
            return err("切换模式失败: ${e.message}")
        }
    }

    fun getConnections(): JSONObject {
        if (!coreAlive) {
            return JSONObject().put("connections", JSONArray()).put("downloadTotal", 0).put("uploadTotal", 0)
        }
        return try {
            val r = api("GET", "/connections", null, 2000)
            JSONObject()
                .put("connections", r.optJSONArray("connections") ?: JSONArray())
                .put("downloadTotal", r.optLong("downloadTotal", 0))
                .put("uploadTotal", r.optLong("uploadTotal", 0))
        } catch (e: Exception) {
            JSONObject().put("connections", JSONArray()).put("downloadTotal", 0).put("uploadTotal", 0)
        }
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
        } catch (e: Exception) {
            JSONObject().put("rules", JSONArray())
        }
    }

    // ---------------- vpn on/off ----------------

    fun setSystemProxy(on: Boolean): JSONObject {
        val act = MainActivity.current ?: return err("界面不可用")
        if (on) {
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
            act.stopVpn()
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

    private fun portFree(port: Int): Boolean {
        return try {
            ServerSocket().use { s ->
                s.bind(InetSocketAddress("127.0.0.1", port))
                true
            }
        } catch (e: Exception) {
            false
        }
    }

    fun setPort(port: Int): JSONObject {
        if (port !in 1024..65535) return err("端口需在 1024 ~ 65535 之间")
        synchronized(lock) {
            val old = settings.optInt("mixed_port", 7897)
            if (port != old && !portFree(port)) return err("端口 $port 已被占用")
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

    fun setSetting(key: String, value: Boolean): JSONObject {
        if (key !in setOf("allow_lan", "auto_start", "auto_update", "close_to_tray", "start_hidden", "simple_rules")) {
            return err("未知设置项")
        }
        synchronized(lock) {
            settings.put(key, value)
            saveSettings()
            if ((key == "allow_lan" || key == "simple_rules") && activeItem() != null) {
                val e = startCoreLocked()
                if (e != null) return err(e)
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

    private fun download(url: String): Pair<String, String> {
        var cur = url
        var hops = 0
        while (true) {
            val conn = URL(cur).openConnection() as HttpURLConnection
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
                        cur = URL(URL(cur), loc).toString()
                        hops++
                        continue
                    }
                    throw RuntimeException("重定向过多")
                }
                if (code !in 200..299) throw RuntimeException("HTTP $code")
                val cd = conn.getHeaderField("Content-Disposition") ?: ""
                val input = conn.inputStream
                val bytes = input.use { readLimited(it, 8 * 1024 * 1024) }
                if (bytes.size > 8 * 1024 * 1024) throw RuntimeException("订阅内容超过 8MB 上限")
                return String(bytes, Charsets.UTF_8) to cd
            } finally {
                try {
                    conn.disconnect()
                } catch (_: Exception) {
                }
            }
        }
    }

    private fun addProfile(
        name: String, source: String, url: String, text: String, stats: JSONObject, selected: JSONObject? = null
    ): JSONObject {
        synchronized(lock) {
            val pid = UUID.randomUUID().toString().replace("-", "").substring(0, 8)
            val fname = "$pid.yaml"
            File(profilesDir, fname).writeText(text)
            val item = JSONObject()
                .put("id", pid).put("name", name).put("source", source).put("url", url)
                .put("file", fname).put("updated_at", nowSec())
            val keys = stats.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                item.put(k, stats.get(k))
            }
            if (selected != null) item.put("selected", selected)
            index.getJSONArray("items").put(item)
            index.put("active", pid)
            saveIndex()
            val err = startCoreLocked()
            if (err != null) return err(err)
            return JSONObject().put("ok", true).put("id", pid)
        }
    }

    fun importProfileUrl(urlIn: String, nameIn: String): JSONObject {
        val url = urlIn.trim()
        if (!Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(url)) {
            return err("订阅链接需以 http:// 或 https:// 开头")
        }
        val (raw, cd) = try {
            download(url)
        } catch (e: Exception) {
            return err("下载订阅失败: ${e.message ?: e.javaClass.simpleName}")
        }
        val (text, stats) = try {
            parseProfileText(raw)
        } catch (e: Exception) {
            return err(e.message ?: "不是有效的 Clash 订阅")
        }
        var name = nameIn.trim()
        if (name.isEmpty()) name = nameFromCd(cd)
        if (name.isEmpty()) {
            name = try {
                URL(url).host ?: "订阅"
            } catch (e: Exception) {
                "订阅"
            }
        }
        if (name.isEmpty()) name = "订阅"
        return addProfile(name.take(64), "url", url, text, stats)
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

    fun updateProfile(pid: String): JSONObject {
        val item = findItem(pid) ?: return err("订阅不存在")
        if (item.optString("source") != "url" || item.optString("url").isEmpty()) {
            return err("本地文件订阅无法在线更新，请重新导入")
        }
        val (raw, _) = try {
            download(item.optString("url"))
        } catch (e: Exception) {
            return err("下载订阅失败: ${e.message ?: e.javaClass.simpleName}")
        }
        val (text, stats) = try {
            parseProfileText(raw)
        } catch (e: Exception) {
            return err(e.message ?: "不是有效的 Clash 订阅")
        }
        synchronized(lock) {
            val cur = findItem(pid) ?: return err("订阅不存在")
            File(profilesDir, cur.optString("file")).writeText(text)
            val keys = stats.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                cur.put(k, stats.get(k))
            }
            cur.put("updated_at", nowSec())
            saveIndex()
            if (activeId() == pid) {
                val e = startCoreLocked()
                if (e != null) return err(e)
            }
            return JSONObject().put("ok", true)
        }
    }

    fun selectProfile(pid: String): JSONObject {
        synchronized(lock) {
            findItem(pid) ?: return err("订阅不存在")
            val old = if (index.isNull("active")) JSONObject.NULL else index.get("active")
            index.put("active", pid)
            saveIndex()
            val e = startCoreLocked()
            if (e != null) {
                index.put("active", old)
                saveIndex()
                return err(e)
            }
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
                    // 没有内核接收时不能让 TUN 继续接管流量，否则整机断网
                    if (vpnActive) MainActivity.current?.stopVpn()
                }
            }
            return JSONObject().put("ok", true)
        }
    }

    fun getProfiles(): JSONObject {
        val aid = activeId()
        val out = JSONArray()
        val items = index.optJSONArray("items") ?: JSONArray()
        for (i in 0 until items.length()) {
            val it = items.optJSONObject(i) ?: continue
            out.put(
                JSONObject()
                    .put("id", it.optString("id"))
                    .put("name", it.optString("name"))
                    .put("source", it.optString("source", "file"))
                    .put("url", it.optString("url", ""))
                    .put("node_count", it.optInt("node_count", 0))
                    .put("rule_count", it.optInt("rule_count", 0))
                    .put("updated_at", it.optLong("updated_at", 0))
                    .put("active", it.optString("id") == aid)
            )
        }
        return JSONObject().put("profiles", out)
    }

    private fun err(msg: String): JSONObject = JSONObject().put("ok", false).put("error", msg)
}
