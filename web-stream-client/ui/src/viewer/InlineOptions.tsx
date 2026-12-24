import { createContext, useContext, type ReactNode } from "react"
const Options = createContext<{ value: unknown; change: (value: any) => void }>({
  value: null,
  change: () => {},
})
export function InlineGroup({
  value,
  onValueChange,
  children,
}: {
  value: unknown
  onValueChange: (value: any) => void
  children: ReactNode
}) {
  return (
    <Options.Provider value={{ value, change: onValueChange }}>
      <div className="viewer-inline-options">{children}</div>
    </Options.Provider>
  )
}
export function InlineOption({
  value,
  disabled,
  children,
}: {
  value: unknown
  disabled?: boolean
  closeOnClick?: boolean
  children: ReactNode
}) {
  const options = useContext(Options)
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={options.value === value}
      onClick={() => options.change(value)}
    >
      {children}
    </button>
  )
}
export function InlineAction({
  children,
  disabled,
  onClick,
}: {
  children?: ReactNode
  className?: string
  disabled?: boolean
  onClick?: () => void
}) {
  return (
    <button type="button" disabled={disabled} onClick={onClick}>
      {children}
    </button>
  )
}
