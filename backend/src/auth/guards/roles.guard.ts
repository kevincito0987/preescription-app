import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { AuthenticatedRequestUser } from './jwt-auth.guard';

interface RequestWithUser extends Request {
  user?: AuthenticatedRequestUser;
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>('roles', [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const currentRole = request.user?.role;

    const hasRole =
      typeof currentRole === 'string' && requiredRoles.includes(currentRole);

    if (!hasRole) {
      throw new ForbiddenException({
        statusCode: 403,
        message: 'Permisos insuficientes.',
        error: 'Forbidden',
        details: `Esta acción requiere uno de los siguientes roles: [${requiredRoles.join(', ')}]. Tu rol actual es: ${currentRole ?? 'desconocido'}`,
      });
    }

    return true;
  }
}
