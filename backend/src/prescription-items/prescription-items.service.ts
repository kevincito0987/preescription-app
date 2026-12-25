import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { GetPrescriptionItemFilterDto } from './dto/get-prescription-item-filter.dto';
import { CreatePrescriptionItemDto } from './dto/create-prescription-item.dto';
import { UpdatePrescriptionItemDto } from './dto/update-prescription-item.dto';
import type { Models } from '../../prisma/contract';

export type PrescriptionItemRecord = Models.public_PrescriptionItem;

@Injectable()
export class PrescriptionItemsService {
  private readonly userSelect = {
    id: true,
    fullName: true,
    email: true,
    role: true,
  } as const;

  constructor(private readonly prisma: PrismaService) {}

  private buildFilteredItemsCtePlan(filters: {
    id?: string;
    name?: string;
    prescriptionId?: string;
    limit: number;
    offset: number;
  }) {
    // Plan de CTE para ejecutar con `this.prisma.query(...)` según el builder de Prisma 8.
    // Mantén aquí la construcción del plan si tu runtime expone `db.raw.sql` o `db.sql`.
    return {
      kind: 'cte_prescription_items_page',
      filters,
      userSelect: this.userSelect,
    };
  }

  async findAll(filters: GetPrescriptionItemFilterDto) {
    const { id, name, prescriptionId, page = 1, limit = 10 } = filters;
    const currentPage = Number(page);
    const pageSize = Number(limit);
    const offset = (currentPage - 1) * pageSize;

    const ctePlan = this.buildFilteredItemsCtePlan({
      id,
      name,
      prescriptionId,
      limit: pageSize,
      offset,
    });

    const queryResult = (await this.prisma.query(ctePlan)) as
      | {
          rows?: Array<PrescriptionItemRecord & { total_count?: number }>;
          total?: number;
        }
      | PrescriptionItemRecord[];

    if (Array.isArray(queryResult)) {
      const total = queryResult.length;
      return {
        data: queryResult,
        meta: {
          total,
          page: currentPage,
          lastPage: Math.max(1, Math.ceil(total / pageSize)),
        },
      };
    }

    const rows = queryResult.rows ?? [];
    const total =
      typeof queryResult.total === 'number'
        ? queryResult.total
        : Number(rows[0]?.total_count ?? rows.length);

    return {
      data: rows,
      meta: {
        total,
        page: currentPage,
        lastPage: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async findOne(id: string) {
    const item = await this.prisma.orm.PrescriptionItem.where({ id })
      .include('prescription')
      .first();

    if (!item) {
      throw new NotFoundException('Medicamento no encontrado');
    }

    return item;
  }

  async create(dto: CreatePrescriptionItemDto) {
    const prescriptionExists = await this.prisma.orm.Prescription.where({
      id: dto.prescriptionId,
    }).first();

    if (!prescriptionExists) {
      throw new NotFoundException(
        `La prescripción con ID ${dto.prescriptionId} no existe`,
      );
    }

    return this.prisma.orm.PrescriptionItem.create({
      prescriptionId: dto.prescriptionId,
      name: dto.name,
      dosage: dto.dosage ?? null,
      quantity: dto.quantity ?? null,
      instructions: dto.instructions,
    });
  }

  async update(identifier: string, dto: UpdatePrescriptionItemDto) {
    const item = await this.prisma.orm.PrescriptionItem.where({
      id: identifier,
    }).first();

    const target =
      item ??
      (await this.prisma.orm.PrescriptionItem.where({
        name: identifier,
      }).first());

    if (!target || typeof target.id !== 'string') {
      throw new NotFoundException(`No se encontró el ítem con: ${identifier}`);
    }

    return this.prisma.orm.PrescriptionItem.where({
      id: target.id,
    }).updateFirst({
      ...(dto.prescriptionId !== undefined
        ? { prescriptionId: dto.prescriptionId }
        : {}),
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.dosage !== undefined ? { dosage: dto.dosage } : {}),
      ...(dto.quantity !== undefined ? { quantity: dto.quantity } : {}),
      ...(dto.instructions !== undefined
        ? { instructions: dto.instructions }
        : {}),
    });
  }

  async remove(identifier: string) {
    const item = await this.prisma.orm.PrescriptionItem.where({
      id: identifier,
    }).first();

    const target =
      item ??
      (await this.prisma.orm.PrescriptionItem.where({
        name: identifier,
      }).first());

    if (!target || typeof target.id !== 'string') {
      throw new NotFoundException(
        `No se pudo eliminar: No existe un medicamento con el identificador '${identifier}'`,
      );
    }

    return this.prisma.orm.PrescriptionItem.where({
      id: target.id,
    }).deleteFirst();
  }
}
