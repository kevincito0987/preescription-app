import 'dotenv/config';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';
import type { Contract } from './contract.d.js';

function loadContractJson(): unknown {
  const candidates = [
    join(__dirname, 'contract.json'),
    resolve(process.cwd(), 'prisma', 'contract.json'),
  ];

  const contractPath = candidates.find((candidate) => existsSync(candidate));
  if (!contractPath) {
    throw new Error(
      `No se encontró contract.json en ninguna ruta esperada: ${candidates.join(', ')}`,
    );
  }

  return JSON.parse(readFileSync(contractPath, 'utf8')) as unknown;
}

const contractJson = loadContractJson();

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
