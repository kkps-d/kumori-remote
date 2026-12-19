import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@kumori/ui";
import { Activity, CircleHelp } from "lucide-react";
import { useRef, useState } from "react";
import type { StatsMode } from "./saved-settings";
import { advancedStats, basicStats, framePacing } from "./stat-definitions";

interface StatsMenuProps {
  mode: StatsMode;
  onModeChange: (mode: StatsMode) => void;
  onOpenChange?: (open: boolean) => void;
}

export function StatsMenu({ mode, onModeChange, onOpenChange }: StatsMenuProps) {
  const [helpOpen, setHelpOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  return (
    <>
      <DropdownMenu onOpenChange={onOpenChange}>
        <Tooltip>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                ref={triggerRef}
                render={
                  <Button
                    variant="quiet"
                    size="compact-icon"
                    className={
                      mode !== "none"
                        ? "viewer-pill-btn viewer-pill-btn--active"
                        : "viewer-pill-btn"
                    }
                    aria-label="Statistics"
                  />
                }
              />
            }
          >
            <Activity size={17} aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>Statistics</TooltipContent>
        </Tooltip>
        <DropdownMenuContent density="compact" className="viewer-popover viewer-popover--menu">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Statistics HUD</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={mode}
              onValueChange={(value) => {
                if (value === "none" || value === "basic" || value === "advanced") {
                  onModeChange(value);
                }
              }}
            >
              <DropdownMenuRadioItem value="none" closeOnClick>
                None
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="basic" closeOnClick>
                Basic
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="advanced" closeOnClick>
                Advanced
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setHelpOpen(true)}>
            <CircleHelp size={15} aria-hidden="true" />
            Metric definitions
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent
          density="compact"
          initialFocus={titleRef}
          finalFocus={triggerRef}
          className="viewer-stats-help"
        >
          <header className="viewer-stats-help-head">
            <DialogTitle ref={titleRef} tabIndex={-1}>
              Statistics help
            </DialogTitle>
            <DialogDescription>
              Most values update about once a second. Rates and averages use changes since the
              previous sample. — means unavailable or waiting for enough data.
            </DialogDescription>
          </header>
          <div
            role="region"
            aria-label="Statistics explanations"
            tabIndex={0}
            className="viewer-stats-help-body"
          >
            <StatsHelpSection title="Basic" stats={basicStats} />
            <div className="viewer-stats-help-div" />
            <StatsHelpSection title="Advanced" stats={[...advancedStats, framePacing]} />
          </div>
          <footer className="viewer-stats-help-foot">
            <DialogClose render={<Button variant="secondary" size="compact" />}>Done</DialogClose>
          </footer>
        </DialogContent>
      </Dialog>
    </>
  );
}

function StatsHelpSection({
  title,
  stats,
}: {
  title: string;
  stats: readonly { name: string; help: string }[];
}) {
  return (
    <section aria-label={`${title} statistics help`} className="viewer-stats-help-section">
      <h3>{title}</h3>
      <dl>
        {stats.map(({ name, help }) => (
          <div key={name} className="viewer-stats-help-row">
            <dt>{name}</dt>
            <dd>{help}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
