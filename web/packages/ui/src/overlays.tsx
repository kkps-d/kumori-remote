import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { Popover as BasePopover } from "@base-ui/react/popover";
import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import { X } from "lucide-react";
import { Button } from "./index";
import { componentClassName } from "./component-classes";
import { usePortalContainer, type PortalContainer } from "./portal-container";
import { popupCollisionAvoidance, type PopupPositioningProps } from "./popup-positioning";

export function TooltipProvider({ delay = 0, ...props }: BaseTooltip.Provider.Props) {
  return <BaseTooltip.Provider {...props} delay={delay} />;
}
export const Tooltip = BaseTooltip.Root;
export const TooltipTrigger = BaseTooltip.Trigger;

export function TooltipContent({
  className,
  side = "bottom",
  sideOffset = 8,
  container,
  ...props
}: BaseTooltip.Popup.Props &
  Pick<BaseTooltip.Positioner.Props, "side" | "sideOffset"> & {
    container?: PortalContainer;
  }) {
  const portalContainer = usePortalContainer(container);
  return (
    <BaseTooltip.Portal container={portalContainer}>
      <BaseTooltip.Positioner className="k-tooltip-positioner" side={side} sideOffset={sideOffset}>
        <BaseTooltip.Popup {...props} className={componentClassName("k-tooltip", className)} />
      </BaseTooltip.Positioner>
    </BaseTooltip.Portal>
  );
}

export const Popover = BasePopover.Root;
export const PopoverTrigger = BasePopover.Trigger;
export const PopoverTitle = BasePopover.Title;

export function PopoverContent({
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
}: BasePopover.Popup.Props &
  PopupPositioningProps & {
    density?: "default" | "compact";
    container?: PortalContainer;
  }) {
  const portalContainer = usePortalContainer(container);
  return (
    <BasePopover.Portal container={portalContainer}>
      <BasePopover.Positioner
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
        <BasePopover.Popup
          {...props}
          className={componentClassName(`k-popover k-popover--${density}`, className)}
        />
      </BasePopover.Positioner>
    </BasePopover.Portal>
  );
}

export const Dialog = BaseDialog.Root;
export const DialogClose = BaseDialog.Close;
export const DialogDescription = BaseDialog.Description;

export function DialogTitle({ className, ...props }: BaseDialog.Title.Props) {
  return (
    <BaseDialog.Title {...props} className={componentClassName("k-dialog-title", className)} />
  );
}

export function DialogContent({
  density = "default",
  className,
  container,
  children,
  ...props
}: BaseDialog.Popup.Props & {
  density?: "default" | "compact";
  container?: PortalContainer;
}) {
  const portalContainer = usePortalContainer(container);
  return (
    <BaseDialog.Portal container={portalContainer}>
      <BaseDialog.Backdrop className="k-dialog-backdrop" />
      <BaseDialog.Popup
        {...props}
        className={componentClassName(`k-dialog k-dialog--${density}`, className)}
      >
        {children}
        <BaseDialog.Close
          render={
            <Button
              variant="quiet"
              size={density === "compact" ? "compact-icon" : "icon"}
              className="k-dialog-close"
              aria-label="Close"
            />
          }
        >
          <X aria-hidden="true" />
        </BaseDialog.Close>
      </BaseDialog.Popup>
    </BaseDialog.Portal>
  );
}
