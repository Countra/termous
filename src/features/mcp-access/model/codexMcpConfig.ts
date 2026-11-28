export function buildCodexMcpConfig(endpoint: string, token: string) {
  return [
    '[mcp_servers.termous]',
    `url = ${tomlString(endpoint)}`,
    'tool_timeout_sec = 180',
    '',
    '[mcp_servers.termous.http_headers]',
    `Authorization = ${tomlString(`Bearer ${token}`)}`,
  ].join('\n')
}

function tomlString(value: string) {
  return JSON.stringify(value).replace(/\u007f/g, '\\u007f')
}
