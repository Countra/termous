export function parseIntegrationOAuthURL(value: string | URL): URL | undefined {
  const url = URL.parse(value)
  if (!url || url.username || url.password || url.hash) return undefined
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  return url.protocol === 'https:' || (loopback && url.protocol === 'http:') ? url : undefined
}
