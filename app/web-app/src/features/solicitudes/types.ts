// Módulo de Solicitudes de Servicio (S.S.).
// Reglas según "Proceso Solicitudes de Servicio.xlsx". Áreas, naturalezas y
// responsables vienen de la API (listas editables / usuarios).

export type EstadoSolicitud =
  | 'Recepcionado'
  | 'Pendiente'
  | 'Programado'
  | 'Postergado'
  | 'Concluido'
  | 'Cerrado'
  | 'Anulado';

export const ESTADOS: EstadoSolicitud[] = [
  'Recepcionado',
  'Pendiente',
  'Programado',
  'Postergado',
  'Concluido',
  'Cerrado',
  'Anulado',
];

export const TIPOS_SOLICITUD = [
  'Reparación',
  'Instalación menor',
  'Adecuación menor',
];

// Método de priorización: "PRIORIDAD SOLICITUDES DE SERVICIO MTTO.xlsx".
// PRIORIDAD = IMPACTO (solicitante) × CRITICIDAD DEL ACTIVO (mantenimiento).

/** IMPACTO: impacto del trabajo si no se corrige (lo elige el solicitante). */
export const PRIORIDADES_SOLICITANTE: {
  valor: 1 | 2 | 3;
  label: string;
  criterios: string[];
}[] = [
  {
    valor: 3,
    label: 'Emergencia',
    criterios: [
      'El problema supone una amenaza grande a la inocuidad del alimento, a la seguridad de las personas, al medio ambiente, y/o su proceso ya no puede continuar funcionando por el problema reportado.',
    ],
  },
  {
    valor: 2,
    label: 'Urgente',
    criterios: [
      'El problema supone una amenaza significativa a la inocuidad del alimento, a la seguridad de las personas, al medio ambiente, y/o su proceso puede continuar funcionando, pero se verá comprometido en el tiempo si no se hace nada.',
    ],
  },
  {
    valor: 1,
    label: 'Normal',
    criterios: [
      'La amenaza es nula o puede ser muy menor a la inocuidad del alimento, a la seguridad de las personas, al medio ambiente, y/o su proceso puede continuar funcionando aún con el problema reportado.',
      'También aplica para instalaciones nuevas y adecuaciones (cambios menores en instalaciones o equipos), previa coordinación con las partes involucradas, autorización y aprobación de presupuestos extraordinarios.',
    ],
  },
];

/** CRITICIDAD DEL ACTIVO: importancia del activo en el negocio (mantenimiento). */
export const PRIORIDADES_MANTENIMIENTO: {
  valor: 1 | 2 | 3;
  criterios: string[];
}[] = [
  {
    valor: 3,
    criterios: [
      'Activo CRÍTICO, sin respaldo y que perdió por completo su función.',
    ],
  },
  {
    valor: 2,
    criterios: [
      'Activo con criticidad MODERADA, sin respaldo.',
      'Activo CRÍTICO que no perdió por completo su función, y/o tiene respaldo.',
      'Instalación o elementos de apoyo con impacto en inocuidad, seguridad, medio ambiente y el proceso productivo.',
    ],
  },
  {
    valor: 1,
    criterios: [
      'Activo POCO CRÍTICO.',
      'Activo con criticidad MODERADA que tiene respaldo.',
      'Nuevas instalaciones (previa coordinación y autorización de presupuestos extraordinarios).',
      'Adecuaciones en cualquier tipo de activo (previa coordinación y autorización de presupuestos extraordinarios).',
    ],
  },
];

/** PRIORIDAD DE LA SOLICITUD = IMPACTO × CRITICIDAD → plazo de atención. */
export const NIVELES_PRIORIDAD = [
  { nivel: 1, clase: 'Alta', rango: '7 a 9', desde: 7, diasMaximos: 7 },
  { nivel: 2, clase: 'Media', rango: '4 a 6', desde: 4, diasMaximos: 15 },
  { nivel: 3, clase: 'Baja', rango: '1 a 3', desde: 1, diasMaximos: 40 },
] as const;

export const CALIFICACIONES = [
  { valor: 1, label: 'Pésimo' },
  { valor: 2, label: 'Malo' },
  { valor: 3, label: 'Regular' },
  { valor: 4, label: 'Bueno' },
  { valor: 5, label: 'Muy bueno' },
];

/** Días sin confirmar el cierre tras los que se bloquea al solicitante. */
export const DIAS_BLOQUEO_CIERRE = 7;
/** Días después de concluida/cerrada en que todavía se permite reabrir. */
export const DIAS_PARA_REABRIR = 30;
export const MAX_ADJUNTOS = 5;

export interface Persona {
  id: number;
  nombre: string;
  correo: string;
}

export interface Adjunto {
  /** Archivo ya guardado en el servidor. */
  id?: number;
  nombre: string;
  tipo: string;
  tamano: number;
  /** Archivo local aún sin enviar. */
  file?: File;
  /** Miniatura local (imágenes por subir). */
  vistaPrevia?: string;
}

/** Un ciclo de atención: la solicitud original o una reapertura. */
export interface Atencion {
  id: number;
  tipo: 'original' | 'reapertura';
  /** Envío de la solicitud o de la reapertura: desde aquí corre el plazo. */
  fechaInicio: string;
  motivo?: string;
  adjuntos?: Adjunto[];
  estadoReapertura?: 'solicitada' | 'aceptada' | 'rechazada';
  motivoRechazo?: string;
  /** Aceptación o rechazo por mantenimiento. */
  fechaEvaluacion?: string;
  p2?: 1 | 2 | 3;
  diasEstimados?: number;
  otId?: number;
  trabajoRealizado?: string;
  fechaConclusion?: string;
  fechaCierre?: string;
  cierreForzado?: boolean;
  calificacion?: number;
  comentarioCierre?: string;
}

export interface Evento {
  id: number;
  fecha: string;
  tipo: 'estado' | 'mensaje';
  autor: string;
  texto: string;
}

export interface Solicitud {
  id: number;
  numero: string;
  solicitante: Persona;
  area: string;
  tipo: string;
  p1: 1 | 2 | 3;
  descripcion: string;
  ubicacion: string;
  adjuntos: Adjunto[];
  enlace?: string;
  fechaSolicitud: string;
  estado: EstadoSolicitud;
  estadoAntesDePostergar?: EstadoSolicitud;
  motivoAnulacion?: string;
  motivoPostergacion?: string;
  naturaleza?: string;
  responsable?: string;
  responsableId?: number;
  /** El solicitante aún puede editarla (mantenimiento no la evaluó). */
  editable: boolean;
  atenciones: Atencion[];
  eventos: Evento[];
}

export interface CatalogoItem {
  id: number;
  tipo: 'area' | 'naturaleza';
  nombre: string;
}

export interface Responsable {
  id: number;
  nombre: string;
  cargo: string;
}

export interface OtDisponible {
  id: number;
  descripcionTarea: string;
  estado: string;
  fechaHora: string;
  maquina: string | null;
}

export interface PendienteCierre {
  id: number;
  numero: string;
  descripcion: string;
  fechaConclusion: string;
  dias: number;
}

export interface EstadoBloqueo {
  bloqueado: boolean;
  automatico: boolean;
  motivo: string | null;
  excepcion: {
    modo: 'permitir' | 'bloquear';
    motivo: string;
    autor: string;
    hasta: string | null;
    fecha: string;
  } | null;
  pendientes: PendienteCierre[];
}

export interface UsuarioBloqueo extends EstadoBloqueo {
  usuarioId: number;
  nombre: string;
  correo: string;
  cargo: string;
}

/** Si la calificación del servicio es obligatoria al confirmar el cierre. */
export interface ConfigCalificacion {
  modo: 'opcional' | 'indefinido' | 'rango';
  desde: string | null;
  hasta: string | null;
  /** Obligatoria hoy (modo indefinido, o hoy dentro del rango). */
  vigente: boolean;
  hoy: string;
  autor: string | null;
  actualizado: string | null;
}

export interface EstadoCorreo {
  habilitado: boolean;
  configurado: boolean;
  remitente: string;
  metodo: 'certificado' | 'secreto' | null;
  transporte: 'smtp' | 'graph';
  faltan: string[];
}

export interface CorreoRegistro {
  id: number;
  para: string;
  asunto: string;
  estado: 'pendiente' | 'enviado' | 'error' | 'omitido';
  intentos: number;
  ultimoError: string | null;
  enviadoEn: string | null;
  messageId: string | null;
  referencia: string | null;
  createdAt: string;
}
