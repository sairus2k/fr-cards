import { afterEach, describe, expect, it } from 'vitest';
import { config } from '../../lib/config.ts';
import { claudeCodeOcr } from './claude-code.ts';

const originalBin = config.claudeBin;

afterEach(() => {
  config.claudeBin = originalBin;
});

describe('claudeCodeOcr errors', () => {
  it('names the binary and CLAUDE_BIN when claude cannot be started', async () => {
    config.claudeBin = '/nonexistent/claude';
    await expect(claudeCodeOcr.extract('/tmp/page.png')).rejects.toThrow(
      'claude could not be started (/nonexistent/claude: ENOENT); check CLAUDE_BIN',
    );
  });

  it('reports the exit code when claude fails', async () => {
    config.claudeBin = '/usr/bin/false';
    await expect(claudeCodeOcr.extract('/tmp/page.png')).rejects.toThrow('claude exited with 1');
  });
});
