import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@kumori/ui";
import type { MouseMode, TouchMode } from "@kumori/web-stream-client";
import { MousePointer2 } from "lucide-react";
import { INPUT_RATES_HZ, type InputSettings } from "./saved-settings";

interface InputMenuProps extends Omit<InputSettings, "mouse"> {
  mouse: MouseMode;
  gamingAvailable: boolean;
  disabled: boolean;
  touchSupported: boolean | null;
  onMouseChange: (mouse: MouseMode) => void;
  onTouchChange: (touch: TouchMode) => void;
  onRateChange: (rateHz: number) => void;
  onOpenChange?: (open: boolean) => void;
}

export function InputMenu({
  mouse,
  gamingAvailable,
  touch,
  rateHz,
  disabled,
  touchSupported,
  onMouseChange,
  onTouchChange,
  onRateChange,
  onOpenChange,
}: InputMenuProps) {
  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              disabled={disabled}
              render={
                <Button
                  variant="quiet"
                  size="compact-icon"
                  className="viewer-pill-btn"
                  aria-label="Input"
                />
              }
            />
          }
        >
          <MousePointer2 size={17} aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>Input</TooltipContent>
      </Tooltip>
      <DropdownMenuContent density="compact" className="viewer-popover viewer-popover--menu">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Mouse</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={mouse} onValueChange={onMouseChange}>
            <DropdownMenuRadioItem value="gaming" disabled={!gamingAvailable} closeOnClick>
              {gamingAvailable ? "Gaming" : "Gaming unavailable"}
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="absolute">Absolute</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="relative">Relative</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Touch</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={touch} onValueChange={onTouchChange}>
            <DropdownMenuRadioItem value="touchscreen" disabled={touchSupported !== true}>
              {touchLabel(touchSupported)}
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="direct">Direct</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="trackpad">Trackpad</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Rate</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={rateHz} onValueChange={onRateChange}>
            {INPUT_RATES_HZ.map((rate) => (
              <DropdownMenuRadioItem key={rate} value={rate}>
                {rate} Hz
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function touchLabel(supported: boolean | null) {
  if (supported === null) return "Touchscreen availability unknown";
  return supported ? "Touchscreen" : "Touchscreen unavailable";
}
