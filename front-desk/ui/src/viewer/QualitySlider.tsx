import type { StreamInfo, StreamSettings } from "@kumori/web-stream-client";
import { useState } from "react";
import { qualityOptions, resolveSimpleStreamSettings } from "./simple-settings";
import "./quality-slider.css";

export function QualitySlider({
  info,
  onChange,
}: {
  info: StreamInfo;
  onChange: (change: Partial<StreamSettings>) => void | Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const options = qualityOptions(info);
  const maximum = options.findLastIndex((option) => option.available);
  const selected = options.findIndex(
    (option) =>
      option.resolution.width === info.settings.width && option.height === info.settings.height,
  );
  const disabled = pending || maximum < 0;

  async function select(index: number) {
    const option = options[index];
    if (disabled || !option?.available || index === selected) return;
    setPending(true);
    try {
      await onChange(resolveSimpleStreamSettings(info, option.height));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="viewer-quality" aria-busy={pending}>
      <div className="viewer-quality-rail">
        <div className="viewer-quality-track" aria-hidden="true">
          <span style={{ width: `${Math.max(0, selected) * 50}%` }} />
          {options.map((option, index) => (
            <i
              key={option.label}
              data-available={option.available}
              data-selected={index <= selected}
              style={{ left: `${index * 50}%` }}
            />
          ))}
        </div>
        <input
          type="range"
          className="viewer-quality-slider"
          aria-label="Stream quality"
          aria-valuetext={selected < 0 ? "Custom" : options[selected].label}
          min={0}
          max={Math.max(0, maximum)}
          step={1}
          value={Math.max(0, selected)}
          disabled={disabled || maximum === 0}
          style={{ width: `calc(${Math.max(0, maximum) * 50}% + 24px)` }}
          onChange={(event) => void select(Number(event.target.value))}
        />
      </div>
      <div className="viewer-quality-labels">
        {options.map((option, index) => (
          <button
            key={option.label}
            type="button"
            disabled={disabled || !option.available}
            aria-pressed={index === selected}
            title={option.available ? undefined : "Not available for this stream"}
            onClick={() => void select(index)}
          >
            {option.label}
          </button>
        ))}
      </div>
      {maximum < 0 && (
        <p role="status" className="viewer-quality-note">
          Quality presets aren’t available for this stream.
        </p>
      )}
    </div>
  );
}
