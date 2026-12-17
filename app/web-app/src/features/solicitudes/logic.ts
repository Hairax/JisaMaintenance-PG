import * as XLSX from 'xlsx';
import {
  ConfigCalificacion,
  Atencion,
  CALIFICACIONES,
  DIAS_PARA_REABRIR,
  NIVELES_PRIORIDAD,
  PRIORIDADES_SOLICITANTE,
  Solicitud,
} from './types';

export const DIA_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// PRIORIDAD = IMPACTO (solicitante) × CRITICIDAD DEL ACTIVO (mantenimiento)
//   1: Alta 7 a 9 → hasta 7 días · 2: Media 4 a 6 → 15 · 3: Baja 1 a 3 → 40
// ---------------------------------------------------------------------------

export interface ClasePrioridad {
  nivel: 1 | 2 | 3;
  /** "1: Alta", "2: Media", "3: Baja" */
  clase: string;
  diasMaximos: number;
}

export function clasificarPrioridad(p: number): ClasePrioridad {
  const n = NIVELES_PRIORIDAD.find((x) => p >= x.desde) ?? NIVELES_PRIORIDAD[2];
  return {
    nivel: n.nivel,
    clase: `${n.nivel}: ${n.clase}`,
    diasMaximos: n.diasMaximos,
  };
}

export const labelP1 = (p1: number) =>
  PRIORIDADES_SOLICITANTE.find((p) => p.valor === p1)?.label ?? '—';

export const labelCalificacion = (v?: number) =>
  CALIFICACIONES.find((c) => c.valor === v)?.label ?? '';

// ---------------------------------------------------------------------------
// Ciclo de atención actual (original o la última reapertura no rechazada)
// ---------------------------------------------------------------------------

export function atencionActual(s: Solicitud): Atencion {
  for (let i = s.atenciones.length - 1; i >= 0; i--) {
    if (s.atenciones[i].estadoReapertura !== 'rechazada')
      return s.atenciones[i];
  }
  return s.atenciones[0];
}

export const reaperturaSolicitada = (s: Solicitud) =>
  s.atenciones.some((a) => a.estadoReapertura === 'solicitada');

export const numeroReaperturas = (s: Solicitud) =>
  s.atenciones.filter((a) => a.tipo === 'reapertura').length;

export function prioridadTotal(s: Solicitud) {
  const a = atencionActual(s);
  if (!a.p2) return null;
  const p = s.p1 * a.p2;
  return { p, ...clasificarPrioridad(p) };
}

export function fechaLimite(s: Solicitud): Date | null {
  const a = atencionActual(s);
  if (!a.diasEstimados) return null;
  return new Date(new Date(a.fechaInicio).getTime() + a.diasEstimados * DIA_MS);
}

// ---------------------------------------------------------------------------
// Semáforo: verde dentro del plazo, ámbar desde el 75 %, rojo vencido.
// ---------------------------------------------------------------------------

export type ColorSemaforo = 'verde' | 'ambar' | 'rojo' | 'gris';

export interface Semaforo {
  color: ColorSemaforo;
  texto: string;
}

export const UMBRAL_AMBAR = 0.75;

export function semaforo(s: Solicitud, ahora = new Date()): Semaforo | null {
  if (s.estado === 'Anulado') return null;
  if (reaperturaSolicitada(s))
    return { color: 'gris', texto: 'Reapertura por evaluar' };
  const a = atencionActual(s);
  const limite = fechaLimite(s);
  if (!limite) return { color: 'gris', texto: 'Por evaluar' };

  if (a.fechaConclusion) {
    const aTiempo = new Date(a.fechaConclusion) <= limite;
    return aTiempo
      ? { color: 'verde', texto: 'Concluida a tiempo' }
      : { color: 'rojo', texto: 'Concluida fuera de plazo' };
  }

  const inicio = new Date(a.fechaInicio).getTime();
  const total = limite.getTime() - inicio;
  const transcurrido = ahora.getTime() - inicio;
  const restanteDias = Math.ceil((limite.getTime() - ahora.getTime()) / DIA_MS);
  if (transcurrido >= total)
    return {
      color: 'rojo',
      texto: `Vencida hace ${Math.max(1, -restanteDias)} día(s)`,
    };
  return {
    color: transcurrido / total >= UMBRAL_AMBAR ? 'ambar' : 'verde',
    texto:
      restanteDias <= 1
        ? 'Vence hoy o mañana'
        : `Vence en ${restanteDias} días`,
  };
}

// ---------------------------------------------------------------------------
// Tiempos de una atención
//   Respuesta: envío → aceptación o rechazo de mantenimiento
//   Atención:  aceptación → conclusión por mantenimiento
//   Cierre:    conclusión → cierre conforme del solicitante
//   Total (columna "Tiempo de atención" del Excel): envío → conclusión
// ---------------------------------------------------------------------------

/** Duración legible: "2 d 5 h", "3 h 20 min", "15 min". */
export function fmtDuracion(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const min = Math.round(ms / 60000);
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  return `${m} min`;
}

const entre = (desde?: string, hasta?: string) =>
  desde && hasta ? new Date(hasta).getTime() - new Date(desde).getTime() : null;

export interface Tiempos {
  /** ms; null mientras la etapa no termina. */
  respuesta: number | null;
  atencion: number | null;
  cierre: number | null;
  total: number | null;
}

export function tiempos(a: Atencion, ahora?: Date): Tiempos {
  const fin = ahora?.toISOString();
  return {
    respuesta: entre(a.fechaInicio, a.fechaEvaluacion ?? fin),
    atencion: a.fechaEvaluacion
      ? entre(a.fechaEvaluacion, a.fechaConclusion ?? fin)
      : null,
    cierre: a.fechaConclusion
      ? entre(a.fechaConclusion, a.fechaCierre ?? fin)
      : null,
    total: entre(a.fechaInicio, a.fechaConclusion),
  };
}

export const tiempoAtencion = (a: Atencion) =>
  fmtDuracion(tiempos(a).total ?? NaN);

/** Promedio de una lista de duraciones (ms), ignorando las incompletas. */
export function promedio(valores: (number | null)[]) {
  const v = valores.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

// ---------------------------------------------------------------------------
// Cierre pendiente del solicitante
// ---------------------------------------------------------------------------

export function diasDesde(fecha: string, ahora = new Date()) {
  return Math.floor((ahora.getTime() - new Date(fecha).getTime()) / DIA_MS);
}

export function puedeReabrir(s: Solicitud) {
  if (s.estado !== 'Concluido' && s.estado !== 'Cerrado') return false;
  const a = atencionActual(s);
  const desde = a.fechaCierre ?? a.fechaConclusion;
  return !!desde && diasDesde(desde) <= DIAS_PARA_REABRIR;
}

// ---------------------------------------------------------------------------
// Formato
// ---------------------------------------------------------------------------

export const fmtFecha = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString('es-BO') : '';

export const fmtHora = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleTimeString('es-BO', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

export const fmtFechaHora = (iso?: string) =>
  iso ? `${fmtFecha(iso)} ${fmtHora(iso)}` : '';

export const fmtTamano = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

// ---------------------------------------------------------------------------
// Exportación con las columnas de la hoja "Formato Base de datos"
// ---------------------------------------------------------------------------

export function exportarSolicitudes(lista: Solicitud[]) {
  const filas = lista.map((s) => {
    const o = s.atenciones[0];
    const r = s.atenciones.find((a) => a.tipo === 'reapertura');
    const pt = prioridadTotal(s);
    const ots = s.atenciones
      .map((a) => (a.otId ? `#${a.otId}` : ''))
      .filter(Boolean)
      .join(', ');
    const t = tiempos(o);
    const adjuntos = [
      ...s.adjuntos.map((a) => a.nombre),
      ...(s.enlace ? [s.enlace] : []),
    ].join(', ');
    return {
      ID: s.numero,
      'Solicitante (Nombre)': s.solicitante.nombre,
      'Área Solicitante': s.area,
      'Fecha de Solicitud': fmtFecha(s.fechaSolicitud),
      'Hora de Solicitud': fmtHora(s.fechaSolicitud),
      'Descripción de la Solicitud': s.descripcion,
      'Datos adjuntos (enlaces)': adjuntos,
      Prioridad: pt
        ? `${pt.clase} (P=${pt.p})`
        : `Sin evaluar (impacto ${labelP1(s.p1)})`,
      Impacto: `${labelP1(s.p1)} (${s.p1})`,
      'Criticidad del activo': o.p2 ?? '',
      'Tipo de Solicitud': s.tipo,
      Naturaleza: s.naturaleza ?? '',
      'Responsable de atención': s.responsable ?? '',
      'Nro. Orden de trabajo': ots,
      'Descripción Trabajo realizado': o.trabajoRealizado ?? '',
      'Estado de Solicitud': s.estado,
      'Fecha de Conclusión': fmtFecha(o.fechaConclusion),
      'Hora de Conclusión': fmtHora(o.fechaConclusion),
      'VoB Solicitante': o.fechaCierre
        ? o.cierreForzado
          ? 'Cierre forzado'
          : 'Sí'
        : '',
      'Fecha de Cierre': fmtFecha(o.fechaCierre),
      'Hora de Cierre': fmtHora(o.fechaCierre),
      'Tiempo de atención': tiempoAtencion(o),
      'Reapertura 1 de Solicitud': r ? 'Sí' : 'No',
      'Descripción reapertura': r?.motivo ?? '',
      'Fecha de Reapertura': fmtFecha(r?.fechaInicio),
      'Hora de Reapertura': fmtHora(r?.fechaInicio),
      'Descripción de la Reatención': r?.trabajoRealizado ?? '',
      'Fecha de Conclusión (Reapertura)': fmtFecha(r?.fechaConclusion),
      'Hora de Conclusión (Reapertura)': fmtHora(r?.fechaConclusion),
      'VoB Solicitante (Reapertura)': r?.fechaCierre ? 'Sí' : '',
      'Fecha de Cierre (Reapertura)': fmtFecha(r?.fechaCierre),
      'Hora de Cierre (Reapertura)': fmtHora(r?.fechaCierre),
      'Tiempo de respuesta (envío → aceptación/rechazo)': fmtDuracion(
        t.respuesta ?? NaN,
      ),
      'Tiempo de atención (aceptación → conclusión)': fmtDuracion(
        t.atencion ?? NaN,
      ),
      'Tiempo de cierre del solicitante (conclusión → cierre)': fmtDuracion(
        t.cierre ?? NaN,
      ),
      Calificación: labelCalificacion(o.calificacion),
    };
  });
  const hoja = XLSX.utils.json_to_sheet(filas);
  hoja['!cols'] = Object.keys(filas[0] ?? { ID: '' }).map((k) => ({
    wch: Math.max(12, Math.min(40, k.length + 2)),
  }));
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hoja, 'Solicitudes de Servicio');
  XLSX.writeFile(
    libro,
    `solicitudes_servicio_${new Date().toISOString().slice(0, 10)}.xlsx`,
  );
}

const fmtDia = (d: string) => {
  const [a, m, dd] = d.split('-');
  return `${dd}/${m}/${a}`;
};

/** Estado actual en una frase, para mostrar en el modal y en la página. */
export function describirCalificacion(c: ConfigCalificacion) {
  if (c.modo === 'indefinido') return 'Obligatoria (indefinidamente)';
  if (c.modo === 'rango' && c.desde && c.hasta) {
    const periodo = `del ${fmtDia(c.desde)} al ${fmtDia(c.hasta)}`;
    if (c.vigente) return `Obligatoria ${periodo}`;
    return c.hoy < c.desde
      ? `Opcional por ahora; obligatoria ${periodo}`
      : `Opcional (el periodo ${periodo} terminó)`;
  }
  return 'Opcional';
}
