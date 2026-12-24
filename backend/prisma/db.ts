import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';
import type { Contract } from './contract';
// Ajusta el nombre exacto del export según lo que imprima `node -e` en `@prisma/orm-postgres/orm-client`:
// import { createOrmClient } from '@prisma/orm-postgres/orm-client';

const contractPath = join(__dirname, 'contract.json');
const contract = JSON.parse(readFileSync(contractPath, 'utf8')) as Contract;

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is not defined');
}

export const pool = new Pool({ connectionString });

// Conecta aquí el factory real de `./orm-client` usando `contract` y `pool` (o el runtime que pida).
// Si el export es async o requiere `import()`, conviene exponer un `getDb()` / inicialización en `PrismaService`.
export const db = (() => {
  void contract;
  void pool;
  throw new Error(
    'Reemplaza este bloque con el export real de @prisma/orm-postgres/orm-client',
  );
})();