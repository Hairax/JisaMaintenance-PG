import { Module } from '@nestjs/common';
import { OrdenTrabajoService } from './ot.service';
import { OtController } from './ot.controller';
import { otProviders } from './db/ot.provider';
import { DatabaseModule } from '../data/database.module';
import { SolicitudModule } from '../solicitud/solicitud.module';

@Module({
  imports: [DatabaseModule, SolicitudModule],
  controllers: [OtController],
  providers: [OrdenTrabajoService, ...otProviders],
  exports: [OrdenTrabajoService],
})
export class OtModule {}
