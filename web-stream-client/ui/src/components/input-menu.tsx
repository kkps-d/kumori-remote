import type { ReactNode } from "react"
import { MousePointer2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { MouseMode, TouchMode } from "@kumori/web-stream-client"
import { INPUT_RATES_HZ, type InputSettings } from "@/lib/saved-settings"

interface InputMenuProps extends Omit<InputSettings, "mouse"> {
  mouse: MouseMode
  gamingAvailable: boolean
  disabled: boolean
  touchSupported: boolean | null
  onMouseChange: (mouse: MouseMode) => void
  onTouchChange: (touch: TouchMode) => void
  onRateChange: (rateHz: number) => void
}

/** Toolbar menu for the mouse and touch modes and how often pointer input is sent. */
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
}: InputMenuProps) {
  return (
    <InputDropdown disabled={disabled}>
      <MouseOptions
        mouse={mouse}
        onMouseChange={onMouseChange}
        gamingAvailable={gamingAvailable}
        includeAbsolute
      />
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
    </InputDropdown>
  )
}

export function GameMouseMenu({
  mouse,
  onMouseChange,
}: Pick<InputMenuProps, "mouse" | "onMouseChange">) {
  return (
    <InputDropdown>
      <MouseOptions mouse={mouse} onMouseChange={onMouseChange} gamingAvailable />
    </InputDropdown>
  )
}

function MouseOptions({
  mouse,
  onMouseChange,
  gamingAvailable,
  includeAbsolute,
}: Pick<InputMenuProps, "mouse" | "onMouseChange" | "gamingAvailable"> & {
  includeAbsolute?: boolean
}) {
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>Mouse</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={mouse} onValueChange={onMouseChange}>
        {includeAbsolute && (
          <DropdownMenuRadioItem value="absolute">Absolute</DropdownMenuRadioItem>
        )}
        <DropdownMenuRadioItem value="relative" closeOnClick={!includeAbsolute}>
          Relative
        </DropdownMenuRadioItem>
        {gamingAvailable && (
          <DropdownMenuRadioItem value="gaming" closeOnClick>
            Gaming
          </DropdownMenuRadioItem>
        )}
      </DropdownMenuRadioGroup>
    </DropdownMenuGroup>
  )
}

function InputDropdown({ disabled, children }: { disabled?: boolean; children: ReactNode }) {
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              disabled={disabled}
              render={<Button variant="ghost" size="icon" aria-label="Input" />}
            />
          }
        >
          <MousePointer2 aria-hidden />
        </TooltipTrigger>
        <TooltipContent>Input</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-auto min-w-40">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function touchLabel(supported: boolean | null) {
  if (supported === null) return "Touchscreen availability unknown"
  return supported ? "Touchscreen" : "Touchscreen unavailable"
}
