import { Module } from '@nestjs/common';
import { DatabaseModule } from '../data/database.module';
import { CorreoService } from './correo.service';
import { SolicitudController } from './solicitud.controller';
import { SolicitudService } from './solicitud.service';

@Module({
  imports: [DatabaseModule],
  controllers: [SolicitudController],
  providers: [SolicitudService, CorreoService],
  exports: [SolicitudService, CorreoService],
})
export class SolicitudModule {}
