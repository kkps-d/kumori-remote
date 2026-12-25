import {
  Button,
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@kumori/ui"
import { Volume1, Volume2, VolumeX } from "lucide-react"

interface VolumeMenuProps {
  inline?: boolean
  volume: number
  muted: boolean
  disabled: boolean
  onVolumeChange: (volume: number) => void
  onToggleMuted: () => void
  onOpenChange?: (open: boolean) => void
}

export function VolumeMenu({
  inline = false,
  volume,
  muted,
  disabled,
  onVolumeChange,
  onToggleMuted,
  onOpenChange,
}: VolumeMenuProps) {
  const percent = muted ? 0 : Math.round(volume * 100)
  const VolumeIcon = getVolumeIcon(percent)

  if (inline)
    return (
      <fieldset disabled={disabled} className="viewer-inline-page">
        <div className="viewer-volume-head flex items-center justify-between gap-2">
          <h3 className="viewer-popover-heading">Volume</h3>
          <span className="viewer-volume-percent text-[0.72rem] font-semibold tabular-nums [color:#b7c4ca]">
            {percent}%
          </span>
        </div>
        <div className="viewer-volume-row flex items-center gap-2">
          <Button
            variant="quiet"
            size="compact-icon"
            className="viewer-pill-btn [&:hover:not(:disabled)]:[background:rgb(255_255_255_/_12%)]! [&:hover:not(:disabled)]:[color:#fff]! rounded-[999px]! [color:#dde6eb]! bg-transparent!"
            onClick={onToggleMuted}
            aria-label={muted ? "Unmute audio" : "Mute audio"}
          >
            <VolumeIcon size={16} aria-hidden="true" />
          </Button>
          <input
            type="range"
            className="viewer-volume-slider [flex:1] min-w-0 h-5 m-0 [accent-color:#a3ceda] cursor-pointer"
            min={0}
            max={100}
            step={1}
            value={percent}
            aria-label="Volume level"
            aria-valuetext={`${percent}%`}
            onChange={(event) => onVolumeChange(Number(event.target.value) / 100)}
          />
        </div>
      </fieldset>
    )
  return (
    <Popover onOpenChange={onOpenChange}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              disabled={disabled}
              render={
                <Button
                  variant="quiet"
                  size="compact-icon"
                  className="viewer-pill-btn [&:hover:not(:disabled)]:[background:rgb(255_255_255_/_12%)]! [&:hover:not(:disabled)]:[color:#fff]! rounded-[999px]! [color:#dde6eb]! bg-transparent!"
                  aria-label="Volume"
                />
              }
            />
          }
        >
          <VolumeIcon size={17} aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>Volume</TooltipContent>
      </Tooltip>

      <PopoverContent
        density="compact"
        className="viewer-glass viewer-popover [border-color:rgb(255_255_255_/_12%)]! [color:#eef3f6]! [&_.k-menu-label]:[color:#c8dce7] [&_.k-menu-label]:[font-family:var(--font-body,_'Manrope',_sans-serif)] [&_.k-menu-label]:text-[var(--text-caption)] [&_.k-menu-label]:font-[750] [&_.k-menu-label]:leading-[var(--leading-body)] [&_.k-menu-label]:tracking-[0.05em] [&_.k-menu-label]:uppercase [&_.viewer-popover-heading]:[color:#c8dce7] [&_.viewer-popover-heading]:[font-family:var(--font-body,_'Manrope',_sans-serif)] [&_.viewer-popover-heading]:text-[var(--text-caption)] [&_.viewer-popover-heading]:font-[750] [&_.viewer-popover-heading]:leading-[var(--leading-body)] [&_.viewer-popover-heading]:tracking-[0.05em] [&_.viewer-popover-heading]:uppercase [&_.viewer-popover-heading]:m-0 [&_.k-label]:[color:#eef3f6] viewer-popover--volume [&.viewer-popover--volume]:w-[14.5rem] [&.viewer-popover--volume]:gap-[0.5rem]"
      >
        <div className="viewer-volume-head flex items-center justify-between gap-2">
          <PopoverTitle className="viewer-popover-heading">Volume</PopoverTitle>
          <span className="viewer-volume-percent text-[0.72rem] font-semibold tabular-nums [color:#b7c4ca]">
            {percent}%
          </span>
        </div>
        <div className="viewer-volume-row flex items-center gap-2">
          <Button
            variant="quiet"
            size="compact-icon"
            className="viewer-pill-btn [&:hover:not(:disabled)]:[background:rgb(255_255_255_/_12%)]! [&:hover:not(:disabled)]:[color:#fff]! rounded-[999px]! [color:#dde6eb]! bg-transparent!"
            onClick={onToggleMuted}
            aria-label={muted ? "Unmute audio" : "Mute audio"}
          >
            <VolumeIcon size={16} aria-hidden="true" />
          </Button>
          <input
            type="range"
            className="viewer-volume-slider [flex:1] min-w-0 h-5 m-0 [accent-color:#a3ceda] cursor-pointer"
            min={0}
            max={100}
            step={1}
            value={percent}
            aria-label="Volume level"
            aria-valuetext={`${percent}%`}
            onChange={(event) => onVolumeChange(Number(event.target.value) / 100)}
          />
        </div>
      </PopoverContent>
    </Popover>
  )
}

function getVolumeIcon(percent: number) {
  if (percent === 0) return VolumeX
  if (percent < 50) return Volume1
  return Volume2
}
