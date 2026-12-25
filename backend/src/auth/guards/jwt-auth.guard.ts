import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

export type UserRole = 'admin' | 'doctor' | 'patient';

export interface AuthenticatedRequestUser {
  id: string;
  email: string;
  role: UserRole;
}

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  override handleRequest<TUser = AuthenticatedRequestUser>(
    err: unknown,
    user: TUser | false | null,
    _info: unknown,
  ): TUser {
    if (err || !user) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Sesión no válida o inexistente.',
        error: 'Unauthorized',
        details:
          'Debes proporcionar un token Bearer válido en las cabeceras para acceder a este recurso.',
        timestamp: new Date().toISOString(),
      });
    }

    return user;
  }
}
