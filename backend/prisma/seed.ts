import 'dotenv/config';
import * as bcrypt from 'bcrypt';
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

function createSeedClient(): PrismaService {
  const databaseUrl = process.env['DATABASE_URL'];
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not defined');
  }

  return new PrismaService();
}

async function resolveDoctorAndPatientProfiles(prismaService: PrismaService) {
  // 1. Reutiliza si ya existen (evita fallar en re-ejecuciones).
  const existingDoctor = await findDoctorProfileByEmail(
    prismaService,
    'dr@test.com',
  );
  const existingPatient = await findPatientProfileByEmail(
    prismaService,
    'patient@test.com',
  );

  if (existingDoctor && existingPatient) {
    return {
      doctorProfileId: existingDoctor.id,
      patientProfileId: existingPatient.id,
    };
  }

  // 2. Si la DB está vacía, crea usuarios base.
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

async function findDoctorProfileByEmail(
  prismaService: PrismaService,
  email: string,
): Promise<{ id: string } | null> {
  const user = await prismaService.orm.User.where({ email }).first();
  if (!user || typeof user.id !== 'string') return null;

  const doctor = await prismaService.orm.Doctor.where({
    userId: user.id,
  }).first();
  if (!doctor || typeof doctor.id !== 'string') return null;

  return { id: doctor.id };
}

async function findPatientProfileByEmail(
  prismaService: PrismaService,
  email: string,
): Promise<{ id: string } | null> {
  const user = await prismaService.orm.User.where({ email }).first();
  if (!user || typeof user.id !== 'string') return null;

  const patient = await prismaService.orm.Patient.where({
    userId: user.id,
  }).first();
  if (!patient || typeof patient.id !== 'string') return null;

  return { id: patient.id };
}

async function ensureUser(
  prismaService: PrismaService,
  input: {
    email: string;
    password: string;
    fullName: string;
    role: 'admin' | 'doctor' | 'patient';
  },
): Promise<string> {
  const existing = await prismaService.orm.User.where({
    email: input.email,
  }).first();
  if (existing && typeof existing.id === 'string') {
    return existing.id;
  }

  const created = await prismaService.orm.User.create({
    email: input.email,
    password: input.password,
    fullName: input.fullName,
    role: input.role,
  });

  if (typeof created.id !== 'string') {
    throw new Error(
      `No se pudo obtener el id del usuario creado: ${input.email}`,
    );
  }

  return created.id;
}

async function ensureDoctorWithUser(
  prismaService: PrismaService,
  input: {
    email: string;
    password: string;
    fullName: string;
    specialty: string;
  },
): Promise<string> {
  const userId = await ensureUser(prismaService, {
    email: input.email,
    password: input.password,
    fullName: input.fullName,
    role: 'doctor',
  });

  const existingDoctor = await prismaService.orm.Doctor.where({
    userId,
  }).first();
  if (existingDoctor && typeof existingDoctor.id === 'string') {
    return existingDoctor.id;
  }

  const createdDoctor = await prismaService.orm.Doctor.create({
    userId,
    specialty: input.specialty,
  });

  if (typeof createdDoctor.id !== 'string') {
    throw new Error(`No se pudo obtener el id del doctor para: ${input.email}`);
  }

  return createdDoctor.id;
}

async function ensurePatientWithUser(
  prismaService: PrismaService,
  input: {
    email: string;
    password: string;
    fullName: string;
    birthDate: Date;
  },
): Promise<string> {
  const userId = await ensureUser(prismaService, {
    email: input.email,
    password: input.password,
    fullName: input.fullName,
    role: 'patient',
  });

  const existingPatient = await prismaService.orm.Patient.where({
    userId,
  }).first();
  if (existingPatient && typeof existingPatient.id === 'string') {
    return existingPatient.id;
  }

  const createdPatient = await prismaService.orm.Patient.create({
    userId,
    birthDate: input.birthDate,
  });

  if (typeof createdPatient.id !== 'string') {
    throw new Error(
      `No se pudo obtener el id del paciente para: ${input.email}`,
    );
  }

  return createdPatient.id;
}

async function ensurePrescriptionWithItems(
  prismaService: PrismaService,
  input: PrescriptionSeedInput,
): Promise<void> {
  const existing = await prismaService.orm.Prescription.where({
    medicalCode: input.medicalCode,
  }).first();

  if (existing) {
    return;
  }

  const createdPrescription = await prismaService.orm.Prescription.create({
    medicalCode: input.medicalCode,
    status: input.status,
    notes: input.notes,
    patientId: input.patientId,
    authorId: input.authorId,
  });

  if (typeof createdPrescription.id !== 'string') {
    throw new Error(
      `No se pudo obtener el id de la prescripción: ${input.medicalCode}`,
    );
  }

  const prescriptionId = createdPrescription.id;

  await prismaService.orm.PrescriptionItem.createAll(
    input.items.map((item) => ({
      prescriptionId,
      name: item.name,
      dosage: item.dosage,
      quantity: item.quantity,
      instructions: item.instructions,
    })),
  );
}

async function main() {
  const prismaService = createSeedClient();

  try {
    console.log('Iniciando seeding (Prisma 8)...');

    const { doctorProfileId, patientProfileId } =
      await resolveDoctorAndPatientProfiles(prismaService);

    // --- 3. Generar Prescripciones (RX-1001 .. RX-1008) ---
    const statusOptions: readonly PrescriptionStatus[] = [
      'pending',
      'consumed',
    ];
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
    await prismaService.onModuleDestroy();
  }
}

main().catch((e) => {
  console.error('Error en el seeding:', e);
  process.exit(1);
});
