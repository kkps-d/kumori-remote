import type { ComponentProps } from "react";
import { Input as BaseInput } from "@base-ui/react/input";
import { componentClassName } from "./component-classes";

export function Input({ className, ...props }: BaseInput.Props) {
  return <BaseInput {...props} className={componentClassName("k-input", className)} />;
}

export function Label({ className, ...props }: ComponentProps<"label">) {
  return <label {...props} className={["k-label", className].filter(Boolean).join(" ")} />;
}

export function Notice({
  variant = "neutral",
  className,
  ...props
}: ComponentProps<"div"> & { variant?: "neutral" | "warning" | "error" }) {
  return (
    <div
      {...props}
      className={["k-notice", `k-notice--${variant}`, className].filter(Boolean).join(" ")}
    />
  );
}
