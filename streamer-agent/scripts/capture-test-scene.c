// Static color/aspect and input diagnostic. This is not the animated
// performance workload.
#define _POSIX_C_SOURCE 200809L
#include <X11/Xatom.h>
#include <X11/Xlib.h>
#include <X11/keysym.h>
#include <stdio.h>
#include <stdlib.h>

int main(int argc, char **argv) {
    int width = argc > 1 ? atoi(argv[1]) : 1920;
    int height = argc > 2 ? atoi(argv[2]) : 1080;
    if (width < 64 || height < 64)
        return 2;
    Display *display = XOpenDisplay(NULL);
    if (!display)
        return 1;
    Window root = DefaultRootWindow(display);
    Window window =
        XCreateSimpleWindow(display, root, 0, 0, width, height, 0, 0, 0);
    XStoreName(display, window, "Kumori capture test");
    XSelectInput(display, window,
                 ExposureMask | StructureNotifyMask | KeyPressMask |
                     KeyReleaseMask | ButtonPressMask | ButtonReleaseMask |
                     PointerMotionMask);
    XMapRaised(display, window);
    XEvent state = {0};
    state.xclient.type = ClientMessage;
    state.xclient.window = window;
    state.xclient.message_type = XInternAtom(display, "_NET_WM_STATE", False);
    state.xclient.format = 32;
    state.xclient.data.l[0] = 1;
    state.xclient.data.l[1] =
        XInternAtom(display, "_NET_WM_STATE_MAXIMIZED_HORZ", False);
    state.xclient.data.l[2] =
        XInternAtom(display, "_NET_WM_STATE_MAXIMIZED_VERT", False);
    XSendEvent(display, root, False,
               SubstructureRedirectMask | SubstructureNotifyMask, &state);
    state.xclient.message_type =
        XInternAtom(display, "_NET_ACTIVE_WINDOW", False);
    state.xclient.data.l[0] = 2;
    state.xclient.data.l[1] = CurrentTime;
    state.xclient.data.l[2] = 0;
    XSendEvent(display, root, False,
               SubstructureRedirectMask | SubstructureNotifyMask, &state);
    GC graphics = XCreateGC(display, window, 0, NULL);
    setvbuf(stdout, NULL, _IOLBF, 0);
    for (;;) {
        XEvent event;
        XNextEvent(display, &event);
        if (event.type == ConfigureNotify) {
            width = event.xconfigure.width;
            height = event.xconfigure.height;
        }
        if (event.type == Expose || event.type == ConfigureNotify) {
            unsigned long colors[] = {0xff0000, 0x00ff00, 0x0000ff, 0xffffff,
                                      0x000000, 0xffff00, 0x00ffff, 0xff00ff};
            for (int index = 0; index < 8; index++) {
                XSetForeground(display, graphics, colors[index]);
                XFillRectangle(display, window, graphics, index * width / 8, 0,
                               (index + 1) * width / 8 - index * width / 8,
                               height);
            }
            int diameter = height / 2;
            XSetForeground(display, graphics, 0x808080);
            XFillArc(display, window, graphics, (width - diameter) / 2,
                     (height - diameter) / 2, diameter, diameter, 0, 360 * 64);
            XFlush(display);
        }
        if (event.type == KeyPress || event.type == KeyRelease) {
            KeySym symbol = XLookupKeysym(&event.xkey, 0);
            const char *name = XKeysymToString(symbol);
            printf("key %s %s\n", name ? name : "unknown",
                   event.type == KeyPress ? "down" : "up");
        }
        if (event.type == MotionNotify)
            printf("pointer %d %d\n", event.xmotion.x, event.xmotion.y);
        if (event.type == ButtonPress || event.type == ButtonRelease)
            printf("button %u %s\n", event.xbutton.button,
                   event.type == ButtonPress ? "down" : "up");
    }
}
