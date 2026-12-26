import { useState } from "react"
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Input } from "@kumori/ui"
import type { ControllerInvite, PhonePairing } from "@kumori/web-stream-client"
import qrcode from "qrcode-generator"

function needsNetworkHost(url: URL) {
  return /^(localhost|127\..+|\[::1\]|0\.0\.0\.0)$/i.test(url.hostname)
}

function pairingLink(invite: ControllerInvite, networkHost: string) {
  const page = new URL(window.location.href)
  const endpoint = new URL(invite.endpoint)
  if (!invite.relayed && (needsNetworkHost(page) || needsNetworkHost(endpoint))) {
    const rawHost = networkHost.trim()
    if (!rawHost || rawHost.length > 253 || /[/?#@\s]/.test(rawHost)) return null
    try {
      const address = new URL(`http://${rawHost}`)
      if (needsNetworkHost(address) || address.port) return null
      if (needsNetworkHost(page)) page.hostname = address.hostname
      if (needsNetworkHost(endpoint)) endpoint.hostname = address.hostname
    } catch {
      return null
    }
  }
  page.search = "?controller=1"
  const fragment = new URLSearchParams({ token: invite.token })
  if (invite.relayed) fragment.set("session", endpoint.pathname.split("/").at(-1)!)
  else fragment.set("agent", endpoint.href)
  page.hash = fragment.toString()
  return page.href
}

export function PhonePairingDialog({
  pairing,
  connected,
  onClose,
}: {
  pairing: PhonePairing
  connected: boolean
  onClose: () => void
}) {
  const [invite, setInvite] = useState<ControllerInvite>()
  const [host, setHost] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const link = invite ? pairingLink(invite, host) : null
  let qrImage: string | undefined
  if (link) {
    try {
      const qr = qrcode(0, "M")
      qr.addData(link)
      qr.make()
      qrImage = qr.createDataURL(5, 20)
    } catch {
      qrImage = undefined
    }
  }

  async function createInvite() {
    setBusy(true)
    setError("")
    try {
      setInvite(await pairing.invite())
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not create a pairing link.")
    } finally {
      setBusy(false)
    }
  }

  async function disconnect() {
    setBusy(true)
    setError("")
    try {
      await pairing.revoke()
      setInvite(undefined)
      onClose()
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not disconnect the phone.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent className="phone-pairing-dialog">
        <header>
          <DialogTitle>Pair phone controller</DialogTitle>
          <DialogDescription>
            {connected
              ? "Your phone has gamepad control."
              : "Open the pairing link on your phone to use it as a touch gamepad."}
          </DialogDescription>
        </header>
        {!connected &&
          invite &&
          !invite.relayed &&
          (needsNetworkHost(new URL(window.location.href)) ||
            needsNetworkHost(invite.endpoint)) && (
            <label className="phone-pairing-field">
              LAN or VPN hostname of this computer
              <Input
                value={host}
                maxLength={253}
                placeholder="192.168.1.20"
                onChange={(event) => setHost(event.target.value)}
              />
            </label>
          )}
        {!connected && link && qrImage && (
          <>
            <img
              className="phone-pairing-qr"
              src={qrImage}
              alt="QR code for the phone controller"
            />
            <label className="phone-pairing-field">
              Pairing link
              <Input readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
            </label>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <footer className="phone-pairing-actions">
          {!connected && (
            <Button disabled={busy} onClick={() => void createInvite()}>
              {invite ? "New link" : "Create pairing link"}
            </Button>
          )}
          {(connected || invite) && (
            <Button variant="secondary" disabled={busy} onClick={() => void disconnect()}>
              {connected ? "Disconnect phone" : "Cancel pairing"}
            </Button>
          )}
          <Button variant="quiet" disabled={busy} onClick={onClose}>
            Done
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  )
}
