package com.clashlite.app

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** 只运行系统安装并与宿主签名匹配的内核包，不执行下载目录中的裸文件。 */
internal object CorePack {
    const val BUNDLED = "v1.19.35"
    private const val ID = "com.clashlite.core"
    private const val REPO = "onepilipig/clash-lite"
    private val tag = Regex("""v(\d{1,3})\.(\d{1,3})\.(\d{1,3})""")
    private fun number(v: String) = tag.matchEntire(v)?.groupValues?.drop(1)
        ?.fold(0) { n, part -> n * 1000 + part.toInt() } ?: -1

    fun installed(ctx: Context): Pair<String, File>? {
        val pm = ctx.packageManager
        val info = try { pm.getPackageInfo(ID, 0) } catch (_: PackageManager.NameNotFoundException) { return null }
        check(pm.checkSignatures(ctx.packageName, ID) == PackageManager.SIGNATURE_MATCH) { "内核包签名不匹配" }
        val version = "v${info.versionName}"
        check(number(version) >= number(BUNDLED)) { "独立内核包已过期" }
        val exe = File(info.applicationInfo!!.nativeLibraryDir, "libmihomo.so")
        check(exe.isFile && exe.canExecute()) { "独立内核不可用，请检查设备架构" }
        return version to exe
    }

    fun checkUpdate(ctx: Context, current: String, download: (String, Int) -> ByteArray): JSONObject {
        val local = installed(ctx)?.first.orEmpty()
        val result = JSONObject().put("ok", true).put("installed", local)
        if (local.isNotEmpty() && local != current) return result
        val releases = JSONArray(String(download("https://api.github.com/repos/$REPO/releases?per_page=10", 4 shl 20)))
        var latest = current.ifEmpty { BUNDLED }
        for (i in 0 until releases.length()) {
            val release = releases.getJSONObject(i)
            if (release.optBoolean("draft") || release.optBoolean("prerelease")) continue
            val assets = release.getJSONArray("assets")
            for (j in 0 until assets.length()) {
                val asset = assets.getJSONObject(j)
                val v = asset.getString("name").removePrefix("ClashLite-Core-").removeSuffix(".apk")
                if (asset.getString("name") == "ClashLite-Core-$v.apk" && number(v) > number(latest)) {
                    latest = v
                    result.put("url", asset.getString("browser_download_url"))
                }
            }
        }
        return result.put("version", latest).put("available", result.has("url"))
    }

    fun download(ctx: Context, url: String): JSONObject {
        require(url.matches(Regex("""https://github\.com/$REPO/releases/download/[a-zA-Z0-9._-]+/ClashLite-Core-v\d+\.\d+\.\d+\.apk""")))
        ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        return JSONObject().put("ok", true)
    }
}
