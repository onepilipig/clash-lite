package com.clashlite.app

import android.content.Context
import android.os.Build
import android.os.SystemClock.elapsedRealtime
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.URL

internal object MobileTools {
    fun owner(ctx: Context, x: JSONObject): String {
        if (Build.VERSION.SDK_INT < 29) return ""
        return runCatching {
            val m = x.getJSONObject("metadata")
            fun address(prefix: String) = InetSocketAddress(
                android.net.InetAddresses.parseNumericAddress(m.getString(prefix + "IP")), m.getInt(prefix + "Port"))
            val uid = ctx.getSystemService(android.net.ConnectivityManager::class.java)
                .getConnectionOwnerUid(if (m.getString("network") == "udp") 17 else 6, address("source"), address("destination"))
            if (uid < 0) return ""
            val pm = ctx.packageManager
            val pkg = pm.getPackagesForUid(uid)?.singleOrNull() ?: return ""
            pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString().take(64)
        }.getOrDefault("")
    }

    // Force a fresh HTTPS connection through the active mixed port, with no redirects.
    fun checkPath(port: Int): Boolean {
        val proxy = Proxy(Proxy.Type.HTTP, InetSocketAddress("127.0.0.1", port))
        return listOf("https://www.gstatic.com/generate_204","https://cp.cloudflare.com/generate_204").any { url ->
            runCatching {
                val conn = URL(url).openConnection(proxy) as HttpURLConnection
                try {
                    conn.connectTimeout = 4000
                    conn.readTimeout = 4000
                    conn.useCaches = false
                    conn.instanceFollowRedirects = false
                    conn.setRequestProperty("Connection","close")
                    conn.responseCode == 204
                } finally { conn.disconnect() }
            }.getOrDefault(false)
        }
    }

    fun diagnose(name: String): JSONObject {
        val out = JSONObject()
        val state = Core.getState()
        val port = state.getInt("mixed_port")
        if (name == "dns") {
            val start = elapsedRealtime()
            val ok = runCatching { java.net.InetAddress.getAllByName("www.baidu.com").isNotEmpty() }.getOrDefault(false)
            return out.put("pass", ok).put("ms", elapsedRealtime() - start)
        }
        if (name == "node") {
            val node = state.optJSONObject("current_node")?.optString("name").orEmpty()
            val delay = if (node.isBlank()) 0 else Core.testNodeDelay(node).optInt("delay")
            return out.put("pass", delay > 0).put("ms", delay)
        }
        val url = when (name) {
            "cn" -> "https://www.baidu.com/"
            "web" -> "https://www.gstatic.com/generate_204"
            "play" -> "https://dl.google.com/android/repository/repository2-1.xml"
            "ip" -> "https://api.ipify.org"
            else -> return out.put("ok",false)
        }
        if (name != "cn" && !state.getBoolean("core_running")) return out.put("pass",false)
        val proxy = if (name == "cn") Proxy.NO_PROXY else Proxy(Proxy.Type.HTTP, InetSocketAddress("127.0.0.1", port))
        val start = elapsedRealtime()
        val conn = URL(url).openConnection(proxy) as HttpURLConnection
        try {
            conn.connectTimeout = 5000
            conn.readTimeout = 5000
            conn.instanceFollowRedirects = false
            conn.useCaches = false
            if (name == "play") conn.setRequestProperty("Range", "bytes=0-2047")
            val code = conn.responseCode
            val pass = if (name == "web") code == 204 else code in 200..299
            if (name == "ip" && pass) {
                val ip = String(conn.inputStream.use { Core.readLimited(it, 64) }).trim()
                if (ip.matches(Regex("[0-9a-fA-F:.]{3,45}"))) out.put("ip", ip)
            } else if (name == "play" && pass && conn.inputStream.use { it.read() } < 0) return out.put("pass", false)
            return out.put("pass", pass).put("ms", elapsedRealtime() - start).put("code", code)
        } catch (_: Exception) {
            return out.put("pass", false)
        } finally { conn.disconnect() }
    }
}
