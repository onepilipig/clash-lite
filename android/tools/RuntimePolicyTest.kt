package com.clashlite.app

import java.io.FileOutputStream
import java.nio.file.Files

// 用 kotlinc 与 RuntimePolicy.kt 一起编译，在 JVM 上运行，无需设备。
fun main() {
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
