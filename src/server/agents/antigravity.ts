import { AcpAgentAdapter } from './acp-adapter.js';

export function createAntigravityAdapter(): AcpAgentAdapter {
  const command = process.env.AGY_BIN?.trim() || 'agy';
  return new AcpAgentAdapter({
    id: 'antigravity',
    name: 'Antigravity CLI (agy)',
    command,
    args: ['acp'],
    verifiedOnHost: true,
    notes: 'Connected via official Agent Client Protocol (`agy acp`).',
  });
}
