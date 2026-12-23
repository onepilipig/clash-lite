#include <jni.h>
#include <unistd.h>
#include <fcntl.h>
#include <errno.h>
#include <stdlib.h>
#include <string.h>
#include <signal.h>
#include <sys/wait.h>
#include <sys/types.h>

JNIEXPORT jint JNICALL
Java_com_clashlite_app_Native_dupToFreeFd(JNIEnv *env, jclass cls, jint fd, jint minFd) {
    (void) env; (void) cls;
    if (fd < 0) return -1;
    /* 保持 FD_CLOEXEC，防止被无关子进程意外继承；仅在 launchCore 子进程 execv 前清除 */
    int n = fcntl(fd, F_DUPFD_CLOEXEC, minFd > 0 ? minFd : 0);
    if (n < 0) {
        /* 若进程打开句柄限制较低，退回从 3 开始分配 */
        n = fcntl(fd, F_DUPFD_CLOEXEC, 3);
    }
    return n;
}

JNIEXPORT void JNICALL
Java_com_clashlite_app_Native_closeFd(JNIEnv *env, jclass cls, jint fd) {
    (void) env; (void) cls;
    if (fd >= 0) close(fd);
}

JNIEXPORT jint JNICALL
Java_com_clashlite_app_Native_launchCore(JNIEnv *env, jclass cls, jint tunFd,
                                         jstring binPath, jstring workDir,
                                         jobjectArray argv, jstring logPath) {
    (void) cls;
    if (!binPath || !workDir || !argv || !logPath) return -EINVAL;
    int argc = (*env)->GetArrayLength(env, argv);
    if (argc <= 0) return -EINVAL;

    const char *bin = (*env)->GetStringUTFChars(env, binPath, NULL);
    const char *work = (*env)->GetStringUTFChars(env, workDir, NULL);
    const char *log = (*env)->GetStringUTFChars(env, logPath, NULL);
    if (!bin || !work || !log) {
        if (bin) (*env)->ReleaseStringUTFChars(env, binPath, bin);
        if (work) (*env)->ReleaseStringUTFChars(env, workDir, work);
        if (log) (*env)->ReleaseStringUTFChars(env, logPath, log);
        return -ENOMEM;
    }

    char **args = (char **) calloc((size_t) argc + 1, sizeof(char *));
    if (!args) {
        (*env)->ReleaseStringUTFChars(env, binPath, bin);
        (*env)->ReleaseStringUTFChars(env, workDir, work);
        (*env)->ReleaseStringUTFChars(env, logPath, log);
        return -ENOMEM;
    }
    for (int i = 0; i < argc; i++) {
        jstring js = (jstring) (*env)->GetObjectArrayElement(env, argv, i);
        const char *s = js ? (*env)->GetStringUTFChars(env, js, NULL) : NULL;
        args[i] = strdup(s ? s : "");
        if (s) (*env)->ReleaseStringUTFChars(env, js, s);
        if (js) (*env)->DeleteLocalRef(env, js);
        if (!args[i]) {
            for (int j = 0; j <= i; j++) free(args[j]);
            free(args);
            (*env)->ReleaseStringUTFChars(env, binPath, bin);
            (*env)->ReleaseStringUTFChars(env, workDir, work);
            (*env)->ReleaseStringUTFChars(env, logPath, log);
            return -ENOMEM;
        }
    }
    args[argc] = NULL;

    /* 在 fork 前读取最大 fd 上限，避免在子进程中调用非 async-signal-safe 函数 */
    long openMax = sysconf(_SC_OPEN_MAX);
    int closeLimit = 4096;
    if (openMax > 4096) {
        closeLimit = openMax > 65536 ? 65536 : (int) openMax;
    }

    pid_t pid = fork();
    if (pid == 0) {
        /* child: only async-signal-safe calls below */
        int keep = -1;
        if (tunFd >= 3) {
            fcntl(tunFd, F_SETFD, 0);
            keep = tunFd;
        }
        int devnull = open("/dev/null", O_RDONLY);
        if (devnull >= 0) {
            dup2(devnull, 0);
            if (devnull > 2) close(devnull);
        }
        int lf = open(log, O_WRONLY | O_CREAT | O_APPEND, 0644);
        if (lf >= 0) {
            dup2(lf, 1);
            dup2(lf, 2);
            if (lf > 2) close(lf);
        }
        for (int fd = 3; fd < closeLimit; fd++) {
            if (fd == keep) continue;
            close(fd);
        }
        if (chdir(work) != 0) _exit(127);
        execv(bin, args);
        _exit(127);
    }

    int err = errno;
    for (int i = 0; i < argc; i++) free(args[i]);
    free(args);
    (*env)->ReleaseStringUTFChars(env, binPath, bin);
    (*env)->ReleaseStringUTFChars(env, workDir, work);
    (*env)->ReleaseStringUTFChars(env, logPath, log);
    if (pid < 0) return -err;
    return (jint) pid;
}

JNIEXPORT jint JNICALL
Java_com_clashlite_app_Native_killPid(JNIEnv *env, jclass cls, jint pid, jint sig) {
    (void) env; (void) cls;
    if (pid <= 0) return -1;
    return kill((pid_t) pid, sig) == 0 ? 0 : -errno;
}

JNIEXPORT jint JNICALL
Java_com_clashlite_app_Native_isAlive(JNIEnv *env, jclass cls, jint pid) {
    (void) env; (void) cls;
    if (pid <= 0) return 0;
    int status = 0;
    pid_t r = waitpid((pid_t) pid, &status, WNOHANG);
    if (r == (pid_t) pid) return 0;
    if (kill((pid_t) pid, 0) == 0) return 1;
    return errno == EPERM ? 1 : 0;
}
