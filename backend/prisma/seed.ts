import 'dotenv/config';
import * as bcrypt from 'bcrypt';
import { Pool } from 'pg';
import { PrismaService } from './prisma.service';

type PrescriptionStatus = 'pending' | 'consumed';

interface PrescriptionItemInput {
  name: string;
  dosage: string;
  quantity: number;
  instructions: string;
}

interface PrescriptionSeedInput {
  medicalCode: string;
  status: PrescriptionStatus;
  notes: string;
  patientId: string;
  authorId: string;
  items: PrescriptionItemInput[];
}

async function createSeedClient() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not defined');
  }

  const pool = new Pool({ connectionString: databaseUrl });
  // Ajusta si tu PrismaService recibe el Pool/configuración o instancia su propia conexión.
  const prismaService = new PrismaService();

  return { pool, prismaService };
}

async function resolveDoctorAndPatientProfiles(prismaService: PrismaService) {
  // 1. Reutiliza si ya existen (evita fallar en re-ejecuciones).
  const existingDoctor = await findDoctorProfileByEmail(prismaService, 'dr@test.com');
  const existingPatient = await findPatientProfileByEmail(prismaService, 'patient@test.com');

  if (existingDoctor && existingPatient) {
    return {
      doctorProfileId: existingDoctor.id,
      patientProfileId: existingPatient.id,
    };
  }

  // 2. Si la DB está vacía, crea usuarios base con clave unificada dr123.
  const adminPassword = await bcrypt.hash('admin123', 10);
  const drPassword = await bcrypt.hash('dr123', 10);
  const patientPassword = await bcrypt.hash('patient123', 10);

  await ensureUser(prismaService, {
    email: 'admin@test.com',
    password: adminPassword,
    fullName: 'System Admin',
    role: 'admin',
  });

  const doctorProfileId =
    existingDoctor?.id ??
    (await ensureDoctorWithUser(prismaService, {
      email: 'dr@test.com',
      password: drPassword,
      fullName: 'Dr. Gregory House',
      specialty: 'Diagnóstico Médico',
    }));

  const patientProfileId =
    existingPatient?.id ??
    (await ensurePatientWithUser(prismaService, {
      email: 'patient@test.com',
      password: patientPassword,
      fullName: 'John Doe',
      birthDate: new Date('1990-01-01'),
    }));

  return { doctorProfileId, patientProfileId };
}

// Conecta estos 4 helpers al cliente/método real que exponga tu `prisma.service.ts`
// (no asumo `db.orm.public.*` porque no está pegado aquí).
async function findDoctorProfileByEmail(
  _prismaService: PrismaService,
  _email: string,
): Promise<{ id: string } | null> {
  return null;
}

async function findPatientProfileByEmail(
  _prismaService: PrismaService,
  _email: string,
): Promise<{ id: string } | null> {
  return null;
}

async function ensureUser(
  _prismaService: PrismaService,
  _input: {
    email: string;
    password: string;
    fullName: string;
    role: 'admin' | 'doctor' | 'patient';
  },
): Promise<void> {
  throw new Error('Conecta ensureUser con prisma.service.ts');
}

async function ensureDoctorWithUser(
  _prismaService: PrismaService,
  _input: {
    email: string;
    password: string;
    fullName: string;
    specialty: string;
  },
): Promise<string> {
  throw new Error('Conecta ensureDoctorWithUser con prisma.service.ts');
}

async function ensurePatientWithUser(
  _prismaService: PrismaService,
  _input: {
    email: string;
    password: string;
    fullName: string;
    birthDate: Date;
  },
): Promise<string> {
  throw new Error('Conecta ensurePatientWithUser con prisma.service.ts');
}

async function ensurePrescriptionWithItems(
  _prismaService: PrismaService,
  _input: PrescriptionSeedInput,
): Promise<void> {
  throw new Error('Conecta ensurePrescriptionWithItems con prisma.service.ts');
}

async function main() {
  const { pool, prismaService } = await createSeedClient();

  try {
    console.log('Iniciando seeding (Prisma 8)...');

    const { doctorProfileId, patientProfileId } =
      await resolveDoctorAndPatientProfiles(prismaService);

    // --- 3. Generar Prescripciones (RX-1001 .. RX-1008) ---
    const statusOptions: readonly PrescriptionStatus[] = ['pending', 'consumed'];
    for (let i = 1; i <= 8; i++) {
      await ensurePrescriptionWithItems(prismaService, {
        medicalCode: `RX-${1000 + i}`,
        status: statusOptions[i % 2],
        notes: `Prescripción de prueba número ${i}`,
        patientId: patientProfileId,
        authorId: doctorProfileId,
        items: [
          {
            name: i % 2 === 0 ? 'Paracetamol' : 'Ibuprofeno',
            dosage: '500mg',
            quantity: 10,
            instructions: 'Tomar cada 8 horas',
          },
        ],
      });
    }

    console.log('Todo listo. Base de datos poblada.');
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error('Error en el seeding:', e);
  process.exit(1);
});