import {
  connectPhoneController,
  parseControllerLayout,
  type ControllerLayout,
} from "@kumori/web-stream-client"
import { Button } from "@kumori/ui"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { ControllerOverlay } from "./ControllerOverlay"
import { useLocalControllerLayout } from "./controller-preferences"
import { readPhoneControllerLink, type PhoneLink } from "./phone-controller-link"
import "./controller.css"

type Connection = Awaited<ReturnType<typeof connectPhoneController>>
const noSubscribe = () => () => {}
const noProfile = () => null

export function PhoneControllerPage({
  link,
  relayed = false,
}: {
  link: PhoneLink | null
  relayed?: boolean
}) {
  const [currentLink, setCurrentLink] = useState(link)
  useEffect(() => {
    function onPairingLink() {
      if (window.location.hash) setCurrentLink(readPhoneControllerLink(relayed))
    }
    window.addEventListener("hashchange", onPairingLink)
    return () => window.removeEventListener("hashchange", onPairingLink)
  }, [relayed])
  return <PhoneController key={currentLink?.token} link={currentLink} />
}

function PhoneController({ link }: { link: PhoneLink | null }) {
  const [layout, saveLayout] = useLocalControllerLayout()
  const [accountLayout, setAccountLayout] = useState<ControllerLayout>()
  const [connection, setConnection] = useState<Connection>()
  const [status, setStatus] = useState<"ready" | "pairing" | "connected" | "ended">("ready")
  const [error, setError] = useState("")
  const [editing, setEditing] = useState(false)
  const [gyroGeneration, setGyroGeneration] = useState<number | null>(null)
  const abort = useRef<AbortController | undefined>(undefined)
  const profile = useSyncExternalStore(
    connection?.profile.subscribe ?? noSubscribe,
    connection?.profile.getSnapshot ?? noProfile,
  )
  const currentGeneration = profile?.generation ?? null
  const gyro =
    profile?.profile === "dualsense" &&
    currentGeneration !== null &&
    gyroGeneration === currentGeneration
  useEffect(() => () => abort.current?.abort(), [])

  async function pair() {
    if (!link || abort.current) return
    const controller = new AbortController()
    abort.current = controller
    setStatus("pairing")
    setError("")
    try {
      let configuration: RTCConfiguration | undefined
      if (link.redeemUrl) {
        const response = await fetch(link.redeemUrl, {
          method: "POST",
          credentials: "omit",
          redirect: "error",
          headers: { Authorization: `Bearer ${link.token}` },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        })
        if (!response.ok) throw new Error("This pairing link is invalid, expired or already used.")
        const data = await response.json()
        configuration = { iceServers: data.iceServers, iceTransportPolicy: "relay" }
        setAccountLayout(parseControllerLayout(data.layout) ?? undefined)
      }
      const phone = await connectPhoneController(
        link.offerUrl,
        link.token,
        configuration,
        controller.signal,
        () => {
          setConnection(undefined)
          setStatus("ended")
        },
      )
      setConnection(phone)
      setStatus("connected")
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not connect to the game.")
      setStatus("ended")
    }
  }

  async function toggleGyro() {
    if (gyro) {
      setGyroGeneration(null)
      return
    }
    if (currentGeneration === null) return
    try {
      const motion = window.DeviceMotionEvent as typeof DeviceMotionEvent & {
        requestPermission?: () => Promise<string>
      }
      if (!window.isSecureContext || !motion)
        throw new Error("Phone motion requires HTTPS and a supported device.")
      if (motion.requestPermission && (await motion.requestPermission()) !== "granted")
        throw new Error("Motion permission was denied.")
      setGyroGeneration(currentGeneration)
      setError("")
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not enable motion input.")
    }
  }

  return (
    <main className="phone-controller" aria-label="Phone controller">
      {connection ? (
        <>
          <ControllerOverlay
            channel={connection.input}
            layout={accountLayout ?? layout}
            profile={profile?.profile ?? undefined}
            gyro={gyro}
            editing={editing}
            onCancel={() => setEditing(false)}
            onSave={(next) => {
              if (link?.redeemUrl) setAccountLayout(next)
              else saveLayout(next)
              setEditing(false)
            }}
          />
          {!editing && (
            <div className="phone-controller-toolbar">
              {document.fullscreenEnabled && (
                <Button
                  size="compact"
                  onClick={() => {
                    const fullscreen = document.fullscreenElement
                      ? document.exitFullscreen()
                      : document.documentElement.requestFullscreen()
                    void fullscreen.catch(() => {})
                  }}
                >
                  Fullscreen
                </Button>
              )}
              <Button size="compact" onClick={() => setEditing(true)}>
                Layout
              </Button>
              {profile?.profile === "dualsense" && (
                <Button size="compact" aria-pressed={gyro} onClick={() => void toggleGyro()}>
                  Gyro
                </Button>
              )}
              <Button size="compact" variant="secondary" onClick={connection.close}>
                Disconnect
              </Button>
            </div>
          )}
          {error && (
            <p className="phone-controller-error" role="alert">
              {error}
            </p>
          )}
        </>
      ) : (
        <section className="phone-controller-landing">
          <h1>Phone controller</h1>
          {link && status === "ready" && (
            <Button onClick={() => void pair()}>Connect controller</Button>
          )}
          {status === "pairing" && <p role="status">Connecting…</p>}
          {(!link || status === "ended") && (
            <p role={error ? "alert" : "status"}>
              {error || "Open a new pairing link from the viewing device."}
            </p>
          )}
        </section>
      )}
    </main>
  )
}
