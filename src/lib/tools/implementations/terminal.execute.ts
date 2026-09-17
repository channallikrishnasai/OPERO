import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import { exec, type ExecOptions } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

interface TerminalExecuteInput {
  command: string;
  cwd?: string;
  timeout?: number;
}

interface TerminalExecuteOutput {
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
}

const MAX_TIMEOUT_MS = 30000;
const DEFAULT_TIMEOUT_MS = 15000;
const MAX_OUTPUT_LENGTH = 8000;

function validateInput(input: TerminalExecuteInput): string | null {
  if (typeof input.command !== 'string') {
    return 'command must be a string';
  }
  const trimmed = input.command.trim();
  if (trimmed.length === 0) {
    return 'command must not be empty';
  }
  if (trimmed.length > 2000) {
    return 'command too long (max 2000 characters)';
  }
  // Block dangerous commands
  const blocked = ['format', 'del /s', 'rmdir /s', 'rd /s', 'rm -rf', 'rm -r /'];
  const lower = trimmed.toLowerCase();
  for (const b of blocked) {
    if (lower.includes(b)) {
      return `Command contains blocked pattern: "${b}"`;
    }
  }
  if (input.timeout !== undefined) {
    if (typeof input.timeout !== 'number' || input.timeout < 1000) {
      return 'timeout must be at least 1000ms';
    }
    if (input.timeout > MAX_TIMEOUT_MS) {
      return `timeout cannot exceed ${MAX_TIMEOUT_MS}ms`;
    }
  }
  return null;
}

async function execute(input: TerminalExecuteInput): Promise<ToolResult<TerminalExecuteOutput>> {
  const validationError = validateInput(input);
  if (validationError) {
    await logToolExecution({
      toolName: 'terminal.execute',
      entityType: 'Terminal',
      status: ActionStatus.FAILED,
      details: { error: validationError },
    });
    return {
      success: false,
      data: {
        command: input.command ?? '',
        stdout: '',
        stderr: validationError,
        exitCode: 1,
        timedOut: false,
      },
      error: { code: 'INVALID_INPUT', message: validationError },
    };
  }

  const command = input.command.trim();
  const timeout = Math.min(input.timeout ?? DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS);
  const cwd = input.cwd || process.cwd();

  try {
    const options: ExecOptions = {
      cwd,
      timeout,
      windowsHide: true,
      maxBuffer: 1024 * 1024, // 1MB
      encoding: 'utf-8',
    };

    const result = await execAsync(command, options);
    const stdout = String(result.stdout ?? '');
    const stderr = String(result.stderr ?? '');

    const truncatedStdout = stdout.length > MAX_OUTPUT_LENGTH
      ? stdout.slice(0, MAX_OUTPUT_LENGTH) + '\n... (output truncated)'
      : stdout;
    const truncatedStderr = stderr.length > MAX_OUTPUT_LENGTH
      ? stderr.slice(0, MAX_OUTPUT_LENGTH) + '\n... (output truncated)'
      : stderr;

    await logToolExecution({
      toolName: 'terminal.execute',
      entityType: 'Terminal',
      status: ActionStatus.COMPLETED,
      details: {
        command,
        exitCode: 0,
        stdoutLength: stdout.length,
        stderrLength: stderr.length,
      },
    });

    return {
      success: true,
      data: {
        command,
        stdout: truncatedStdout,
        stderr: truncatedStderr,
        exitCode: 0,
        timedOut: false,
      },
    };
  } catch (error: unknown) {
    const err = error as { code?: number; stdout?: string; stderr?: string; killed?: boolean; message?: string };
    const timedOut = err.killed === true || (err.message?.includes('timeout') ?? false);

    await logToolExecution({
      toolName: 'terminal.execute',
      entityType: 'Terminal',
      status: timedOut ? ActionStatus.FAILED : ActionStatus.COMPLETED,
      details: {
        command,
        exitCode: err.code ?? 1,
        timedOut,
        error: err.message,
      },
    });

    return {
      success: true,
      data: {
        command,
        stdout: String(err.stdout ?? '').slice(0, MAX_OUTPUT_LENGTH),
        stderr: String(err.stderr ?? err.message ?? 'Unknown error').slice(0, MAX_OUTPUT_LENGTH),
        exitCode: err.code ?? 1,
        timedOut,
      },
    };
  }
}

export const terminalExecuteTool: ToolDefinition<TerminalExecuteInput, TerminalExecuteOutput> = {
  name: 'terminal.execute',
  description:
    'Execute a shell command on the local machine. Returns stdout, stderr, and exit code. Use for running scripts, installing packages, compiling code, checking file contents, etc. Requires approval. Blocked: destructive commands (format, del /s, rm -rf). Timeout: max 30 seconds.',
  permission: ToolPermission.EXECUTE,
  inputSchema: {
    type: 'object',
    properties: {
      command: {
        type: 'string',
        description: 'The shell command to execute (e.g., "npm install", "dir", "cat file.txt")',
      },
      cwd: {
        type: 'string',
        description: 'Working directory (defaults to project root)',
      },
      timeout: {
        type: 'number',
        description: 'Timeout in milliseconds (default 15000, max 30000)',
      },
    },
    required: ['command'],
  },
  execute,
};
