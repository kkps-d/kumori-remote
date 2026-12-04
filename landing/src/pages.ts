import { App } from "./App";
import { GamingApp } from "./GamingApp";

export const pages = [
  {
    path: "/",
    component: App,
    title: "Kumori — Your cloud. Your way.",
    description:
      "Your cloud. Your way. Stream apps, games, and desktops from your own hardware to a browser with Kumori, a self-hostable streaming platform in development.",
  },
  {
    path: "/gaming/",
    component: GamingApp,
    title: "Kumori Gaming — Your games. Your cloud.",
    description:
      "Your games. Your cloud. Explore self-hosted game streaming from your own hardware to a browser with Kumori. A gaming-focused preview of a platform in development.",
  },
];

export function getPage(pathname: string) {
  const normalized = `${pathname.replace(/\/+$/, "")}/`;
  return pages.find(({ path }) => path === normalized) ?? pages[0];
}
