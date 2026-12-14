import { AcpAgentAdapter } from './acp-adapter.js';

export function createOpenCodeAdapter(): AcpAgentAdapter {
  const command = process.env.OPENCODE_BIN?.trim() || 'opencode';
  return new AcpAgentAdapter({
    id: 'opencode',
    name: 'OpenCode',
    command,
    args: ['acp'],
    verifiedOnHost: true,
    notes:
      'Connected via OpenCode v2 native ACP (`opencode acp`), reusing your configured local OpenCode providers and models without extra server password setup.',
  });
}
