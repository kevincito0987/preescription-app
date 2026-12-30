import {
  Injectable,
  UnauthorizedException,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { UsersService } from '../users/users.service';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';
import type { FieldOutputTypes } from '../../prisma/contract';

export type UserRole = FieldOutputTypes['public']['User']['role'];

interface JwtTokenPayload {
  sub: string;
  email: string;
  role: string;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(forwardRef(() => UsersService))
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  private getJwtSecrets(): { accessSecret: string; refreshSecret: string } {
    const accessSecret =
      this.configService.get<string>('JWT_ACCESS_SECRET') ??
      this.configService.get<string>('JWT_SECRET');

    const refreshSecret =
      this.configService.get<string>('JWT_REFRESH_SECRET') ?? accessSecret;

    if (!accessSecret || !refreshSecret) {
      throw new Error(
        'JWT_ACCESS_SECRET / JWT_REFRESH_SECRET (o JWT_SECRET) no están definidos',
      );
    }

    return { accessSecret, refreshSecret };
  }

  async register(registerDto: RegisterDto) {
    const defaultRole: UserRole = 'patient';
    return this.usersService.createWithRole(registerDto, defaultRole);
  }

  async login(loginDto: LoginDto) {
    const user = await this.usersService.findOneByEmail(loginDto.email);

    if (!user) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const isPasswordValid = await bcrypt.compare(
      loginDto.password,
      user.password,
    );

    if (!isPasswordValid) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const { accessSecret, refreshSecret } = this.getJwtSecrets();
    const accessExpiresIn = (this.configService.get<string>('JWT_ACCESS_TTL') ||
      '1h') as JwtSignOptions['expiresIn'];
    const refreshExpiresIn = (this.configService.get<string>(
      'JWT_REFRESH_TTL',
    ) || '7d') as JwtSignOptions['expiresIn'];

    const payload: JwtTokenPayload = {
      sub: user.id,
      email: user.email,
      role: String(user.role),
    };

    return {
      accessToken: this.jwtService.sign(payload, {
        secret: accessSecret,
        expiresIn: accessExpiresIn,
      }),
      refreshToken: this.jwtService.sign(payload, {
        secret: refreshSecret,
        expiresIn: refreshExpiresIn,
      }),
    };
  }

  async refresh(refreshTokenDto: RefreshTokenDto) {
    try {
      const { accessSecret, refreshSecret } = this.getJwtSecrets();

      const payload = this.jwtService.verify<JwtTokenPayload>(
        refreshTokenDto.refreshToken,
        { secret: refreshSecret },
      );

      if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
        throw new UnauthorizedException('Refresh token inválido o expirado');
      }

      const user = await this.usersService.findOne(payload.sub);

      if (!user) {
        throw new UnauthorizedException('Usuario no encontrado');
      }

      const newPayload: JwtTokenPayload = {
        sub: user.id,
        email: user.email,
        role: String(user.role),
      };

      const accessExpiresIn = (this.configService.get<string>(
        'JWT_ACCESS_TTL',
      ) || '1h') as JwtSignOptions['expiresIn'];
      const refreshExpiresIn = (this.configService.get<string>(
        'JWT_REFRESH_TTL',
      ) || '7d') as JwtSignOptions['expiresIn'];

      return {
        accessToken: this.jwtService.sign(newPayload, {
          secret: accessSecret,
          expiresIn: accessExpiresIn,
        }),
        refreshToken: this.jwtService.sign(newPayload, {
          secret: refreshSecret,
          expiresIn: refreshExpiresIn,
        }),
      };
    } catch {
      throw new UnauthorizedException('Refresh token inválido o expirado');
    }
  }
}
