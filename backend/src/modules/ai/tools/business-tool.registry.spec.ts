import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { StaffPermission, UserRole } from '../../../common/enums';
import { BusinessTool } from './business-tool.interface';
import { BusinessToolRegistry } from './business-tool.registry';

function tool(
  name: string,
  requiredPermissions: StaffPermission[],
  execute = jest.fn().mockResolvedValue({ tool: name, data: 1 }),
): BusinessTool {
  return {
    readOnly: true,
    requiredPermissions,
    declaration: {
      name,
      description: name,
      parameters: {
        type: 'object',
        properties: {
          channel: { type: 'string', enum: ['ALL', 'POS'] },
          limit: { type: 'integer' },
          urgent: { type: 'boolean' },
          note: { type: 'string' },
        },
      },
    },
    execute,
  } as unknown as BusinessTool;
}

const admin = { id: 'a', role: UserRole.ADMIN, permissions: [] };
const reportStaff = {
  id: 's',
  role: UserRole.STAFF,
  permissions: [StaffPermission.VIEW_REPORTS],
};
const posStaff = {
  id: 'p',
  role: UserRole.STAFF,
  permissions: [StaffPermission.POS_ACCESS],
};
const customer = { id: 'c', role: UserRole.CUSTOMER, permissions: [] };

describe('BusinessToolRegistry', () => {
  let registry: BusinessToolRegistry;
  beforeEach(() => {
    registry = new BusinessToolRegistry();
    registry.register(tool('report_tool', [StaffPermission.VIEW_REPORTS]));
    registry.register(tool('finance_tool', [StaffPermission.MANAGE_FINANCE]));
    registry.register(tool('admin_only_tool', []));
  });

  it('mirrors PermissionsGuard: admin sees all, staff only granted tools, customer none', () => {
    expect(registry.listFor(admin).map((t) => t.declaration.name)).toEqual([
      'report_tool',
      'finance_tool',
      'admin_only_tool',
    ]);
    expect(
      registry.listFor(reportStaff).map((t) => t.declaration.name),
    ).toEqual(['report_tool']);
    expect(registry.listFor(posStaff)).toEqual([]);
    expect(registry.listFor(customer)).toEqual([]);
  });

  it('refuses execution of a tool the actor is not allowed to use, even if the LLM asks for it', async () => {
    await expect(
      registry.execute('finance_tool', {}, reportStaff),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      registry.execute('report_tool', {}, customer),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects unknown tools', async () => {
    await expect(
      registry.execute('drop_database', {}, admin),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('only registers read-only tools with safe unique names', () => {
    expect(() =>
      registry.register(tool('report_tool', [StaffPermission.VIEW_REPORTS])),
    ).toThrow(/trùng/);
    expect(() =>
      registry.register({
        ...tool('write_tool', []),
        readOnly: false,
      } as unknown as BusinessTool),
    ).toThrow(/chỉ đọc/);
    expect(() => registry.register(tool('Bad Name!', []))).toThrow();
  });

  describe('validateArgs (LLM arguments are untrusted)', () => {
    const decl = tool('x_tool', []).declaration;

    it('drops unknown keys and coerces types', () => {
      expect(
        registry.validateArgs(decl, {
          channel: 'POS',
          limit: '7.9',
          urgent: 'true',
          $where: 'sleep(1000)',
        }),
      ).toEqual({ channel: 'POS', limit: 7, urgent: true });
    });

    it('rejects values outside enums, non-numbers and oversized strings', () => {
      expect(() => registry.validateArgs(decl, { channel: 'HACK' })).toThrow(
        BadRequestException,
      );
      expect(() => registry.validateArgs(decl, { limit: 'abc' })).toThrow(
        BadRequestException,
      );
      expect(() =>
        registry.validateArgs(decl, { note: 'x'.repeat(500) }),
      ).toThrow(BadRequestException);
      expect(() => registry.validateArgs(decl, { note: { $gt: '' } })).toThrow(
        BadRequestException,
      );
    });

    it('treats non-object input as empty args', () => {
      expect(registry.validateArgs(decl, 'oops')).toEqual({});
      expect(registry.validateArgs(decl, ['a'])).toEqual({});
    });

    it('enforces required parameters', () => {
      const required = {
        ...decl,
        parameters: { ...decl.parameters, required: ['channel'] },
      };
      expect(() => registry.validateArgs(required, {})).toThrow(/bắt buộc/);
    });
  });
});
