package com.clashlite.app

object Native {
    init {
        System.loadLibrary("clashdup")
    }

    @JvmStatic
    external fun dupToFreeFd(fd: Int, minFd: Int): Int

    @JvmStatic
    external fun closeFd(fd: Int)

    @JvmStatic
    external fun launchCore(tunFd: Int, binPath: String, workDir: String, argv: Array<String>, logPath: String): Int

    @JvmStatic
    external fun killPid(pid: Int, sig: Int): Int

    @JvmStatic
    external fun isAlive(pid: Int): Int
}
