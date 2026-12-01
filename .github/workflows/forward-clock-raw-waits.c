// Preloaded before libfaketime so PostgreSQL's wait calls reach the kernel unmodified.
//
// libfaketime wraps epoll_wait, ppoll and the sleep calls. With a non-zero offset its wrappers do
// not return when a signal arrives, so a SIGALRM-driven timeout (statement_timeout, lock_timeout,
// deadlock_timeout) never interrupts a waiting backend. The wait calls take relative timeouts, so
// they need no faked clock; everything that reads the time still goes through libfaketime.
#define _GNU_SOURCE
#include <errno.h>
#include <poll.h>
#include <signal.h>
#include <sys/epoll.h>
#include <sys/select.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>

int epoll_wait(int epfd, struct epoll_event *events, int maxevents, int timeout) {
  return (int)syscall(SYS_epoll_pwait, epfd, events, maxevents, timeout, NULL, 0);
}

int epoll_pwait(int epfd, struct epoll_event *events, int maxevents, int timeout,
                const sigset_t *sigmask) {
  return (int)syscall(SYS_epoll_pwait, epfd, events, maxevents, timeout, sigmask, 8);
}

int ppoll(struct pollfd *fds, nfds_t nfds, const struct timespec *timeout, const sigset_t *sigmask) {
  return (int)syscall(SYS_ppoll, fds, nfds, timeout, sigmask, 8);
}

int poll(struct pollfd *fds, nfds_t nfds, int timeout) {
  struct timespec ts;
  if (timeout >= 0) {
    ts.tv_sec = timeout / 1000;
    ts.tv_nsec = (long)(timeout % 1000) * 1000000L;
  }
  return (int)syscall(SYS_ppoll, fds, nfds, timeout >= 0 ? &ts : NULL, NULL, 8);
}

int nanosleep(const struct timespec *req, struct timespec *rem) {
  return (int)syscall(SYS_nanosleep, req, rem);
}

int clock_nanosleep(clockid_t clock_id, int flags, const struct timespec *req,
                    struct timespec *rem) {
  long rc = syscall(SYS_clock_nanosleep, clock_id, flags, req, rem);
  return rc < 0 ? errno : 0;
}
