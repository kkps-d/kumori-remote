import { Spinner } from "@kumori/ui"
import { useId, useState } from "react"
import { InlineGroup, InlineOption, InlineAction } from "./InlineOptions"
import {
  Button,
  Switch,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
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
import { Gamepad2, Info } from "lucide-react"

export function ControllerMenu({
  inline = false,
  gyro = false,
  onGyroChange,
  gyroError,
  haptics = false,
  onHapticsChange,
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
  onPairPhone,
  phoneConnected = false,
}: {
  gyro?: boolean
  onGyroChange?: (enabled: boolean) => void
  gyroError?: string
  haptics?: boolean
  onHapticsChange?: (enabled: boolean) => void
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
  onPairPhone?: () => void
  phoneConnected?: boolean
  onOpenChange: (open: boolean) => void
}) {
  const infoId = useId()
  const [infoOpen, setInfoOpen] = useState(false)
  const info = (
    <Tooltip
      open={infoOpen}
      triggerId={infoId}
      onOpenChange={(open, details) => setInfoOpen(details.reason === "trigger-press" || open)}
    >
      <TooltipTrigger
        id={infoId}
        className="controller-info"
        aria-label="Controller information"
        onClick={() => setInfoOpen(true)}
      >
        <Info size={14} aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent>Some games need a restart after switching.</TooltipContent>
    </Tooltip>
  )
  const gyroControl = (
    <>
      <div className="controller-gyro">
        <span>Gyro</span>
        <Switch
          aria-label="Gyro"
          checked={gyro && profile === "dualsense"}
          disabled={profile !== "dualsense" || switching || !supported}
          onCheckedChange={(value) => onGyroChange?.(value)}
        />
        {gyroError && <p role="alert">{gyroError}</p>}
      </div>
      <div className="controller-gyro">
        <span>Haptics</span>
        <Switch
          aria-label="Haptics"
          checked={haptics}
          disabled={!supported || !onHapticsChange}
          onCheckedChange={(value) => onHapticsChange?.(value)}
        />
      </div>
    </>
  )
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
          <h3>Controller {info}</h3>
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
        {gyroControl}
        {switching && (
          <p role="status" className="controller-menu-note">
            Switching controller…
          </p>
        )}
        {!switching && !profileError && profile === null && onProfileChange && (
          <p role="status" className="controller-menu-note">
            No controller attached. Select Xbox or PlayStation to attach one.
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
        <InlineAction
          disabled={!supported || loading || switching || phoneConnected}
          onClick={onEdit}
        >
          Customize layout
        </InlineAction>
        {onPairPhone && (
          <InlineAction onClick={onPairPhone}>
            {phoneConnected ? "Manage phone controller" : "Pair phone controller"}
          </InlineAction>
        )}
        {!supported && (
          <p className="controller-menu-note">Controller input unavailable on this host.</p>
        )}
        {layoutError && (
          <p role="status" className="controller-menu-note">
            {layoutError}
          </p>
        )}
        {loading && (
          <p className="controller-menu-note k-loading-status">
            <Spinner />
            Loading your layout…
          </p>
        )}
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
          <div className="controller-heading">
            <DropdownMenuLabel>Controller</DropdownMenuLabel>
            {info}
          </div>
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
        {gyroControl}
        {switching && (
          <p role="status" className="controller-menu-note">
            Switching controller…
          </p>
        )}
        {!switching && !profileError && profile === null && onProfileChange && (
          <p role="status" className="controller-menu-note">
            No controller attached. Select Xbox or PlayStation to attach one.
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
        <DropdownMenuItem
          disabled={!supported || loading || switching || phoneConnected}
          onClick={onEdit}
        >
          Customize layout
        </DropdownMenuItem>
        {onPairPhone && (
          <DropdownMenuItem onClick={onPairPhone}>
            {phoneConnected ? "Manage phone controller" : "Pair phone controller"}
          </DropdownMenuItem>
        )}
        {!supported && (
          <p className="controller-menu-note">Controller input unavailable on this host.</p>
        )}
        {layoutError && (
          <p role="status" className="controller-menu-note">
            {layoutError}
          </p>
        )}
        {loading && (
          <p className="controller-menu-note k-loading-status">
            <Spinner />
            Loading your layout…
          </p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
