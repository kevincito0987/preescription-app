import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { db, type PostgresDbClient } from './db';

export interface OrmCollection<T = Record<string, unknown>> {
  where(filter: Record<string, unknown>): OrmCollection<T>;
  whereUnique(filter: Record<string, unknown>): OrmCollection<T>;
  include(relation: string): OrmCollection<T>;
  select(...fields: string[]): OrmCollection<T>;
  first(): Promise<T | null>;
  firstOrThrow(): Promise<T>;
  all(): Promise<T[]>;
  create(data: Record<string, unknown>): Promise<T>;
  createAll(data: Record<string, unknown>[]): Promise<T[]>;
  upsert(args: {
    where?: Record<string, unknown>;
    create: Record<string, unknown>;
    update: Record<string, unknown>;
  }): Promise<T>;
  updateFirst(data: Record<string, unknown>): Promise<T | null>;
  deleteFirst(): Promise<T | null>;
}

export interface PublicOrmNamespace {
  User: OrmCollection;
  Doctor: OrmCollection;
  Patient: OrmCollection;
  Prescription: OrmCollection;
  PrescriptionItem: OrmCollection;
  [key: string]: OrmCollection;
}

@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly db: PostgresDbClient = db;

  get orm(): PublicOrmNamespace {
    return this.db.orm.public as unknown as PublicOrmNamespace;
  }

  get sql() {
    return this.db.sql.public;
  }

  query(plan: Parameters<PostgresDbClient['query']>[0]) {
    return this.db.query(plan);
  }

  async onModuleDestroy(): Promise<void> {
    if (typeof this.db.close === 'function') {
      await this.db.close();
    }
  }
}
