import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@kumori/ui"
import type { ControllerVisibility } from "@kumori/web-stream-client"
import { Gamepad2 } from "lucide-react"

export function ControllerMenu({
  visibility,
  onVisibilityChange,
  supported,
  loading,
  layoutError,
  onEdit,
  onOpenChange,
}: {
  visibility: ControllerVisibility
  onVisibilityChange: (value: ControllerVisibility) => void
  supported: boolean
  loading: boolean
  layoutError: string
  onEdit: () => void
  onOpenChange: (open: boolean) => void
}) {
  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        render={
          <Button
            variant="quiet"
            size="compact-icon"
            className="controller-menu-trigger"
            aria-label="Touch controller"
          />
        }
      >
        <Gamepad2 size={18} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent density="compact" className="viewer-popover controller-menu">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Touch controller</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={visibility} onValueChange={onVisibilityChange}>
            <DropdownMenuRadioItem value="auto">Auto</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="show">Show</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="hide">Hide</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={!supported || loading} onClick={onEdit}>
          Customize layout
        </DropdownMenuItem>
        {!supported && (
          <p className="controller-menu-note">Controller input unavailable on this host.</p>
        )}
        {layoutError && (
          <p role="status" className="controller-menu-note">
            {layoutError}
          </p>
        )}
        {loading && <p className="controller-menu-note">Loading your layout…</p>}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
