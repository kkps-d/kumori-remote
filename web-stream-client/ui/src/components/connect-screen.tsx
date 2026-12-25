import { useEffect, useState, type FormEvent } from "react"
import { ArrowRight, CircleAlert, Monitor, X } from "lucide-react"
import {
  Brand,
  Button,
  Input,
  Label,
  Notice,
  ThemeToggle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@kumori/ui"
import { parseStreamerAgentAddress } from "@kumori/web-stream-client"
import { forgetDevice, readRecentDevices, type RecentDevice } from "@/lib/recent-devices"
import { readStorage, writeStorage } from "@/lib/storage"

const LAST_ADDRESS_KEY = "lastAgentAddress"

interface ConnectScreenProps {
  onConnect: (address: string) => void
  error?: string
  notice?: string
  initialAddress?: string
}

export function ConnectScreen({ onConnect, error, notice, initialAddress }: ConnectScreenProps) {
  const [address, setAddress] = useState(
    () => initialAddress ?? readStorage(LAST_ADDRESS_KEY) ?? "",
  )
  const [launchAddress, setLaunchAddress] = useState<string | null>(null)
  const [addressError, setAddressError] = useState<string>()
  const [devices, setDevices] = useState(readRecentDevices)

  useEffect(() => {
    if (launchAddress === null) return
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    // Let the departure finish before this screen unmounts; reduced motion connects immediately.
    const timer = window.setTimeout(
      () => {
        setLaunchAddress(null)
        writeStorage(LAST_ADDRESS_KEY, launchAddress)
        onConnect(launchAddress)
      },
      reducedMotion ? 0 : 180,
    )
    return () => window.clearTimeout(timer)
  }, [launchAddress, onConnect])

  function connectTo(target: string) {
    if (launchAddress !== null) return
    setAddress(target)
    setAddressError(undefined)
    writeStorage(LAST_ADDRESS_KEY, target)
    onConnect(target)
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    try {
      parseStreamerAgentAddress(address)
    } catch {
      setAddressError("Enter a host name or IP address, optionally with a port.")
      return
    }
    if (launchAddress !== null) return
    setAddressError(undefined)
    setLaunchAddress(address.trim())
  }

  return (
    <div className="connect-page">
      <header className="connect-header">
        <Brand />
        <span className="app-name">Web Stream Client</span>
        <ThemeToggle iconOnly />
      </header>
      <main className="connect-content">
        <form onSubmit={handleSubmit} noValidate className="connection-form">
          <h1>Connect</h1>
          {notice && (
            <Notice role="status">
              <div>
                <strong>Stream ended</strong>
                <p>{notice} Connect again to retry.</p>
              </div>
            </Notice>
          )}
          {error && (
            <Notice variant="error" role="alert">
              <CircleAlert aria-hidden="true" />
              <div>
                <strong>Couldn't connect</strong>
                <p>{error}</p>
              </div>
            </Notice>
          )}
          <div className="connection-field">
            <Label htmlFor="streamer-agent-address">Streamer agent address</Label>
            <Input
              id="streamer-agent-address"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              placeholder="192.168.1.20:8080"
              autoComplete="off"
              spellCheck={false}
              required
              autoFocus
              aria-invalid={addressError ? true : undefined}
              aria-describedby="streamer-agent-address-hint"
            />
            <p
              id="streamer-agent-address-hint"
              className={addressError ? "field-error" : "field-help"}
            >
              {addressError ?? "Port defaults to 8080."}
            </p>
          </div>
          <Button
            loading={launchAddress !== null}
            type="submit"
            className="connect-action"
            data-launching={launchAddress !== null ? "" : undefined}
            aria-disabled={launchAddress !== null || undefined}
            disabled={!address.trim()}
          >
            Connect
            <span className="connect-arrow" aria-hidden="true">
              <ArrowRight />
            </span>
          </Button>
        </form>
        {devices.length > 0 && (
          <RecentDevices
            devices={devices}
            onConnect={connectTo}
            onForget={(device) => setDevices(forgetDevice(device))}
          />
        )}
      </main>
    </div>
  )
}

function RecentDevices({
  devices,
  onConnect,
  onForget,
}: {
  devices: RecentDevice[]
  onConnect: (address: string) => void
  onForget: (address: string) => void
}) {
  // Read once so the times stay stable across re-renders.
  const [now] = useState(Date.now)
  return (
    <section className="recent-devices" aria-labelledby="recent-devices-heading">
      <h2 id="recent-devices-heading">Recent devices</h2>
      <ul className="recent-device-list">
        {devices.map((device, index) => (
          <li key={device.address} className="recent-device-row">
            <Button
              variant="quiet"
              className="device-connect"
              aria-label={`Connect to ${device.address}`}
              aria-describedby={`recent-device-${index}-time`}
              onClick={() => onConnect(device.address)}
            >
              <span className="device-thumbnail" aria-hidden="true">
                {device.thumbnail ? (
                  <img src={device.thumbnail} alt="" />
                ) : (
                  <Monitor aria-hidden="true" />
                )}
              </span>
              <span className="device-description">
                <span className="device-address">{device.address}</span>
                <span id={`recent-device-${index}-time`} className="device-time">
                  Last connected {timeAgo(device.lastConnectedAt, now)}
                </span>
              </span>
            </Button>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="quiet"
                    size="icon"
                    aria-label={`Forget ${device.address}`}
                    onClick={() => onForget(device.address)}
                  />
                }
              >
                <X aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent>Forget</TooltipContent>
            </Tooltip>
          </li>
        ))}
      </ul>
    </section>
  )
}

const timeUnits: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
]
const relativeTime = new Intl.RelativeTimeFormat("en", { numeric: "auto" })

function timeAgo(timestamp: number, now: number) {
  const seconds = (timestamp - now) / 1000
  for (const [unit, size] of timeUnits) {
    if (Math.abs(seconds) >= size) return relativeTime.format(Math.trunc(seconds / size), unit)
  }
  return "just now"
}
