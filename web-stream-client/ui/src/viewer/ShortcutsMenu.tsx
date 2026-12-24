import { InlineAction } from "./InlineOptions"
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@kumori/ui"
import { Keyboard } from "lucide-react"

import type { InputSender } from "@kumori/web-stream-client"

// Shortcuts the browser or client OS keeps for itself, as `KeyboardEvent.code`s in press order.
const SHORTCUTS = [
  { label: "Win", codes: ["MetaLeft"] },
  { label: "Alt+Tab", codes: ["AltLeft", "Tab"] },
  { label: "Alt+F4", codes: ["AltLeft", "F4"] },
  { label: "Ctrl+W", codes: ["ControlLeft", "KeyW"] },
  { label: "Ctrl+Shift+Esc", codes: ["ControlLeft", "ShiftLeft", "Escape"] },
]

interface ShortcutsMenuProps {
  inline?: boolean
  sender?: InputSender
  onOpenChange?: (open: boolean) => void
  disabled: boolean
}

/** Toolbar menu that sends key combinations the browser wouldn't pass through. */
export function ShortcutsMenu({
  sender,
  disabled,
  onOpenChange,
  inline = false,
}: ShortcutsMenuProps) {
  function press(codes: string[]) {
    if (!sender) return
    for (const code of codes) sender.key(code, true)
    for (const code of codes.toReversed()) sender.key(code, false)
  }

  if (inline)
    return (
      <fieldset disabled={disabled} className="viewer-inline-page">
        {SHORTCUTS.map(({ label, codes }) => (
          <InlineAction key={label} onClick={() => press(codes)}>
            {label}
          </InlineAction>
        ))}
        {/* SendInput can't produce Ctrl+Alt+Del; only SendSAS from a service can. */}
        <Tooltip>
          <TooltipTrigger
            // Disabled items ignore the pointer by default, which would hide the tooltip.
            render={<InlineAction disabled className="data-disabled:pointer-events-auto" />}
          >
            Ctrl+Alt+Del
          </TooltipTrigger>
          <TooltipContent side="left">
            Needs the streamer agent to run as a Windows service
          </TooltipContent>
        </Tooltip>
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
                  aria-label="Send shortcut"
                />
              }
            />
          }
        >
          <Keyboard size={17} aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>Send shortcut</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        density="compact"
        className="viewer-glass viewer-popover [border-color:rgb(255_255_255_/_12%)]! [color:#eef3f6]! [&_.k-menu-label]:[color:#c8dce7] [&_.k-menu-label]:[font-family:var(--font-body,_'Manrope',_sans-serif)] [&_.k-menu-label]:text-[var(--text-caption)] [&_.k-menu-label]:font-[750] [&_.k-menu-label]:leading-[var(--leading-body)] [&_.k-menu-label]:tracking-[0.05em] [&_.k-menu-label]:uppercase [&_.viewer-popover-heading]:[color:#c8dce7] [&_.viewer-popover-heading]:[font-family:var(--font-body,_'Manrope',_sans-serif)] [&_.viewer-popover-heading]:text-[var(--text-caption)] [&_.viewer-popover-heading]:font-[750] [&_.viewer-popover-heading]:leading-[var(--leading-body)] [&_.viewer-popover-heading]:tracking-[0.05em] [&_.viewer-popover-heading]:uppercase [&_.viewer-popover-heading]:m-0 [&_.k-label]:[color:#eef3f6] viewer-popover--menu [&.viewer-popover--menu]:min-w-[11rem]"
      >
        {SHORTCUTS.map(({ label, codes }) => (
          <DropdownMenuItem key={label} onClick={() => press(codes)}>
            {label}
          </DropdownMenuItem>
        ))}
        {/* SendInput can't produce Ctrl+Alt+Del; only SendSAS from a service can. */}
        <Tooltip>
          <TooltipTrigger
            // Disabled items ignore the pointer by default, which would hide the tooltip.
            render={<DropdownMenuItem disabled className="data-disabled:pointer-events-auto" />}
          >
            Ctrl+Alt+Del
          </TooltipTrigger>
          <TooltipContent side="left">
            Needs the streamer agent to run as a Windows service
          </TooltipContent>
        </Tooltip>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
