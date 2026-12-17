import {
  IsNotEmpty,
  IsString,
  IsNumber,
  IsOptional,
  IsDateString,
} from 'class-validator';

export class CreateOrdenTrabajoDto {
  @IsNumber()
  tipoOT_id: number;

  @IsNumber()
  centroCosto_id: number;

  @IsNumber()
  proceso_id: number;

  @IsNumber()
  maquina_id: number;

  @IsOptional()
  @IsNumber()
  subUnidad_id?: number;

  @IsString()
  @IsNotEmpty()
  tipoEjecucion: string; // Ej: 'preventivo' o 'correctivo'

  @IsNumber()
  departamento_id: number;

  @IsNumber()
  objeto_id: number;

  @IsOptional()
  @IsNumber()
  tiempoEstimado?: number;

  @IsNumber()
  supervisor_id: number;

  @IsString()
  @IsNotEmpty()
  descripcionTarea: string;

  @IsOptional()
  @IsString()
  indicacionesEspeciales?: string;

  @IsDateString()
  fechaHora: Date;

  @IsNumber()
  tipoCambio: number;

  @IsOptional()
  @IsString()
  estado?: string; // Nuevo campo opcional para el estado de la OT

  @IsOptional()
  tecnicos?: number[]; // Nuevo campo opcional para la lista de IDs de técnicos

  // Solicitud de servicio desde la que se crea la OT (queda vinculada).
  @IsOptional()
  @IsNumber()
  solicitudId?: number;

  // Nombre de quien crea la OT, para el historial de la solicitud.
  @IsOptional()
  @IsString()
  solicitudAutor?: string;
}
