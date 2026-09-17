import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import { launchApplication } from '@/lib/computer/launcher';

export interface ComputerOpenApplicationInput {
  application: string;
}

export interface ComputerOpenApplicationOutput {
  success: boolean;
  application: string;
  launched: boolean;
  focused: boolean;
  windowTitle?: string;
  message: string;
}

async function execute(input: ComputerOpenApplicationInput): Promise<ToolResult<ComputerOpenApplicationOutput>> {
  try {
    const result = await launchApplication(input.application);

    await logToolExecution({
      toolName: 'computer.open_application',
      entityType: 'Computer',
      status: result.launched ? ActionStatus.COMPLETED : ActionStatus.FAILED,
      details: { application: input.application, launched: result.launched, message: result.message },
    });

    return { success: result.success, data: result };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    await logToolExecution({
      toolName: 'computer.open_application',
      entityType: 'Computer',
      status: ActionStatus.FAILED,
      details: { error: message },
    });

    return {
      success: false,
      data: { success: false, application: input.application, launched: false, focused: false, message },
      error: { code: 'COMPUTER_OPEN_APPLICATION_FAILED', message: `Failed to open application: ${message}` },
    };
  }
}

export const computerOpenApplicationTool: ToolDefinition<ComputerOpenApplicationInput, ComputerOpenApplicationOutput> = {
  name: 'computer.open_application',
  description:
    'Launch a desktop application installed on this computer. Supported applications: VS Code, Chrome, Notepad, File Explorer. Accepts common aliases (e.g., "Visual Studio Code" for VS Code).',
  permission: ToolPermission.READ,
  inputSchema: {
    type: 'object',
    properties: {
      application: {
        type: 'string',
        description: 'The application name or alias to launch (e.g., "VS Code", "Chrome", "Notepad", "File Explorer")',
      },
    },
    required: ['application'],
  },
  execute,
};
