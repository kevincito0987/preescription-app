import { IsOptional, IsString, IsIn } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import type { FieldOutputTypes } from '../../../prisma/contract';

export type UserRole = FieldOutputTypes['public']['User']['role'];

const USER_ROLES = [
  'admin',
  'doctor',
  'patient',
] as const satisfies readonly UserRole[];
const USER_STATUSES = ['ACTIVE', 'INACTIVE', 'SUSPENDED'] as const;

export class UpdateUserAdminDto {
  @ApiProperty({
    description: 'Asigna un nuevo rol al usuario dentro del sistema',
    enum: USER_ROLES,
    required: false,
    example: 'doctor',
  })
  @IsOptional()
  @IsString()
  @IsIn(USER_ROLES, {
    message:
      'El rol debe ser uno de los siguientes valores: admin, doctor, patient',
  })
  role?: UserRole;

  @ApiProperty({
    description: 'Estado administrativo de la cuenta del usuario',
    enum: USER_STATUSES,
    required: false,
    example: 'ACTIVE',
  })
  @IsOptional()
  @IsString()
  @IsIn(USER_STATUSES, {
    message: 'El estado debe ser ACTIVE, INACTIVE o SUSPENDED',
  })
  status?: string;
}
