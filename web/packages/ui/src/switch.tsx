import type { ButtonHTMLAttributes } from "react";

export function Switch({
  checked,
  onCheckedChange,
  className = "",
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onChange"> & {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <button
      {...props}
      type="button"
      role="switch"
      aria-checked={checked}
      className={`k-switch ${className}`}
      onClick={() => onCheckedChange(!checked)}
    >
      <span />
    </button>
  );
}
