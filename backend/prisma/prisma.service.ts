import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { db } from './db';

export interface PrismaPublicNamespace {
  [key: string]: unknown;
}

export interface PrismaContractClient {
  orm: {
    public: PrismaPublicNamespace;
    [key: string]: unknown;
  };
  sql: {
    public: PrismaPublicNamespace;
    [key: string]: unknown;
  };
  query: (plan: unknown) => Promise<unknown>;
  close?: () => Promise<void>;
  end?: () => Promise<void>;
}

@Injectable()
export class PrismaService implements OnModuleDestroy {
  // Casteo temporal hasta que `db.ts` exporte la instancia tipada real (evita `never`).
  readonly db = db as unknown as PrismaContractClient;

  get orm() {
    return this.db.orm.public;
  }

  get sql() {
    return this.db.sql.public;
  }

  query(plan: Parameters<PrismaContractClient['query']>[0]) {
    return this.db.query(plan);
  }

  async onModuleDestroy(): Promise<void> {
    if (typeof this.db.close === 'function') {
      await this.db.close();
      return;
    }

    if (typeof this.db.end === 'function') {
      await this.db.end();
    }
  }
}