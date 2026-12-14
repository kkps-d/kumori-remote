/* Experimental client-side panel for Warcraft III 1.26.0.6401 / OpenGL.
 * No game simulation writes. State offsets are read-only prototype probes.
 * See README.md for provenance and validation limits. */
#define WIN32_LEAN_AND_MEAN
#include <GL/gl.h>
#include <windows.h>
#include <windowsx.h>
#define GL_TEXTURE0_ARB 0x84C0
#define GL_ACTIVE_TEXTURE_ARB 0x84E0
#define GL_MAX_TEXTURE_UNITS_ARB 0x84E2
#include <ctype.h>
#include <errno.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef BOOL(WINAPI *SwapFn)(HDC, UINT);
static SwapFn original_swap;
static WNDPROC original_proc;
static HMODULE self, game;
static HWND window;
static FILE *log_file;
static int panel, enabled, capture = -1;
static unsigned keys[6], mods[6];
static unsigned char swallowed[256];
static const unsigned slots[6] = {VK_NUMPAD7, VK_NUMPAD8, VK_NUMPAD4,
                                  VK_NUMPAD5, VK_NUMPAD1, VK_NUMPAD2};
static char status[120] = "Click a slot, then press its new key combination.";
static char config[MAX_PATH], temp_config[MAX_PATH];
static int width = 1280, height = 720;

static void record(const char *fmt, ...) {
  if (!log_file)
    return;
  va_list ap;
  va_start(ap, fmt);
  vfprintf(log_file, fmt, ap);
  va_end(ap);
  fputc('\n', log_file);
  fflush(log_file);
}
static int read_u32(uintptr_t address, unsigned *value) {
  SIZE_T got = 0;
  return address &&
         ReadProcessMemory(GetCurrentProcess(), (void *)address, value, 4,
                           &got) &&
         got == 4;
}
/* Candidate from legacy CGameUI / CChatEditBar definitions. Never dereference
 * unchecked. */
static int chat_state(void) {
  unsigned ui, chat, visible;
  if (!read_u32((uintptr_t)game + 0xAB4F80, &ui))
    return -1;
  if (!ui)
    return -1;
  if (!read_u32(ui + 0x3FC, &chat) || !chat ||
      !read_u32(chat + 0x1DC, &visible) || visible > 1)
    return -1;
  return (int)visible;
}
static int playable(void) {
  unsigned ui, mode, focus, menu, active;
  return chat_state() == 0 && GetForegroundWindow() == window &&
         read_u32((uintptr_t)game + 0xAB4F80, &ui) && ui &&
         read_u32(ui + 0x258, &mode) && mode != 1 &&
         read_u32(ui + 0x3D0, &menu) && menu &&
         read_u32(menu + 0x164, &active) && active &&
         read_u32((uintptr_t)game + 0xACE67C, &focus) && !focus;
}
static unsigned modifiers(void) {
  return ((GetKeyState(VK_CONTROL) & 0x8000) ? 1u : 0u) |
         ((GetKeyState(VK_MENU) & 0x8000) ? 2u : 0u) |
         ((GetKeyState(VK_SHIFT) & 0x8000) ? 4u : 0u);
}
/* Exact bindings win. Otherwise an extra Shift preserves Warcraft's order
 * queue. */
static int binding_for(unsigned key, unsigned mask) {
  for (int i = 0; i < 6; i++)
    if (keys[i] && keys[i] == key && mods[i] == mask)
      return i;
  if (mask & 4u)
    for (int i = 0; i < 6; i++)
      if (keys[i] && keys[i] == key && mods[i] == (mask & ~4u))
        return i;
  return -1;
}
static void key_label(unsigned key, unsigned mask, char *out, size_t size) {
  char name[64] = "Unbound";
  if (key)
    GetKeyNameTextA((LONG)(MapVirtualKeyA(key, MAPVK_VK_TO_VSC) << 16), name,
                    sizeof(name));
  snprintf(out, size, "%s%s%s%s", mask & 1 ? "Ctrl+" : "",
           mask & 2 ? "Alt+" : "", mask & 4 ? "Shift+" : "", name);
}
/* The profile integer API accepts numeric prefixes and maps bad text to zero.
 * Parse the whole value so a damaged Ctrl+Q binding cannot silently become Q.
 */
static int setting_number(const char *field, unsigned fallback, unsigned limit,
                          unsigned *value) {
  char text[64];
  DWORD count = GetPrivateProfileStringA("Bindings", field, "\001", text,
                                         sizeof(text), config);
  if (count == 1 && text[0] == '\001') {
    *value = fallback;
    return 1;
  }
  if (count == sizeof(text) - 1)
    return 0;
  char *start = text, *end;
  while (isspace((unsigned char)*start))
    start++;
  if (!isdigit((unsigned char)*start))
    return 0;
  errno = 0;
  unsigned long number = strtoul(start, &end, 10);
  while (isspace((unsigned char)*end))
    end++;
  if (errno || *end || number > limit)
    return 0;
  *value = (unsigned)number;
  return 1;
}
static int reserved_key(unsigned key) {
  return key == VK_BACK || key == VK_F8 || key == VK_RETURN ||
         key == VK_ESCAPE || key == VK_SHIFT || key == VK_CONTROL ||
         key == VK_MENU || (key >= VK_LSHIFT && key <= VK_RMENU);
}
static void load_config(void) {
  unsigned version, ignored = 0;
  enabled = 0;
  memset(keys, 0, sizeof(keys));
  memset(mods, 0, sizeof(mods));
  if (!setting_number("Version", 1, 1, &version) || version != 1) {
    snprintf(status, sizeof(status),
             "Unsupported settings version. Bindings left empty.");
    return;
  }
  for (int i = 0; i < 6; i++) {
    char field[20];
    unsigned key = 0, mask = 0;
    snprintf(field, sizeof(field), "Slot%dKey", i);
    int valid = setting_number(field, 0, 255, &key);
    snprintf(field, sizeof(field), "Slot%dMods", i);
    valid = setting_number(field, 0, 7, &mask) && valid;
    if (!valid || reserved_key(key) || (!key && mask)) {
      ignored++;
      continue;
    }
    for (int j = 0; j < i; j++)
      if (key && key == keys[j] && mask == mods[j])
        valid = 0;
    if (!valid) {
      ignored++;
      continue;
    }
    keys[i] = key;
    mods[i] = mask;
  }
  if (ignored)
    snprintf(status, sizeof(status),
             "%u invalid or duplicate bindings ignored. File preserved.",
             ignored);
}
static void save_config(void) {
  FILE *f = fopen(temp_config, "w");
  if (!f) {
    snprintf(status, sizeof(status),
             "Save failed: cannot create temporary file.");
    return;
  }
  int ok = fprintf(f, "[Bindings]\nVersion=1\n") > 0;
  for (int i = 0; i < 6; i++)
    if (fprintf(f, "Slot%dKey=%u\nSlot%dMods=%u\n", i, keys[i], i, mods[i]) < 0)
      ok = 0;
  if (fflush(f))
    ok = 0;
  if (fclose(f))
    ok = 0;
  if (!ok || !MoveFileExA(temp_config, config,
                          MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
    snprintf(status, sizeof(status),
             "Save failed; previous settings preserved.");
    return;
  }
  snprintf(status, sizeof(status),
           "Bindings saved. Enable state is session-only in this prototype.");
  record("saved bindings");
}
#include "warkey-skin.h"
static LRESULT CALLBACK proc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
  int down = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
  int up = msg == WM_KEYUP || msg == WM_SYSKEYUP;
  if (msg == WM_ACTIVATEAPP && !wp) {
    panel = 0;
    capture = -1;
    hover = pressed = -1;
    enabled = 0;
    memset(swallowed, 0, sizeof(swallowed));
    record("focus lost: disabled");
  }
  if ((down || up) && wp < 256) {
    if (up && swallowed[wp]) {
      swallowed[wp] = 0;
      return 0;
    }
    if (down && wp == VK_F8 && chat_state() != 1) {
      swallowed[wp] = 1;
      if (!(lp & (1L << 30))) {
        panel = !panel;
        capture = -1;
        hover = pressed = -1;
        record("panel=%d", panel);
      }
      return 0;
    }
    if (down && panel) {
      swallowed[wp] = 1;
      if (lp & (1L << 30))
        return 0;
      if (wp == VK_ESCAPE) {
        if (capture >= 0)
          capture = -1;
        else
          panel = 0;
        return 0;
      }
      if (capture >= 0 && wp != VK_SHIFT && wp != VK_CONTROL && wp != VK_MENU) {
        if (wp == VK_RETURN) {
          snprintf(status, sizeof(status), "Enter is reserved for chat.");
          return 0;
        }
        unsigned key = wp == VK_BACK ? 0 : (unsigned)wp,
                 mask = key ? modifiers() : 0;
        int duplicate = 0;
        for (int i = 0; i < 6; i++)
          if (i != capture && key && keys[i] == key && mods[i] == mask)
            duplicate = 1;
        if (duplicate)
          snprintf(status, sizeof(status), "Already bound to another slot.");
        else {
          keys[capture] = key;
          mods[capture] = mask;
          capture = -1;
          snprintf(status, sizeof(status),
                   "Binding changed. Click Save to persist.");
        }
      }
      return 0;
    }
    if (down && swallowed[wp])
      return 0;
    int i = (down && enabled && playable())
                ? binding_for((unsigned)wp, modifiers())
                : -1;
    if (i >= 0) {
      swallowed[wp] = 1;
      if (lp & (1L << 30))
        return 0;
      BYTE before[256], adjusted[256];
      if (!GetKeyboardState(before))
        return 0;
      memcpy(adjusted, before, sizeof(before));
      adjusted[VK_CONTROL] = adjusted[VK_LCONTROL] = adjusted[VK_RCONTROL] = 0;
      adjusted[VK_MENU] = adjusted[VK_LMENU] = adjusted[VK_RMENU] = 0;
      if (mods[i] & 4)
        adjusted[VK_SHIFT] = adjusted[VK_LSHIFT] = adjusted[VK_RSHIFT] = 0;
      SetKeyboardState(adjusted);
      /* WC3 also caches modifier state from window messages. Balance those
       * events around the translated action, without releasing host keys. */
      const unsigned modifier_keys[3] = {VK_CONTROL, VK_MENU, VK_SHIFT};
      for (unsigned m = 0; m < 3; m++)
        if (mods[i] & (1u << m)) {
          unsigned k = modifier_keys[m];
          LPARAM bits = (LPARAM)(MapVirtualKeyA(k, MAPVK_VK_TO_VSC) << 16) |
                        (LPARAM)0xC0000001u;
          CallWindowProcA(original_proc, hwnd,
                          k == VK_MENU ? WM_SYSKEYUP : WM_KEYUP, k, bits);
        }
      LPARAM scan =
          (LPARAM)(MapVirtualKeyA(slots[i], MAPVK_VK_TO_VSC) << 16) | 1;
      CallWindowProcA(original_proc, hwnd, WM_KEYDOWN, slots[i], scan);
      CallWindowProcA(original_proc, hwnd, WM_KEYUP, slots[i],
                      scan | (LPARAM)0xC0000000u);
      SetKeyboardState(before);
      for (unsigned m = 0; m < 3; m++)
        if (mods[i] & (1u << m)) {
          unsigned k = modifier_keys[m];
          LPARAM bits = (LPARAM)(MapVirtualKeyA(k, MAPVK_VK_TO_VSC) << 16) | 1;
          CallWindowProcA(original_proc, hwnd,
                          k == VK_MENU ? WM_SYSKEYDOWN : WM_KEYDOWN, k, bits);
        }
      record("slot=%d", i);
      return 0;
    }
  }
  if ((msg == WM_CHAR || msg == WM_SYSCHAR) &&
      (panel || (enabled && playable()))) {
    unsigned scan = ((unsigned long)lp >> 16) & 255;
    for (unsigned k = 0; k < 256; k++)
      if (swallowed[k] && MapVirtualKeyA(k, MAPVK_VK_TO_VSC) == scan)
        return 0;
    if (panel)
      return 0;
  }
  if (panel && msg >= WM_MOUSEFIRST && msg <= WM_MOUSELAST) {
    RECT r;
    GetClientRect(hwnd, &r);
    int x = GET_X_LPARAM(lp) * 640 / (r.right ? r.right : 1),
        y = GET_Y_LPARAM(lp) * 480 / (r.bottom ? r.bottom : 1);
    if (msg == WM_MOUSEMOVE || msg == WM_LBUTTONDOWN || msg == WM_LBUTTONUP)
      hover = control_at(x, y);
    if (msg == WM_LBUTTONDOWN)
      pressed = hover;
    if (msg == WM_LBUTTONUP) {
      int control = pressed;
      pressed = -1;
      if (control >= 0 && control == hover) {
        if (control < 6) {
          capture = control;
          record("capture=%d", capture);
        } else if (control == 6) {
          enabled = !enabled;
          record("enabled=%d", enabled);
        } else if (control == 7)
          save_config();
        else if (control == 8) {
          memset(keys, 0, sizeof(keys));
          memset(mods, 0, sizeof(mods));
          enabled = 0;
          capture = -1;
          snprintf(status, sizeof(status),
                   "Bindings reset. Click Save to persist.");
        } else {
          panel = 0;
          capture = -1;
          hover = -1;
        }
      }
    }
    return 0;
  }
  return CallWindowProcA(original_proc, hwnd, msg, wp, lp);
}
static BOOL WINAPI swap(HDC dc, UINT planes) {
  if (!window) {
    HWND candidate = WindowFromDC(dc);
    DWORD pid = 0;
    GetWindowThreadProcessId(candidate, &pid);
    if (candidate && pid == GetCurrentProcessId()) {
      SetLastError(0);
      original_proc =
          (WNDPROC)SetWindowLongPtrA(candidate, GWLP_WNDPROC, (LONG_PTR)proc);
      if (original_proc) {
        window = candidate;
        record("window=%p thread=%lu", window, GetCurrentThreadId());
      }
    }
  }
  static int old_chat = -2, old_play = -2;
  int chat = chat_state(), play = playable();
  if (chat != old_chat || play != old_play) {
    record("chat=%d gameplay=%d", chat, play);
    old_chat = chat;
    old_play = play;
  }
  if (window)
    draw(dc);
  return original_swap(dc, planes);
}
static DWORD WINAPI initialize(void *unused) {
  (void)unused;
  char path[MAX_PATH];
  DWORD path_size = GetModuleFileNameA(self, path, sizeof(path));
  if (!path_size || path_size >= MAX_PATH - 80)
    return 0;
  char *last = strrchr(path, '\\');
  if (!last)
    return 0;
  last[1] = 0;
  strcpy(skin_path, path);
  strcat(skin_path, "containerz-warkey-skin\\");
  strcpy(config, path);
  strcat(config, "containerz-warkey.ini");
  strcpy(temp_config, path);
  strcat(temp_config, "containerz-warkey.ini.tmp");
  char logfile[MAX_PATH];
  strcpy(logfile, path);
  strcat(logfile, "containerz-warkey.log");
  log_file = fopen(logfile, "a");
  record("loaded x86 prototype pid=%lu", GetCurrentProcessId());
  for (int i = 0; i < 100 && !game; i++) {
    game = GetModuleHandleA("Game.dll");
    if (!game)
      Sleep(100);
  }
  if (!game)
    return 0;
  GetModuleFileNameA(game, path, sizeof(path));
  DWORD ignored = 0, length = GetFileVersionInfoSizeA(path, &ignored);
  void *data = HeapAlloc(GetProcessHeap(), 0, length ? length : 1);
  VS_FIXEDFILEINFO *info = NULL;
  UINT size = 0;
  BOOL valid = length && data && GetFileVersionInfoA(path, 0, length, data) &&
               VerQueryValueA(data, "\\", (void **)&info, &size) &&
               size >= sizeof(*info) && info->dwFileVersionMS == 0x0001001A &&
               info->dwFileVersionLS == 6401;
  if (data)
    HeapFree(GetProcessHeap(), 0, data);
  if (!valid) {
    record("unsupported Game.dll; no hooks installed");
    return 0;
  }
  register_skin_font();
  load_config();
  IMAGE_DOS_HEADER *dos = (void *)game;
  IMAGE_NT_HEADERS *nt = (void *)((BYTE *)game + dos->e_lfanew);
  IMAGE_IMPORT_DESCRIPTOR *desc =
      (void *)((BYTE *)game +
               nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_IMPORT]
                   .VirtualAddress);
  for (; desc->Name; desc++) {
    if (lstrcmpiA((char *)game + desc->Name, "OPENGL32.dll"))
      continue;
    IMAGE_THUNK_DATA *names_table =
        (void *)((BYTE *)game + desc->OriginalFirstThunk);
    IMAGE_THUNK_DATA *iat = (void *)((BYTE *)game + desc->FirstThunk);
    for (; names_table->u1.AddressOfData; names_table++, iat++) {
      if (IMAGE_SNAP_BY_ORDINAL(names_table->u1.Ordinal))
        continue;
      IMAGE_IMPORT_BY_NAME *name =
          (void *)((BYTE *)game + names_table->u1.AddressOfData);
      if (strcmp((char *)name->Name, "wglSwapLayerBuffers"))
        continue;
      DWORD protection;
      if (!VirtualProtect(&iat->u1.Function, sizeof(DWORD), PAGE_READWRITE,
                          &protection))
        return 0;
      original_swap = (SwapFn)(uintptr_t)iat->u1.Function;
      InterlockedExchange((LONG *)&iat->u1.Function, (LONG)(uintptr_t)swap);
      DWORD restored;
      VirtualProtect(&iat->u1.Function, sizeof(DWORD), protection, &restored);
      record("Game.dll=1.26.0.6401 base=%p OpenGL swap hooked", game);
      return 0;
    }
  }
  record("no supported OpenGL swap import");
  return 0;
}
BOOL WINAPI DllMain(HINSTANCE instance, DWORD reason, LPVOID reserved) {
  (void)reserved;
  if (reason == DLL_PROCESS_ATTACH) {
    self = instance;
    DisableThreadLibraryCalls(instance);
    HMODULE pinned;
    GetModuleHandleExA(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS |
                           GET_MODULE_HANDLE_EX_FLAG_PIN,
                       (LPCSTR)(uintptr_t)instance, &pinned);
    HANDLE thread = CreateThread(NULL, 0, initialize, NULL, 0, NULL);
    if (thread)
      CloseHandle(thread);
  }
  return TRUE;
}
