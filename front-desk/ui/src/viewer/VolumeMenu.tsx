import {
  Button,
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@kumori/ui";
import { Volume1, Volume2, VolumeX } from "lucide-react";

interface VolumeMenuProps {
  volume: number;
  muted: boolean;
  disabled: boolean;
  onVolumeChange: (volume: number) => void;
  onToggleMuted: () => void;
  onOpenChange?: (open: boolean) => void;
}

export function VolumeMenu({
  volume,
  muted,
  disabled,
  onVolumeChange,
  onToggleMuted,
  onOpenChange,
}: VolumeMenuProps) {
  const percent = muted ? 0 : Math.round(volume * 100);
  const VolumeIcon = getVolumeIcon(percent);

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
                  className="viewer-pill-btn"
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

      <PopoverContent density="compact" className="viewer-popover viewer-popover--volume">
        <div className="viewer-volume-head">
          <PopoverTitle className="viewer-popover-heading">Volume</PopoverTitle>
          <span className="viewer-volume-percent">{percent}%</span>
        </div>
        <div className="viewer-volume-row">
          <Button
            variant="quiet"
            size="compact-icon"
            className="viewer-pill-btn"
            onClick={onToggleMuted}
            aria-label={muted ? "Unmute audio" : "Mute audio"}
          >
            <VolumeIcon size={16} aria-hidden="true" />
          </Button>
          <input
            type="range"
            className="viewer-volume-slider"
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
  );
}

function getVolumeIcon(percent: number) {
  if (percent === 0) return VolumeX;
  if (percent < 50) return Volume1;
  return Volume2;
}
