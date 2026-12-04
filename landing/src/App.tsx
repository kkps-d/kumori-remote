import { useState } from "react";
import {
  Badge,
  Brand,
  Button,
  Container,
  Disclosure,
  DisclosureGroup,
  LinkButton,
  Tab,
  TabPanel,
  Tabs,
  TabsList,
  ThemeProvider,
  ThemeToggle,
} from "@kumori/ui";
import {
  AppWindow,
  AudioLines,
  Check,
  Cloud,
  Code2,
  Gamepad2,
  Globe2,
  Keyboard,
  Laptop,
  Monitor,
  Network,
  Play,
  Server,
  ShieldCheck,
} from "lucide-react";

const collections = [
  {
    value: "desktops",
    label: "Desktops",
    icon: Monitor,
    title: "A familiar place.",
    description: "Your desktop, with a little more freedom to move.",
    resource: "Home workstation",
    detail: "Ubuntu GNOME · Desktop",
    others: ["The living-room PC", "Windows 11 · Desktop"],
    iconLabel: "Desktop",
  },
  {
    value: "apps",
    label: "Apps",
    icon: AppWindow,
    title: "Room for your ideas.",
    description: "Keep the tools on your hardware. Bring the browser.",
    resource: "Creative workspace",
    detail: "Containerized application",
    others: ["Development workspace", "Containerized application"],
    iconLabel: "Application",
  },
  {
    value: "games",
    label: "Games",
    icon: Gamepad2,
    title: "A change of scenery.",
    description: "Your games can stay home while you take another seat.",
    resource: "Game night",
    detail: "Containerized game",
    others: ["The weekend collection", "Containerized game"],
    iconLabel: "Game",
  },
];

function SpacePreview() {
  return (
    <div className="space-preview" aria-label="Illustrative Kumori resource library">
      <div className="preview-title">
        <span>Your space</span>
        <Badge>Illustrative preview</Badge>
      </div>
      <Tabs defaultValue="desktops">
        <TabsList aria-label="Explore resource types">
          {collections.map(({ value, label, icon: Icon }) => (
            <Tab value={value} key={value}>
              <Icon aria-hidden="true" />
              {label}
            </Tab>
          ))}
        </TabsList>
        {collections.map(
          ({ value, icon: Icon, title, description, resource, detail, others, iconLabel }) => (
            <TabPanel value={value} key={value}>
              <div className="preview-resource">
                <div className="resource-identity">
                  <Icon aria-hidden="true" />
                  <span>{iconLabel}</span>
                </div>
                <h3>{resource}</h3>
                <p>{detail}</p>
                <div className="resource-bottom">
                  <span>
                    <Check aria-hidden="true" />
                    Your hardware
                  </span>
                  <span>
                    In your browser
                    <Globe2 aria-hidden="true" />
                  </span>
                </div>
              </div>
              <div className="resource-row">
                <Icon aria-hidden="true" />
                <div>
                  <strong>{others[0]}</strong>
                  <span>{others[1]}</span>
                </div>
                <span className="resource-row-label">Example</span>
              </div>
              <div className="preview-caption">
                <h3>{title}</h3>
                <p>{description}</p>
              </div>
            </TabPanel>
          ),
        )}
      </Tabs>
    </div>
  );
}

function ConnectionRoute() {
  return (
    <div
      className="connection-route"
      aria-label="A host streams video and audio to the browser; the browser sends input back"
    >
      <div className="route-endpoint">
        <Server aria-hidden="true" />
        <strong>Your hardware</strong>
        <span>Apps, games, desktops</span>
      </div>
      <div className="route-middle">
        <span>
          <AudioLines aria-hidden="true" />
          Video & audio
        </span>
        <div className="route-track">
          <span />
        </div>
        <span>
          <Keyboard aria-hidden="true" />
          Keyboard & mouse
        </span>
      </div>
      <div className="route-endpoint">
        <Laptop aria-hidden="true" />
        <strong>Your browser</strong>
        <span>A window into your cloud</span>
      </div>
    </div>
  );
}

export function Setup({ gaming = false }: { gaming?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const command = "cd web-stream-client\nnpm ci\nnpm run dev";
  let copyFeedback = "Requires Node.js 24 or newer.";
  if (copyError) {
    copyFeedback = "Clipboard unavailable. Select the command above to copy it manually.";
  } else if (copied) {
    copyFeedback = "Commands copied to clipboard.";
  }
  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setCopyError(false);
    } catch {
      setCopyError(true);
      setCopied(false);
    }
  }
  return (
    <section id="get-started" className="setup-section" aria-labelledby="setup-title">
      <Container>
        <div className="setup-layout">
          <div className="section-intro">
            <h2 id="setup-title">
              Start small.
              <br />
              Leave room to grow.
            </h2>
            <p>
              {gaming
                ? "A single gaming host is a good place to begin. Explore the direct setup before building a bigger game cloud."
                : "A single computer is a good place to begin. Add more of the platform as the project takes shape."}
            </p>
            <Badge>
              <Code2 aria-hidden="true" />
              In active development
            </Badge>
          </div>
          <div className="setup-content">
            <Tabs defaultValue="direct">
              <TabsList aria-label="Deployment options">
                <Tab value="direct">Direct streaming</Tab>
                <Tab value="managed">A bigger cloud</Tab>
              </TabsList>
              <TabPanel value="direct">
                <h3>
                  {gaming
                    ? "Your gaming host. Your local network."
                    : "Your computer. Your local network."}
                </h3>
                <p>
                  Connect a browser directly to a streaming agent over a trusted LAN or VPN. The
                  simplest configuration has no relay, accounts, or front desk.
                </p>
                <ol className="setup-steps">
                  <li>
                    <strong>Prepare a host</strong>
                    <span>
                      {gaming
                        ? "Run a compatible Kumori streaming agent on your gaming host, or alongside a game inside a container."
                        : "Run a compatible Kumori streaming agent on your computer or inside a container."}
                    </span>
                  </li>
                  <li>
                    <strong>Start the web client</strong>
                    <span>From a local checkout, install and run the browser viewer:</span>
                    <div className="command-block">
                      <pre>
                        <code>{command}</code>
                      </pre>
                      <Button variant="quiet" onClick={copyCommand}>
                        {copied ? "Copied" : "Copy"}
                      </Button>
                    </div>
                    <span className="copy-feedback" role="status">
                      {copyFeedback}
                    </span>
                  </li>
                  <li>
                    <strong>Open your window</strong>
                    <span>
                      Visit localhost:5173 and enter the agent’s address. Both devices need a
                      directly reachable connection.
                    </span>
                  </li>
                </ol>
                <p className="setup-note">
                  <ShieldCheck aria-hidden="true" />
                  Use direct streaming only on a trusted LAN or VPN. This configuration has no
                  built-in authentication.
                </p>
              </TabPanel>
              <TabPanel value="managed">
                <h3>{gaming ? "More games. One front desk." : "More hosts. One front desk."}</h3>
                <p>
                  The planned architecture brings authentication, resource access, workload
                  management, and relay support into one self-hosted platform.
                </p>
                <div className="managed-route">
                  <Cloud aria-hidden="true" />
                  <div>
                    <strong>Front desk</strong>
                    <span>Identity, access, and session coordination</span>
                  </div>
                </div>
                <div className="managed-route">
                  <Network aria-hidden="true" />
                  <div>
                    <strong>Node management</strong>
                    <span>Place container workloads across your hosts</span>
                  </div>
                </div>
                <div className="managed-route">
                  <Globe2 aria-hidden="true" />
                  <div>
                    <strong>TURN relay</strong>
                    <span>A path when direct WebRTC is unavailable</span>
                  </div>
                </div>
                <p className="setup-note">
                  This architecture is being consolidated from predecessor projects. It is not a
                  turnkey deployment yet; start with direct streaming today.
                </p>
              </TabPanel>
            </Tabs>
          </div>
        </div>
      </Container>
    </section>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Container>
        <header className="site-header">
          <Brand />
          <nav aria-label="Main navigation">
            <a href="#how-it-works" className="k-button k-button--quiet">
              How it works
            </a>
            <a href="#get-started" className="k-button k-button--quiet">
              Get started
            </a>
            <ThemeToggle />
          </nav>
        </header>
      </Container>
      <main id="main">
        <Container>
          <section className="hero" aria-labelledby="hero-title">
            <div className="hero-copy">
              <h1 id="hero-title">
                Your cloud.
                <br />
                Your way.
              </h1>
              <p>
                Stream your apps, games, and desktops to a browser. Self-hosted on your hardware,
                and right at home.
              </p>
              <div className="hero-actions">
                <LinkButton href="#get-started">Find your setup</LinkButton>
                <a className="text-link" href="#how-it-works">
                  <Play aria-hidden="true" />
                  See how it works
                </a>
              </div>
              <div className="hero-footnote">
                <Server aria-hidden="true" />
                <span>Your hardware. A browser. A little Kumori.</span>
              </div>
            </div>
            <SpacePreview />
          </section>
          <section className="how-section" id="how-it-works" aria-labelledby="how-title">
            <div className="section-heading">
              <h2 id="how-title">
                A browser on this side.
                <br />
                Your hardware on the other.
              </h2>
              <p>
                The heavy lifting stays with the host. Kumori carries the picture and sound to your
                browser, and your input back.
              </p>
            </div>
            <ConnectionRoute />
            <div className="mechanism-notes">
              <div>
                <h3>The host does the work</h3>
                <p>
                  Run an application in a container or connect to a physical computer. Your host
                  captures and encodes the session.
                </p>
              </div>
              <div>
                <h3>The browser brings it closer</h3>
                <p>
                  WebRTC carries video, audio, and input between both ends. Open the web client and
                  connect to your host.
                </p>
              </div>
            </div>
          </section>
          <section className="possibilities" aria-labelledby="possibilities-title">
            <div className="possibilities-heading">
              <h2 id="possibilities-title">
                A different seat.
                <br />
                The same possibilities.
              </h2>
              <p>
                Keep the computer where it belongs.
                <br />
                Take the experience somewhere comfortable.
              </p>
            </div>
            <div className="use-case-list">
              <article>
                <AppWindow aria-hidden="true" />
                <div>
                  <h3>Make space for a project.</h3>
                  <p>
                    Put an application and its environment in a container, then reach it through the
                    browser.
                  </p>
                </div>
                <span>Apps</span>
              </article>
              <article>
                <Gamepad2 aria-hidden="true" />
                <div>
                  <h3>Settle in for game night.</h3>
                  <p>
                    Run a game on your host and stream the session to the screen in front of you.
                  </p>
                </div>
                <span>Games</span>
              </article>
              <article>
                <Monitor aria-hidden="true" />
                <div>
                  <h3>Bring your desktop along.</h3>
                  <p>
                    Connect to an Ubuntu GNOME or Windows desktop without moving the machine itself.
                  </p>
                </div>
                <span>Desktops</span>
              </article>
            </div>
          </section>
        </Container>
        <Setup />
        <Container>
          <section className="faq-section" aria-labelledby="faq-title">
            <div>
              <h2 id="faq-title">
                A few things
                <br />
                before you connect.
              </h2>
              <p>Self-hosting should start with a clear picture.</p>
            </div>
            <DisclosureGroup multiple defaultValue={["hardware"]}>
              <Disclosure value="hardware" title="Where does my session actually run?">
                <p>
                  On hardware you operate. Kumori streams an application, game, or desktop from that
                  host to your browser. This project does not provide rented cloud computers.
                </p>
              </Disclosure>
              <Disclosure value="network" title="Can I connect from outside my home?">
                <p>
                  The direct configuration needs a reachable host over a trusted network or VPN. The
                  broader architecture adds a front desk and TURN relay for access behind NAT, but
                  that deployment is still being consolidated.
                </p>
              </Disclosure>
              <Disclosure value="install" title="What do I need in the browser?">
                <p>
                  The web streaming client. It receives video and audio over WebRTC and sends your
                  input to the host. Your browser may ask permission for fullscreen, pointer
                  capture, or audio playback.
                </p>
              </Disclosure>
              <Disclosure value="ready" title="Is Kumori ready for production?">
                <p>
                  Kumori is in active development. The streaming client is available in this
                  repository; the full platform is being consolidated from earlier projects. Treat
                  the setup on this page as a starting point for local experimentation.
                </p>
              </Disclosure>
            </DisclosureGroup>
          </section>
          <section className="closing" aria-labelledby="closing-title">
            <Cloud aria-hidden="true" />
            <h2 id="closing-title">
              Make yourself
              <br />
              at home in the cloud.
            </h2>
            <LinkButton href="#get-started">Find your setup</LinkButton>
          </section>
          <footer className="site-footer">
            <Brand />
            <p>A little cloud. All yours.</p>
            <a href="#hero-title">Back to top</a>
          </footer>
        </Container>
      </main>
    </ThemeProvider>
  );
}
