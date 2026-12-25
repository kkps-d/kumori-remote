import { InlineGroup, InlineOption, InlineAction } from "./InlineOptions"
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
import type { ControllerProfile, ControllerVisibility } from "@kumori/web-stream-client"
import { Gamepad2 } from "lucide-react"

export function ControllerMenu({
  inline = false,
  visibility,
  onVisibilityChange,
  supported,
  loading,
  layoutError,
  onEdit,
  profile,
  switching,
  profileError,
  onProfileChange,
  onProfileRefresh,
  onOpenChange,
}: {
  inline?: boolean
  visibility: ControllerVisibility
  onVisibilityChange: (value: ControllerVisibility) => void
  supported: boolean
  loading: boolean
  layoutError: string
  profile: ControllerProfile | null
  switching: boolean
  profileError: string | null
  onProfileChange?: (profile: ControllerProfile) => void
  onProfileRefresh?: () => void
  onEdit: () => void
  onOpenChange: (open: boolean) => void
}) {
  if (inline)
    return (
      <div className="viewer-inline-page">
        <section>
          <h3>Touch controller</h3>
          <InlineGroup value={visibility} onValueChange={onVisibilityChange}>
            <InlineOption value="auto">Auto</InlineOption>
            <InlineOption value="show">Show</InlineOption>
            <InlineOption value="hide">Hide</InlineOption>
          </InlineGroup>
        </section>
        <hr />
        <section>
          <h3>Controller</h3>
          <InlineGroup
            value={profile ?? ""}
            onValueChange={(value) => onProfileChange?.(value as ControllerProfile)}
          >
            <InlineOption value="xbox360" disabled={!onProfileChange || switching}>
              Xbox
            </InlineOption>
            <InlineOption value="dualsense" disabled={!onProfileChange || switching}>
              PlayStation
            </InlineOption>
          </InlineGroup>
        </section>
        {profile && (
          <p className="controller-menu-note">Some games need a restart after switching.</p>
        )}
        {switching && (
          <p role="status" className="controller-menu-note">
            Switching controller…
          </p>
        )}
        {profileError && (
          <>
            <p role="alert" className="controller-menu-note">
              {profileError}
            </p>
            <InlineAction disabled={switching || !onProfileRefresh} onClick={onProfileRefresh}>
              Refresh controller status
            </InlineAction>
          </>
        )}
        <hr />
        <InlineAction disabled={!supported || loading || switching} onClick={onEdit}>
          Customize layout
        </InlineAction>
        {!supported && (
          <p className="controller-menu-note">Controller input unavailable on this host.</p>
        )}
        {layoutError && (
          <p role="status" className="controller-menu-note">
            {layoutError}
          </p>
        )}
        {loading && <p className="controller-menu-note">Loading your layout…</p>}
      </div>
    )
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
        <DropdownMenuGroup>
          <DropdownMenuLabel>Controller</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={profile ?? ""}
            onValueChange={(value) => onProfileChange?.(value as ControllerProfile)}
          >
            <DropdownMenuRadioItem value="xbox360" disabled={!onProfileChange || switching}>
              Xbox
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="dualsense" disabled={!onProfileChange || switching}>
              PlayStation
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        {profile && (
          <p className="controller-menu-note">Some games need a restart after switching.</p>
        )}
        {switching && (
          <p role="status" className="controller-menu-note">
            Switching controller…
          </p>
        )}
        {profileError && (
          <>
            <p role="alert" className="controller-menu-note">
              {profileError}
            </p>
            <DropdownMenuItem disabled={switching || !onProfileRefresh} onClick={onProfileRefresh}>
              Refresh controller status
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={!supported || loading || switching} onClick={onEdit}>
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
