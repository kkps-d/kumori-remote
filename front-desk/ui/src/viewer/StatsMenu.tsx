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
                        ? "viewer-pill-btn [&:hover:not(:disabled)]:[background:rgb(255_255_255_/_12%)]! [&:hover:not(:disabled)]:[color:#fff]! rounded-[999px]! [color:#dde6eb]! bg-transparent! viewer-pill-btn--active [&:hover:not(:disabled)]:[background:#b6dbe5]! [&:hover:not(:disabled)]:[color:#163540]! [&.viewer-pill-btn--active]:[background:#a3ceda]! [&.viewer-pill-btn--active]:[color:#163540]!"
                        : "viewer-pill-btn [&:hover:not(:disabled)]:[background:rgb(255_255_255_/_12%)]! [&:hover:not(:disabled)]:[color:#fff]! rounded-[999px]! [color:#dde6eb]! bg-transparent!"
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
        <DropdownMenuContent
          density="compact"
          className="viewer-popover [background:rgb(18_20_22_/_72%)]! [backdrop-filter:blur(20px)] [-webkit-backdrop-filter:blur(20px)] [border-color:rgb(255_255_255_/_12%)]! [color:#eef3f6]! [&_.k-menu-label]:[color:#c8dce7] [&_.k-menu-label]:[font-family:var(--font-body,_'Manrope',_sans-serif)] [&_.k-menu-label]:text-[var(--text-caption)] [&_.k-menu-label]:font-[750] [&_.k-menu-label]:leading-[var(--leading-body)] [&_.k-menu-label]:tracking-[0.05em] [&_.k-menu-label]:uppercase [&_.viewer-popover-heading]:[color:#c8dce7] [&_.viewer-popover-heading]:[font-family:var(--font-body,_'Manrope',_sans-serif)] [&_.viewer-popover-heading]:text-[var(--text-caption)] [&_.viewer-popover-heading]:font-[750] [&_.viewer-popover-heading]:leading-[var(--leading-body)] [&_.viewer-popover-heading]:tracking-[0.05em] [&_.viewer-popover-heading]:uppercase [&_.viewer-popover-heading]:m-0 [&_.k-label]:[color:#eef3f6] viewer-popover--menu [&.viewer-popover--menu]:min-w-[11rem]"
        >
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
          className="viewer-stats-help flex flex-col max-h-[min(82svh,_640px)] max-w-140 p-0! overflow-hidden"
        >
          <header className="viewer-stats-help-head p-[18px_22px_14px] [border-bottom:1px_solid_var(--color-border)]">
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
            className="viewer-stats-help-body p-[16px_22px] overflow-y-auto min-h-0"
          >
            <StatsHelpSection title="Basic" stats={basicStats} />
            <div className="viewer-stats-help-div h-[1px] bg-(--color-border) m-[16px_0]" />
            <StatsHelpSection title="Advanced" stats={[...advancedStats, framePacing]} />
          </div>
          <footer className="viewer-stats-help-foot flex justify-end p-[12px_22px] [border-top:1px_solid_var(--color-border)]">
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
    <section
      aria-label={`${title} statistics help`}
      className="viewer-stats-help-section [&_h3]:text-[0.85rem] [&_h3]:mb-2.5 [&_dl]:grid [&_dl]:gap-2.5 [&_dl]:m-0 [&_dl]:text-[0.84rem]"
    >
      <h3>{title}</h3>
      <dl>
        {stats.map(({ name, help }) => (
          <div
            key={name}
            className="viewer-stats-help-row grid grid-cols-[136px_minmax(0,_1fr)] gap-3 [&_dt]:font-semibold [&_dt]:text-(--color-heading) [&_dd]:m-0 [&_dd]:text-(--color-text-secondary) [&_dd]:leading-[1.45] max-[640px]:grid-cols-[1fr] max-[640px]:gap-1"
          >
            <dt>{name}</dt>
            <dd>{help}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
