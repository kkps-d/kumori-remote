import { createRoot } from "react-dom/client"
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type PopupPositioningProps,
} from "@kumori/ui"
import "../../src/index.css"

const options = new URLSearchParams(location.search)
const kind = options.get("kind")
const edge = options.get("edge") === "end" ? "end" : "start"
const positioning: PopupPositioningProps = {
  side: options.get("side") === "top" ? "top" : "bottom",
  align: options.get("align") === "end" ? "end" : undefined,
  sideOffset: Number(options.get("sideOffset") ?? 8),
  alignOffset: Number(options.get("alignOffset") ?? 0),
  positionMethod: "fixed",
}
document.documentElement.dataset.theme = options.get("theme") === "dark" ? "dark" : "light"

export function PositioningFixture() {
  let control = (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button size="compact" style={{ width: 160 }}>
            Open menu
          </Button>
        }
      />
      <DropdownMenuContent density="compact" {...positioning} style={{ width: 240 }}>
        <DropdownMenuItem>First option</DropdownMenuItem>
        <DropdownMenuItem>Second option</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
  if (kind === "select") {
    control = (
      <Select
        defaultValue="first"
        items={[
          { value: "first", label: "First option" },
          { value: "second", label: "Second option" },
        ]}
      >
        <SelectTrigger density="compact" aria-label="Positioning select">
          <SelectValue />
        </SelectTrigger>
        <SelectContent density="compact" {...positioning} style={{ width: 240 }}>
          <SelectItem value="first">First option</SelectItem>
          <SelectItem value="second">Second option</SelectItem>
        </SelectContent>
      </Select>
    )
  } else if (kind === "popover") {
    control = (
      <Popover>
        <PopoverTrigger
          render={
            <Button size="compact" style={{ width: 160 }}>
              Open popover
            </Button>
          }
        />
        <PopoverContent density="compact" {...positioning} style={{ width: 240 }}>
          <PopoverTitle>Positioning popover</PopoverTitle>
          <p>Popover content</p>
        </PopoverContent>
      </Popover>
    )
  }
  return (
    <main
      style={{ height: "100svh", position: "relative", background: "var(--color-surface-raised)" }}
    >
      <h1 className="sr-only">Popup positioning fixture</h1>
      <div
        className="positioning-anchor"
        style={{
          position: "absolute",
          top: 300,
          width: 160,
          [edge === "start" ? "left" : "right"]: 16,
        }}
      >
        {control}
      </div>
    </main>
  )
}
createRoot(document.getElementById("root")!).render(<PositioningFixture />)
