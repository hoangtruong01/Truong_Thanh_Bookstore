import { RequestMethod } from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { AuthGuard } from '@nestjs/passport';
import { OptionalJwtAuthGuard } from './optional-jwt.guard';

/**
 * SEC-02: Liệt kê route không bắt buộc đăng nhập để so với allowlist được duyệt.
 * Ứng dụng không có guard xác thực toàn cục (APP_GUARD chỉ là ThrottlerGuard),
 * nên route quên `@UseGuards(AuthGuard('jwt'))` sẽ mặc định public.
 *
 * Chỉ dùng trong test; không ảnh hưởng runtime.
 */
export type RouteAccess = 'jwt' | 'optional-jwt' | 'none';

export interface RouteInfo {
  key: string; // "GET /products/:id"
  controller: string;
  handler: string;
  access: RouteAccess;
}

const JwtGuard: unknown = AuthGuard('jwt');

const toArray = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.map((v) => String(v));
  if (typeof value === 'string') return [value];
  return [''];
};

const joinPath = (base: string, sub: string): string => {
  const parts = [base, sub]
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .filter((p) => p.length > 0);
  return `/${parts.join('/')}`;
};

const guardsOf = (target: object): unknown[] =>
  (Reflect.getMetadata(GUARDS_METADATA, target) as unknown[]) || [];

export function accessOf(guards: unknown[]): RouteAccess {
  if (guards.includes(JwtGuard)) return 'jwt';
  if (guards.includes(OptionalJwtAuthGuard)) return 'optional-jwt';
  return 'none';
}

// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
export function listRoutes(controller: Function): RouteInfo[] {
  const routes: RouteInfo[] = [];
  const prototype = controller.prototype as Record<string, unknown>;
  const basePaths = toArray(Reflect.getMetadata(PATH_METADATA, controller));
  const classGuards = guardsOf(controller);

  for (const name of Object.getOwnPropertyNames(prototype)) {
    if (name === 'constructor') continue;
    const handler = prototype[name];
    if (typeof handler !== 'function') continue;
    const method = Reflect.getMetadata(METHOD_METADATA, handler) as
      | RequestMethod
      | undefined;
    if (method === undefined) continue;

    const access = accessOf([...classGuards, ...guardsOf(handler)]);
    const subPaths = toArray(Reflect.getMetadata(PATH_METADATA, handler));
    for (const base of basePaths) {
      for (const sub of subPaths) {
        routes.push({
          key: `${RequestMethod[method]} ${joinPath(base, sub)}`,
          controller: controller.name,
          handler: name,
          access,
        });
      }
    }
  }
  return routes;
}
