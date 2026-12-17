try {
  if (localStorage.getItem("kumori-theme") === "dark")
    document.documentElement.dataset.theme = "dark";
} catch {
  /* Storage may be disabled. */
}
