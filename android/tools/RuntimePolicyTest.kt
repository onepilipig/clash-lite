package com.clashlite.app

import java.io.FileOutputStream
import java.nio.file.Files

// 用 kotlinc 与 RuntimePolicy.kt 一起编译，在 JVM 上运行，无需设备。
fun main() {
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
