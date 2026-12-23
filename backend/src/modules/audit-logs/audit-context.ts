import { AsyncLocalStorage } from 'node:async_hooks';
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { AuditActor } from './audit-log.types';

/** Ngữ cảnh request dùng để ghi "ai thao tác" mà không phải đổi chữ ký service. */
export interface AuditRequestContext {
  actor?: AuditActor;
  ip?: string;
  correlationId?: string;
  route?: string;
}

const storage = new AsyncLocalStorage<AuditRequestContext>();

export function getAuditContext(): AuditRequestContext | undefined {
  return storage.getStore();
}

/** Chạy `fn` trong một ngữ cảnh cho trước (dùng cho test, job nền). */
export function runWithAuditContext<T>(
  context: AuditRequestContext,
  fn: () => T,
): T {
  return storage.run(context, fn);
}

interface RequestLike {
  user?: { _id?: unknown; id?: unknown; fullName?: string; role?: string };
  ip?: string;
  method?: string;
  path?: string;
  route?: { path?: string };
  correlationId?: string;
  baseUrl?: string;
  get?: (name: string) => string | undefined;
}

function idToString(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  const maybe = value as { toHexString?: () => string } | null | undefined;
  return typeof maybe?.toHexString === 'function'
    ? maybe.toHexString()
    : undefined;
}

export function buildAuditContext(req: RequestLike): AuditRequestContext {
  const user = req.user;
  const actorId = idToString(user?._id) ?? idToString(user?.id);
  const header = (name: string) =>
    typeof req.get === 'function' ? req.get(name) : undefined;
  const routePath = req.route?.path
    ? `${req.baseUrl || ''}${req.route.path}`
    : req.path;
  return {
    actor: user
      ? {
          id: actorId,
          name: user.fullName,
          role: user.role,
        }
      : undefined,
    ip: req.ip,
    correlationId:
      req.correlationId ||
      header('x-correlation-id') ||
      header('x-request-id') ||
      undefined,
    route: req.method && routePath ? `${req.method} ${routePath}` : undefined,
  };
}

/**
 * Interceptor toàn cục (đăng ký qua APP_INTERCEPTOR): chạy sau guard nên
 * request.user đã có. Mọi lời gọi auditLogs.record() trong request sẽ biết người
 * thao tác, IP và mã yêu cầu.
 */
@Injectable()
export class AuditContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<RequestLike>();
    const store = buildAuditContext(req);
    return new Observable((subscriber) =>
      storage.run(store, () => next.handle().subscribe(subscriber)),
    );
  }
}
