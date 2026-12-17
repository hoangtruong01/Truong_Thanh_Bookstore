/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment */
import * as fs from 'fs';
import * as path from 'path';
import { Controller, Get, Post, UseGuards } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { AuthGuard } from '@nestjs/passport';
import { OptionalJwtAuthGuard } from './optional-jwt.guard';
import { listRoutes, RouteInfo } from './public-route-inventory';
import { PUBLIC_ROUTE_ALLOWLIST } from './public-routes.allowlist';

/**
 * SEC-02: Route không có AuthGuard('jwt') (kể cả OptionalJwtAuthGuard) là public.
 * Tập route public thực tế phải khớp đúng allowlist đã duyệt:
 * - thêm route public mới (hoặc quên guard) -> test fail, phải bổ sung allowlist có chủ đích;
 * - route trong allowlist đã có guard/bị xóa -> test fail, phải dọn allowlist.
 */

// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
function loadControllers(dir: string): Function[] {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  const out: Function[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...loadControllers(full));
    } else if (entry.name.endsWith('.controller.ts')) {
      const mod: Record<string, unknown> = require(full);
      for (const exported of Object.values(mod)) {
        if (
          typeof exported === 'function' &&
          Reflect.getMetadata(PATH_METADATA, exported) !== undefined
        ) {
          out.push(exported);
        }
      }
    }
  }
  return out;
}

const describeRoute = (r: RouteInfo) =>
  `${r.key} (${r.controller}.${r.handler}, ${r.access})`;

describe('SEC-02: Route public phải nằm trong allowlist đã duyệt', () => {
  const srcRoot = path.join(__dirname, '../..');
  const controllers = [
    ...loadControllers(path.join(srcRoot, 'modules')),
    ...loadControllers(srcRoot).filter(
      (c) => !c.name || c.name === 'AppController',
    ),
  ];
  const routes = controllers.flatMap((c) => listRoutes(c));
  const publicRoutes = routes.filter((r) => r.access !== 'jwt');

  if (process.env.SEC02_DUMP === '1') {
    // Chỉ dùng khi rà soát allowlist: SEC02_DUMP=1 npx jest public-route-allowlist

    console.log(
      JSON.stringify(
        publicRoutes.map((r) => ({
          key: r.key,
          handler: `${r.controller}.${r.handler}`,
          access: r.access,
        })),
        null,
        1,
      ),
    );
  }

  it('tìm thấy đủ controller của ứng dụng', () => {
    expect(controllers.length).toBeGreaterThan(20);
    expect(routes.length).toBeGreaterThan(100);
  });

  it('không có route public ngoài allowlist', () => {
    const allowed = new Set(PUBLIC_ROUTE_ALLOWLIST.map((a) => a.route));
    const unexpected = publicRoutes
      .filter((r) => !allowed.has(r.key))
      .map(describeRoute);
    expect(unexpected).toEqual([]);
  });

  it('allowlist không chứa route đã có guard hoặc không còn tồn tại', () => {
    const publicKeys = new Set(publicRoutes.map((r) => r.key));
    const stale = PUBLIC_ROUTE_ALLOWLIST.filter(
      (a) => !publicKeys.has(a.route),
    ).map((a) => a.route);
    expect(stale).toEqual([]);
  });

  it('mỗi mục allowlist có lý do và không trùng lặp', () => {
    const keys = PUBLIC_ROUTE_ALLOWLIST.map((a) => a.route);
    expect(new Set(keys).size).toBe(keys.length);
    for (const a of PUBLIC_ROUTE_ALLOWLIST) {
      expect(a.reason.trim().length).toBeGreaterThan(5);
    }
  });

  it('phân loại đúng route không guard, guard tùy chọn và guard JWT', () => {
    @Controller('fake-sec02')
    class FakeController {
      @Get('open')
      open() {
        return true;
      }

      @Get('optional')
      @UseGuards(OptionalJwtAuthGuard)
      optional() {
        return true;
      }

      @Post(['private', 'private-alias'])
      @UseGuards(AuthGuard('jwt'))
      privateRoute() {
        return true;
      }
    }

    expect(
      listRoutes(FakeController).map((r) => `${r.key}|${r.access}`),
    ).toEqual([
      'GET /fake-sec02/open|none',
      'GET /fake-sec02/optional|optional-jwt',
      'POST /fake-sec02/private|jwt',
      'POST /fake-sec02/private-alias|jwt',
    ]);
  });

  it('guard JWT ở cấp controller áp dụng cho mọi handler', () => {
    @Controller('fake-sec02-class')
    @UseGuards(AuthGuard('jwt'))
    class FakeClassGuarded {
      @Get()
      list() {
        return true;
      }
    }

    expect(listRoutes(FakeClassGuarded)).toEqual([
      expect.objectContaining({ key: 'GET /fake-sec02-class', access: 'jwt' }),
    ]);
  });
});
