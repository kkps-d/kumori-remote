#define WIN32_LEAN_AND_MEAN
#include <stdio.h>
#include <windows.h>
int main(void) {
  const int keys[] = {VK_CONTROL, VK_MENU, VK_SHIFT, 'Q', 'W',
                      'E',        'R',     'T',      'Y'};
  unsigned previous = ~0u;
  DWORD start = GetTickCount();
  while (GetTickCount() - start < 600000 &&
         GetFileAttributesA("Z:\\tmp\\warkey-probe.stop") ==
             INVALID_FILE_ATTRIBUTES) {
    unsigned current = 0;
    for (unsigned i = 0; i < sizeof(keys) / sizeof(keys[0]); i++)
      if (GetAsyncKeyState(keys[i]) & 0x8000)
        current |= 1u << i;
    if (current != previous) {
      printf("%lu mask=%03x\n", (unsigned long)GetTickCount(), current);
      fflush(stdout);
      previous = current;
    }
    Sleep(5);
  }
  return 0;
}
