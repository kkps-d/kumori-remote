import type { Menu } from "@base-ui/react/menu";

export type PopupPositioningProps = Pick<
  Menu.Positioner.Props,
  | "side"
  | "align"
  | "sideOffset"
  | "alignOffset"
  | "anchor"
  | "positionMethod"
  | "collisionBoundary"
  | "collisionPadding"
  | "collisionAvoidance"
  | "sticky"
>;

export const popupCollisionAvoidance = {
  side: "flip",
  align: "flip",
  fallbackAxisSide: "none",
} satisfies NonNullable<PopupPositioningProps["collisionAvoidance"]>;
