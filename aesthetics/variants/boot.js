(() => {
  const parameters = new URLSearchParams(location.search);
  const variants = ["cirrus", "stratus", "nimbus", "current", "cumulus"];
  const requested = parameters.get("variant");
  document.documentElement.dataset.variant = variants.includes(requested)
    ? requested
    : "cirrus";
  let theme = "light";
  try {
    if (localStorage.getItem("kumori-variants-theme") === "dark")
      theme = "dark";
  } catch {
    // A blocked preference store must not prevent the comparison from loading.
  }
  if (["light", "dark"].includes(parameters.get("theme")))
    theme = parameters.get("theme");
  document.documentElement.dataset.theme = theme;
})();
