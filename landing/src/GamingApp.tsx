import {
  Brand,
  Container,
  Disclosure,
  DisclosureGroup,
  LinkButton,
  ThemeProvider,
  ThemeToggle,
} from "@kumori/ui";
import { AudioLines, Gamepad2, Keyboard, Laptop, Monitor, Server } from "lucide-react";
import { Setup } from "./App";
import { CloudGamingScene } from "./CloudGamingScene";

export function GamingApp() {
  return (
    <ThemeProvider>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Container>
        <header className="site-header">
          <Brand href="/gaming/" />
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
      <main id="main" className="gaming-page">
        <Container>
          <CloudGamingScene />
          <section className="how-section" id="how-it-works" aria-labelledby="how-title">
            <div className="section-heading">
              <h2 id="how-title">
                The game stays home.
                <br />
                You pick the seat.
              </h2>
              <p>
                Your host runs the game. Kumori streams its picture and sound to your browser, and
                sends your keyboard and mouse input back.
              </p>
            </div>
            <div
              className="connection-route"
              aria-label="Your game host streams video and audio to the browser, which sends input back"
            >
              <div className="route-endpoint">
                <Server aria-hidden="true" />
                <strong>Your game host</strong>
                <span>A gaming PC or game container</span>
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
                <span>A different place to play</span>
              </div>
            </div>
            <div className="mechanism-notes">
              <div>
                <h3>Your hardware runs the session</h3>
                <p>
                  Keep the game and streaming agent on a machine you operate. Connect directly over
                  a trusted LAN or VPN to start.
                </p>
              </div>
              <div>
                <h3>A browser receives the stream</h3>
                <p>
                  WebRTC carries the session between both ends. Your host, network, browser, and
                  game determine the experience.
                </p>
              </div>
            </div>
          </section>
          <section className="possibilities" aria-labelledby="possibilities-title">
            <div className="possibilities-heading">
              <h2 id="possibilities-title">
                Keep the rig.
                <br />
                Change the routine.
              </h2>
              <p>
                There’s more than one good place
                <br />
                to spend an evening playing.
              </p>
            </div>
            <div className="use-case-list">
              <article>
                <Gamepad2 aria-hidden="true" />
                <div>
                  <h3>Claim the comfortable seat.</h3>
                  <p>
                    Leave the gaming machine where it is. Reach its session from a browser elsewhere
                    on your network.
                  </p>
                </div>
              </article>
              <article>
                <Monitor aria-hidden="true" />
                <div>
                  <h3>Give the desk a break.</h3>
                  <p>
                    Use another computer as a window into the host. The game still runs on your own
                    hardware.
                  </p>
                </div>
              </article>
              <article>
                <Server aria-hidden="true" />
                <div>
                  <h3>Make room for a collection.</h3>
                  <p>
                    Explore containerized games as your setup grows. The managed platform is in
                    development, with a shared front desk planned.
                  </p>
                </div>
              </article>
            </div>
          </section>
        </Container>
        <Setup gaming />
        <Container>
          <section className="faq-section" aria-labelledby="faq-title">
            <div>
              <h2 id="faq-title">
                Before the
                <br />
                first round.
              </h2>
              <p>A few things to know about your game cloud.</p>
            </div>
            <DisclosureGroup multiple defaultValue={["games"]}>
              <Disclosure value="games" title="Does Kumori include the games?">
                <p>
                  No. You provide the games and the hardware to run them. The gameplay above is
                  illustrative; a title’s license, compatibility, and host requirements still apply.
                </p>
              </Disclosure>
              <Disclosure value="hardware" title="Where does the game run?">
                <p>
                  On your own gaming host, or inside a compatible game container. The browser
                  receives the video and audio stream and sends input back to that host.
                </p>
              </Disclosure>
              <Disclosure value="network" title="Can I play from outside my home?">
                <p>
                  Start with a directly reachable host over a trusted LAN or VPN. The broader
                  platform plans a front desk and TURN relay for internet access behind NAT; that
                  deployment is still being consolidated.
                </p>
              </Disclosure>
              <Disclosure value="performance" title="What affects how a game feels?">
                <p>
                  The host’s capture and encoding performance, network conditions, browser decoding,
                  and game all matter. Test your own setup before choosing settings; this example
                  page does not promise a frame rate or latency.
                </p>
              </Disclosure>
              <Disclosure value="ready" title="Can I set up the whole platform today?">
                <p>
                  The browser viewer is available for direct streaming with a compatible running
                  agent. The managed game platform is still in development. Begin with one host on
                  your trusted network.
                </p>
              </Disclosure>
            </DisclosureGroup>
          </section>
          <section className="closing" aria-labelledby="closing-title">
            <Gamepad2 aria-hidden="true" />
            <h2 id="closing-title">
              A little cloud.
              <br />A lot of game night.
            </h2>
            <LinkButton href="#get-started">Build your game cloud</LinkButton>
          </section>
          <footer className="site-footer">
            <Brand href="/gaming/" />
            <p>Your hardware. Your game night.</p>
            <a href="/">Explore all of Kumori</a>
          </footer>
        </Container>
      </main>
    </ThemeProvider>
  );
}
