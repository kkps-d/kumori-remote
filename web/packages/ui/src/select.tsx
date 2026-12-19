import { Select as BaseSelect } from "@base-ui/react/select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { componentClassName } from "./component-classes";
import { usePortalContainer, type PortalContainer } from "./portal-container";
import { popupCollisionAvoidance, type PopupPositioningProps } from "./popup-positioning";

export const Select = BaseSelect.Root;
export const SelectGroup = BaseSelect.Group;
export const SelectValue = BaseSelect.Value;

export function SelectTrigger({
  density = "default",
  className,
  children,
  ...props
}: BaseSelect.Trigger.Props & { density?: "default" | "compact" }) {
  return (
    <BaseSelect.Trigger
      {...props}
      className={componentClassName(`k-select k-select--${density}`, className)}
    >
      {children}
      <BaseSelect.Icon>
        <ChevronDown aria-hidden="true" />
      </BaseSelect.Icon>
    </BaseSelect.Trigger>
  );
}

export function SelectContent({
  density = "default",
  side = "bottom",
  align = "start",
  sideOffset = 8,
  alignOffset = 0,
  collisionPadding = 8,
  collisionAvoidance = popupCollisionAvoidance,
  collisionBoundary,
  anchor,
  positionMethod,
  sticky,
  alignItemWithTrigger = false,
  container,
  className,
  children,
  ...props
}: BaseSelect.Popup.Props &
  PopupPositioningProps & {
    density?: "default" | "compact";
    alignItemWithTrigger?: boolean;
    container?: PortalContainer;
  }) {
  const portalContainer = usePortalContainer(container);
  return (
    <BaseSelect.Portal container={portalContainer}>
      <BaseSelect.Positioner
        className="k-positioner"
        side={side}
        align={align}
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        collisionPadding={collisionPadding}
        collisionAvoidance={collisionAvoidance}
        collisionBoundary={collisionBoundary}
        anchor={anchor}
        positionMethod={positionMethod}
        sticky={sticky}
        alignItemWithTrigger={alignItemWithTrigger}
      >
        <BaseSelect.Popup
          {...props}
          className={componentClassName(`k-select-popup k-select-popup--${density}`, className)}
        >
          <BaseSelect.ScrollUpArrow className="k-select-scroll">
            <ChevronUp aria-hidden="true" />
          </BaseSelect.ScrollUpArrow>
          <BaseSelect.List>{children}</BaseSelect.List>
          <BaseSelect.ScrollDownArrow className="k-select-scroll">
            <ChevronDown aria-hidden="true" />
          </BaseSelect.ScrollDownArrow>
        </BaseSelect.Popup>
      </BaseSelect.Positioner>
    </BaseSelect.Portal>
  );
}

export function SelectItem({ className, children, ...props }: BaseSelect.Item.Props) {
  return (
    <BaseSelect.Item
      {...props}
      className={componentClassName("k-option k-option--choice", className)}
    >
      <BaseSelect.ItemText>{children}</BaseSelect.ItemText>
      <BaseSelect.ItemIndicator className="k-option-indicator">
        <Check aria-hidden="true" />
      </BaseSelect.ItemIndicator>
    </BaseSelect.Item>
  );
}
