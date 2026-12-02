(() => {
  const preferenceKey = "kumori-preview-theme";
  const root = document.documentElement;
  const requestedTheme = new URLSearchParams(window.location.search).get(
    "theme",
  );
  let theme = "light";

  try {
    if (window.localStorage.getItem(preferenceKey) === "dark") theme = "dark";
  } catch {
    // Sandboxed and local-file previews may have no available storage.
  }

  if (requestedTheme === "light" || requestedTheme === "dark")
    theme = requestedTheme;
  root.dataset.theme = theme;

  function updateThemeDetails() {
    const colors = getComputedStyle(root);
    document.querySelector('meta[name="theme-color"]').content = colors
      .getPropertyValue("--color-canvas")
      .trim();
    for (const sample of document.querySelectorAll("[data-color-tokens]")) {
      sample.textContent = sample.dataset.colorTokens
        .split(" ")
        .map((token) => colors.getPropertyValue(token).trim().toUpperCase())
        .join(" / ");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const themeToggle = document.getElementById("theme-toggle");
    themeToggle.hidden = false;
    themeToggle.setAttribute("aria-pressed", String(theme === "dark"));
    updateThemeDetails();

    themeToggle.addEventListener("click", () => {
      theme = theme === "dark" ? "light" : "dark";
      root.dataset.theme = theme;
      themeToggle.setAttribute("aria-pressed", String(theme === "dark"));
      updateThemeDetails();

      try {
        window.localStorage.setItem(preferenceKey, theme);
      } catch {
        // Theme switching still works for this visit without persistence.
      }
    });
  });
})();
