// Linux-only, unprivileged launcher for the fixed PlantUML renderer. Fail closed.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <linux/landlock.h>
#include <seccomp.h>
#include <stdint.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#include <unistd.h>

#ifndef LANDLOCK_ACCESS_FS_TRUNCATE
#define LANDLOCK_ACCESS_FS_TRUNCATE (1ULL << 14)
#endif

#define READ_TREE (LANDLOCK_ACCESS_FS_READ_FILE | LANDLOCK_ACCESS_FS_READ_DIR)
#define TEMP_WRITE (LANDLOCK_ACCESS_FS_WRITE_FILE | LANDLOCK_ACCESS_FS_TRUNCATE | LANDLOCK_ACCESS_FS_REMOVE_DIR | LANDLOCK_ACCESS_FS_REMOVE_FILE | LANDLOCK_ACCESS_FS_MAKE_DIR | LANDLOCK_ACCESS_FS_MAKE_REG)

static int allow(int rule, const char *path, uint64_t access, int optional) {
    int fd = open(path, O_PATH | O_CLOEXEC);
    if (fd < 0) return optional && errno == ENOENT ? 0 : -1;
    struct landlock_path_beneath_attr entry = { .allowed_access = access, .parent_fd = fd };
    int result = (int)syscall(SYS_landlock_add_rule, rule, LANDLOCK_RULE_PATH_BENEATH, &entry, 0);
    close(fd);
    return result;
}

static int files(void) {
    if (syscall(SYS_landlock_create_ruleset, 0, 0, LANDLOCK_CREATE_RULESET_VERSION) < 3) return -1;
    // ABI 3 handles creation, removal, replacement, rename and truncation.
    struct landlock_ruleset_attr attr = { .handled_access_fs = (1ULL << 15) - 1 };
    int rule = (int)syscall(SYS_landlock_create_ruleset, &attr, sizeof(attr), 0);
    if (rule < 0) return -1;
    const char *trees[] = { "/etc/fonts", "/etc/java-17-openjdk", "/var/cache/fontconfig", 0 };
    const char *readables[] = { "/etc/ld.so.cache", "/etc/localtime", "/dev/urandom", "/dev/random", 0 };
    if (allow(rule, "/usr", READ_TREE | LANDLOCK_ACCESS_FS_EXECUTE, 0) != 0
        || allow(rule, ".", READ_TREE | TEMP_WRITE, 0) != 0
        || allow(rule, "/dev/null", LANDLOCK_ACCESS_FS_READ_FILE | LANDLOCK_ACCESS_FS_WRITE_FILE, 0) != 0) goto failure;
    for (int i = 0; trees[i]; i++) if (allow(rule, trees[i], READ_TREE, 1) != 0) goto failure;
    for (int i = 0; readables[i]; i++) if (allow(rule, readables[i], LANDLOCK_ACCESS_FS_READ_FILE, 1) != 0) goto failure;
    if (syscall(SYS_landlock_restrict_self, rule, 0) != 0) goto failure;
    close(rule);
    int probe = open("/etc/passwd", O_RDONLY | O_CLOEXEC);
    if (probe >= 0) { close(probe); return -1; }
    return errno == EACCES ? 0 : -1;
failure:
    close(rule);
    return -1;
}

static int network(void) {
    scmp_filter_ctx rules = seccomp_init(SCMP_ACT_ALLOW);
    if (!rules) return -1;
    const char *denied[] = { "socket", "connect", "accept", "accept4", "bind", "listen", "sendto", "sendmsg", "sendmmsg",
        "recvfrom", "recvmsg", "recvmmsg", "io_uring_setup", "io_uring_enter", "io_uring_register", "ptrace", "process_vm_readv", "process_vm_writev", 0 };
    for (int i = 0; denied[i]; i++) {
        int nr = seccomp_syscall_resolve_name(denied[i]);
        if (nr == __NR_SCMP_ERROR || seccomp_rule_add(rules, SCMP_ACT_ERRNO(EPERM), nr, 0) != 0) {
            seccomp_release(rules);
            return -1;
        }
    }
    // OpenJDK's file dispatcher needs an anonymous in-process UNIX pair, not a named socket or FD passing.
    if (seccomp_rule_add(rules, SCMP_ACT_ERRNO(EPERM), SCMP_SYS(socketpair), 1, SCMP_A0(SCMP_CMP_NE, AF_UNIX)) != 0) {
        seccomp_release(rules);
        return -1;
    }
    int result = seccomp_load(rules);
    seccomp_release(rules);
    if (result != 0) return -1;
    const int domains[] = { AF_INET, AF_INET6, AF_UNIX };
    for (unsigned i = 0; i < sizeof(domains) / sizeof(domains[0]); i++) {
        int fd = socket(domains[i], SOCK_STREAM, 0);
        if (fd >= 0 || errno != EPERM) { if (fd >= 0) close(fd); return -1; }
    }
    return 0;
}

int main(void) {
    const struct rlimit core = { 0, 0 }, cpu = { 4, 4 }, tempfile = { 8 * 1024 * 1024, 8 * 1024 * 1024 };
    const struct rlimit memory = { 2ULL * 1024 * 1024 * 1024, 2ULL * 1024 * 1024 * 1024 };
    if (setrlimit(RLIMIT_CORE, &core) || setrlimit(RLIMIT_CPU, &cpu) || setrlimit(RLIMIT_FSIZE, &tempfile) || setrlimit(RLIMIT_AS, &memory)
        || prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) || files() || network()) return 125;
    // No input controls process arguments, environment, working directory or executable.
    char *argv[] = { "/usr/bin/java", "-Xmx128m", "-XX:+UseSerialGC", "-XX:ActiveProcessorCount=1", "-Djava.awt.headless=true",
        "-Djava.io.tmpdir=.", "-Duser.home=.", "-DPLANTUML_SECURITY_PROFILE=SANDBOX", "-DPLANTUML_LIMIT_SIZE=2048",
        "-jar", "/usr/local/share/ai-harness/plantuml.jar", "-pipe", "-tpng", "-failfast2", "-nometadata", "-charset", "UTF-8", 0 };
    char *env[] = { "PATH=/usr/bin", "LANG=C.UTF-8", "HOME=.", "TMPDIR=.", "GRAPHVIZ_DOT=/usr/bin/dot", 0 };
    execve(argv[0], argv, env);
    return 125;
}
