import 'dotenv/config';
import { config as loadEnv } from 'dotenv';
import path from 'node:path';
import { definePrismaConfig } from '@prisma/cli-engine';
import {
  defineConfig as definePostgresOrm,
  postgresDriver,
} from '@prisma/orm-postgres/config';

loadEnv({ path: path.resolve(__dirname, '.env'), override: false });

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL is not defined');
}

export default definePrismaConfig({
  orm: definePostgresOrm({
    driver: postgresDriver,
    db: {
      connection: databaseUrl,
    },
    contract: 'prisma/contract.prisma',
    migrations: {
      dir: 'prisma/migrations',
    },
  }),
});