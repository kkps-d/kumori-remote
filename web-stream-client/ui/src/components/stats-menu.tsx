import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@kumori/ui"
import { useRef, useState } from "react"
import { Activity, CircleHelp } from "lucide-react"

import { StatsHelpDialog } from "@/components/stats-help-dialog"

interface StatsMenuProps {
  basic: boolean
  advanced: boolean
  onBasicChange: (checked: boolean) => void
  onAdvancedChange: (checked: boolean) => void
}

export function StatsMenu({ basic, advanced, onBasicChange, onAdvancedChange }: StatsMenuProps) {
  const [helpOpen, setHelpOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)

  return (
    <>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                ref={triggerRef}
                render={<Button variant="quiet" size="compact-icon" aria-label="Statistics" />}
              />
            }
          >
            <Activity aria-hidden />
          </TooltipTrigger>
          <TooltipContent>Statistics</TooltipContent>
        </Tooltip>
        <DropdownMenuContent density="compact" className="w-auto min-w-40">
          <DropdownMenuCheckboxItem checked={basic} onCheckedChange={onBasicChange}>
            Basic
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem checked={advanced} onCheckedChange={onAdvancedChange}>
            Advanced
          </DropdownMenuCheckboxItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setHelpOpen(true)}>
            <CircleHelp aria-hidden />
            Help
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <StatsHelpDialog open={helpOpen} onOpenChange={setHelpOpen} returnFocus={triggerRef} />
    </>
  )
}
