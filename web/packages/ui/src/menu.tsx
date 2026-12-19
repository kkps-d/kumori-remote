import { Menu as BaseMenu } from "@base-ui/react/menu";
import { Check } from "lucide-react";
import { componentClassName } from "./component-classes";
import { usePortalContainer, type PortalContainer } from "./portal-container";
import { popupCollisionAvoidance, type PopupPositioningProps } from "./popup-positioning";

export const DropdownMenu = BaseMenu.Root;
export const DropdownMenuTrigger = BaseMenu.Trigger;
export const DropdownMenuGroup = BaseMenu.Group;
export const DropdownMenuRadioGroup = BaseMenu.RadioGroup;

export function DropdownMenuContent({
  className,
  density = "default",
  align = "start",
  side = "bottom",
  sideOffset = 8,
  alignOffset = 0,
  collisionPadding = 8,
  collisionAvoidance = popupCollisionAvoidance,
  collisionBoundary,
  anchor,
  positionMethod,
  sticky,
  container,
  ...props
}: BaseMenu.Popup.Props &
  PopupPositioningProps & {
    density?: "default" | "compact";
    container?: PortalContainer;
  }) {
  const portalContainer = usePortalContainer(container);
  return (
    <BaseMenu.Portal container={portalContainer}>
      <BaseMenu.Positioner
        className="k-positioner"
        align={align}
        side={side}
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        collisionPadding={collisionPadding}
        collisionAvoidance={collisionAvoidance}
        collisionBoundary={collisionBoundary}
        anchor={anchor}
        positionMethod={positionMethod}
        sticky={sticky}
      >
        <BaseMenu.Popup
          {...props}
          className={componentClassName(`k-menu k-menu--${density}`, className)}
        />
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  );
}

export function DropdownMenuLabel({ className, ...props }: BaseMenu.GroupLabel.Props) {
  return (
    <BaseMenu.GroupLabel {...props} className={componentClassName("k-menu-label", className)} />
  );
}

export function DropdownMenuItem({ className, ...props }: BaseMenu.Item.Props) {
  return <BaseMenu.Item {...props} className={componentClassName("k-option", className)} />;
}

export function DropdownMenuRadioItem({ className, children, ...props }: BaseMenu.RadioItem.Props) {
  return (
    <BaseMenu.RadioItem
      {...props}
      className={componentClassName("k-option k-option--choice", className)}
    >
      {children}
      <BaseMenu.RadioItemIndicator className="k-option-indicator">
        <Check aria-hidden="true" />
      </BaseMenu.RadioItemIndicator>
    </BaseMenu.RadioItem>
  );
}

export function DropdownMenuCheckboxItem({
  className,
  children,
  ...props
}: BaseMenu.CheckboxItem.Props) {
  return (
    <BaseMenu.CheckboxItem
      {...props}
      className={componentClassName("k-option k-option--choice", className)}
    >
      {children}
      <BaseMenu.CheckboxItemIndicator className="k-option-indicator">
        <Check aria-hidden="true" />
      </BaseMenu.CheckboxItemIndicator>
    </BaseMenu.CheckboxItem>
  );
}

export function DropdownMenuSeparator({ className, ...props }: BaseMenu.Separator.Props) {
  return (
    <BaseMenu.Separator {...props} className={componentClassName("k-menu-separator", className)} />
  );
}
