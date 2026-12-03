const requestedTab = new URLSearchParams(location.search).get("tab");
const sections = [...document.querySelectorAll("main > section")];
if (sections.some((section) => section.id === requestedTab)) {
  for (const section of sections) section.hidden = section.id !== requestedTab;
}
