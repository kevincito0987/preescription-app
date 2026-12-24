import {
  Injectable,
  ConflictException,
  NotFoundException,
  forwardRef,
  Inject,
  ForbiddenException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateUserBaseDto } from './dto/create-user.dto';
import { AuthService } from '../auth/auth.service';
import { UpdateUserDto } from './dto/update-user.dto';
import type { FieldOutputTypes, Models } from '../../prisma/contract';

export type UserRecord = Models.public_User;
export type UserRole = FieldOutputTypes['public']['User']['role'];
export type PublicUser = Omit<UserRecord, 'password'>;

interface UsersCtePageResult {
  rows?: Array<PublicUser & { total_count?: number | string }>;
  total?: number;
}

@Injectable()
export class UsersService {
  private readonly userSelect = {
    id: true,
    email: true,
    fullName: true,
    role: true,
    createdAt: true,
    updatedAt: true,
    deletedAt: true,
  } as const;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => AuthService))
    private readonly authService: AuthService,
  ) {}

  private sanitizeUser(user: UserRecord): PublicUser {
    const { password: _password, ...result } = user;
    return result;
  }

  private buildUsersCtePagePlan(params: {
    role?: UserRole;
    limit: number;
    offset: number;
  }) {
    // Plan CTE para paginar usuarios activos y obtener total_count en una sola pasada.
    return {
      kind: 'cte_users_page',
      ...params,
    };
  }

  private isValidRole(role: string): role is UserRole {
    return role === 'admin' || role === 'doctor' || role === 'patient';
  }

  async findAll(query: { page?: number; limit?: number; role?: string }) {
    const page = Number(query.page ?? 1);
    const limit = Number(query.limit ?? 10);
    const offset = (page - 1) * limit;
    const normalizedRole =
      query.role && this.isValidRole(query.role) ? query.role : undefined;

    const ctePlan = this.buildUsersCtePagePlan({
      role: normalizedRole,
      limit,
      offset,
    });

    try {
      const cteResult = (await this.prisma.query(ctePlan)) as
        | UsersCtePageResult
        | PublicUser[]
        | null;

      if (Array.isArray(cteResult)) {
        return {
          data: cteResult,
          meta: {
            total: cteResult.length,
            page,
            lastPage: Math.max(1, Math.ceil(cteResult.length / limit)),
          },
        };
      }

      if (cteResult && Array.isArray(cteResult.rows)) {
        const total =
          typeof cteResult.total === 'number'
            ? cteResult.total
            : Number(cteResult.rows[0]?.total_count ?? cteResult.rows.length);

        return {
          data: cteResult.rows,
          meta: {
            total,
            page,
            lastPage: Math.max(1, Math.ceil(total / limit)),
          },
        };
      }
    } catch {
      // Fallback seguro si el runtime aún no resuelve planes CTE custom.
    }

    const allUsers = (await this.prisma.orm.User.where({}).all()) as UserRecord[];
    const filtered = allUsers
      .filter((u) => u.deletedAt === null || u.deletedAt === undefined)
      .filter((u) => (normalizedRole ? u.role === normalizedRole : true))
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );

    const total = filtered.length;
    const data = filtered.slice(offset, offset + limit).map((u) => ({
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      role: u.role,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
      deletedAt: u.deletedAt ?? null,
    }));

    return {
      data,
      meta: {
        total,
        page,
        lastPage: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async findOne(id: string): Promise<PublicUser> {
    const user = (await this.prisma.orm.User.where({ id }).first()) as
      | UserRecord
      | null;

    if (!user || user.deletedAt) {
      throw new NotFoundException('Usuario no encontrado');
    }

    return this.sanitizeUser(user);
  }

  async findOneSecure(
    idToFind: string,
    currentUser: { id: string; role: string },
  ): Promise<PublicUser> {
    const user = (await this.prisma.orm.User.where({ id: idToFind }).first()) as
      | UserRecord
      | null;

    if (!user || user.deletedAt) {
      throw new NotFoundException('Usuario no encontrado');
    }

    const hasAccess =
      currentUser.id === idToFind ||
      currentUser.role === 'admin' ||
      (currentUser.role === 'doctor' && user.role === 'patient');

    if (!hasAccess) {
      throw new ForbiddenException('No tienes permiso para ver este perfil');
    }

    return this.sanitizeUser(user);
  }

  async findOneByEmail(email: string): Promise<UserRecord | null> {
    const user = (await this.prisma.orm.User.where({ email }).first()) as
      | UserRecord
      | null;

    if (!user || user.deletedAt) {
      return null;
    }

    return user;
  }

  async createWithRole(
    dto: CreateUserBaseDto,
    role: UserRole | string,
  ): Promise<PublicUser> {
    const userExists = (await this.prisma.orm.User.where({
      email: dto.email,
    }).first()) as UserRecord | null;

    if (userExists) {
      throw new ConflictException('El correo ya existe');
    }

    const resolvedRole: UserRole = this.isValidRole(role) ? role : 'patient';
    const hashedPassword = await bcrypt.hash(dto.password, 10);

    const created = (await this.prisma.orm.User.create({
      email: dto.email,
      password: hashedPassword,
      fullName: dto.fullName,
      role: resolvedRole,
    })) as UserRecord;

    return this.sanitizeUser(created);
  }

  async update(id: string, updateUserDto: UpdateUserDto): Promise<PublicUser> {
    const user = (await this.prisma.orm.User.where({ id }).first()) as
      | UserRecord
      | null;

    if (!user) {
      throw new NotFoundException('Usuario no encontrado');
    }

    const payload: Record<string, unknown> = { ...updateUserDto };
    if (typeof payload.password === 'string' && payload.password.length > 0) {
      payload.password = await bcrypt.hash(payload.password, 10);
    }
    if (typeof payload.role === 'string' && this.isValidRole(payload.role)) {
      payload.role = payload.role;
    } else {
      delete payload.role;
    }

    const updated = (await this.prisma.orm.User.where({ id }).updateFirst(
      payload,
    )) as UserRecord | null;

    if (!updated) {
      throw new NotFoundException('Usuario no encontrado');
    }

    return this.sanitizeUser(updated);
  }

  async updateMe(id: string, updateUserDto: UpdateUserDto): Promise<PublicUser> {
    const { role: _ignoredRole, ...dataToUpdate } = updateUserDto as UpdateUserDto & {
      role?: unknown;
    };

    const payload: Record<string, unknown> = { ...dataToUpdate };
    if (typeof payload.password === 'string' && payload.password.length > 0) {
      payload.password = await bcrypt.hash(payload.password, 10);
    }

    const updated = (await this.prisma.orm.User.where({ id }).updateFirst(
      payload,
    )) as UserRecord | null;

    if (!updated) {
      throw new NotFoundException('Usuario no encontrado');
    }

    return this.sanitizeUser(updated);
  }

  async remove(id: string): Promise<PublicUser> {
    const user = (await this.prisma.orm.User.where({ id }).first()) as
      | UserRecord
      | null;

    if (!user) {
      throw new NotFoundException('Usuario no encontrado');
    }

    const updated = (await this.prisma.orm.User.where({ id }).updateFirst({
      deletedAt: new Date(),
    })) as UserRecord | null;

    if (!updated) {
      throw new NotFoundException('Usuario no encontrado');
    }

    return this.sanitizeUser(updated);
  }
}