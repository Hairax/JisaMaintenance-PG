import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

// Solicitudes de Servicio (S.S.): cualquier usuario las crea; mantenimiento
// (supervisor, jefe de mantenimiento, admin) las evalúa, las atiende con una
// OT y el solicitante confirma el cierre. Una reapertura es un nuevo ciclo de
// atención sobre la MISMA solicitud (tabla solicitud_atencion).

export type EstadoSolicitud =
  | 'Recepcionado'
  | 'Pendiente'
  | 'Programado'
  | 'Postergado'
  | 'Concluido'
  | 'Cerrado'
  | 'Anulado';

@Entity('solicitud_servicio')
export class SolicitudServicio {
  @PrimaryGeneratedColumn()
  id: number;

  // Datos del solicitante copiados de su cuenta al crear (quedan como
  // constancia aunque luego cambie su nombre o correo).
  @Index()
  @Column()
  solicitanteId: number;

  @Column()
  solicitanteNombre: string;

  @Column()
  solicitanteCorreo: string;

  @Column({ length: 100 })
  area: string;

  @Column({ length: 50 })
  tipo: string;

  /** IMPACTO, elegido por el solicitante: 3 Emergencia, 2 Urgente, 1 Normal. */
  @Column({ type: 'tinyint' })
  p1: number;

  @Column({ type: 'text' })
  descripcion: string;

  @Column({ length: 255 })
  ubicacion: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  enlace: string | null;

  @Index()
  @Column({ type: 'varchar', length: 20, default: 'Recepcionado' })
  estado: EstadoSolicitud;

  /** Estado al que vuelve al reanudar una postergación o rechazar una reapertura. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  estadoPrevio: EstadoSolicitud | null;

  @Column({ type: 'text', nullable: true })
  motivoAnulacion: string | null;

  @Column({ type: 'text', nullable: true })
  motivoPostergacion: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  naturaleza: string | null;

  @Column({ type: 'int', nullable: true })
  responsableId: number | null;

  @Column({ type: 'varchar', nullable: true })
  responsableNombre: string | null;

  @CreateDateColumn({ type: 'datetime' })
  fechaSolicitud: Date;

  @UpdateDateColumn({ type: 'datetime' })
  updatedAt: Date;

  @OneToMany(() => SolicitudAtencion, (a) => a.solicitud, { cascade: true })
  atenciones: SolicitudAtencion[];

  @OneToMany(() => SolicitudEvento, (e) => e.solicitud, { cascade: true })
  eventos: SolicitudEvento[];

  @OneToMany(() => SolicitudAdjunto, (a) => a.solicitud, { cascade: true })
  adjuntos: SolicitudAdjunto[];
}

/** Un ciclo de atención: la solicitud original o una reapertura. */
@Entity('solicitud_atencion')
export class SolicitudAtencion {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  solicitudId: number;

  @ManyToOne(() => SolicitudServicio, (s) => s.atenciones, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'solicitudId' })
  solicitud: SolicitudServicio;

  @Column({ type: 'varchar', length: 20 })
  tipo: 'original' | 'reapertura';

  /** Envío de la solicitud o de la reapertura: desde aquí corre el plazo. */
  @Column({ type: 'datetime' })
  fechaInicio: Date;

  @Column({ type: 'text', nullable: true })
  motivo: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  estadoReapertura: 'solicitada' | 'aceptada' | 'rechazada' | null;

  @Column({ type: 'text', nullable: true })
  motivoRechazo: string | null;

  /** Aceptación o rechazo por mantenimiento (fin del tiempo de respuesta). */
  @Column({ type: 'datetime', nullable: true })
  fechaEvaluacion: Date | null;

  /** CRITICIDAD DEL ACTIVO, la fija mantenimiento (1–3). */
  @Column({ type: 'tinyint', nullable: true })
  p2: number | null;

  @Column({ type: 'int', nullable: true })
  diasEstimados: number | null;

  @Index()
  @Column({ type: 'int', nullable: true })
  otId: number | null;

  @Column({ type: 'text', nullable: true })
  trabajoRealizado: string | null;

  /** Conclusión por mantenimiento (fin del tiempo de atención). */
  @Column({ type: 'datetime', nullable: true })
  fechaConclusion: Date | null;

  /** Cierre conforme del solicitante (o forzado por mantenimiento). */
  @Column({ type: 'datetime', nullable: true })
  fechaCierre: Date | null;

  @Column({ default: false })
  cierreForzado: boolean;

  @Column({ type: 'tinyint', nullable: true })
  calificacion: number | null;

  @Column({ type: 'text', nullable: true })
  comentarioCierre: string | null;
}

@Entity('solicitud_evento')
export class SolicitudEvento {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  solicitudId: number;

  @ManyToOne(() => SolicitudServicio, (s) => s.eventos, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'solicitudId' })
  solicitud: SolicitudServicio;

  @CreateDateColumn({ type: 'datetime' })
  fecha: Date;

  @Column({ type: 'varchar', length: 20 })
  tipo: 'estado' | 'mensaje';

  @Column()
  autor: string;

  @Column({ type: 'text' })
  texto: string;
}

/** Archivo adjunto. El archivo vive en disco (api-gateway); aquí solo sus datos. */
@Entity('solicitud_adjunto')
export class SolicitudAdjunto {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  solicitudId: number;

  @ManyToOne(() => SolicitudServicio, (s) => s.adjuntos, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'solicitudId' })
  solicitud: SolicitudServicio;

  /** null = adjunto de la solicitud; si no, de esa reapertura. */
  @Column({ type: 'int', nullable: true })
  atencionId: number | null;

  @Column()
  nombre: string;

  /** Nombre del archivo guardado en disco (aleatorio). */
  @Column()
  archivo: string;

  @Column({ length: 150 })
  tipo: string;

  @Column()
  tamano: number;

  @CreateDateColumn({ type: 'datetime' })
  createdAt: Date;
}

/** Listas editables: áreas solicitantes y naturalezas. */
@Entity('solicitud_catalogo')
@Index(['tipo', 'nombre'], { unique: true })
export class SolicitudCatalogo {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 20 })
  tipo: 'area' | 'naturaleza';

  @Column({ length: 100 })
  nombre: string;
}

/**
 * Excepción manual al bloqueo por cierres pendientes, puesta por
 * mantenimiento: 'permitir' (desbloquear, ej. ante una emergencia) o
 * 'bloquear'. Sin fila, rige el bloqueo automático.
 */
@Entity('solicitud_bloqueo')
export class SolicitudBloqueo {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column()
  usuarioId: number;

  @Column({ type: 'varchar', length: 10 })
  modo: 'permitir' | 'bloquear';

  @Column({ type: 'text' })
  motivo: string;

  @Column()
  autor: string;

  /** Vence la excepción (null = hasta quitarla). */
  @Column({ type: 'datetime', nullable: true })
  hasta: Date | null;

  @CreateDateColumn({ type: 'datetime' })
  fecha: Date;
}

/** Bandeja de salida de correos: cada envío queda registrado con su resultado. */
@Entity('correo_salida')
export class CorreoSalida {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 500 })
  para: string;

  @Column({ length: 300 })
  asunto: string;

  @Column({ type: 'mediumtext' })
  html: string;

  /** pendiente → enviado | error (tras agotar reintentos) | omitido (correo desactivado). */
  @Index()
  @Column({ type: 'varchar', length: 12, default: 'pendiente' })
  estado: 'pendiente' | 'enviado' | 'error' | 'omitido';

  @Column({ default: 0 })
  intentos: number;

  @Column({ type: 'text', nullable: true })
  ultimoError: string | null;

  @Column({ type: 'datetime', nullable: true })
  proximoIntento: Date | null;

  @Column({ type: 'datetime', nullable: true })
  enviadoEn: Date | null;

  /** Identificador devuelto por el servidor de correo (Message ID). */
  @Column({ type: 'varchar', length: 250, nullable: true })
  messageId: string | null;

  /** Ej. "SS-0012" para encontrar los correos de una solicitud. */
  @Column({ type: 'varchar', length: 50, nullable: true })
  referencia: string | null;

  @CreateDateColumn({ type: 'datetime' })
  createdAt: Date;
}

/**
 * Ajustes del módulo que cambian los gestores desde la app (clave → JSON).
 * Ej. "calificacion": { modo: 'opcional' | 'indefinido' | 'rango', desde, hasta }.
 */
@Entity('solicitud_ajuste')
export class SolicitudAjuste {
  @PrimaryColumn({ length: 60 })
  clave: string;

  @Column({ type: 'text' })
  valor: string;

  @Column({ type: 'varchar', length: 150, nullable: true })
  autor: string | null;

  @UpdateDateColumn({ type: 'datetime' })
  actualizado: Date;
}

export const SOLICITUD_ENTITIES = [
  SolicitudServicio,
  SolicitudAtencion,
  SolicitudEvento,
  SolicitudAdjunto,
  SolicitudCatalogo,
  SolicitudBloqueo,
  CorreoSalida,
  SolicitudAjuste,
];
