import assert from 'node:assert/strict'
import test from 'node:test'
import { agentRuntimeProtocolVersion } from '#common/contracts'
import { isAgentWorkerOutboundMessage } from './protocol.ts'

const steerAck = {
  type: 'steer_ack',
  protocol_version: agentRuntimeProtocolVersion,
  run_id: 'agr_test',
  generation: 1,
  client_request_id: 'agsr_request-1',
  accepted: true,
}

test('Agent Worker 使用包含模型回复记录的协议 v23', () => {
  assert.equal(agentRuntimeProtocolVersion, '23')
})

test('Worker steer ack 严格校验请求标识与错误分支', () => {
  assert.equal(isAgentWorkerOutboundMessage(steerAck), true)
  assert.equal(isAgentWorkerOutboundMessage({
    ...steerAck,
    client_request_id: '../invalid',
  }), false)
  assert.equal(isAgentWorkerOutboundMessage({
    ...steerAck,
    accepted: false,
  }), false)
  assert.equal(isAgentWorkerOutboundMessage({
    ...steerAck,
    accepted: false,
    error_code: 'AGENT_RUNTIME_STEER_CLOSED',
  }), true)
  assert.equal(isAgentWorkerOutboundMessage({
    ...steerAck,
    error_code: 'AGENT_RUNTIME_STEER_CLOSED',
  }), false)
})

test('Worker 启动失败诊断仅接受白名单错误码', () => {
  const fatal = { type: 'fatal', protocol_version: agentRuntimeProtocolVersion,
    run_id: 'agr_test', generation: 1, category: 'bootstrap_failed' }
  assert.equal(isAgentWorkerOutboundMessage(fatal), true)
  assert.equal(isAgentWorkerOutboundMessage({ ...fatal, error_code: 'AGENT_RUNTIME_BOOTSTRAP_INVALID' }), true)
  for (const error_code of ['AGENT_PRIVATE_VALUE', 'private response body', null, 42]) {
    assert.equal(isAgentWorkerOutboundMessage({ ...fatal, error_code }), false)
  }
  assert.equal(isAgentWorkerOutboundMessage({ ...fatal, category: 'runtime_failed', error_code: 'AGENT_RUNTIME_BOOTSTRAP_INVALID' }), false)
})
