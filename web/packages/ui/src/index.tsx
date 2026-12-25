import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type AnchorHTMLAttributes,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { Button as BaseButton } from "@base-ui/react/button";
import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { Accordion as BaseAccordion } from "@base-ui/react/accordion";
import { ChevronDown, Moon, Sun } from "lucide-react";

type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";
type ButtonSize = "default" | "icon" | "compact" | "compact-icon";

export * from "./fields";
export * from "./overlays";
export * from "./menu";
export * from "./portal-container";
export * from "./select";
export type { PopupPositioningProps } from "./popup-positioning";

function classes(...values: (string | undefined)[]) {
  return values.filter(Boolean).join(" ");
}

export function Button({
  variant = "primary",
  size = "default",
  className,
  loading = false,
  children,
  ...props
}: BaseButton.Props & { variant?: ButtonVariant; size?: ButtonSize; loading?: boolean }) {
  return (
    <BaseButton
      {...props}
      aria-busy={loading || undefined}
      data-loading={loading || undefined}
      className={(state) =>
        classes(
          "k-button",
          `k-button--${variant}`,
          `k-button--${size}`,
          typeof className === "function" ? className(state) : className,
        )
      }
    >
      {children}
      {loading && (
        <span className="k-button-loader">
          <Spinner />
        </span>
      )}
    </BaseButton>
  );
}

export function Spinner() {
  return (
    <svg className="k-spinner" viewBox="0 0 24 24" aria-hidden="true">
      <circle
        cx="12"
        cy="12"
        r="9"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeDasharray="42 15"
      />
    </svg>
  );
}

export function LinkButton({
  variant = "primary",
  className,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: Exclude<ButtonVariant, "danger"> }) {
  return <a {...props} className={classes("k-button", `k-button--${variant}`, className)} />;
}

type BrandAppearance = "auto" | "light" | "dark" | "overlay";

export function Brand({
  appearance = "auto",
  className,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { appearance?: BrandAppearance }) {
  return (
    <a
      aria-label="Kumori home"
      href="/"
      {...props}
      data-appearance={appearance}
      className={classes("k-brand", className)}
    >
      <span className="k-brand-mark" aria-hidden="true" />
      <span>kumori</span>
    </a>
  );
}

export function Container({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={classes("k-container", className)} />;
}

export function Badge({
  size = "default",
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { size?: "default" | "compact" }) {
  return <span {...props} className={classes("k-badge", `k-badge--${size}`, className)} />;
}

type Theme = "light" | "dark";
const ThemeContext = createContext<{ theme: Theme; toggleTheme: () => void } | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>("light");
  const requestedTheme = useRef<Theme>("light");
  const activeTransition = useRef<ViewTransition | null>(null);

  useEffect(() => {
    requestedTheme.current = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    setTheme(requestedTheme.current);
    return () => activeTransition.current?.skipTransition();
  }, []);

  function toggleTheme() {
    requestedTheme.current = requestedTheme.current === "light" ? "dark" : "light";
    activeTransition.current?.skipTransition();
    // Persist the choice before snapshot capture so an immediate reload keeps it.
    try {
      localStorage.setItem("kumori-theme", requestedTheme.current);
    } catch {
      // The toggle still works when browser privacy settings block storage.
    }

    function applyTheme() {
      const nextTheme = requestedTheme.current;
      // Capture the icon, accessible label, and page colors in the same new view.
      flushSync(() => setTheme(nextTheme));
      document.documentElement.dataset.theme = nextTheme;
    }

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!document.startViewTransition || reducedMotion) {
      applyTheme();
      return;
    }

    const transition = document.startViewTransition(applyTheme);
    activeTransition.current = transition;
    document.documentElement.dataset.themeTransition = "";
    // A rapid second toggle intentionally skips the previous snapshot animation.
    void transition.ready.catch(() => {});
    void transition.finished.then(() => {
      if (activeTransition.current === transition) {
        activeTransition.current = null;
        delete document.documentElement.dataset.themeTransition;
      }
    });
  }

  return <ThemeContext.Provider value={{ theme, toggleTheme }}>{children}</ThemeContext.Provider>;
}

export function ThemeToggle({ iconOnly = false }: { iconOnly?: boolean }) {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("ThemeToggle must be inside ThemeProvider");
  const dark = context.theme === "dark";
  return (
    <Button
      variant="quiet"
      size={iconOnly ? "icon" : "default"}
      onClick={context.toggleTheme}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
    >
      <span className="k-theme-icon" data-theme={context.theme} aria-hidden="true">
        <Sun className="k-theme-icon-sun" />
        <Moon className="k-theme-icon-moon" />
      </span>
      {!iconOnly && <span>{dark ? "Light mode" : "Dark mode"}</span>}
    </Button>
  );
}

export function Tabs(props: BaseTabs.Root.Props) {
  return <BaseTabs.Root {...props} />;
}

export function TabsList({ className, children, ...props }: BaseTabs.List.Props) {
  return (
    <BaseTabs.List
      activateOnFocus
      {...props}
      className={(state) =>
        classes("k-tabs-list", typeof className === "function" ? className(state) : className)
      }
    >
      {children}
      <BaseTabs.Indicator className="k-tabs-indicator" />
    </BaseTabs.List>
  );
}

export function Tab({ className, ...props }: BaseTabs.Tab.Props) {
  return (
    <BaseTabs.Tab
      {...props}
      className={(state) =>
        classes("k-tab", typeof className === "function" ? className(state) : className)
      }
    />
  );
}

export function TabPanel({ className, ...props }: BaseTabs.Panel.Props) {
  return (
    <BaseTabs.Panel
      {...props}
      className={(state) =>
        classes("k-tab-panel", typeof className === "function" ? className(state) : className)
      }
    />
  );
}

export function DisclosureGroup(props: BaseAccordion.Root.Props<string>) {
  return <BaseAccordion.Root {...props} className="k-disclosures" />;
}

export function Disclosure({
  title,
  children,
  value,
}: {
  title: string;
  children: ReactNode;
  value: string;
}) {
  return (
    <BaseAccordion.Item className="k-disclosure" value={value}>
      <BaseAccordion.Header className="k-disclosure-heading">
        <BaseAccordion.Trigger className="k-disclosure-trigger">
          {title}
          <ChevronDown aria-hidden="true" />
        </BaseAccordion.Trigger>
      </BaseAccordion.Header>
      <BaseAccordion.Panel className="k-disclosure-panel" keepMounted>
        <div className="k-disclosure-content">{children}</div>
      </BaseAccordion.Panel>
    </BaseAccordion.Item>
  );
}
export { Switch } from "./switch";
