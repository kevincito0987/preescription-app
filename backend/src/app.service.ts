import { Injectable } from '@nestjs/common';

export interface ApiStatusResponse {
  service: string;
  description: string;
  status: 'ok';
  version: string;
  environment: string;
  uptimeSeconds: number;
  timestamp: string;
  docsUrl: string;
}

@Injectable()
export class AppService {
  getStatus(): ApiStatusResponse {
    return {
      service: 'Prescription App API',
      description:
        'Sistema para la Gestión, Auditoría e Historial de Prescripciones Médicas',
      status: 'ok',
      version: '1.0.0',
      environment: process.env['NODE_ENV'] ?? 'development',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      docsUrl: '/api/docs',
    };
  }
}
