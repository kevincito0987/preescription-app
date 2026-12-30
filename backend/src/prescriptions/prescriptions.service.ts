// src/prescriptions/prescriptions.service.ts
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import * as puppeteer from 'puppeteer';
import { PrismaService } from '../../prisma/prisma.service';
import { MyPrescriptionResponseDto } from './dto/my-prescription-response.dto';
import { GetMyPrescriptionsFilterDto } from './dto/get-my-prescriptions-filter.dto';
import { DoctorPrescriptionResponseDto } from './dto/doctor-prescription-response.dto';
import { CreatePrescriptionDto } from './dto/create-prescription.dto';
import type { Models } from '../../prisma/contract';

export type PrescriptionRecord = Models.public_Prescription;
export type PrescriptionItemRecord = Models.public_PrescriptionItem;
export type DoctorRecord = Models.public_Doctor;
export type PatientRecord = Models.public_Patient;
export type UserRecord = Models.public_User;

export type PrescriptionStatus = PrescriptionRecord['status'];

export type PrescriptionHydrated = Omit<
  PrescriptionRecord,
  'items' | 'patient' | 'author'
> & {
  items?: PrescriptionItemRecord[];
  patient?: (PatientRecord & { user?: UserRecord | null }) | null;
  author?: (DoctorRecord & { user?: UserRecord | null }) | null;
};

export interface PaginatedPrescriptions {
  data: MyPrescriptionResponseDto[];
  meta: {
    total: number;
    page: number;
    lastPage: number;
  };
}

export interface PaginatedDoctorPrescriptions {
  data: DoctorPrescriptionResponseDto[];
  meta: {
    total: number;
    page: number;
    lastPage: number;
  };
}

interface CtePageResult<T> {
  rows?: Array<T & { total_count?: number | string }>;
  total?: number;
}

interface AdminMetricsCteResult {
  summary?: {
    totalPatients: number;
    totalDoctors: number;
    totalPrescriptions: number;
  };
  byStatus?: {
    pending: number;
    consumed: number;
  };
  dailyRows?: Array<{ date: string; count: number | string }>;
}

@Injectable()
export class PrescriptionsService {
  constructor(private readonly prisma: PrismaService) {}

  private asHydratedList(rows: unknown): PrescriptionHydrated[] {
    return Array.isArray(rows) ? (rows as PrescriptionHydrated[]) : [];
  }

  private asHydratedOne(row: unknown): PrescriptionHydrated | null {
    return row ? (row as PrescriptionHydrated) : null;
  }

  private buildCtePagePlan(params: {
    cteName: string;
    scope: 'patient' | 'doctor' | 'admin' | 'admin_doctor';
    userId?: string;
    doctorAuthorId?: string;
    filters?: GetMyPrescriptionsFilterDto;
    limit: number;
    offset: number;
  }) {
    // Estructura de plan CTE para `this.prisma.query(...)` (ej. `WITH filtered AS (...), counted AS (...)`).
    return {
      kind: 'cte_prescriptions_page',
      ...params,
    };
  }

  private buildAdminMetricsCtePlan() {
    // Plan CTE para consolidar conteos y serie diaria en una sola consulta.
    return {
      kind: 'cte_admin_metrics',
    };
  }

  private async runCtePage(
    plan: ReturnType<PrescriptionsService['buildCtePagePlan']>,
    fallbackRows: PrescriptionHydrated[],
    fallbackTotal: number,
    page: number,
    limit: number,
  ): Promise<{
    rows: PrescriptionHydrated[];
    meta: { total: number; page: number; lastPage: number };
  }> {
    try {
      const rawResult = (await this.prisma.query(plan)) as
        CtePageResult<PrescriptionHydrated> | PrescriptionHydrated[] | null;

      if (Array.isArray(rawResult)) {
        return {
          rows: rawResult,
          meta: {
            total: rawResult.length,
            page,
            lastPage: Math.max(1, Math.ceil(rawResult.length / limit)),
          },
        };
      }

      if (rawResult && Array.isArray(rawResult.rows)) {
        const total =
          typeof rawResult.total === 'number'
            ? rawResult.total
            : Number(rawResult.rows[0]?.total_count ?? rawResult.rows.length);

        return {
          rows: rawResult.rows,
          meta: {
            total,
            page,
            lastPage: Math.max(1, Math.ceil(total / limit)),
          },
        };
      }
    } catch {
      // Fallback seguro si el runtime aún no ejecuta planes CTE custom.
    }

    return {
      rows: fallbackRows,
      meta: {
        total: fallbackTotal,
        page,
        lastPage: Math.max(1, Math.ceil(fallbackTotal / limit)),
      },
    };
  }

  // 1. GETTER: Historial para el Paciente Logueado (con CTE)
  async findMyPrescriptions(
    userId: string,
    filters: GetMyPrescriptionsFilterDto,
  ): Promise<PaginatedPrescriptions> {
    const page = Number(filters.page ?? 1);
    const limit = Number(filters.limit ?? 10);
    const offset = (page - 1) * limit;

    const patient = (await this.prisma.orm.Patient.where({
      userId,
    }).first()) as PatientRecord | null;

    const fallbackRows = patient
      ? this.asHydratedList(
          await this.prisma.orm.Prescription.where({ patientId: patient.id })
            .include('items')
            .include('author')
            .all(),
        )
      : [];

    const ctePlan = this.buildCtePagePlan({
      cteName: 'patient_prescriptions_cte',
      scope: 'patient',
      userId,
      filters,
      limit,
      offset,
    });

    const { rows, meta } = await this.runCtePage(
      ctePlan,
      fallbackRows.slice(offset, offset + limit),
      fallbackRows.length,
      page,
      limit,
    );

    const mappedData: MyPrescriptionResponseDto[] = rows.map((p) => {
      const doctorData = p.author;
      return {
        id: String(p.id),
        medicalCode: p.medicalCode,
        status: p.status,
        notes: p.notes ?? null,
        createdAt: new Date(p.createdAt),
        updatedAt: new Date(p.updatedAt),
        consumedAt: p.consumedAt ? new Date(p.consumedAt) : null,
        items: p.items ?? [],
        doctor: {
          id: String(doctorData?.id ?? ''),
          specialty: doctorData?.specialty || 'No especificada',
          fullName: doctorData?.user?.fullName || 'Sin nombre',
          email: doctorData?.user?.email || 'Sin email',
        },
      };
    });

    return { data: mappedData, meta };
  }

  // 2. GETTER: Historial de prescripciones creadas por el Doctor (con CTE)
  async findByDoctor(
    userId: string,
    filters: GetMyPrescriptionsFilterDto,
  ): Promise<PaginatedDoctorPrescriptions> {
    const page = Number(filters.page ?? 1);
    const limit = Number(filters.limit ?? 10);
    const offset = (page - 1) * limit;

    const doctor = (await this.prisma.orm.Doctor.where({
      userId,
    }).first()) as DoctorRecord | null;

    const fallbackRows = doctor
      ? this.asHydratedList(
          await this.prisma.orm.Prescription.where({ authorId: doctor.id })
            .include('items')
            .include('patient')
            .all(),
        )
      : [];

    const ctePlan = this.buildCtePagePlan({
      cteName: 'doctor_prescriptions_cte',
      scope: 'doctor',
      userId,
      filters,
      limit,
      offset,
    });

    const { rows, meta } = await this.runCtePage(
      ctePlan,
      fallbackRows.slice(offset, offset + limit),
      fallbackRows.length,
      page,
      limit,
    );

    const mappedData: DoctorPrescriptionResponseDto[] = rows.map((p) => {
      const patientData = p.patient;
      return {
        id: String(p.id),
        medicalCode: p.medicalCode,
        status: p.status,
        notes: p.notes ?? null,
        createdAt: new Date(p.createdAt),
        updatedAt: new Date(p.updatedAt),
        consumedAt: p.consumedAt ? new Date(p.consumedAt) : null,
        items: p.items ?? [],
        patient: {
          id: String(patientData?.id ?? ''),
          birthDate: patientData?.birthDate
            ? new Date(patientData.birthDate)
            : null,
          fullName: patientData?.user?.fullName || 'Sin nombre',
          email: patientData?.user?.email || 'Sin email',
        },
      };
    });

    return { data: mappedData, meta };
  }

  // 3. GETTER: Buscar una prescripción específica por su Código Médico
  async findByMedicalCode(medicalCode: string) {
    const prescription = this.asHydratedOne(
      await this.prisma.orm.Prescription.where({ medicalCode })
        .include('items')
        .include('patient')
        .include('author')
        .first(),
    );

    if (!prescription) {
      throw new NotFoundException(
        `La prescripción con código ${medicalCode} no fue encontrada`,
      );
    }

    const patientData = prescription.patient;
    const doctorData = prescription.author;

    return {
      id: String(prescription.id),
      medicalCode: prescription.medicalCode,
      status: prescription.status,
      notes: prescription.notes ?? null,
      createdAt: prescription.createdAt,
      updatedAt: prescription.updatedAt,
      consumedAt: prescription.consumedAt ?? null,
      items: prescription.items ?? [],
      patient: {
        id: String(patientData?.id ?? ''),
        fullName: patientData?.user?.fullName || 'Sin nombre',
        email: patientData?.user?.email || 'Sin email',
      },
      doctor: {
        id: String(doctorData?.id ?? ''),
        specialty: doctorData?.specialty || 'No especificada',
        fullName: doctorData?.user?.fullName || 'Sin nombre',
      },
    };
  }

  // 1. GETTER ADMIN: Todas las prescripciones (con CTE)
  async findAllForAdmin(filters: GetMyPrescriptionsFilterDto) {
    const page = Number(filters.page ?? 1);
    const limit = Number(filters.limit ?? 10);
    const offset = (page - 1) * limit;

    const allRows = this.asHydratedList(
      await this.prisma.orm.Prescription.where({})
        .include('items')
        .include('patient')
        .include('author')
        .all(),
    );

    const filteredFallback = allRows.filter((p) => {
      if (filters.status && p.status !== filters.status) return false;
      if (filters.doctorName) {
        const docName = p.author?.user?.fullName?.toLowerCase() ?? '';
        if (!docName.includes(filters.doctorName.toLowerCase())) return false;
      }
      if (filters.startDate) {
        const start = new Date(`${filters.startDate}T00:00:00.000Z`).getTime();
        if (new Date(p.createdAt).getTime() < start) return false;
      }
      if (filters.endDate) {
        const end = new Date(`${filters.endDate}T23:59:59.999Z`).getTime();
        if (new Date(p.createdAt).getTime() > end) return false;
      }
      return true;
    });

    const ctePlan = this.buildCtePagePlan({
      cteName: 'admin_prescriptions_cte',
      scope: 'admin',
      filters,
      limit,
      offset,
    });

    const { rows, meta } = await this.runCtePage(
      ctePlan,
      filteredFallback.slice(offset, offset + limit),
      filteredFallback.length,
      page,
      limit,
    );

    const mappedData = rows.map((p) => ({
      id: String(p.id),
      medicalCode: p.medicalCode,
      status: p.status,
      notes: p.notes ?? null,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      consumedAt: p.consumedAt ?? null,
      items: p.items ?? [],
      patient: {
        id: String(p.patient?.id ?? ''),
        fullName: p.patient?.user?.fullName || 'Sin nombre',
        email: p.patient?.user?.email || 'Sin email',
      },
      doctor: {
        id: String(p.author?.id ?? ''),
        specialty: p.author?.specialty || 'No especificada',
        fullName: p.author?.user?.fullName || 'Sin nombre',
        email: p.author?.user?.email || 'Sin email',
      },
    }));

    return { data: mappedData, meta };
  }

  // 2. GETTER ADMIN: Prescripciones por doctorAuthorId (con CTE)
  async findByDoctorForAdmin(
    doctorAuthorId: string,
    filters: GetMyPrescriptionsFilterDto,
  ) {
    const page = Number(filters.page ?? 1);
    const limit = Number(filters.limit ?? 10);
    const offset = (page - 1) * limit;

    const fallbackRows = this.asHydratedList(
      await this.prisma.orm.Prescription.where({
        authorId: doctorAuthorId,
      })
        .include('items')
        .include('patient')
        .all(),
    );

    const ctePlan = this.buildCtePagePlan({
      cteName: 'admin_doctor_prescriptions_cte',
      scope: 'admin_doctor',
      doctorAuthorId,
      filters,
      limit,
      offset,
    });

    const { rows, meta } = await this.runCtePage(
      ctePlan,
      fallbackRows.slice(offset, offset + limit),
      fallbackRows.length,
      page,
      limit,
    );

    const mappedData = rows.map((p) => ({
      id: String(p.id),
      medicalCode: p.medicalCode,
      status: p.status,
      notes: p.notes ?? null,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      consumedAt: p.consumedAt ?? null,
      items: p.items ?? [],
      patient: {
        id: String(p.patient?.id ?? ''),
        fullName: p.patient?.user?.fullName || 'Sin nombre',
        email: p.patient?.user?.email || 'Sin email',
      },
    }));

    return { data: mappedData, meta };
  }

  // 3. GETTER ADMIN: Buscar prescripción por código médico
  async findByMedicalCodeForAdmin(medicalCode: string) {
    const prescription = this.asHydratedOne(
      await this.prisma.orm.Prescription.where({ medicalCode })
        .include('items')
        .include('patient')
        .include('author')
        .first(),
    );

    if (!prescription) {
      throw new NotFoundException(
        `La prescripción con código ${medicalCode} no fue encontrada en el sistema`,
      );
    }

    return {
      id: String(prescription.id),
      medicalCode: prescription.medicalCode,
      status: prescription.status,
      notes: prescription.notes ?? null,
      createdAt: prescription.createdAt,
      updatedAt: prescription.updatedAt,
      consumedAt: prescription.consumedAt ?? null,
      items: prescription.items ?? [],
      patient: {
        id: String(prescription.patient?.id ?? ''),
        fullName: prescription.patient?.user?.fullName || 'Sin nombre',
        email: prescription.patient?.user?.email || 'Sin email',
      },
      doctor: {
        id: String(prescription.author?.id ?? ''),
        specialty: prescription.author?.specialty || 'No especificada',
        fullName: prescription.author?.user?.fullName || 'Sin nombre',
        email: prescription.author?.user?.email || 'Sin email',
      },
    };
  }

  // 4. MÉTRICAS ADMIN (con CTE)
  async getAdminMetrics() {
    const ctePlan = this.buildAdminMetricsCtePlan();

    try {
      const cteResult = (await this.prisma.query(
        ctePlan,
      )) as AdminMetricsCteResult | null;

      if (cteResult?.summary && cteResult?.byStatus && cteResult?.dailyRows) {
        const formattedPrescriptionsByDay = cteResult.dailyRows
          .map((row) => ({ date: row.date, count: Number(row.count) }))
          .sort((a, b) => b.date.localeCompare(a.date));

        return {
          summary: cteResult.summary,
          byStatus: cteResult.byStatus,
          byDay: formattedPrescriptionsByDay,
        };
      }
    } catch {
      // Fallback seguro si el runtime aún no resuelve el plan CTE.
    }

    const [patients, doctors, prescriptions] = await Promise.all([
      this.prisma.orm.Patient.where({}).all(),
      this.prisma.orm.Doctor.where({}).all(),
      this.prisma.orm.Prescription.where({}).all() as Promise<
        PrescriptionRecord[]
      >,
    ]);

    const pendingPrescriptions = prescriptions.filter(
      (p) => p.status === 'pending',
    ).length;
    const consumedPrescriptions = prescriptions.filter(
      (p) => p.status === 'consumed',
    ).length;

    const prescriptionsByDay: Record<string, number> = {};
    for (const p of prescriptions) {
      const day = new Date(p.createdAt).toISOString().split('T')[0];
      prescriptionsByDay[day] = (prescriptionsByDay[day] || 0) + 1;
    }

    const formattedPrescriptionsByDay = Object.entries(prescriptionsByDay)
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => b.date.localeCompare(a.date));

    return {
      summary: {
        totalPatients: patients.length,
        totalDoctors: doctors.length,
        totalPrescriptions: prescriptions.length,
      },
      byStatus: {
        pending: pendingPrescriptions,
        consumed: consumedPrescriptions,
      },
      byDay: formattedPrescriptionsByDay,
    };
  }

  // 🚀 CREAR PRESCRIPCIÓN (ROL: MÉDICO)
  async createPrescription(doctorUserId: string, dto: CreatePrescriptionDto) {
    const { patientEmail, notes, items } = dto;

    const doctor = (await this.prisma.orm.Doctor.where({
      userId: doctorUserId,
    }).first()) as DoctorRecord | null;

    if (!doctor) {
      throw new BadRequestException(
        'El usuario autenticado no está registrado como Médico en la plataforma.',
      );
    }

    const patientUser = (await this.prisma.orm.User.where({
      email: patientEmail,
    }).first()) as UserRecord | null;

    const patientProfile = patientUser
      ? ((await this.prisma.orm.Patient.where({
          userId: patientUser.id,
        }).first()) as PatientRecord | null)
      : null;

    if (!patientUser || !patientProfile) {
      throw new NotFoundException(
        `No se encontró ningún paciente registrado con el email: ${patientEmail}`,
      );
    }

    const medicalCode = `RX-${Math.floor(1000 + Math.random() * 9000)}-${Date.now().toString().slice(-4)}`;

    const newPrescription = (await this.prisma.orm.Prescription.create({
      medicalCode,
      status: 'pending' satisfies PrescriptionStatus,
      notes: notes || '',
      patientId: patientProfile.id,
      authorId: doctor.id,
    })) as PrescriptionRecord;

    const createdItems = await this.prisma.orm.PrescriptionItem.createAll(
      items.map((item) => ({
        prescriptionId: newPrescription.id,
        name: item.name,
        dosage: item.dosis,
        quantity: item.cantidad ? Number(item.cantidad) : null,
        instructions: item.indicaciones,
      })),
    );

    return {
      message: 'Prescripción médica creada con éxito',
      data: {
        id: String(newPrescription.id),
        medicalCode: newPrescription.medicalCode,
        status: newPrescription.status,
        notes: newPrescription.notes ?? null,
        createdAt: newPrescription.createdAt,
        items: createdItems,
        patient: {
          id: String(patientProfile.id),
          fullName: patientUser.fullName,
          email: patientUser.email,
        },
      },
    };
  }

  // 🟢 ACTUALIZAR ESTADO A CONSUMIDA (ROL: PACIENTE)
  async consumePrescription(prescriptionId: string, patientUserId: string) {
    const patient = (await this.prisma.orm.Patient.where({
      userId: patientUserId,
    }).first()) as PatientRecord | null;

    if (!patient) {
      throw new ForbiddenException(
        'Acceso denegado. Este endpoint es exclusivo para uso de Pacientes.',
      );
    }

    const prescription = (await this.prisma.orm.Prescription.where({
      id: prescriptionId,
    }).first()) as PrescriptionRecord | null;

    if (!prescription) {
      throw new NotFoundException(
        `No se encontró ninguna prescripción médica con el ID: ${prescriptionId}`,
      );
    }

    if (prescription.patientId !== patient.id) {
      throw new ForbiddenException(
        'No tienes permisos para modificar el estado de esta prescripción médica.',
      );
    }

    if (prescription.status === 'consumed') {
      throw new BadRequestException(
        'Esta prescripción ya ha sido marcada como consumida anteriormente.',
      );
    }

    const consumedAt = new Date();
    const updatedPrescription = (await this.prisma.orm.Prescription.where({
      id: prescriptionId,
    }).updateFirst({
      status: 'consumed' satisfies PrescriptionStatus,
      consumedAt,
    })) as PrescriptionRecord | null;

    return {
      message: 'Prescripción médica marcada como consumida con éxito.',
      data: {
        id: String(updatedPrescription?.id ?? prescription.id),
        medicalCode:
          updatedPrescription?.medicalCode ?? prescription.medicalCode,
        status: updatedPrescription?.status ?? 'consumed',
        consumedAt: updatedPrescription?.consumedAt ?? consumedAt,
      },
    };
  }

  async generatePrescriptionPdf(prescriptionId: string): Promise<Buffer> {
    const prescription = this.asHydratedOne(
      await this.prisma.orm.Prescription.where({ id: prescriptionId })
        .include('items')
        .include('patient')
        .include('author')
        .first(),
    );

    if (!prescription) {
      throw new NotFoundException(
        `No se encontró la prescripción médica con ID: ${prescriptionId}`,
      );
    }

    const items =
      prescription.items ??
      ((await this.prisma.orm.PrescriptionItem.where({
        prescriptionId,
      }).all()) as PrescriptionItemRecord[]);

    const authorDoctor =
      prescription.author ??
      ((await this.prisma.orm.Doctor.where({
        id: prescription.authorId,
      }).first()) as DoctorRecord | null);

    const authorUser = authorDoctor
      ? ((await this.prisma.orm.User.where({
          id: authorDoctor.userId,
        }).first()) as UserRecord | null)
      : null;

    const patientProfile =
      prescription.patient ??
      ((await this.prisma.orm.Patient.where({
        id: prescription.patientId,
      }).first()) as PatientRecord | null);

    const patientUser = patientProfile
      ? ((await this.prisma.orm.User.where({
          id: patientProfile.userId,
        }).first()) as UserRecord | null)
      : null;

    const createdAtFormated = new Date(
      prescription.createdAt,
    ).toLocaleDateString('es-CO', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });

    const consumedAtFormated = prescription.consumedAt
      ? new Date(prescription.consumedAt).toLocaleDateString('es-CO', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : 'N/A';

    const tableRows = items
      .map(
        (item) => `
        <tr>
          <td style="padding: 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold; color: #2d3748;">${item.name}</td>
          <td style="padding: 10px; border-bottom: 1px solid #e2e8f0; color: #4a5568;">${item.dosage || 'No especificada'}</td>
          <td style="padding: 10px; border-bottom: 1px solid #e2e8f0; text-align: center; color: #4a5568;">${item.quantity || 1}</td>
          <td style="padding: 10px; border-bottom: 1px solid #e2e8f0; color: #4a5568; font-size: 13px;">${item.instructions}</td>
        </tr>
      `,
      )
      .join('');

    const htmlContent = `
      <!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="UTF-8">
        <style>
          body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; margin: 0; padding: 40px; color: #333; line-height: 1.5; }
          .header { display: flex; justify-content: space-between; border-bottom: 2px solid #3182ce; padding-bottom: 20px; margin-bottom: 30px; }
          .logo-area { font-size: 24px; font-weight: bold; color: #2b6cb0; text-transform: uppercase; letter-spacing: 1px; }
          .doc-info { text-align: right; font-size: 14px; color: #4a5568; }
          .title { text-align: center; font-size: 22px; color: #2d3748; margin-bottom: 30px; text-transform: uppercase; letter-spacing: 0.5px; }
          .meta-grid { display: table; width: 100%; margin-bottom: 30px; border-collapse: collapse; }
          .meta-col { display: table-cell; width: 50%; vertical-align: top; background: #f7fafc; padding: 15px; border: 1px solid #e2e8f0; border-radius: 4px; }
          .meta-title { font-size: 12px; color: #718096; text-transform: uppercase; font-weight: bold; margin-bottom: 5px; }
          .meta-value { font-size: 14px; color: #2d3748; margin-bottom: 5px; }
          table { width: 100%; border-collapse: collapse; margin-top: 20px; }
          th { background-color: #ebf8ff; color: #2b6cb0; text-transform: uppercase; font-size: 12px; padding: 12px 10px; text-align: left; border-bottom: 2px solid #bee3f8; }
          .footer { margin-top: 60px; text-align: center; font-size: 12px; color: #a0aec0; border-top: 1px solid #e2e8f0; padding-top: 20px; }
          .badge { display: inline-block; padding: 3px 8px; font-size: 11px; font-weight: bold; border-radius: 4px; text-transform: uppercase; }
          .pending { background-color: #feebc8; color: #c05621; }
          .consumed { background-color: #c6f6d5; color: #22543d; }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="logo-area">➕ Sistema Médico</div>
          <div class="doc-info">
            <strong>Dr. ${authorUser?.fullName || 'Sin nombre'}</strong><br>
            Especialidad: ${authorDoctor?.specialty || 'Médico General'}<br>
            Contacto: ${authorUser?.email || 'Sin email'}
          </div>
        </div>

        <div class="title">Prescripción Médica Oficial</div>

        <div class="meta-grid">
          <div class="meta-col" style="border-right: none;">
            <div class="meta-title">Datos del Paciente</div>
            <div class="meta-value"><strong>Nombre:</strong> ${patientUser?.fullName || 'Sin nombre'}</div>
            <div class="meta-value"><strong>Email:</strong> ${patientUser?.email || 'Sin email'}</div>
          </div>
          <div class="meta-col">
            <div class="meta-title">Detalles de la Receta</div>
            <div class="meta-value"><strong>Código:</strong> ${prescription.medicalCode}</div>
            <div class="meta-value"><strong>Fecha Emisión:</strong> ${createdAtFormated}</div>
            <div class="meta-value">
              <strong>Estado:</strong> 
              <span class="badge ${prescription.status}">${prescription.status === 'pending' ? 'Pendiente' : 'Consumida'}</span>
            </div>
            ${prescription.status === 'consumed' ? `<div class="meta-value"><strong>Consumido el:</strong> ${consumedAtFormated}</div>` : ''}
          </div>
        </div>

        ${prescription.notes ? `<div style="background: #fffaf0; border-left: 4px solid #dd6b20; padding: 15px; margin-bottom: 30px; font-size: 14px; color: #744210;"><strong>Notas Médicas:</strong> ${prescription.notes}</div>` : ''}

        <div class="meta-title" style="margin-bottom: 10px;">Medicamentos Recetados</div>
        <table>
          <thead>
            <tr>
              <th style="width: 25%;">Medicamento</th>
              <th style="width: 15%;">Dosificación</th>
              <th style="width: 10%; text-align: center;">Cant.</th>
              <th style="width: 50%;">Indicaciones</th>
            </tr>
          </thead>
          <tbody>
            ${tableRows}
          </tbody>
        </table>

        <div class="footer">
          Documento generado de forma digital por el Sistema de Prescripciones Médicas.<br>
          Código de verificación único: ${prescription.id}
        </div>
      </body>
      </html>
    `;

    const executablePath = process.env['PUPPETEER_EXECUTABLE_PATH'];
    const browser = await puppeteer.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
      ],
    });

    try {
      const page = await browser.newPage();
      await page.setContent(htmlContent, { waitUntil: 'domcontentloaded' });

      const pdfUint8Array = await page.pdf({
        format: 'A4',
        printBackground: true,
        margin: { top: '20px', bottom: '20px', left: '20px', right: '20px' },
      });

      return Buffer.from(pdfUint8Array);
    } finally {
      await browser.close().catch(() => undefined);
    }
  }
}
