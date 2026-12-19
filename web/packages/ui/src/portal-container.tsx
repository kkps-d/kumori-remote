import { createContext, useContext, type ReactNode, type RefObject } from "react";

export type PortalContainer =
  | HTMLElement
  | ShadowRoot
  | RefObject<HTMLElement | ShadowRoot | null>
  | null
  | undefined;

const PortalContainerContext = createContext<PortalContainer>(undefined);

/** Scopes portaled overlays (menus, popovers, selects, tooltips, dialogs) to a container such as a fullscreen root. */
export function PortalContainerProvider({
  container,
  children,
}: {
  container: PortalContainer;
  children: ReactNode;
}) {
  return (
    <PortalContainerContext.Provider value={container}>{children}</PortalContainerContext.Provider>
  );
}

export function usePortalContainer(override?: PortalContainer): PortalContainer {
  const inherited = useContext(PortalContainerContext);
  return override !== undefined ? override : inherited;
}
