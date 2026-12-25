import { useCallback, useState } from "react"
import {
  defaultControllerLayout,
  parseControllerLayout,
  type ControllerLayout,
  type ControllerVisibility,
} from "@kumori/web-stream-client"

const LAYOUT_KEY = "kumori.controller.layout.v1"
const VISIBILITY_KEY = "kumori.controller.visibility.v1"
function readVisibility(): ControllerVisibility {
  try {
    const value = localStorage.getItem(VISIBILITY_KEY)
    if (value === "show" || value === "hide") return value
  } catch {}
  return "auto"
}
/** Host adapter: shared viewer components never access storage themselves. */
export function useLocalControllerVisibility() {
  const [visibility, setVisibility] = useState(readVisibility)
  const update = useCallback((value: ControllerVisibility) => {
    setVisibility(value)
    try {
      localStorage.setItem(VISIBILITY_KEY, value)
    } catch {}
  }, [])
  return [visibility, update] as const
}
export function useLocalControllerLayout() {
  const [layout, setLayout] = useState(() => {
    try {
      return (
        parseControllerLayout(JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "null")) ??
        defaultControllerLayout()
      )
    } catch {
      return defaultControllerLayout()
    }
  })
  const update = useCallback((value: ControllerLayout) => {
    // Report storage failure to the editor so its draft survives and saving can be retried.
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(value))
    setLayout(value)
  }, [])
  return [layout, update] as const
}
