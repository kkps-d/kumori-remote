import {
  Button,
  Label,
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@kumori/ui";
import {
  scaleToHeight,
  type Resolution,
  type StreamInfo,
  type StreamSettings,
} from "@kumori/web-stream-client";
import { LoaderCircle, SlidersHorizontal } from "lucide-react";
import { useId } from "react";

const FRAMERATES = [15, 30, 60, 120];
const BITRATES_KBPS = [2000, 4000, 8000, 15000, 25000];
const SCALED_HEIGHTS = [2160, 1440, 1080, 720, 480];

interface StreamSettingsMenuProps {
  info?: StreamInfo;
  error?: string;
  disabled: boolean;
  onChange: (change: Partial<StreamSettings>) => void;
  onOpenChange?: (open: boolean) => void;
}

export function StreamSettingsMenu({
  info,
  error,
  disabled,
  onChange,
  onOpenChange,
}: StreamSettingsMenuProps) {
  const label = "Stream settings";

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
                  aria-label={label}
                />
              }
            />
          }
        >
          <SlidersHorizontal size={17} aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>

      <PopoverContent density="compact" className="viewer-popover viewer-popover--settings">
        <PopoverTitle className="viewer-popover-heading">{label}</PopoverTitle>
        {info ? (
          <SettingsFields info={info} onChange={onChange} />
        ) : (
          !error && (
            <p role="status" className="viewer-settings-loading">
              <LoaderCircle size={15} className="viewer-spin" aria-hidden="true" />
              Loading…
            </p>
          )
        )}
        {error && (
          <p role="alert" className="viewer-settings-error">
            {error}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}

function SettingsFields({
  info,
  onChange,
}: {
  info: StreamInfo;
  onChange: StreamSettingsMenuProps["onChange"];
}) {
  const { settings, source, limits } = info;
  const resolutions = resolutionOptions(source, limits.resolution).map((size) => ({
    value: resolutionKey(size),
    label: `${size.width}×${size.height}${resolutionKey(size) === resolutionKey(source) ? " (native)" : ""}`,
  }));
  const framerates = choices(FRAMERATES, limits.framerate, settings.framerate).map((fps) => ({
    value: String(fps),
    label: `${fps} fps`,
  }));
  const bitrates = choices(BITRATES_KBPS, limits.bitrateKbps, settings.bitrateKbps).map((kbps) => ({
    value: String(kbps),
    label: `${kbps / 1000} Mbps`,
  }));
  const encoders = info.encoders.map((encoder) => ({
    value: encoder.id,
    label: encoder.label,
    disabled: encoder.available !== true,
    description:
      encoder.available === null
        ? "Availability unknown"
        : (encoder.unavailableReason ?? undefined),
  }));

  return (
    <div className="viewer-settings-fields">
      <SettingField
        label="Resolution"
        items={resolutions}
        value={resolutionKey(settings)}
        onChange={(value) => {
          const [width, height] = value.split("x").map(Number);
          onChange({ width, height });
        }}
      />
      <SettingField
        label="Frame rate"
        items={framerates}
        value={String(settings.framerate)}
        onChange={(value) => onChange({ framerate: Number(value) })}
      />
      <SettingField
        label="Bitrate"
        items={bitrates}
        value={String(settings.bitrateKbps)}
        onChange={(value) => onChange({ bitrateKbps: Number(value) })}
      />
      <SettingField
        label="Encoder"
        items={encoders}
        value={settings.encoder}
        onChange={(encoder) => onChange({ encoder })}
      />
    </div>
  );
}

interface SettingItem {
  value: string;
  label: string;
  disabled?: boolean;
  description?: string;
}

function SettingField({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: SettingItem[];
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();

  return (
    <div className="viewer-setting-field">
      <Label htmlFor={id}>{label}</Label>
      <Select items={items} value={value} onValueChange={(next) => next !== null && onChange(next)}>
        <SelectTrigger density="compact" id={id} className="viewer-setting-select">
          <SelectValue />
        </SelectTrigger>
        <SelectContent density="compact">
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value} disabled={item.disabled}>
                {item.description ? (
                  <span className="viewer-setting-option">
                    <span>{item.label}</span>
                    <span className="viewer-setting-option-note">{item.description}</span>
                  </span>
                ) : (
                  item.label
                )}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}

function resolutionOptions(source: Resolution, largest: Resolution): Resolution[] {
  const scaled = SCALED_HEIGHTS.filter((height) => height < largest.height).map((height) =>
    scaleToHeight(source, height),
  );
  return [largest, ...scaled];
}

function choices(presets: number[], max: number, current: number): number[] {
  const values = new Set([...presets.filter((value) => value < max), max, current]);
  return [...values].sort((a, b) => a - b);
}

function resolutionKey({ width, height }: Resolution) {
  return `${width}x${height}`;
}
