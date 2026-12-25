/** Launch links can target loopback or the host that served the viewer. */
export function launchStreamerAgentFromSearch(
  search: string,
  hostname: string,
  protocol = "http:",
): string | undefined {
  const params = new URLSearchParams(search)
  const local = /^(?:127\.0\.0\.1|localhost):([1-9]\d{0,4})$/.exec(params.get("localAgent") ?? "")
  if (local && Number(local[1]) <= 65535) return local[0]

  const port = params.get("agentPort")
  if (hostname && port && /^[1-9]\d{0,4}$/.test(port) && Number(port) <= 65535) {
    const address = `${hostname}:${port}`
    return protocol === "https:" ? `https://${address}` : address
  }
}

export function launchGameFromSearch(search: string): string | undefined {
  const instance = new URLSearchParams(search).get("instance")
  if (instance && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(instance)) return instance
}
