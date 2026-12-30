import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AppService, type ApiStatusResponse } from './app.service';

@ApiTags('General (Estado de la API)')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @ApiOperation({
    summary: 'Verificar estado del servidor (Health Check)',
    description:
      'Endpoint raíz público para comprobar el estado operativo, entorno, tiempo activo y ruta de documentación del API.',
  })
  @ApiOkResponse({
    description: 'El servidor está operando correctamente.',
    schema: {
      example: {
        service: 'Prescription App API',
        description:
          'Sistema para la Gestión, Auditoría e Historial de Prescripciones Médicas',
        status: 'ok',
        version: '1.0.0',
        environment: 'development',
        uptimeSeconds: 124,
        timestamp: '2026-12-30T00:20:00.000Z',
        docsUrl: '/api/docs',
      },
    },
  })
  getStatus(): ApiStatusResponse {
    return this.appService.getStatus();
  }
}
