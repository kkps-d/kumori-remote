import { mkdir, readFile, writeFile } from "node:fs/promises";
import { renderToString } from "react-dom/server";
import { pages } from "./pages";

const htmlPath = new URL("../dist/index.html", import.meta.url);
const template = await readFile(htmlPath, "utf8");
for (const { path, component: Page, title, description } of pages) {
  const directory = new URL(`../dist${path}`, import.meta.url);
  await mkdir(directory, { recursive: true });
  const html = template
    .replace("<!--app-html-->", renderToString(<Page />))
    .replace(/<title>.*?<\/title>/, `<title>${title}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/,
      `<meta name="description" content="${description}" />`,
    );
  await writeFile(new URL("index.html", directory), html);
  console.log(`Prerendered ${path} to static HTML.`);
}
