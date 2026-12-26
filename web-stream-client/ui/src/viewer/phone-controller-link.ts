export interface PhoneLink {
  token: string
  offerUrl: URL
  redeemUrl?: URL
}

export function readPhoneControllerLink(relayed: boolean): PhoneLink | null {
  const url = new URL(window.location.href)
  const fragment = new URLSearchParams(url.hash.slice(1))
  if (url.hash) {
    url.hash = ""
    window.history.replaceState(window.history.state, "", url)
  }
  const token = fragment.get("token") ?? ""
  if (!/^[a-f0-9]{32}$/.test(token)) return null
  if (relayed) {
    const session = fragment.get("session") ?? ""
    if (!/^[a-f0-9]{32}$/.test(session)) return null
    const base = `/api/v1/controllers/${session}`
    return {
      token,
      offerUrl: new URL(`${base}/offer`, url),
      redeemUrl: new URL(`${base}/redeem`, url),
    }
  }
  try {
    const agent = new URL(fragment.get("agent") ?? "")
    if (
      !["http:", "https:"].includes(agent.protocol) ||
      agent.username ||
      agent.password ||
      agent.hash ||
      agent.search ||
      !/^\/sessions\/[a-f0-9]{32}$/.test(agent.pathname)
    )
      return null
    return { token, offerUrl: new URL(`${agent.href}/controller/offer`) }
  } catch {
    return null
  }
}
