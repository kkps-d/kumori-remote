// Synthetic moving scene: Space toggles the corner used for input-to-frame
// measurements.
#define _POSIX_C_SOURCE 200809L
#include <X11/Xlib.h>
#include <X11/keysym.h>
#include <stdint.h>
#include <time.h>
#include <unistd.h>
int main(void) {
  Display *d = XOpenDisplay(NULL);
  if (!d)
    return 1;
  Window w =
      XCreateSimpleWindow(d, DefaultRootWindow(d), 0, 0, 1280, 720, 0, 0, 0);
  XStoreName(d, w, "Kumori isolated latency scene");
  XSelectInput(d, w, ExposureMask | KeyPressMask | StructureNotifyMask);
  XMapRaised(d, w);
  GC gc = XCreateGC(d, w, 0, NULL);
  unsigned frame = 0, white = 0;
  int width = 1280, height = 720;
  struct timespec next;
  clock_gettime(CLOCK_MONOTONIC, &next);
  for (;;) {
    while (XPending(d)) {
      XEvent event;
      XNextEvent(d, &event);
      if (event.type == ConfigureNotify) {
        width = event.xconfigure.width;
        height = event.xconfigure.height;
      }
      if (event.type == KeyPress && XLookupKeysym(&event.xkey, 0) == XK_space)
        white ^= 1;
    }
    for (int y = 0; y < height; y += 40) {
      for (int x = 0; x < width; x += 40) {
        uint32_t color =
            ((x / 40 + y / 40 + frame / 3) & 1) ? 0x137bc1 : 0xd8ba39;
        XSetForeground(d, gc, color);
        XFillRectangle(d, w, gc, x, y, 40, 40);
      }
    }
    XSetForeground(d, gc, white ? 0xffffff : 0x000000);
    XFillRectangle(d, w, gc, 0, 0, 160, 160);
    XFlush(d);
    frame++;
    next.tv_nsec += 16666667;
    if (next.tv_nsec >= 1000000000) {
      next.tv_sec++;
      next.tv_nsec -= 1000000000;
    }
    clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &next, NULL);
  }
}
