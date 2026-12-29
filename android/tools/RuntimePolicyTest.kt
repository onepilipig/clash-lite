package com.clashlite.app

import java.io.FileOutputStream
import java.nio.file.Files

// 与 RuntimePolicy.kt 和 LocalBackup.kt 一起编译，在 JVM 上运行，无需设备。
fun main() {
    val watch = LinkWatch()
    watch.reset(0)
    val stale = watch.epoch
    watch.pause("offline")
    check(!watch.result(stale, 2000, true, true, true) && watch.status == "offline")
    watch.invalidate(3000)
    fun probe(at:Long, ok:Boolean = false, visible:Boolean = true, auto:Boolean = true) =
        watch.result(watch.epoch,at,ok,visible,auto)
    check(!probe(5000) && watch.due == 17000L)
    check(probe(17000) && watch.status == "recovering")
    check(!probe(22000) && !probe(34000))
    check(!probe(94000) && probe(154000))
    check(!probe(159000) && !probe(171000) && !probe(281000))
    check(probe(1100000))
    watch.reset(0)
    check(!probe(2000,true) && watch.due == 122000L)
    check(!probe(122000,true,false) && watch.due == 722000L)
    check(!probe(722000) && !probe(734000,auto=false) && watch.status == "failed")
    watch.invalidate(735000)
    check(!probe(737000) && !probe(749000,true) && watch.status == "ok")
    val group = mapOf("name" to "Example", "type" to "select")
    for (name in listOf("DIRECT","REJECT","Missing","PASS")) {
        val profile = mapOf("proxy-groups" to listOf(group),"rules" to listOf("MATCH,$name"))
        check(defaultTarget(profile,false) == null)
        check(defaultTarget(profile,true) == "Example")
    }
    check(defaultTarget(mapOf("proxies" to listOf(mapOf("type" to "direct","name" to "Bypass"))),true) == null)
    val baseRules = listOf("DOMAIN-SUFFIX,google.com,DIRECT","GEOIP,CN,DIRECT","MATCH,Example")
    val filled = withPlayRoutes(baseRules,"Example")
    check(filled.first() == baseRules.first() && filled.takeLast(2) == baseRules.takeLast(2))
    check("DOMAIN-SUFFIX,gvt1.com,Example" in filled && "DOMAIN-SUFFIX,play.google.com,Example" !in filled)
    check(withPlayRoutes(baseRules,null) == baseRules && withPlayRoutes(baseRules,"DIRECT") == baseRules)
    check(withPlayRoutes(filled,"Example") == filled)
    println("PASS: health epochs, cooldowns, offline, manual controls, proxy targets and Play rules")
    val cn = "DOMAIN-SUFFIX,cn,DIRECT"
    val api = "DOMAIN-SUFFIX,googleapis.cn,Example"
    val old = listOf(cn,"GEOSITE,cn,DIRECT","GEOIP,CN,DIRECT","MATCH,Example")
    val enhanced = withPlayRoutes(old,"Example")
    check(enhanced.first() == api && enhanced[1] == cn)
    check(withPlayRoutes(enhanced,"Example") == enhanced)
    for (explicit in listOf("DOMAIN-SUFFIX,googleapis.cn,DIRECT","DOMAIN,services.googleapis.cn,REJECT")) {
        val custom = withPlayRoutes(listOf(explicit)+old,"Example")
        check(custom.first() == explicit && api !in custom)
    }
    check(newestAndroidVersion(listOf("ClashLite-v2.0.0.exe","ClashLite-Core-v1.19.35.apk",
        "ClashLite-Android.apk","ClashLite-Android-v1.5.0-beta.apk")) == null)
    check(newestAndroidVersion(listOf("ClashLite-Android-v1.9.9.apk","ClashLite-Android-v1.10.1.apk",
        "ClashLite-Android-v1.1.4.apk")) == "1.10.1")
    check(appVersionCode("v1.1.5") > appVersionCode("1.1.4"))
    println("PASS: Play .cn priority, explicit exceptions, Android release assets")
    val douyin = "com.ss.android.ugc.aweme"
    val lite = "com.ss.android.ugc.aweme.lite"
    val play = "com.android.vending"
    val unrelated = listOf(play,"com.google.android.youtube","com.openai.chatgpt","com.zhiliaoapp.musically",douyin+".other")
    val manual = listOf(douyin,play)
    check(effectiveApps("all", manual, unrelated) == ("all" to emptyList<String>()))
    check(effectiveApps("all", manual, listOf(douyin,lite,douyin)) == ("blacklist" to listOf(douyin,lite)))
    check(effectiveApps("blacklist", manual, listOf(douyin,lite)).second == listOf(douyin,play,lite))
    check(effectiveApps("whitelist", manual, listOf(douyin)) == ("whitelist" to listOf(play)))
    check(effectiveApps("whitelist", listOf(douyin), listOf(douyin)).second.isEmpty())
    for (mode in listOf("blacklist","whitelist")) check(effectiveApps(mode, manual, emptyList()) == mode to manual)
    println("PASS: Android app bypass, exact match, priority, deduplication and restore")
    val sample = "12:22:33 level=warning DNS timeout https://example.invalid?token=private private-key: SAMPLE 192.0.2.10"
    check(privateLog(sample) == "12:22:33 WARN 连接超时")
    val password = "backup-test-only"
    val cipher = LocalBackup.transform(sample.toByteArray(), password, true)
    check(!cipher.contentEquals(LocalBackup.transform(sample.toByteArray(), password, true)))
    check(LocalBackup.transform(cipher, password, false).contentEquals(sample.toByteArray()))
    check(runCatching { LocalBackup.transform(cipher, password + "x", false) }.isFailure)
    cipher[cipher.lastIndex] = (cipher.last().toInt() xor 1).toByte()
    check(runCatching { LocalBackup.transform(cipher, password, false) }.isFailure)
    check(runCatching { LocalBackup.transform(byteArrayOf(), password, false) }.isFailure)
    var current = "rule"
    var restores = 0
    for (next in listOf("global", "direct", "rule", "direct", "global", "rule")) {
        check(switchModeVerified(current, next, { current = it; true }, { error("unexpected recovery") }) == null)
        check(current == next)
    }
    check(switchModeVerified(current, current, { error("unexpected reload") }, { false }) == null)
    check(switchModeVerified(current, "direct", { false }, { restores++; true })!!.contains("已恢复"))
    check(switchModeVerified(current, "global", { throw java.io.IOException() }, { restores++; true }) != null)
    check(restores == 2 && current == "rule")
    check(switchModeVerified(current, "global", { false }, { false })!!.contains("恢复失败"))
    println("PASS: global, direct, rule, no-op, timeout, reset and rollback")
    check(!validAppSelection("whitelist", 0))
    check(validAppSelection("whitelist", 1))
    check(validAppSelection("blacklist", 0))
    for (value in listOf("https://", "https://:443", "https://host:bad", "https://host:65536",
        "https://host:0", "https://host:", "https://bad host/", "https://[bad")) {
        check(!validSubscriptionUrl(value))
    }
    check(validSubscriptionUrl("https://example.org/a?key=x%2Fy"))
    check(validSubscriptionUrl("http://[::1]:8080/list"))
    val origin = "https://example.com/start"
    check(safeRedirect(origin, "/file") == "https://example.com/file")
    for (location in listOf("http://example.com/", "file:///invalid", "https://user@example.com/")) {
        check(runCatching { safeRedirect(origin, location) }.isFailure)
    }
    val slot = RequestSlot<Boolean>()
    val first = checkNotNull(slot.begin())
    check(slot.begin() == null && slot.await(first, 0) == null)
    val retry = checkNotNull(slot.begin())
    check(!slot.complete(first, true) && slot.active(retry))
    check(slot.complete(retry, false) && !slot.complete(retry, true))
    check(slot.await(retry, 0) == false)
    val destroyed = checkNotNull(slot.begin())
    slot.close()
    check(!slot.complete(destroyed, true) && slot.begin() == null)
    check(slot.await(destroyed, 0) == null)
    val policy = RestartPolicy()
    var now = 0L
    for (delay in listOf(1500, 3000, 6000, 12000, 24000)) {
        check(policy.ready(now))
        policy.attempted(now)
        now += delay
        check(!policy.ready(now - 1))
    }
    check(policy.exhausted && !policy.ready(Long.MAX_VALUE))
    policy.reset()
    check(policy.ready(0))

    val dir = Files.createTempDirectory("clash-test").toFile()
    val file = dir.resolve("core.log")
    val backup = dir.resolve("core.log.1")
    try {
        FileOutputStream(file, true).use { stream ->
            stream.write(1)
            rotateLog(file)
            check(!backup.exists())
            stream.write(ByteArray(6 shl 20))
            rotateLog(file)
            check(backup.length() == 5L shl 20)
            stream.write(2)
            check(file.readBytes().contentEquals(byteArrayOf(2)))
        }
    } finally {
        file.delete()
        backup.delete()
        dir.delete()
    }
    println("PASS: backoff, exhaustion, reset, rotation, continued append")
}
