import { useEffect, useRef, useState } from "react";
import { LinkButton } from "@kumori/ui";
import { GamingComputer, ProxyAppliance } from "./GamingHardware";

const streams = [
  { file: "cyberpunk-2077", title: "Cyberpunk 2077" },
  { file: "elden-ring", title: "Elden Ring" },
  { file: "black-myth-wukong", title: "Black Myth: Wukong" },
  { file: "helldivers-2", title: "Helldivers 2" },
  { file: "forza-horizon-5", title: "Forza Horizon 5" },
  { file: "minecraft", title: "Minecraft" },
];

function GameplayLoop({
  stream,
  playing,
  reduced,
}: {
  stream: (typeof streams)[number];
  playing: boolean;
  reduced: boolean;
}) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!video.current) return;
    if (playing) {
      void video.current.play().catch(() => {
        /* Keep the poster when autoplay is unavailable. */
      });
    } else {
      video.current.pause();
    }
  }, [playing, reduced]);
  return (
    <div className="stream-tile" role="img" aria-label={`${stream.title} gameplay`}>
      <video
        ref={video}
        src={reduced ? undefined : `/gaming/network/${stream.file}.webm`}
        poster={`/gaming/network/${stream.file}-poster.webp`}
        muted
        loop
        playsInline
        preload="none"
        width="320"
        height="180"
        aria-hidden="true"
      />
    </div>
  );
}

type Point = { x: number; y: number };
type NetworkLayout = { width: number; height: number; paths: string[] };

function curve(start: Point, end: Point, vertical: boolean) {
  if (vertical) {
    const middle = (start.y + end.y) / 2;
    return `M ${start.x} ${start.y} C ${start.x} ${middle}, ${end.x} ${middle}, ${end.x} ${end.y}`;
  }
  const middle = (start.x + end.x) / 2;
  return `M ${start.x} ${start.y} C ${middle} ${start.y}, ${middle} ${end.y}, ${end.x} ${end.y}`;
}

export function CloudGamingScene() {
  const figure = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const network = useRef<SVGSVGElement>(null);
  const [reduced, setReduced] = useState(true);
  const [visible, setVisible] = useState(true);
  const [documentVisible, setDocumentVisible] = useState(true);
  const [layout, setLayout] = useState<NetworkLayout>({ width: 960, height: 320, paths: [] });
  const playing = !reduced && visible && documentVisible;

  useEffect(() => {
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => setReduced(preference.matches);
    const updateVisibility = () => setDocumentVisible(!document.hidden);
    updatePreference();
    updateVisibility();
    preference.addEventListener("change", updatePreference);
    document.addEventListener("visibilitychange", updateVisibility);
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      threshold: 0.05,
    });
    if (figure.current) observer.observe(figure.current);
    return () => {
      preference.removeEventListener("change", updatePreference);
      document.removeEventListener("visibilitychange", updateVisibility);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const measure = () => {
      const box = element.getBoundingClientRect();
      const proxy = element.querySelector<HTMLElement>(".proxy-visual")!.getBoundingClientRect();
      const rows = [...element.querySelectorAll<HTMLElement>(".stream-row")];
      const tiles = [...element.querySelectorAll<HTMLElement>(".stream-tile")];
      const hosts = [...element.querySelectorAll<HTMLElement>(".host-visual")];
      const vertical = matchMedia("(max-width: 640px)").matches;
      const sources = vertical ? tiles.slice(-3) : rows;
      const paths = sources.map((row, index) => {
        const bounds = row.getBoundingClientRect();
        if (vertical)
          return curve(
            { x: bounds.left - box.left + bounds.width / 2, y: bounds.bottom - box.top },
            {
              x: proxy.left - box.left + proxy.width * (0.3 + index * 0.2),
              y: proxy.top - box.top + proxy.height * 0.05,
            },
            true,
          );
        return curve(
          { x: bounds.right - box.left, y: bounds.top - box.top + bounds.height / 2 },
          {
            x: proxy.left - box.left + proxy.width * 0.06,
            y: proxy.top - box.top + proxy.height * (0.26 + index * 0.25),
          },
          false,
        );
      });
      hosts.forEach((host, index) => {
        const bounds = host.getBoundingClientRect();
        if (vertical)
          paths.push(
            curve(
              {
                x: proxy.left - box.left + proxy.width * (0.3 + index * 0.2),
                y: proxy.bottom - box.top - proxy.height * 0.08,
              },
              {
                x: bounds.left - box.left + bounds.width / 2,
                y: bounds.top - box.top + bounds.height * 0.05,
              },
              true,
            ),
          );
        else
          paths.push(
            curve(
              {
                x: proxy.right - box.left - proxy.width * 0.06,
                y: proxy.top - box.top + proxy.height * (0.26 + index * 0.25),
              },
              {
                x: bounds.left - box.left + bounds.width * 0.16,
                y: bounds.top - box.top + bounds.height / 2,
              },
              false,
            ),
          );
      });
      setLayout({ width: box.width, height: box.height, paths });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (playing) network.current?.unpauseAnimations();
    else network.current?.pauseAnimations();
  }, [playing, layout]);

  return (
    <section className="animated-gaming-hero" aria-labelledby="hero-title">
      <figure
        className="cloud-scene"
        ref={figure}
        data-playing={playing}
        aria-label="Six gameplay screens connected through a proxy to three gaming computers. Streams and input travel in both directions."
      >
        <div className="cloud-stage" ref={stage}>
          <svg
            className="cloud-network"
            ref={network}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            aria-hidden="true"
          >
            {layout.paths.map((path, index) => (
              <g key={index}>
                <path d={path} className="network-wire" />
                {!reduced && (
                  <g className="network-particles">
                    <circle r="3" className="packet-out">
                      <animateMotion
                        dur={`${1.2 + index * 0.05}s`}
                        begin={`${-index * 0.3}s`}
                        repeatCount="indefinite"
                        path={path}
                        calcMode="linear"
                      />
                    </circle>
                    <circle r="2.5" className="packet-back">
                      <animateMotion
                        dur={`${1.5 + index * 0.05}s`}
                        begin={`${-0.7 - index * 0.2}s`}
                        repeatCount="indefinite"
                        path={path}
                        keyPoints="1;0"
                        keyTimes="0;1"
                        calcMode="linear"
                      />
                    </circle>
                  </g>
                )}
              </g>
            ))}
          </svg>
          <div className="streams-zone">
            <div className="stream-matrix">
              {[0, 1, 2].map((row) => (
                <div key={row} className="stream-row">
                  {streams.slice(row * 2, row * 2 + 2).map((stream) => (
                    <GameplayLoop
                      key={stream.file}
                      stream={stream}
                      playing={playing}
                      reduced={reduced}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
          <div className="proxy-zone">
            <div className="proxy-visual">
              <ProxyAppliance />
            </div>
          </div>
          <div className="hosts-zone">
            <div className="host-cluster">
              {[0, 1, 2].map((host) => (
                <div key={host} className="host-visual">
                  <GamingComputer index={host} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </figure>
      <div className="animated-hero-heading">
        <h1 id="hero-title">Your games. Your cloud.</h1>
        <p>A whole world of play. All connected to hardware you call home.</p>
        <LinkButton href="#get-started">Build your game cloud</LinkButton>
      </div>
    </section>
  );
}
