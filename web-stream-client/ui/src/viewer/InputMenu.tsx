import { InlineGroup, InlineOption } from "./InlineOptions"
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
} from "@kumori/ui"
import type { MouseMode, TouchMode } from "@kumori/web-stream-client"
import { MousePointer2 } from "lucide-react"
import { INPUT_RATES_HZ, type InputSettings } from "./saved-settings"

interface InputMenuProps extends Omit<InputSettings, "mouse"> {
  inline?: boolean
  mouse: MouseMode
  gamingAvailable: boolean
  disabled: boolean
  touchSupported: boolean | null
  onMouseChange: (mouse: MouseMode) => void
  onTouchChange: (touch: TouchMode) => void
  onRateChange: (rateHz: number) => void
  onOpenChange?: (open: boolean) => void
}

export function InputMenu({
  inline = false,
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
  if (inline)
    return (
      <fieldset disabled={disabled} className="viewer-inline-page">
        <section>
          <h3 className="viewer-popover-heading">Mouse</h3>
          <InlineGroup value={mouse} onValueChange={onMouseChange}>
            <InlineOption value="gaming" disabled={!gamingAvailable} closeOnClick>
              {gamingAvailable ? "Gaming" : "Gaming unavailable"}
            </InlineOption>
            <InlineOption value="absolute">Absolute</InlineOption>
            <InlineOption value="relative">Relative</InlineOption>
          </InlineGroup>
        </section>
        <hr />
        <section>
          <h3 className="viewer-popover-heading">Touch</h3>
          <InlineGroup value={touch} onValueChange={onTouchChange}>
            <InlineOption value="touchscreen" disabled={touchSupported !== true}>
              {touchLabel(touchSupported)}
            </InlineOption>
            <InlineOption value="direct">Direct</InlineOption>
            <InlineOption value="trackpad">Trackpad</InlineOption>
          </InlineGroup>
        </section>
        <hr />
        <section>
          <h3 className="viewer-popover-heading">Rate</h3>
          <InlineGroup value={rateHz} onValueChange={onRateChange}>
            {INPUT_RATES_HZ.map((rate) => (
              <InlineOption key={rate} value={rate}>
                {rate} Hz
              </InlineOption>
            ))}
          </InlineGroup>
        </section>
      </fieldset>
    )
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
                  className="viewer-pill-btn [&:hover:not(:disabled)]:[background:rgb(255_255_255_/_12%)]! [&:hover:not(:disabled)]:[color:#fff]! rounded-[999px]! [color:#dde6eb]! bg-transparent!"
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
      <DropdownMenuContent
        density="compact"
        className="viewer-glass viewer-popover [border-color:rgb(255_255_255_/_12%)]! [color:#eef3f6]! viewer-popover--menu [&.viewer-popover--menu]:min-w-[11rem]"
      >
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
  )
}

function touchLabel(supported: boolean | null) {
  if (supported === null) return "Touchscreen availability unknown"
  return supported ? "Touchscreen" : "Touchscreen unavailable"
}
