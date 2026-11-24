export function canStopForward(status: string | undefined) {
  return status === 'starting' || status === 'waiting_host_trust' || status === 'running' || status === 'reconnecting'
}
