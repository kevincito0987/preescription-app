import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';
import type { Contract } from './contract.d.js';

const contractJson = JSON.parse(
  readFileSync(join(__dirname, 'contract.json'), 'utf8'),
) as unknown;

export const contract = contractFromJson<Contract>(contractJson);

const databaseUrl = process.env['DATABASE_URL'];
if (!databaseUrl) {
  throw new Error('DATABASE_URL is not defined');
}

export interface PostgresDbClient {
  orm: {
    public: Record<string, unknown>;
    [key: string]: unknown;
  };
  sql: {
    public: Record<string, unknown>;
    [key: string]: unknown;
  };
  query: (plan: unknown) => Promise<unknown>;
  close?: () => Promise<void>;
}

const rawDb = postgres({
  contract,
  url: databaseUrl,
});

// Evita TS2883 (tipo no portable desde .pnpm) manteniendo el cliente real en runtime.
export const db: PostgresDbClient = rawDb as unknown as PostgresDbClient;
