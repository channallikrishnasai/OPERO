import { prisma } from '@/lib/prisma';
import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';

export interface MachinesListInput {
  status?: string;
}

export interface MachineListItem {
  id: string;
  name: string;
  location: string;
  status: string;
  lastMaintenance: Date | null;
  openIncidentCount: number;
}

async function execute(input: MachinesListInput): Promise<ToolResult<MachineListItem[]>> {
  try {
    const where: Record<string, unknown> = {};
    if (input.status) {
      where.status = input.status;
    }

    const machines = await prisma.machine.findMany({
      where,
      include: {
        incidents: {
          where: { status: { in: ['OPEN', 'IN_PROGRESS'] } },
        },
      },
      orderBy: { name: 'asc' },
    });

    const result: MachineListItem[] = machines.map((m) => ({
      id: m.id,
      name: m.name,
      location: m.location,
      status: m.status,
      lastMaintenance: m.lastMaintenance,
      openIncidentCount: m.incidents.length,
    }));

    await logToolExecution({
      toolName: 'machines.list',
      entityType: 'Machine',
      entityId: 'list',
      status: ActionStatus.COMPLETED,
      details: { count: result.length, status: input.status || 'all' },
    });

    return { success: true, data: result };
  } catch (error) {
    await logToolExecution({
      toolName: 'machines.list',
      entityType: 'Machine',
      entityId: 'list',
      status: ActionStatus.FAILED,
      details: { error: error instanceof Error ? error.message : 'Unknown error' },
    });

    return {
      success: false,
      data: [],
      error: {
        code: 'MACHINES_LIST_FAILED',
        message: 'Failed to list machines. Please try again.',
      },
    };
  }
}

export const machinesListTool: ToolDefinition<MachinesListInput, MachineListItem[]> = {
  name: 'machines.list',
  description:
    'List all machines with their status, location, and open incident count. Optionally filter by status.',
  permission: ToolPermission.READ,
  inputSchema: {
    type: 'object',
    properties: {
      status: {
        type: 'string',
        description: 'Filter by machine status (e.g., "OPERATIONAL", "MAINTENANCE", "DOWN")',
      },
    },
  },
  execute,
};
