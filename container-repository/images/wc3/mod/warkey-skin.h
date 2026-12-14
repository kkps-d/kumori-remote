/* Renderer and matching hit regions. Assets are prepared from the mounted game.
 */
enum {
  BACKGROUND,
  BORDER,
  BUTTON_UP,
  BUTTON_DOWN,
  HIGHLIGHT,
  FIELD,
  FIELD_BORDER,
  CURSOR,
  INVENTORY_SLOT,
  TEXTURE_COUNT
};
static const char *texture_names[] = {
    "background", "border",       "button-up", "button-down",   "highlight",
    "field",      "field-border", "cursor",    "inventory-slot"};
static GLuint textures[TEXTURE_COUNT], fonts[3];
static int advances[3][128], font_height, hover = -1, pressed = -1;
static HGLRC skin_context;
static char skin_path[MAX_PATH], font_face[LF_FACESIZE] = "Arial";

static int control_at(int x, int y) {
  for (int i = 0; i < 6; i++) {
    int left = 268 + (i % 2) * 56, top = 119 + (i / 2) * 68;
    if (x >= left && x < left + 48 && y >= top && y < top + 64)
      return i;
  }
  if (y >= 329 && y < 353)
    for (int i = 0; i < 4; i++)
      if (x >= 230 + i * 46 && x < 272 + i * 46)
        return 6 + i;
  return -1;
}

static void register_skin_font(void) {
  char path[MAX_PATH + 64];
  snprintf(path, sizeof(path), "%sfont.ttf", skin_path);
  if (!AddFontResourceExA(path, FR_PRIVATE, NULL)) {
    record("game font unavailable; using Arial");
    return;
  }
  snprintf(path, sizeof(path), "%sfont.txt", skin_path);
  FILE *file = fopen(path, "rb");
  if (file) {
    char face[LF_FACESIZE] = {0};
    if (fread(face, 1, sizeof(face) - 1, file))
      strcpy(font_face, face);
    fclose(file);
  }
  record("private menu font: %s", font_face);
}

static GLuint load_texture(const char *name) {
  char path[MAX_PATH + 64];
  snprintf(path, sizeof(path), "%s%s.rgba", skin_path, name);
  FILE *file = fopen(path, "rb");
  if (!file)
    return 0;
  uint32_t size[2];
  GLuint texture = 0;
  if (fread(size, sizeof(size), 1, file) && size[0] && size[1] &&
      size[0] <= 2048 && size[1] <= 2048) {
    size_t bytes = (size_t)size[0] * size[1] * 4;
    void *pixels = malloc(bytes);
    if (pixels && fread(pixels, bytes, 1, file)) {
      glGenTextures(1, &texture);
      glBindTexture(GL_TEXTURE_2D, texture);
      glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
      glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
      glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_REPEAT);
      glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_REPEAT);
      glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA, size[0], size[1], 0, GL_RGBA,
                   GL_UNSIGNED_BYTE, pixels);
    }
    free(pixels);
  }
  fclose(file);
  return texture;
}

static int prepare_renderer(HDC dc, HGLRC context) {
  if (skin_context != context) {
    skin_context = context;
    memset(fonts, 0, sizeof(fonts));
    font_height = 0;
    glPushClientAttrib(GL_CLIENT_PIXEL_STORE_BIT);
    glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
    glPixelStorei(GL_UNPACK_ROW_LENGTH, 0);
    glPixelStorei(GL_UNPACK_SKIP_ROWS, 0);
    glPixelStorei(GL_UNPACK_SKIP_PIXELS, 0);
    for (int i = 0; i < TEXTURE_COUNT; i++) {
      textures[i] = load_texture(texture_names[i]);
      if (!textures[i])
        record("skin texture unavailable: %s", texture_names[i]);
    }
    glPopClientAttrib();
  }
  if (font_height != height) {
    // Wine builds bitmap display lists using the game's current pixel layout.
    // Clear texture-upload state so glyphs remain valid across fresh sessions.
    glPushClientAttrib(GL_CLIENT_PIXEL_STORE_BIT);
    glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
    glPixelStorei(GL_UNPACK_ROW_LENGTH, 0);
    glPixelStorei(GL_UNPACK_SKIP_ROWS, 0);
    glPixelStorei(GL_UNPACK_SKIP_PIXELS, 0);
    glPixelStorei(GL_UNPACK_LSB_FIRST, GL_FALSE);
    glPixelStorei(GL_UNPACK_SWAP_BYTES, GL_FALSE);
    const int sizes[3] = {10, 12, 18};
    for (int i = 0; i < 3; i++) {
      if (fonts[i])
        glDeleteLists(fonts[i], 128);
      fonts[i] = glGenLists(128);
      HFONT face = CreateFontA(-MulDiv(sizes[i], height, 480), 0, 0, 0,
                               FW_NORMAL, FALSE, FALSE, FALSE, ANSI_CHARSET,
                               OUT_TT_ONLY_PRECIS, CLIP_DEFAULT_PRECIS,
                               ANTIALIASED_QUALITY, DEFAULT_PITCH, font_face);
      if (!face || !fonts[i]) {
        if (face)
          DeleteObject(face);
        glPopClientAttrib();
        return 0;
      }
      HGDIOBJ previous = SelectObject(dc, face);
      BOOL ok = GetCharWidth32A(dc, 0, 127, advances[i]) &&
                wglUseFontBitmapsA(dc, 0, 128, fonts[i]);
      SelectObject(dc, previous);
      DeleteObject(face);
      if (!ok) {
        glPopClientAttrib();
        return 0;
      }
    }
    glPopClientAttrib();
    font_height = height;
  }
  return 1;
}

static void quad(float x, float y, float w, float h) {
  glBegin(GL_QUADS);
  glVertex2f(x, y);
  glVertex2f(x + w, y);
  glVertex2f(x + w, y + h);
  glVertex2f(x, y + h);
  glEnd();
}

static void texture_piece(int texture, float x, float y, float w, float h,
                          float u0, float u1, float repeat, int rotate) {
  if (!textures[texture])
    return;
  glEnable(GL_TEXTURE_2D);
  glBindTexture(GL_TEXTURE_2D, textures[texture]);
  glColor4f(1, 1, 1, 1);
  glBegin(GL_QUADS);
  glTexCoord2f(u0, rotate ? repeat : 0);
  glVertex2f(x, y);
  glTexCoord2f(rotate ? u0 : u1, 0);
  glVertex2f(x + w, y);
  glTexCoord2f(u1, rotate ? 0 : repeat);
  glVertex2f(x + w, y + h);
  glTexCoord2f(rotate ? u1 : u0, repeat);
  glVertex2f(x, y + h);
  glEnd();
  glDisable(GL_TEXTURE_2D);
}

static void frame(int texture, float x, float y, float w, float h, float edge) {
  texture_piece(texture, x, y + edge, edge, h - edge * 2, 0, .125f,
                (h - edge * 2) / edge, 0);
  texture_piece(texture, x + w - edge, y + edge, edge, h - edge * 2, .125f,
                .25f, (h - edge * 2) / edge, 0);
  texture_piece(texture, x + edge, y, w - edge * 2, edge, .25f, .375f,
                (w - edge * 2) / edge, 1);
  texture_piece(texture, x + edge, y + h - edge, w - edge * 2, edge, .375f, .5f,
                (w - edge * 2) / edge, 1);
  for (int i = 0; i < 4; i++)
    texture_piece(texture, x + (i % 2) * (w - edge), y + (i / 2) * (h - edge),
                  edge, edge, .5f + i * .125f, .625f + i * .125f, 1, 0);
}

static float text_width(int size, const char *text) {
  int pixels = 0;
  for (const unsigned char *p = (const unsigned char *)text; *p; p++)
    if (*p < 128)
      pixels += advances[size][*p];
  return pixels * 640.0f / width;
}

static void menu_text(int size, float x, float y, const char *text, int gold,
                      int centered) {
  if (centered)
    x -= text_width(size, text) / 2;
  glListBase(fonts[size]);
  glColor4f(0, 0, 0, .9f);
  glRasterPos2f(x + 1, y + 1);
  glCallLists((GLsizei)strlen(text), GL_UNSIGNED_BYTE, text);
  glColor4f(gold ? .99f : .90f, gold ? .827f : .88f, gold ? .0705f : .78f, 1);
  glRasterPos2f(x, y);
  glCallLists((GLsizei)strlen(text), GL_UNSIGNED_BYTE, text);
}

static void draw_menu(void) {
  glColor4f(0, 0, 0, .20f);
  quad(0, 0, 640, 480);
  glColor4f(.02f, .025f, .04f, 1);
  quad(220, 62, 200, 356);
  texture_piece(BACKGROUND, 227, 69, 186, 342, 0, 186.0f / 256, 342.0f / 256,
                0);
  frame(BORDER, 220, 62, 200, 356, 18);
  menu_text(1, 320, 91, "Inventory Hotkeys", 1, 1);
  menu_text(0, 320, 109, enabled ? "Enabled" : "Disabled", enabled, 1);
  for (int i = 0; i < 6; i++) {
    float x = 268 + (i % 2) * 56, y = 119 + (i / 2) * 68;
    /* 48 x 64 logical units are square in the runtime's 16:9 display. */
    texture_piece(INVENTORY_SLOT, x + 2, y + 2, 44, 60, 0, 1, 1, 0);
    frame(capture == i ? BUTTON_DOWN : FIELD_BORDER, x, y, 48, 64, 5);
    if (hover == i || capture == i) {
      glBlendFunc(GL_ONE, GL_ONE);
      texture_piece(HIGHLIGHT, x + 2, y + 2, 44, 60, 0, 1, 1, 0);
      glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
    }
    char caption[16], key[80];
    snprintf(caption, sizeof(caption), "Num%u", slots[i] - VK_NUMPAD0);
    menu_text(0, x + 24, y + 13, caption, 1, 1);
    if (capture == i) {
      menu_text(0, x + 24, y + 38, "Press key", 1, 1);
      continue;
    }
    key_label(keys[i], 0, key, sizeof(key));
    char modifiers[24] = "";
    if (mods[i] & 1)
      strcat(modifiers, "Ctrl");
    if (mods[i] & 2)
      strcat(modifiers, modifiers[0] ? "+Alt" : "Alt");
    if (mods[i] & 4)
      strcat(modifiers, modifiers[0] ? "+Shift" : "Shift");
    if (text_width(0, modifiers) > 40) {
      char *last = strrchr(modifiers, '+');
      if (last) {
        *last = 0;
        menu_text(0, x + 24, y + 28, modifiers, 0, 1);
        menu_text(0, x + 24, y + 39, last + 1, 0, 1);
      }
    } else if (modifiers[0])
      menu_text(0, x + 24, y + 32, modifiers, 0, 1);
    int size = text_width(2, key) <= 40 ? 2 : 0;
    menu_text(size, x + 24, y + (modifiers[0] ? 57 : 44), key, 0, 1);
  }
  const char *buttons[4] = {enabled ? "Disable" : "Enable", "Save", "Reset",
                            "Close"};
  for (int i = 0; i < 4; i++) {
    float x = 230 + i * 46;
    texture_piece(BACKGROUND, x + 2, 331, 38, 20, 0, 1, 1, 0);
    frame(pressed == i + 6 ? BUTTON_DOWN : BUTTON_UP, x, 329, 42, 24, 7);
    if (hover == i + 6) {
      glBlendFunc(GL_ONE, GL_ONE);
      texture_piece(HIGHLIGHT, x, 329, 42, 24, 0, 1, 1, 0);
      glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
    }
    menu_text(0, x + 21, 345 + (pressed == i + 6), buttons[i], 1, 1);
  }
  /* Wrap feedback to the compact panel instead of shrinking it to unreadable
   * text. */
  char message[sizeof(status)];
  strcpy(message, status);
  char *line = message;
  for (int row = 0; *line && row < 3; row++) {
    char *end = line, *space = NULL;
    while (*end) {
      char saved = end[1];
      end[1] = 0;
      float length = text_width(0, line);
      end[1] = saved;
      if (length > 174)
        break;
      if (*end == ' ')
        space = end;
      end++;
    }
    if (*end && space)
      end = space;
    char saved = *end;
    *end = 0;
    menu_text(0, 320, 370 + row * 11, line, 0, 1);
    if (!saved)
      break;
    line = end + (saved == ' ');
    *end = saved;
  }
  menu_text(0, 320, 406,
            capture >= 0 ? "Esc: cancel   Backspace: clear" : "F8 / Esc: close",
            0, 1);
}

static void draw(HDC dc) {
  if (!panel || !wglGetCurrentContext())
    return;
  RECT r;
  GetClientRect(window, &r);
  width = r.right;
  height = r.bottom;
  if (width <= 0 || height <= 0)
    return;
  glPushAttrib(GL_ALL_ATTRIB_BITS);
  GLint oldmode;
  glGetIntegerv(GL_MATRIX_MODE, &oldmode);
  typedef void(APIENTRY * ActiveTextureFn)(GLenum);
  ActiveTextureFn active_texture =
      (ActiveTextureFn)(uintptr_t)wglGetProcAddress("glActiveTexture");
  GLint texture_count = 1;
  if (active_texture)
    glGetIntegerv(GL_MAX_TEXTURE_UNITS_ARB, &texture_count);
  for (int unit = 0; unit < texture_count; unit++) {
    if (active_texture)
      active_texture(GL_TEXTURE0_ARB + (GLenum)unit);
    glDisable(GL_TEXTURE_1D);
    glDisable(GL_TEXTURE_2D);
    glDisable(GL_TEXTURE_GEN_S);
    glDisable(GL_TEXTURE_GEN_T);
    glDisable(GL_TEXTURE_GEN_R);
    glDisable(GL_TEXTURE_GEN_Q);
  }
  if (active_texture)
    active_texture(GL_TEXTURE0_ARB);
  glMatrixMode(GL_TEXTURE);
  glPushMatrix();
  glLoadIdentity();
  glTexEnvi(GL_TEXTURE_ENV, GL_TEXTURE_ENV_MODE, GL_MODULATE);
  glDisable(GL_FOG);
  glDisable(GL_COLOR_LOGIC_OP);
  glDisable(GL_DEPTH_TEST);
  glDisable(GL_LIGHTING);
  glDisable(GL_ALPHA_TEST);
  glDisable(GL_SCISSOR_TEST);
  glDisable(GL_CULL_FACE);
  glDisable(GL_STENCIL_TEST);
  glEnable(GL_BLEND);
  glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
  glColorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
  glPolygonMode(GL_FRONT_AND_BACK, GL_FILL);
  glViewport(0, 0, width, height);
  glMatrixMode(GL_PROJECTION);
  glPushMatrix();
  glLoadIdentity();
  glOrtho(0, 640, 480, 0, -1, 1);
  glMatrixMode(GL_MODELVIEW);
  glPushMatrix();
  glLoadIdentity();
  if (prepare_renderer(dc, wglGetCurrentContext())) {
    draw_menu();
    /* The game draws its software cursor before this opaque panel. Redraw only
     * the stock menu pointer above the overlay; gameplay cursor handling stays
     * in WC3. */
    POINT pointer;
    if (GetForegroundWindow() == window && GetCursorPos(&pointer) &&
        ScreenToClient(window, &pointer) && pointer.x >= 0 &&
        pointer.x < width && pointer.y >= 0 && pointer.y < height) {
      float x = pointer.x * 640.0f / width, y = pointer.y * 480.0f / height;
      texture_piece(CURSOR, x - 1, y - 2, 24.0f * height * 640 / (width * 480),
                    24, 0, .125f, .25f, 0);
    }
  }
  glPopMatrix();
  glMatrixMode(GL_PROJECTION);
  glPopMatrix();
  glMatrixMode(GL_TEXTURE);
  glPopMatrix();
  glMatrixMode((GLenum)oldmode);
  glPopAttrib();
}
