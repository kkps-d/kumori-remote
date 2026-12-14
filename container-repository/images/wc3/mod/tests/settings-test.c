/* Exercises the shipped loader/saver under Wine, using only a private temp
 * directory. */
#include "../warkey.c"
#include <stdlib.h>
static int failures, checks, case_number;
static char directory[MAX_PATH];
static void expect(int condition, const char *name) {
  checks++;
  if (!condition) {
    failures++;
    printf("FAIL: %s\n", name);
  }
}
static void new_case(const char *contents) {
  char leaf[40];
  snprintf(leaf, sizeof(leaf), "\\case-%d.ini", ++case_number);
  strcpy(config, directory);
  strcat(config, leaf);
  strcpy(temp_config, config);
  strcat(temp_config, ".tmp");
  memset(keys, 0, sizeof(keys));
  memset(mods, 0, sizeof(mods));
  enabled = 1;
  status[0] = 0;
  if (contents) {
    FILE *f = fopen(config, "wb");
    if (!f)
      exit(2);
    fputs(contents, f);
    fclose(f);
  }
}
static int file_equals(const char *contents) {
  char bytes[2048];
  FILE *f = fopen(config, "rb");
  if (!f)
    return 0;
  size_t count = fread(bytes, 1, sizeof(bytes) - 1, f);
  fclose(f);
  bytes[count] = 0;
  return strcmp(bytes, contents) == 0;
}
int main(void) {
  char base[MAX_PATH], created[MAX_PATH];
  DWORD n = GetTempPathA(sizeof(base), base);
  if (!n || n >= MAX_PATH - 64 || !GetTempFileNameA(base, "wky", 0, created))
    return 2;
  DeleteFileA(created);
  if (!CreateDirectoryA(created, NULL))
    return 2;
  strcpy(directory, created);
  const char *invalid[] = {"Slot0Key=81junk\nSlot0Mods=0\n",
                           "Slot0Key=81\nSlot0Mods=bogus\n",
                           "Slot0Key=81\nSlot0Mods=4294967296\n",
                           "Slot0Key=-1\nSlot0Mods=0\n",
                           "Slot0Key=8\nSlot0Mods=0\n",
                           "Slot0Key=162\nSlot0Mods=0\n",
                           "Slot0Key=81\nSlot0Mods=8\n",
                           "Slot0Key=81\nSlot0Mods=-1\n",
                           "Slot0Key=81\nSlot0Mods=\n"};
  for (unsigned i = 0; i < sizeof(invalid) / sizeof(invalid[0]); i++) {
    char contents[512];
    snprintf(contents, sizeof(contents), "[Bindings]\nVersion=1\n%s",
             invalid[i]);
    new_case(contents);
    load_config();
    char label[80];
    snprintf(label, sizeof(label), "invalid binding case %u", i);
    expect(keys[0] == 0 && mods[0] == 0, label);
    expect(!enabled, "invalid config starts disabled");
    expect(file_equals(contents), "invalid input preserved on disk");
    DeleteFileA(config);
  }
  const char *versions[] = {"2", "garbage", "1junk", ""};
  for (unsigned i = 0; i < sizeof(versions) / sizeof(versions[0]); i++) {
    char contents[160];
    snprintf(contents, sizeof(contents),
             "[Bindings]\nVersion=%s\nSlot0Key=81\nSlot0Mods=0\n", versions[i]);
    new_case(contents);
    load_config();
    expect(!keys[0], "invalid/unknown schema leaves bindings empty");
    expect(file_equals(contents), "unknown schema preserved");
    DeleteFileA(config);
  }
  new_case(NULL);
  load_config();
  expect(!keys[0] && !enabled, "missing file starts empty and disabled");
  new_case("[Bindings]\nVersion=1\nSlot0Key=81\nSlot0Mods=2\nSlot1Key="
           "81\nSlot1Mods=2\nSlot2Key=13\nSlot2Mods=0\n");
  load_config();
  expect(keys[0] == 81 && mods[0] == 2 && !keys[1] && !keys[2],
         "duplicate/reserved bindings removed");
  DeleteFileA(config);
  const char *original = "[Bindings]\nVersion=1\nSlot0Key=81\nSlot0Mods=0\n";
  new_case(original);
  load_config();
  keys[0] = 83;
  mods[0] = 1;
  CreateDirectoryA(temp_config, NULL);
  save_config();
  expect(strstr(status, "Save failed") != NULL && file_equals(original),
         "temp-file failure preserves prior settings");
  RemoveDirectoryA(temp_config);
  SetFileAttributesA(config, FILE_ATTRIBUTE_READONLY);
  save_config();
  expect(strstr(status, "Save failed") != NULL && file_equals(original),
         "replacement failure preserves prior settings");
  SetFileAttributesA(config, FILE_ATTRIBUTE_NORMAL);
  save_config();
  expect(strstr(status, "Bindings saved") != NULL,
         "save recovers after failure");
  load_config();
  expect(keys[0] == 83 && mods[0] == 1 && !enabled,
         "saved binding reloads and stays disabled");
  DeleteFileA(config);
  DeleteFileA(temp_config);
  RemoveDirectoryA(directory);
  printf("%d checks, %d failures\n", checks, failures);
  return failures ? 1 : 0;
}
