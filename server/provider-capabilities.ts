export type ProviderCapabilityState = 'supported' | 'unsupported' | 'not_configured' | 'unknown';
export type ProviderOperation = 'probe' | 'start' | 'attach' | 'events' | 'cancel' | 'result' | 'reconcile' | 'resume' | 'tokenUsage';
export type ProviderTransport = 'codex-app-server' | 'codex-cli-json';

export interface ProviderCapability {
  state: ProviderCapabilityState;
  detail: string;
  evidence: string | null;
}

export interface ProviderCapabilitySnapshot {
  provider: 'codex';
  transport: ProviderTransport;
  protocolVersion: string | null;
  configured: boolean;
  compatibility: 'not_configured' | 'unverified' | 'partial';
  capabilities: Record<ProviderOperation, ProviderCapability>;
}

const operations: ProviderOperation[] = ['probe', 'start', 'attach', 'events', 'cancel', 'result', 'reconcile', 'resume', 'tokenUsage'];
const appServer166Evidence = 'docs/development/STATUS.md — V0.4 Codex Adapter 实施与本机验证';
const cli166Evidence = 'docs/development/STATUS.md — V0.4 Codex Adapter 实施与本机验证';
const appServer172Evidence = 'docs/development/evidence/MVP1-CODEX-0172-APP-SERVER-PROBE.md';

function all(state: ProviderCapabilityState, detail: string, evidence: string | null = null): Record<ProviderOperation, ProviderCapability> {
  return Object.fromEntries(operations.map(operation => [operation, { state, detail, evidence }])) as Record<ProviderOperation, ProviderCapability>;
}

function setCapability(capabilities: Record<ProviderOperation, ProviderCapability>, operation: ProviderOperation,
  state: ProviderCapabilityState, detail: string, evidence: string): void {
  capabilities[operation] = { state, detail, evidence };
}

/**
 * Reports only capabilities whose evidence applies to this exact transport and version.
 * This is a product integration snapshot, not a claim that the Provider supports the
 * operation in every client or that formal MVP acceptance has passed.
 */
export function codexCapabilitySnapshot(input: {
  transport: ProviderTransport;
  configured: boolean;
  protocolVersion: string | null;
}): ProviderCapabilitySnapshot {
  const { transport, configured, protocolVersion } = input;
  const capabilities = all(
    !configured ? 'not_configured' : 'unknown',
    !configured ? '该传输尚未配置。' : '缺少该精确版本的操作验证证据。'
  );
  let compatibility: ProviderCapabilitySnapshot['compatibility'] = configured ? 'unverified' : 'not_configured';

  if (configured && protocolVersion === '0.166.0' && transport === 'codex-app-server') {
    compatibility = 'partial';
    setCapability(capabilities, 'probe', 'supported', '已验证 App Server 初始化握手。', appServer166Evidence);
    setCapability(capabilities, 'start', 'unsupported', 'AECC App Server 适配器为只读观察器，不启动 Turn。', appServer166Evidence);
    setCapability(capabilities, 'attach', 'unsupported', 'AECC 只读取已登记 Session 元数据，不附着控制执行。', appServer166Evidence);
    setCapability(capabilities, 'events', 'supported', '已验证 Session 状态和 Turn 事件观察。', appServer166Evidence);
    setCapability(capabilities, 'cancel', 'unsupported', '该适配器没有取消操作。', appServer166Evidence);
    setCapability(capabilities, 'result', 'unknown', '完成状态可观察；AECC 尚未验证可恢复的 Provider 结果内容。', appServer166Evidence);
    setCapability(capabilities, 'reconcile', 'supported', '已验证 thread/read 与最新 Turn 元数据查询。', appServer166Evidence);
    setCapability(capabilities, 'resume', 'unsupported', '该适配器不恢复或重启 Turn。', appServer166Evidence);
    setCapability(capabilities, 'tokenUsage', 'unknown', '字段投影已实现，但没有该传输的真实用量事件证据。', appServer166Evidence);
  } else if (configured && protocolVersion === '0.166.0' && transport === 'codex-cli-json') {
    compatibility = 'partial';
    setCapability(capabilities, 'probe', 'supported', '已验证精确 CLI 版本并解析受限 JSON 事件。', cli166Evidence);
    setCapability(capabilities, 'start', 'supported', '已有受控、用户确认的 ephemeral CLI 执行路径；需满足运行时隔离条件。', cli166Evidence);
    setCapability(capabilities, 'attach', 'unsupported', '该 AECC CLI 适配器不附着已有 Provider Session。', cli166Evidence);
    setCapability(capabilities, 'events', 'supported', '已验证 thread/turn JSON 事件投影。', cli166Evidence);
    setCapability(capabilities, 'cancel', 'unsupported', 'AECC 当前没有面向用户的 CLI Run 取消接口。', cli166Evidence);
    setCapability(capabilities, 'result', 'unknown', '终态事件可观察；Provider 结果正文尚未集成到 AECC Run。', cli166Evidence);
    setCapability(capabilities, 'reconcile', 'unknown', '进程退出后保留 Unknown；没有安全重连或对账协议。', cli166Evidence);
    setCapability(capabilities, 'resume', 'unsupported', '该 AECC CLI 执行路径不恢复已有 Run。', cli166Evidence);
    setCapability(capabilities, 'tokenUsage', 'supported', '已验证真实 CLI JSON Session 累计用量快照；缺失时保持 Unknown。', cli166Evidence);
  } else if (configured && protocolVersion === '0.172.0-alpha.2' && transport === 'codex-app-server') {
    compatibility = 'partial';
    setCapability(capabilities, 'probe', 'supported', '已验证 initialize 与 thread 元数据方法；未验证真实 Turn。', appServer172Evidence);
  }

  return { provider: 'codex', transport, protocolVersion, configured, compatibility, capabilities };
}
