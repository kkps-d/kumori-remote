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
} from "@kumori/ui"
import {
  scaleToHeight,
  type Resolution,
  type StreamInfo,
  type StreamSettings,
} from "@kumori/web-stream-client"
import { LoaderCircle, Video } from "lucide-react"
import { useId } from "react"
import { QualitySlider } from "./QualitySlider"

const FRAMERATES = [15, 30, 60, 120]
const BITRATES_KBPS = [2000, 4000, 8000, 15000, 25000]
const SCALED_HEIGHTS = [2160, 1440, 1080, 720, 480]

interface StreamSettingsMenuProps {
  inline?: boolean
  simpleMode?: boolean
  info?: StreamInfo
  error?: string
  disabled: boolean
  onChange: (change: Partial<StreamSettings>) => void | Promise<void>
  onOpenChange?: (open: boolean) => void
}

export function StreamSettingsMenu({
  inline = false,
  simpleMode = false,
  info,
  error,
  disabled,
  onChange,
  onOpenChange,
}: StreamSettingsMenuProps) {
  const label = simpleMode ? "Stream quality" : "Stream settings"

  if (inline)
    return (
      <fieldset disabled={disabled} className="viewer-inline-page">
        <h3 className="viewer-popover-heading">{label}</h3>
        {info && simpleMode && <QualitySlider info={info} onChange={onChange} />}
        {info && !simpleMode && <SettingsFields info={info} onChange={onChange} />}
        {!info && !error && (
          <p
            role="status"
            className="viewer-settings-loading flex items-center gap-2 m-[8px_0_0] text-[0.82rem] [color:#b7c4ca]"
          >
            <LoaderCircle
              size={15}
              className="viewer-spin [animation:viewer-spin_900ms_linear_infinite]"
              aria-hidden="true"
            />
            Loading…
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="viewer-settings-error m-[8px_0_0] text-[0.8rem] [color:#f28b82]"
          >
            {error}
          </p>
        )}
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
                  aria-label={label}
                />
              }
            />
          }
        >
          <Video size={17} aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>

      <PopoverContent
        density="compact"
        className="viewer-glass viewer-popover [border-color:rgb(255_255_255_/_12%)]! [color:#eef3f6]! [&_.k-menu-label]:[color:#c8dce7] [&_.k-menu-label]:[font-family:var(--font-body,_'Manrope',_sans-serif)] [&_.k-menu-label]:text-[var(--text-caption)] [&_.k-menu-label]:font-[750] [&_.k-menu-label]:leading-[var(--leading-body)] [&_.k-menu-label]:tracking-[0.05em] [&_.k-menu-label]:uppercase [&_.viewer-popover-heading]:[color:#c8dce7] [&_.viewer-popover-heading]:[font-family:var(--font-body,_'Manrope',_sans-serif)] [&_.viewer-popover-heading]:text-[var(--text-caption)] [&_.viewer-popover-heading]:font-[750] [&_.viewer-popover-heading]:leading-[var(--leading-body)] [&_.viewer-popover-heading]:tracking-[0.05em] [&_.viewer-popover-heading]:uppercase [&_.viewer-popover-heading]:m-0 [&_.k-label]:[color:#eef3f6] viewer-popover--settings [&.viewer-popover--settings]:w-[16.5rem]"
      >
        <PopoverTitle className="viewer-popover-heading">{label}</PopoverTitle>
        {info && simpleMode && <QualitySlider info={info} onChange={onChange} />}
        {info && !simpleMode && <SettingsFields info={info} onChange={onChange} />}
        {!info && !error && (
          <p
            role="status"
            className="viewer-settings-loading flex items-center gap-2 m-[8px_0_0] text-[0.82rem] [color:#b7c4ca]"
          >
            <LoaderCircle
              size={15}
              className="viewer-spin [animation:viewer-spin_900ms_linear_infinite]"
              aria-hidden="true"
            />
            Loading…
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="viewer-settings-error m-[8px_0_0] text-[0.8rem] [color:#f28b82]"
          >
            {error}
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}

function SettingsFields({
  info,
  onChange,
}: {
  info: StreamInfo
  onChange: StreamSettingsMenuProps["onChange"]
}) {
  const { settings, source, limits } = info
  const resolutions = resolutionOptions(source, limits.resolution).map((size) => ({
    value: resolutionKey(size),
    label: `${size.width}×${size.height}${resolutionKey(size) === resolutionKey(source) ? " (native)" : ""}`,
  }))
  const framerates = choices(FRAMERATES, limits.framerate, settings.framerate).map((fps) => ({
    value: String(fps),
    label: `${fps} fps`,
  }))
  const bitrates = choices(BITRATES_KBPS, limits.bitrateKbps, settings.bitrateKbps).map((kbps) => ({
    value: String(kbps),
    label: `${kbps / 1000} Mbps`,
  }))
  const encoders = info.encoders.map((encoder) => ({
    value: encoder.id,
    label: encoder.label,
    disabled: encoder.available !== true,
    description:
      encoder.available === null
        ? "Availability unknown"
        : (encoder.unavailableReason ?? undefined),
  }))

  return (
    <div className="viewer-settings-fields grid gap-2.5 mt-2.5">
      <SettingField
        label="Resolution"
        items={resolutions}
        value={resolutionKey(settings)}
        onChange={(value) => {
          const [width, height] = value.split("x").map(Number)
          onChange({ width, height })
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
  )
}

interface SettingItem {
  value: string
  label: string
  disabled?: boolean
  description?: string
}

function SettingField({
  label,
  items,
  value,
  onChange,
}: {
  label: string
  items: SettingItem[]
  value: string
  onChange: (value: string) => void
}) {
  const id = useId()

  return (
    <div className="viewer-setting-field grid gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Select items={items} value={value} onValueChange={(next) => next !== null && onChange(next)}>
        <SelectTrigger density="compact" id={id} className="viewer-setting-select w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent density="compact">
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value} disabled={item.disabled}>
                {item.description ? (
                  <span className="viewer-setting-option flex flex-col">
                    <span>{item.label}</span>
                    <span className="viewer-setting-option-note text-[0.72rem] text-(--color-text-secondary)">
                      {item.description}
                    </span>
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
  )
}

function resolutionOptions(source: Resolution, largest: Resolution): Resolution[] {
  const scaled = SCALED_HEIGHTS.filter((height) => height < largest.height).map((height) =>
    scaleToHeight(source, height),
  )
  return [largest, ...scaled]
}

function choices(presets: number[], max: number, current: number): number[] {
  const values = new Set([...presets.filter((value) => value < max), max, current])
  return [...values].sort((a, b) => a - b)
}

function resolutionKey({ width, height }: Resolution) {
  return `${width}x${height}`
}
