(() => {
  const parameters = new URLSearchParams(location.search);
  let theme = "light";
  try {
    if (localStorage.getItem("kumori-theme") === "dark") theme = "dark";
  } catch {
    // A blocked preference store must not prevent the reference from loading.
  }
  if (["light", "dark"].includes(parameters.get("theme")))
    theme = parameters.get("theme");
  document.documentElement.dataset.theme = theme;
})();
