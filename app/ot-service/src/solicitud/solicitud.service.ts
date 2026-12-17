import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { DataSource, In, IsNull, Not, Repository } from 'typeorm';
import { OrdenTrabajo } from '../ot/entities/ot.entity';
import { User } from '../ot/entities/user.entity';
import { CorreoService, escaparHtml } from './correo.service';
import {
  SolicitudAdjunto,
  SolicitudAjuste,
  SolicitudAtencion,
  SolicitudBloqueo,
  SolicitudCatalogo,
  SolicitudEvento,
  SolicitudServicio,
} from './entities/solicitud.entities';

// ---------------------------------------------------------------------------
// Reglas del proceso (hoja "criterios prioridad" del Excel del cliente)
// ---------------------------------------------------------------------------

/** Roles que gestionan solicitudes (aceptan, priorizan, crean la OT...). */
export const ROLES_GESTION = ['admin', 'supervisor', 'jefe-mantenimiento'];
/** Roles que pueden ser responsables de atención. */
const ROLES_RESPONSABLE = ['supervisor', 'jefe-mantenimiento'];
export const TIPOS_SOLICITUD = [
  'Reparación',
  'Instalación menor',
  'Adecuación menor',
];
/** Días sin confirmar el cierre tras los que se bloquea al solicitante. */
export const DIAS_BLOQUEO_CIERRE = 7;
/** Días después de concluida/cerrada en que se permite reabrir. */
export const DIAS_PARA_REABRIR = 30;
export const MAX_ADJUNTOS = 5;
const DIA_MS = 24 * 60 * 60 * 1000;

const AREAS_INICIALES = [
  'Producción',
  'Inocuidad y Control de Procesos',
  'Control de Calidad',
  'Proyectos',
  'DO',
  'Administración',
  'Comedor',
  'TICs',
  'Mantenimiento',
  'Comité de Inocuidad',
  'Comité de Seguridad',
];
// Provisional: las opciones reales las define el cliente (editables).
const NATURALEZAS_INICIALES = ['Correctiva', 'Mejora', 'Seguridad', 'Otra'];

/**
 * PRIORIDAD = IMPACTO (solicitante, 1–3) × CRITICIDAD DEL ACTIVO
 * (mantenimiento, 1–3), según "PRIORIDAD SOLICITUDES DE SERVICIO MTTO.xlsx":
 *   1: Alta  (7 a 9) → atención en 1 a 7 días
 *   2: Media (4 a 6) → 1 a 15 días
 *   3: Baja  (1 a 3) → 1 a 40 días
 */
export function clasificar(p: number) {
  if (p >= 7) return { clase: '1: Alta', diasMaximos: 7 };
  if (p >= 4) return { clase: '2: Media', diasMaximos: 15 };
  return { clase: '3: Baja', diasMaximos: 40 };
}

export interface Actor {
  id: number;
  nombre: string;
  correo: string;
  cargo: string;
}

export interface AdjuntoNuevo {
  nombre: string;
  archivo: string;
  tipo: string;
  tamano: number;
}

export interface DatosSolicitud {
  area?: string;
  tipo?: string;
  p1?: number;
  descripcion?: string;
  ubicacion?: string;
  enlace?: string | null;
}

const texto = (v: unknown, campo: string, max: number, requerido = true) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (requerido && !s)
    throw new BadRequestException(`${campo} es obligatorio.`);
  if (s.length > max)
    throw new BadRequestException(`${campo} admite hasta ${max} caracteres.`);
  return s;
};

const entero = (v: unknown, campo: string, min: number, max: number) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new BadRequestException(
      `${campo} debe ser un número entre ${min} y ${max}.`,
    );
  return n;
};

/** Zona horaria con la que se interpretan las fechas "desde/hasta" de ajustes. */
const ZONA_HORARIA = process.env.ZONA_HORARIA || 'America/La_Paz';
/** Fecha de hoy (YYYY-MM-DD) en la zona horaria de la empresa. */
const hoyLocal = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA_HORARIA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

export type ModoCalificacion = 'opcional' | 'indefinido' | 'rango';
interface AjusteCalificacion {
  modo: ModoCalificacion;
  desde: string | null;
  hasta: string | null;
}

const numeroSS = (id: number) => `SS-${String(id).padStart(4, '0')}`;

@Injectable()
export class SolicitudService implements OnModuleInit {
  private readonly logger = new Logger('Solicitudes');
  private readonly repo: Repository<SolicitudServicio>;
  private readonly atenciones: Repository<SolicitudAtencion>;
  private readonly adjuntos: Repository<SolicitudAdjunto>;
  private readonly catalogo: Repository<SolicitudCatalogo>;
  private readonly bloqueos: Repository<SolicitudBloqueo>;
  private readonly usuarios: Repository<User>;
  private readonly ots: Repository<OrdenTrabajo>;
  private readonly ajustes: Repository<SolicitudAjuste>;

  constructor(
    @Inject('DATA_SOURCE') private readonly ds: DataSource,
    private readonly correo: CorreoService,
  ) {
    this.repo = ds.getRepository(SolicitudServicio);
    this.atenciones = ds.getRepository(SolicitudAtencion);
    this.adjuntos = ds.getRepository(SolicitudAdjunto);
    this.catalogo = ds.getRepository(SolicitudCatalogo);
    this.bloqueos = ds.getRepository(SolicitudBloqueo);
    this.usuarios = ds.getRepository(User);
    this.ots = ds.getRepository(OrdenTrabajo);
    this.ajustes = ds.getRepository(SolicitudAjuste);
  }

  /** Carga inicial de las listas (solo si están vacías). */
  async onModuleInit() {
    try {
      for (const [tipo, nombres] of [
        ['area', AREAS_INICIALES],
        ['naturaleza', NATURALEZAS_INICIALES],
      ] as const) {
        if ((await this.catalogo.count({ where: { tipo } })) === 0)
          await this.catalogo.save(
            nombres.map((nombre) => this.catalogo.create({ tipo, nombre })),
          );
      }
    } catch (err) {
      this.logger.error(
        'No se pudieron cargar las listas iniciales',
        err as Error,
      );
    }
  }

  // =========================================================================
  // Lectura
  // =========================================================================

  async mias(actor: Actor) {
    const lista = await this.repo.find({
      where: { solicitanteId: this.exigirActor(actor).id },
      relations: ['atenciones', 'eventos', 'adjuntos'],
      order: { id: 'DESC' },
    });
    return lista.map((s) => this.dto(s));
  }

  async todas(actor: Actor) {
    this.exigirGestor(actor);
    const lista = await this.repo.find({
      relations: ['atenciones', 'eventos', 'adjuntos'],
      order: { id: 'DESC' },
    });
    return lista.map((s) => this.dto(s));
  }

  async una(actor: Actor, id: number) {
    const s = await this.cargar(id);
    this.exigirVer(actor, s);
    return this.dto(s);
  }

  /** Datos de un adjunto para descargarlo (el gateway lee el archivo). */
  async adjunto(actor: Actor, id: number) {
    const a = await this.adjuntos.findOne({ where: { id: Number(id) } });
    if (!a) throw new NotFoundException('Archivo no encontrado.');
    const s = await this.repo.findOne({ where: { id: a.solicitudId } });
    if (!s) throw new NotFoundException('Solicitud no encontrada.');
    this.exigirVer(actor, s);
    return { nombre: a.nombre, archivo: a.archivo, tipo: a.tipo };
  }

  async responsables() {
    const us = await this.usuarios.find({
      where: { cargo: In(ROLES_RESPONSABLE) as never, status: true },
      order: { name: 'ASC' },
    });
    return us.map((u) => ({
      id: u.id,
      nombre: `${u.name} ${u.lastName}`.trim(),
      cargo: String(u.cargo),
    }));
  }

  /** OT no cerradas a las que se puede asignar una solicitud. */
  async otsDisponibles(actor: Actor) {
    this.exigirGestor(actor);
    const ots = await this.ots.find({
      where: { estado: Not('Cerrada') },
      relations: ['maquina'],
      order: { id: 'DESC' },
      take: 300,
    });
    return ots.map((o) => ({
      id: o.id,
      descripcionTarea: o.descripcionTarea,
      estado: o.estado,
      fechaHora: o.fechaHora,
      maquina: (o.maquina as { name?: string } | null)?.name ?? null,
    }));
  }

  // =========================================================================
  // Acciones del solicitante
  // =========================================================================

  async crear(
    actor: Actor,
    datos: DatosSolicitud,
    adjuntos: AdjuntoNuevo[] = [],
  ) {
    this.exigirActor(actor);
    const bloqueo = await this.estadoBloqueo(actor.id);
    if (bloqueo.bloqueado) throw new ForbiddenException(bloqueo.motivo);
    const d = await this.validarDatos(datos);
    if (adjuntos.length > MAX_ADJUNTOS)
      throw new BadRequestException(`Máximo ${MAX_ADJUNTOS} archivos.`);
    const ahora = new Date();
    const s = this.repo.create({
      ...d,
      solicitanteId: actor.id,
      solicitanteNombre: actor.nombre,
      solicitanteCorreo: actor.correo,
      estado: 'Recepcionado',
      atenciones: [
        this.atenciones.create({ tipo: 'original', fechaInicio: ahora }),
      ],
      eventos: [
        this.evento(
          'estado',
          actor.nombre,
          'Solicitud enviada y recepcionada.',
        ),
      ],
      adjuntos: adjuntos.map((a) =>
        this.adjuntos.create({ ...a, atencionId: null }),
      ),
    });
    const guardada = await this.repo.save(s);
    const n = numeroSS(guardada.id);
    void this.correo.encolar(
      [actor.correo],
      `Solicitud ${n} recibida`,
      `<p>Hola ${escaparHtml(actor.nombre)}, recibimos su solicitud <strong>${n}</strong>:</p>${this.resumenHtml(guardada)}<p>Le avisaremos cuando mantenimiento la revise.</p>${this.boton(guardada.id, false)}`,
      n,
    );
    void this.avisarGestores(
      `Nueva solicitud ${n} (${this.p1Label(d.p1)})`,
      `<p><strong>${escaparHtml(actor.nombre)}</strong> (${escaparHtml(d.area)}) envió una nueva solicitud:</p>${this.resumenHtml(guardada)}${this.boton(guardada.id, true)}`,
      n,
    );
    return this.dto(await this.cargar(guardada.id));
  }

  /** El solicitante edita su solicitud mientras mantenimiento no la evalúe. */
  async editar(
    actor: Actor,
    id: number,
    datos: DatosSolicitud,
    nuevos: AdjuntoNuevo[] = [],
    quitar: number[] = [],
  ) {
    const s = await this.cargar(id);
    this.exigirDueno(actor, s);
    if (!this.editable(s))
      throw new BadRequestException(
        'Solo se puede editar antes de que mantenimiento acepte o rechace la solicitud.',
      );
    const d = await this.validarDatos(datos);
    Object.assign(s, d);
    const quitarIds = new Set((quitar ?? []).map(Number));
    const quitados = s.adjuntos.filter((a) => quitarIds.has(a.id));
    s.adjuntos = s.adjuntos.filter((a) => !quitarIds.has(a.id));
    if (s.adjuntos.length + nuevos.length > MAX_ADJUNTOS)
      throw new BadRequestException(`Máximo ${MAX_ADJUNTOS} archivos.`);
    s.adjuntos.push(
      ...nuevos.map((a) => this.adjuntos.create({ ...a, atencionId: null })),
    );
    s.eventos.push(
      this.evento('estado', actor.nombre, 'El solicitante editó la solicitud.'),
    );
    if (quitados.length) await this.adjuntos.remove(quitados);
    await this.repo.save(s);
    return {
      ...this.dto(await this.cargar(id)),
      archivosEliminados: await this.archivosSinUso(
        quitados.map((a) => a.archivo),
      ),
    };
  }

  /**
   * Registra archivos ya guardados (el gateway los sube después de crear,
   * editar o reabrir, para guardarlos en la carpeta de la solicitud).
   * Sin atencionId: adjuntos de la solicitud (mientras sea editable); con
   * atencionId: de la reapertura que está por evaluarse.
   */
  async agregarAdjuntos(
    actor: Actor,
    id: number,
    nuevos: AdjuntoNuevo[],
    atencionId?: number | null,
  ) {
    const s = await this.cargar(id);
    this.exigirDueno(actor, s);
    if (!nuevos?.length) return this.dto(s);
    if (atencionId) {
      const ultima = s.atenciones[s.atenciones.length - 1];
      if (
        ultima.id !== Number(atencionId) ||
        ultima.estadoReapertura !== 'solicitada'
      )
        throw new BadRequestException('La reapertura ya no admite archivos.');
    } else if (!this.editable(s)) {
      throw new BadRequestException(
        'La solicitud ya fue evaluada: no se pueden agregar archivos.',
      );
    }
    const actuales = s.adjuntos.filter(
      (a) =>
        (a.atencionId ?? null) === (atencionId ? Number(atencionId) : null),
    );
    if (actuales.length + nuevos.length > MAX_ADJUNTOS)
      throw new BadRequestException(`Máximo ${MAX_ADJUNTOS} archivos.`);
    await this.adjuntos.save(
      nuevos.map((a) =>
        this.adjuntos.create({
          nombre: a.nombre,
          archivo: a.archivo,
          tipo: a.tipo,
          tamano: a.tamano,
          solicitudId: s.id,
          atencionId: atencionId ? Number(atencionId) : null,
        }),
      ),
    );
    return this.dto(await this.cargar(id));
  }

  async anularPropia(actor: Actor, id: number, motivo: string) {
    const s = await this.cargar(id);
    this.exigirDueno(actor, s);
    if (!this.editable(s))
      throw new BadRequestException(
        'La solicitud ya fue evaluada por mantenimiento.',
      );
    s.motivoAnulacion = texto(motivo, 'El motivo', 1000);
    s.estado = 'Anulado';
    s.eventos.push(
      this.evento(
        'estado',
        actor.nombre,
        `El solicitante anuló la solicitud: ${s.motivoAnulacion}`,
      ),
    );
    return this.guardar(s);
  }

  async confirmarCierre(
    actor: Actor,
    id: number,
    calificacion?: number,
    comentario?: string,
  ) {
    const s = await this.cargar(id);
    this.exigirDueno(actor, s);
    if (s.estado !== 'Concluido')
      throw new BadRequestException('La solicitud no está concluida.');
    const sinCalificacion =
      calificacion === undefined ||
      calificacion === null ||
      (calificacion as unknown) === '';
    if (sinCalificacion && (await this.calificacionObligatoria()).vigente)
      throw new BadRequestException(
        'La calificación del servicio es obligatoria para confirmar el cierre.',
      );
    const a = this.actual(s);
    a.fechaCierre = new Date();
    a.calificacion = sinCalificacion
      ? null
      : entero(calificacion, 'La calificación', 1, 5);
    a.comentarioCierre =
      texto(comentario, 'El comentario', 1000, false) || null;
    s.estado = 'Cerrado';
    s.eventos.push(
      this.evento(
        'estado',
        actor.nombre,
        `Cierre conforme confirmado por el solicitante${a.comentarioCierre ? `: "${a.comentarioCierre}"` : '.'}`,
      ),
    );
    const r = await this.guardar(s);
    void this.avisarResponsable(
      s,
      `Solicitud ${numeroSS(s.id)} cerrada conforme`,
      `<p>${escaparHtml(actor.nombre)} confirmó el cierre conforme de la solicitud <strong>${numeroSS(s.id)}</strong>${a.calificacion ? ` con calificación <strong>${a.calificacion}/5</strong>` : ''}.</p>${a.comentarioCierre ? `<p>"${escaparHtml(a.comentarioCierre)}"</p>` : ''}`,
    );
    return r;
  }

  async reabrir(
    actor: Actor,
    id: number,
    motivo: string,
    adjuntos: AdjuntoNuevo[] = [],
  ) {
    const s = await this.cargar(id);
    this.exigirDueno(actor, s);
    if (!this.puedeReabrir(s))
      throw new BadRequestException(
        `Solo se puede reabrir una solicitud concluida o cerrada hace ${DIAS_PARA_REABRIR} días o menos.`,
      );
    if (adjuntos.length > MAX_ADJUNTOS)
      throw new BadRequestException(`Máximo ${MAX_ADJUNTOS} archivos.`);
    const m = texto(motivo, 'El motivo', 2000);
    const at = await this.atenciones.save(
      this.atenciones.create({
        solicitudId: s.id,
        tipo: 'reapertura',
        fechaInicio: new Date(),
        motivo: m,
        estadoReapertura: 'solicitada',
      }),
    );
    if (adjuntos.length)
      await this.adjuntos.save(
        adjuntos.map((a) =>
          this.adjuntos.create({ ...a, solicitudId: s.id, atencionId: at.id }),
        ),
      );
    const fresca = await this.cargar(id);
    fresca.estadoPrevio = s.estado;
    fresca.estado = 'Recepcionado';
    fresca.eventos.push(
      this.evento('estado', actor.nombre, `Solicitó la reapertura: ${m}`),
    );
    const r = await this.guardar(fresca);
    void this.avisarGestores(
      `Reapertura de la solicitud ${numeroSS(s.id)}`,
      `<p><strong>${escaparHtml(actor.nombre)}</strong> solicitó reabrir <strong>${numeroSS(s.id)}</strong>.</p><p><strong>Motivo:</strong> ${escaparHtml(m)}</p>${this.boton(s.id, true)}`,
      numeroSS(s.id),
    );
    return r;
  }

  async mensaje(actor: Actor, id: number, textoMsg: string) {
    const s = await this.cargar(id);
    this.exigirVer(actor, s);
    if (s.estado === 'Anulado')
      throw new BadRequestException('La solicitud está anulada.');
    const t = texto(textoMsg, 'El mensaje', 2000);
    s.eventos.push(this.evento('mensaje', actor.nombre, t));
    const r = await this.guardar(s);
    const n = numeroSS(s.id);
    const html = `<p><strong>${escaparHtml(actor.nombre)}</strong> escribió sobre la solicitud <strong>${n}</strong>:</p><blockquote style="margin:0;padding:8px 12px;border-left:3px solid #fbaf11;background:#faf6ec">${escaparHtml(t)}</blockquote>`;
    if (s.solicitanteId === actor.id) {
      if (s.responsableId)
        void this.avisarResponsable(
          s,
          `Mensaje en la solicitud ${n}`,
          html + this.boton(s.id, true),
        );
      else
        void this.avisarGestores(
          `Mensaje en la solicitud ${n}`,
          html + this.boton(s.id, true),
          n,
        );
    } else {
      void this.correo.encolar(
        [s.solicitanteCorreo],
        `Mensaje de mantenimiento sobre ${n}`,
        html + this.boton(s.id, false),
        n,
      );
    }
    return r;
  }

  // =========================================================================
  // Acciones de mantenimiento
  // =========================================================================

  async aceptar(
    actor: Actor,
    id: number,
    ev: {
      naturaleza?: string;
      responsableId?: number;
      p2?: number;
      diasEstimados?: number;
      mensaje?: string;
    },
  ) {
    this.exigirGestor(actor);
    const s = await this.cargar(id);
    if (!['Recepcionado', 'Pendiente', 'Programado'].includes(s.estado))
      throw new BadRequestException(
        'La solicitud no se puede evaluar en este estado.',
      );
    const naturaleza = texto(ev.naturaleza, 'La naturaleza', 100);
    if (
      !(await this.catalogo.exists({
        where: { tipo: 'naturaleza', nombre: naturaleza },
      }))
    )
      throw new BadRequestException('Naturaleza no válida.');
    const resp = await this.usuarios.findOne({
      where: {
        id: Number(ev.responsableId),
        cargo: In(ROLES_RESPONSABLE) as never,
      },
    });
    if (!resp)
      throw new BadRequestException('Responsable de atención no válido.');
    const p2 = entero(ev.p2, 'La criticidad del activo', 1, 3);
    const { clase, diasMaximos } = clasificar(s.p1 * p2);
    const dias = entero(
      ev.diasEstimados,
      'El tiempo de atención',
      1,
      diasMaximos,
    );
    const a = this.actual(s);
    const primeraVez = s.estado === 'Recepcionado';
    const esReapertura = a.estadoReapertura === 'solicitada';
    if (esReapertura) a.estadoReapertura = 'aceptada';
    a.p2 = p2;
    a.diasEstimados = dias;
    s.naturaleza = naturaleza;
    s.responsableId = resp.id;
    s.responsableNombre = `${resp.name} ${resp.lastName}`.trim();
    if (primeraVez) {
      a.fechaEvaluacion = new Date();
      s.estado = 'Pendiente';
      s.estadoPrevio = null;
    }
    s.eventos.push(
      this.evento(
        'estado',
        actor.nombre,
        primeraVez
          ? `${esReapertura ? 'Reapertura aceptada' : 'Solicitud aceptada'}. Prioridad ${clase} (P = ${s.p1} × ${p2} = ${s.p1 * p2}), responsable ${s.responsableNombre}, plazo ${dias} días.`
          : `Evaluación actualizada: prioridad ${clase} (P = ${s.p1} × ${p2} = ${s.p1 * p2}), responsable ${s.responsableNombre}, plazo ${dias} días.`,
      ),
    );
    const msg = texto(ev.mensaje, 'El mensaje', 2000, false);
    if (msg) s.eventos.push(this.evento('mensaje', actor.nombre, msg));
    const r = await this.guardar(s);
    if (primeraVez) {
      const n = numeroSS(s.id);
      void this.correo.encolar(
        [s.solicitanteCorreo],
        `${esReapertura ? 'Reapertura aceptada' : 'Solicitud aceptada'}: ${n}`,
        `<p>${esReapertura ? 'La reapertura de su' : 'Su'} solicitud <strong>${n}</strong> ha sido aceptada.</p><p>Tiempo aproximado de atención: <strong>${dias} días</strong>, contados desde ${esReapertura ? 'la reapertura' : 'su envío'}. Responsable: ${escaparHtml(s.responsableNombre ?? '')}.</p>${msg ? `<p>${escaparHtml(msg)}</p>` : ''}${this.boton(s.id, false)}`,
        n,
      );
      void this.correo.encolar(
        [resp.email],
        `Se le asignó la solicitud ${n}`,
        `<p>Se le asignó la atención de la solicitud <strong>${n}</strong> (prioridad ${clase}, plazo ${dias} días).</p>${this.resumenHtml(s)}${this.boton(s.id, true)}`,
        n,
      );
      void this.correosResponsables(resp.id).then((otros) =>
        this.correo.encolar(
          otros,
          `Solicitud ${n} aceptada: responsable ${s.responsableNombre ?? ''}`,
          `<p>${escaparHtml(actor.nombre)} aceptó la solicitud <strong>${n}</strong> (prioridad ${clase}, plazo ${dias} días) y la asignó a <strong>${escaparHtml(s.responsableNombre ?? '')}</strong>.</p>${this.resumenHtml(s)}${this.boton(s.id, true)}`,
          n,
        ),
      );
    }
    return r;
  }

  async anular(actor: Actor, id: number, motivo: string) {
    this.exigirGestor(actor);
    const s = await this.cargar(id);
    if (
      !['Recepcionado', 'Pendiente', 'Programado', 'Postergado'].includes(
        s.estado,
      )
    )
      throw new BadRequestException(
        'La solicitud no se puede anular en este estado.',
      );
    if (this.reaperturaPendiente(s))
      throw new BadRequestException('Para una reapertura use "No aceptar".');
    const a = this.actual(s);
    if (!a.fechaEvaluacion) a.fechaEvaluacion = new Date();
    s.motivoAnulacion = texto(motivo, 'El motivo', 1000);
    s.estado = 'Anulado';
    s.eventos.push(
      this.evento(
        'estado',
        actor.nombre,
        `Solicitud anulada: ${s.motivoAnulacion}`,
      ),
    );
    const r = await this.guardar(s);
    void this.correo.encolar(
      [s.solicitanteCorreo],
      `Solicitud ${numeroSS(s.id)} no aceptada`,
      `<p>Su solicitud <strong>${numeroSS(s.id)}</strong> no fue aceptada.</p><p><strong>Motivo:</strong> ${escaparHtml(s.motivoAnulacion)}</p>${this.boton(s.id, false)}`,
      numeroSS(s.id),
    );
    return r;
  }

  async postergar(actor: Actor, id: number, motivo: string) {
    this.exigirGestor(actor);
    const s = await this.cargar(id);
    if (!['Pendiente', 'Programado'].includes(s.estado))
      throw new BadRequestException(
        'Solo se postergan solicitudes pendientes o programadas.',
      );
    s.motivoPostergacion = texto(motivo, 'El motivo', 1000);
    s.estadoPrevio = s.estado;
    s.estado = 'Postergado';
    s.eventos.push(
      this.evento(
        'estado',
        actor.nombre,
        `Solicitud postergada: ${s.motivoPostergacion}`,
      ),
    );
    const r = await this.guardar(s);
    void this.correo.encolar(
      [s.solicitanteCorreo],
      `Solicitud ${numeroSS(s.id)} postergada`,
      `<p>Su solicitud <strong>${numeroSS(s.id)}</strong> fue postergada.</p><p><strong>Motivo:</strong> ${escaparHtml(s.motivoPostergacion)}</p>${this.boton(s.id, false)}`,
      numeroSS(s.id),
    );
    return r;
  }

  async reanudar(actor: Actor, id: number) {
    this.exigirGestor(actor);
    const s = await this.cargar(id);
    if (s.estado !== 'Postergado')
      throw new BadRequestException('La solicitud no está postergada.');
    s.estado = this.actual(s).otId ? 'Programado' : 'Pendiente';
    s.estadoPrevio = null;
    s.motivoPostergacion = null;
    s.eventos.push(this.evento('estado', actor.nombre, 'Solicitud reanudada.'));
    return this.guardar(s);
  }

  /** Asigna la solicitud a una OT existente (no cerrada). */
  async asignarOt(actor: Actor, id: number, otId: number) {
    this.exigirGestor(actor);
    return this.vincularOt(id, Number(otId), actor.nombre, 'asignó');
  }

  async quitarOt(actor: Actor, id: number) {
    this.exigirGestor(actor);
    const s = await this.cargar(id);
    const a = this.actual(s);
    if (s.estado !== 'Programado' || !a.otId)
      throw new BadRequestException('La solicitud no tiene una OT en curso.');
    s.eventos.push(
      this.evento('estado', actor.nombre, `Se desvinculó la OT #${a.otId}.`),
    );
    a.otId = null;
    s.estado = 'Pendiente';
    return this.guardar(s);
  }

  async concluir(
    actor: Actor,
    id: number,
    trabajo: string,
    mensajeExtra?: string,
  ) {
    this.exigirGestor(actor);
    const s = await this.cargar(id);
    if (!['Pendiente', 'Programado', 'Postergado'].includes(s.estado))
      throw new BadRequestException('La solicitud no está en atención.');
    const t = texto(trabajo, 'El trabajo realizado', 5000);
    this.marcarConcluida(
      s,
      t,
      actor.nombre,
      'Trabajo concluido por mantenimiento.',
    );
    const msg = texto(mensajeExtra, 'El mensaje', 2000, false);
    if (msg) s.eventos.push(this.evento('mensaje', actor.nombre, msg));
    const r = await this.guardar(s);
    this.avisarConclusion(s, msg);
    return r;
  }

  /** Corrige el trabajo realizado (ej. el texto tomado de la OT). */
  async editarTrabajo(actor: Actor, id: number, trabajo: string) {
    this.exigirGestor(actor);
    const s = await this.cargar(id);
    if (!['Concluido', 'Cerrado'].includes(s.estado))
      throw new BadRequestException('La solicitud no está concluida.');
    this.actual(s).trabajoRealizado = texto(
      trabajo,
      'El trabajo realizado',
      5000,
    );
    s.eventos.push(
      this.evento(
        'estado',
        actor.nombre,
        'Se actualizó la descripción del trabajo realizado.',
      ),
    );
    return this.guardar(s);
  }

  async forzarCierre(actor: Actor, id: number, motivo: string) {
    this.exigirGestor(actor);
    const s = await this.cargar(id);
    if (s.estado !== 'Concluido')
      throw new BadRequestException('La solicitud no está concluida.');
    const m = texto(motivo, 'El motivo', 1000);
    const a = this.actual(s);
    a.fechaCierre = new Date();
    a.cierreForzado = true;
    s.estado = 'Cerrado';
    s.eventos.push(
      this.evento(
        'estado',
        actor.nombre,
        `Cierre forzado por mantenimiento: ${m}`,
      ),
    );
    const r = await this.guardar(s);
    void this.correo.encolar(
      [s.solicitanteCorreo],
      `Solicitud ${numeroSS(s.id)} cerrada por mantenimiento`,
      `<p>Mantenimiento cerró la solicitud <strong>${numeroSS(s.id)}</strong>.</p><p><strong>Motivo:</strong> ${escaparHtml(m)}</p>${this.boton(s.id, false)}`,
      numeroSS(s.id),
    );
    return r;
  }

  async rechazarReapertura(
    actor: Actor,
    id: number,
    motivo: string,
    crearNueva: boolean,
  ) {
    this.exigirGestor(actor);
    const s = await this.cargar(id);
    if (!this.reaperturaPendiente(s))
      throw new BadRequestException('No hay una reapertura por evaluar.');
    const m = texto(motivo, 'El motivo', 1000);
    const r = s.atenciones[s.atenciones.length - 1];
    r.estadoReapertura = 'rechazada';
    r.motivoRechazo = m;
    r.fechaEvaluacion = new Date();
    s.estado = s.estadoPrevio ?? 'Cerrado';
    s.estadoPrevio = null;
    s.eventos.push(
      this.evento('estado', actor.nombre, `Reapertura no aceptada: ${m}`),
    );
    let nueva: SolicitudServicio | null = null;
    if (crearNueva) {
      nueva = await this.repo.save(
        this.repo.create({
          solicitanteId: s.solicitanteId,
          solicitanteNombre: s.solicitanteNombre,
          solicitanteCorreo: s.solicitanteCorreo,
          area: s.area,
          tipo: s.tipo,
          p1: s.p1,
          descripcion:
            `${r.motivo ?? ''}\n(Creada desde la reapertura de ${numeroSS(s.id)})`.trim(),
          ubicacion: s.ubicacion,
          enlace: null,
          estado: 'Recepcionado',
          atenciones: [
            this.atenciones.create({
              tipo: 'original',
              fechaInicio: new Date(),
            }),
          ],
          eventos: [
            this.evento(
              'estado',
              actor.nombre,
              `Solicitud creada por mantenimiento desde la reapertura de ${numeroSS(s.id)}.`,
            ),
          ],
          adjuntos: s.adjuntos
            .filter((a) => a.atencionId === r.id)
            .map((a) =>
              this.adjuntos.create({
                nombre: a.nombre,
                archivo: a.archivo,
                tipo: a.tipo,
                tamano: a.tamano,
                atencionId: null,
              }),
            ),
        }),
      );
      s.eventos.push(
        this.evento(
          'estado',
          actor.nombre,
          `Se creó la nueva solicitud ${numeroSS(nueva.id)}.`,
        ),
      );
    }
    const res = await this.guardar(s);
    void this.correo.encolar(
      [s.solicitanteCorreo],
      `Reapertura de ${numeroSS(s.id)} no aceptada`,
      `<p>La reapertura de su solicitud <strong>${numeroSS(s.id)}</strong> no fue aceptada.</p><p><strong>Motivo:</strong> ${escaparHtml(m)}</p>${nueva ? `<p>Se registró una nueva solicitud, <strong>${numeroSS(nueva.id)}</strong>, con sus datos.</p>` : ''}${this.boton(nueva?.id ?? s.id, false)}`,
      numeroSS(s.id),
    );
    return { ...res, nuevaNumero: nueva ? numeroSS(nueva.id) : null };
  }

  // =========================================================================
  // Integración con OT (llamado desde OrdenTrabajoService)
  // =========================================================================

  /** Se creó una OT desde la solicitud: queda vinculada y Programada. */
  async alCrearOt(solicitudId: number, otId: number, autor?: string) {
    try {
      await this.vincularOt(
        Number(solicitudId),
        otId,
        autor?.trim() || 'Mantenimiento',
        'creó',
      );
    } catch (err) {
      this.logger.warn(
        `No se pudo vincular la OT #${otId} a la solicitud ${solicitudId}: ${(err as Error).message}`,
      );
    }
  }

  /** Se cerró una OT: concluye las solicitudes que atendía. */
  async alCerrarOt(otId: number) {
    try {
      const ats = await this.atenciones.find({
        where: { otId, fechaConclusion: IsNull() },
      });
      const pendientes = ats.filter((a) => !a.fechaConclusion);
      if (!pendientes.length) return;
      const obs: { observaciones: string }[] = await this.ds.query(
        `SELECT observaciones FROM informe_detalle
          WHERE otId = ? AND observaciones IS NOT NULL AND TRIM(observaciones) <> ''
          ORDER BY id`,
        [otId],
      );
      const ot = await this.ots.findOne({ where: { id: otId } });
      const trabajo = [
        `Trabajo realizado en la OT #${otId}${ot?.descripcionTarea ? `: ${ot.descripcionTarea}` : '.'}`,
        ...obs.map((o) => `- ${o.observaciones.trim()}`),
      ].join('\n');
      for (const a of pendientes) {
        const s = await this.cargar(a.solicitudId);
        if (!['Pendiente', 'Programado', 'Postergado'].includes(s.estado))
          continue;
        if (this.actual(s).id !== a.id) continue;
        this.marcarConcluida(
          s,
          trabajo.slice(0, 5000),
          'Sistema',
          `Se cerró la OT #${otId}: la solicitud pasó a Concluido.`,
        );
        await this.guardar(s);
        this.avisarConclusion(s);
      }
    } catch (err) {
      this.logger.error(
        `Error al concluir solicitudes de la OT #${otId}`,
        err as Error,
      );
    }
  }

  // =========================================================================
  // Bloqueo por cierres pendientes
  // =========================================================================

  async estadoBloqueo(usuarioId: number) {
    const [pendientes, excepcion] = await Promise.all([
      this.repo.find({
        where: { solicitanteId: usuarioId, estado: 'Concluido' },
        relations: ['atenciones'],
      }),
      this.bloqueos.findOne({ where: { usuarioId } }),
    ]);
    return this.calcularBloqueo(pendientes, excepcion);
  }

  /**
   * Todos los usuarios activos con su estado: quiénes están bloqueados por no
   * confirmar cierres, quiénes tienen excepciones manuales y quiénes no.
   */
  async listaBloqueos(actor: Actor) {
    this.exigirGestor(actor);
    const [usuarios, concluidas, excepciones] = await Promise.all([
      this.usuarios.find({ where: { status: true }, order: { name: 'ASC' } }),
      this.repo.find({
        where: { estado: 'Concluido' },
        relations: ['atenciones'],
      }),
      this.bloqueos.find(),
    ]);
    const res = usuarios.map((u) => ({
      usuarioId: u.id,
      nombre: `${u.name} ${u.lastName}`.trim(),
      correo: u.email ?? '',
      cargo: String(u.cargo),
      ...this.calcularBloqueo(
        concluidas.filter((s) => s.solicitanteId === u.id),
        excepciones.find((e) => e.usuarioId === u.id) ?? null,
      ),
    }));
    const diasMax = (x: (typeof res)[number]) =>
      Math.max(0, ...x.pendientes.map((p) => p.dias));
    return res.sort(
      (a, b) =>
        Number(b.bloqueado) - Number(a.bloqueado) ||
        b.pendientes.length - a.pendientes.length ||
        diasMax(b) - diasMax(a) ||
        a.nombre.localeCompare(b.nombre),
    );
  }

  private calcularBloqueo(
    pendientes: SolicitudServicio[],
    exc: SolicitudBloqueo | null,
  ) {
    const ahora = Date.now();
    const lista = pendientes.map((s) => {
      const f = this.actual(s).fechaConclusion ?? s.fechaSolicitud;
      return {
        id: s.id,
        numero: numeroSS(s.id),
        descripcion: s.descripcion,
        fechaConclusion: f,
        dias: Math.floor((ahora - new Date(f).getTime()) / DIA_MS),
      };
    });
    /** Bloqueo por no confirmar cierres (sin contar excepciones). */
    const automatico = lista.some((p) => p.dias >= DIAS_BLOQUEO_CIERRE);
    const excepcion = exc?.hasta && exc.hasta.getTime() < ahora ? null : exc;
    const bloqueado = excepcion ? excepcion.modo === 'bloquear' : automatico;
    return {
      bloqueado,
      automatico,
      excepcion: excepcion
        ? {
            modo: excepcion.modo,
            motivo: excepcion.motivo,
            autor: excepcion.autor,
            hasta: excepcion.hasta,
            fecha: excepcion.fecha,
          }
        : null,
      motivo: !bloqueado
        ? null
        : excepcion?.modo === 'bloquear'
          ? `Mantenimiento bloqueó temporalmente la creación de solicitudes: ${excepcion.motivo}`
          : `Tiene solicitudes concluidas hace ${DIAS_BLOQUEO_CIERRE} días o más sin confirmar el cierre. Confírmelas (o solicite la reapertura) para crear nuevas solicitudes, o pida a mantenimiento que lo desbloquee.`,
      pendientes: lista,
    };
  }

  async fijarBloqueo(
    actor: Actor,
    usuarioId: number,
    modo: 'permitir' | 'bloquear',
    motivo: string,
    hasta?: string | null,
  ) {
    this.exigirGestor(actor);
    if (!['permitir', 'bloquear'].includes(modo))
      throw new BadRequestException('Acción no válida.');
    const u = await this.usuarios.findOne({ where: { id: Number(usuarioId) } });
    if (!u) throw new NotFoundException('Usuario no encontrado.');
    const fin = hasta ? new Date(hasta) : null;
    if (fin && (isNaN(fin.getTime()) || fin.getTime() < Date.now()))
      throw new BadRequestException('La fecha "hasta" debe ser futura.');
    const existente = await this.bloqueos.findOne({
      where: { usuarioId: u.id },
    });
    await this.bloqueos.save(
      this.bloqueos.create({
        ...(existente ?? {}),
        usuarioId: u.id,
        modo,
        motivo: texto(motivo, 'El motivo', 1000),
        autor: actor.nombre,
        hasta: fin,
      }),
    );
    return this.estadoBloqueo(u.id);
  }

  async quitarBloqueo(actor: Actor, usuarioId: number) {
    this.exigirGestor(actor);
    await this.bloqueos.delete({ usuarioId: Number(usuarioId) });
    return this.estadoBloqueo(Number(usuarioId));
  }

  // =========================================================================
  // Listas (áreas y naturalezas)
  // =========================================================================

  async listarCatalogo(tipo: string) {
    this.tipoCatalogo(tipo);
    return this.catalogo.find({
      where: { tipo: tipo as 'area' },
      order: { nombre: 'ASC' },
    });
  }

  async crearCatalogo(actor: Actor, tipo: string, nombre: string) {
    this.exigirGestor(actor);
    this.tipoCatalogo(tipo);
    const n = texto(nombre, 'El nombre', 100);
    if (
      await this.catalogo.exists({ where: { tipo: tipo as 'area', nombre: n } })
    )
      throw new BadRequestException(`"${n}" ya existe.`);
    return this.catalogo.save(
      this.catalogo.create({ tipo: tipo as 'area', nombre: n }),
    );
  }

  async actualizarCatalogo(actor: Actor, id: number, nombre: string) {
    this.exigirGestor(actor);
    const item = await this.catalogo.findOne({ where: { id: Number(id) } });
    if (!item) throw new NotFoundException('Elemento no encontrado.');
    const n = texto(nombre, 'El nombre', 100);
    if (
      await this.catalogo.exists({
        where: { tipo: item.tipo, nombre: n, id: Not(item.id) },
      })
    )
      throw new BadRequestException(`"${n}" ya existe.`);
    item.nombre = n;
    return this.catalogo.save(item);
  }

  async eliminarCatalogo(actor: Actor, id: number) {
    this.exigirGestor(actor);
    // Las solicitudes guardan el nombre como texto: no se pierde nada.
    await this.catalogo.delete({ id: Number(id) });
    return { ok: true };
  }

  // =========================================================================
  // Internos
  // =========================================================================

  // =========================================================================
  // Ajuste: calificación del servicio obligatoria
  // =========================================================================

  /**
   * Por defecto la calificación es opcional. Un gestor puede volverla
   * obligatoria indefinidamente o entre dos fechas (inclusive, hora local).
   */
  async calificacionObligatoria() {
    const fila = await this.ajustes.findOne({
      where: { clave: 'calificacion' },
    });
    let v: AjusteCalificacion = { modo: 'opcional', desde: null, hasta: null };
    if (fila) {
      try {
        v = { ...v, ...(JSON.parse(fila.valor) as AjusteCalificacion) };
      } catch {
        /* valor corrupto: se trata como opcional */
      }
    }
    const hoy = hoyLocal();
    const vigente =
      v.modo === 'indefinido' ||
      (v.modo === 'rango' &&
        !!v.desde &&
        !!v.hasta &&
        v.desde <= hoy &&
        hoy <= v.hasta);
    return {
      ...v,
      vigente,
      hoy,
      autor: fila?.autor ?? null,
      actualizado: fila?.actualizado ?? null,
    };
  }

  async fijarCalificacionObligatoria(
    actor: Actor,
    d: { modo?: string; desde?: string | null; hasta?: string | null },
  ) {
    this.exigirGestor(actor);
    const modo = d.modo as ModoCalificacion;
    if (!['opcional', 'indefinido', 'rango'].includes(modo))
      throw new BadRequestException('Modo de calificación no válido.');
    let desde: string | null = null;
    let hasta: string | null = null;
    if (modo === 'rango') {
      desde = String(d.desde ?? '');
      hasta = String(d.hasta ?? '');
      if (!FECHA_RE.test(desde) || !FECHA_RE.test(hasta))
        throw new BadRequestException(
          'Indique la fecha de inicio y de fin del periodo.',
        );
      if (desde > hasta)
        throw new BadRequestException(
          'La fecha de inicio no puede ser posterior a la fecha de fin.',
        );
      if (hasta < hoyLocal())
        throw new BadRequestException('El periodo ya terminó.');
    }
    await this.ajustes.save(
      this.ajustes.create({
        clave: 'calificacion',
        valor: JSON.stringify({ modo, desde, hasta }),
        autor: actor.nombre,
      }),
    );
    this.logger.log(
      `Calificación obligatoria: ${modo}${modo === 'rango' ? ` (${desde} a ${hasta})` : ''} por ${actor.nombre}`,
    );
    return this.calificacionObligatoria();
  }

  private async validarDatos(d: DatosSolicitud) {
    const area = texto(d?.area, 'El área', 100);
    if (
      !(await this.catalogo.exists({ where: { tipo: 'area', nombre: area } }))
    )
      throw new BadRequestException('Área solicitante no válida.');
    const tipo = texto(d?.tipo, 'El tipo de solicitud', 50);
    if (!TIPOS_SOLICITUD.includes(tipo))
      throw new BadRequestException('Tipo de solicitud no válido.');
    const enlace = texto(d?.enlace, 'El enlace', 500, false) || null;
    if (enlace && !/^https?:\/\//i.test(enlace))
      throw new BadRequestException(
        'El enlace debe empezar con http:// o https://',
      );
    return {
      area,
      tipo,
      p1: entero(d?.p1, 'El impacto', 1, 3),
      descripcion: texto(d?.descripcion, 'La descripción', 5000),
      ubicacion: texto(d?.ubicacion, 'La ubicación', 255),
      enlace,
    };
  }

  private async vincularOt(
    id: number,
    otId: number,
    autor: string,
    verbo: string,
  ) {
    const s = await this.cargar(id);
    if (!['Pendiente', 'Programado', 'Postergado'].includes(s.estado))
      throw new BadRequestException('Primero acepte la solicitud.');
    const ot = await this.ots.findOne({ where: { id: otId } });
    if (!ot) throw new NotFoundException(`No existe la OT #${otId}.`);
    if (ot.estado === 'Cerrada')
      throw new BadRequestException(`La OT #${otId} ya está cerrada.`);
    const a = this.actual(s);
    a.otId = otId;
    if (s.estado !== 'Postergado') s.estado = 'Programado';
    s.eventos.push(
      this.evento(
        'estado',
        autor,
        verbo === 'creó'
          ? `Se creó la OT #${otId} desde esta solicitud.`
          : `Se asignó la solicitud a la OT #${otId}.`,
      ),
    );
    const r = await this.guardar(s);
    void this.correo.encolar(
      [s.solicitanteCorreo],
      `Solicitud ${numeroSS(s.id)} programada`,
      `<p>Su solicitud <strong>${numeroSS(s.id)}</strong> fue programada en la orden de trabajo <strong>#${otId}</strong>.</p>${this.boton(s.id, false)}`,
      numeroSS(s.id),
    );
    return r;
  }

  private marcarConcluida(
    s: SolicitudServicio,
    trabajo: string,
    autor: string,
    textoEvento: string,
  ) {
    const a = this.actual(s);
    a.trabajoRealizado = trabajo;
    a.fechaConclusion = new Date();
    s.estado = 'Concluido';
    s.estadoPrevio = null;
    s.motivoPostergacion = null;
    s.eventos.push(this.evento('estado', autor, textoEvento));
  }

  private avisarConclusion(s: SolicitudServicio, msg?: string) {
    const n = numeroSS(s.id);
    void this.correo.encolar(
      [s.solicitanteCorreo],
      `Solicitud ${n} concluida: confirme el cierre`,
      `<p>Mantenimiento concluyó su solicitud <strong>${n}</strong>.</p><p><strong>Trabajo realizado:</strong><br>${escaparHtml(this.actual(s).trabajoRealizado ?? '').replace(/\n/g, '<br>')}</p>${msg ? `<p>${escaparHtml(msg)}</p>` : ''}<p>Por favor ingrese al sistema y <strong>confirme el cierre conforme</strong>, o solicite la reapertura si el problema persiste. Si no confirma en ${DIAS_BLOQUEO_CIERRE} días, no podrá crear nuevas solicitudes.</p>${this.boton(s.id, false)}`,
      n,
    );
  }

  /** Correos de todos los responsables de mantenimiento activos. */
  private async correosResponsables(excluirId?: number) {
    const us = await this.usuarios.find({
      where: { cargo: In(ROLES_RESPONSABLE) as never, status: true },
    });
    return us.filter((u) => u.id !== excluirId).map((u) => u.email);
  }

  private async avisarGestores(asunto: string, html: string, ref?: string) {
    await this.correo.encolar(
      await this.correosResponsables(),
      asunto,
      html,
      ref,
    );
  }

  /**
   * Avisos dirigidos a mantenimiento sobre una solicitud ya asignada: le
   * llegan a TODOS los responsables (no solo al elegido), indicando quién
   * es el responsable asignado.
   */
  private async avisarResponsable(
    s: SolicitudServicio,
    asunto: string,
    html: string,
  ) {
    const para = await this.correosResponsables();
    if (s.responsableId) {
      const u = await this.usuarios.findOne({
        where: { id: s.responsableId },
      });
      if (u?.email) para.push(u.email);
    }
    const nota = s.responsableNombre
      ? `<p style="color:#777;font-size:12px">Responsable asignado: ${escaparHtml(s.responsableNombre)}.</p>`
      : '';
    await this.correo.encolar(para, asunto, html + nota, numeroSS(s.id));
  }

  private boton(id: number, gestion: boolean) {
    const url = this.correo.urlApp(
      `/solicitudes${gestion ? '/gestion' : ''}?ver=${id}`,
    );
    return url
      ? `<p style="margin-top:18px"><a href="${url}" style="background:#fbaf11;color:#1a1a1a;text-decoration:none;padding:10px 16px;border-radius:6px;font-weight:600">Ver solicitud</a></p>`
      : '';
  }

  private resumenHtml(s: SolicitudServicio) {
    const fila = (k: string, v: string) =>
      `<tr><td style="padding:3px 10px 3px 0;color:#777;vertical-align:top">${k}</td><td style="padding:3px 0">${escaparHtml(v)}</td></tr>`;
    return `<table style="font-size:13px;border-collapse:collapse;margin:8px 0">${fila('Área', s.area)}${fila('Tipo', s.tipo)}${fila('Impacto', this.p1Label(s.p1))}${fila('Ubicación', s.ubicacion)}${fila('Descripción', s.descripcion)}</table>`;
  }

  private p1Label(p1: number) {
    return p1 === 3 ? 'Emergencia' : p1 === 2 ? 'Urgente' : 'Normal';
  }

  private evento(tipo: 'estado' | 'mensaje', autor: string, t: string) {
    return Object.assign(new SolicitudEvento(), { tipo, autor, texto: t });
  }

  private async cargar(id: number) {
    const s = await this.repo.findOne({
      where: { id: Number(id) },
      relations: ['atenciones', 'eventos', 'adjuntos'],
    });
    if (!s) throw new NotFoundException('Solicitud no encontrada.');
    s.atenciones.sort((a, b) => a.id - b.id);
    s.eventos.sort((a, b) => a.id - b.id);
    s.adjuntos.sort((a, b) => a.id - b.id);
    return s;
  }

  private async guardar(s: SolicitudServicio) {
    await this.repo.save(s);
    return this.dto(await this.cargar(s.id));
  }

  /** Archivos que ya no usa ninguna fila (se pueden borrar del disco). */
  private async archivosSinUso(archivos: string[]) {
    const libres: string[] = [];
    for (const archivo of archivos)
      if (!(await this.adjuntos.exists({ where: { archivo } })))
        libres.push(archivo);
    return libres;
  }

  private actual(s: SolicitudServicio): SolicitudAtencion {
    const ats = [...(s.atenciones ?? [])].sort((a, b) => a.id - b.id);
    for (let i = ats.length - 1; i >= 0; i--)
      if (ats[i].estadoReapertura !== 'rechazada') return ats[i];
    return ats[0];
  }

  private reaperturaPendiente(s: SolicitudServicio) {
    return s.atenciones.some((a) => a.estadoReapertura === 'solicitada');
  }

  private editable(s: SolicitudServicio) {
    return (
      s.estado === 'Recepcionado' &&
      s.atenciones.length === 1 &&
      !s.atenciones[0].fechaEvaluacion
    );
  }

  private puedeReabrir(s: SolicitudServicio) {
    if (s.estado !== 'Concluido' && s.estado !== 'Cerrado') return false;
    const a = this.actual(s);
    const desde = a.fechaCierre ?? a.fechaConclusion;
    return (
      !!desde &&
      Date.now() - new Date(desde).getTime() <= DIAS_PARA_REABRIR * DIA_MS
    );
  }

  private tipoCatalogo(tipo: string) {
    if (tipo !== 'area' && tipo !== 'naturaleza')
      throw new BadRequestException('Lista no válida.');
  }

  private exigirActor(actor: Actor) {
    if (!actor?.id) throw new ForbiddenException('Sesión requerida.');
    return actor;
  }

  private esGestor(actor: Actor) {
    return ROLES_GESTION.includes(actor?.cargo);
  }

  exigirGestor(actor: Actor) {
    this.exigirActor(actor);
    if (!this.esGestor(actor))
      throw new ForbiddenException(
        'Solo mantenimiento puede realizar esta acción.',
      );
  }

  private exigirDueno(actor: Actor, s: SolicitudServicio) {
    this.exigirActor(actor);
    if (s.solicitanteId !== actor.id)
      throw new ForbiddenException(
        'Solo el solicitante puede realizar esta acción.',
      );
  }

  private exigirVer(actor: Actor, s: SolicitudServicio) {
    this.exigirActor(actor);
    if (s.solicitanteId !== actor.id && !this.esGestor(actor))
      throw new ForbiddenException('No tiene acceso a esta solicitud.');
  }

  private dto(s: SolicitudServicio) {
    const adj = (a: SolicitudAdjunto) => ({
      id: a.id,
      nombre: a.nombre,
      tipo: a.tipo,
      tamano: a.tamano,
    });
    const ats = [...(s.atenciones ?? [])].sort((a, b) => a.id - b.id);
    return {
      id: s.id,
      numero: numeroSS(s.id),
      solicitante: {
        id: s.solicitanteId,
        nombre: s.solicitanteNombre,
        correo: s.solicitanteCorreo,
      },
      area: s.area,
      tipo: s.tipo,
      p1: s.p1,
      descripcion: s.descripcion,
      ubicacion: s.ubicacion,
      enlace: s.enlace ?? undefined,
      fechaSolicitud: s.fechaSolicitud,
      estado: s.estado,
      estadoAntesDePostergar: s.estadoPrevio ?? undefined,
      motivoAnulacion: s.motivoAnulacion ?? undefined,
      motivoPostergacion: s.motivoPostergacion ?? undefined,
      naturaleza: s.naturaleza ?? undefined,
      responsable: s.responsableNombre ?? undefined,
      responsableId: s.responsableId ?? undefined,
      editable: this.editable(s),
      adjuntos: (s.adjuntos ?? []).filter((a) => !a.atencionId).map(adj),
      atenciones: ats.map((a) => ({
        id: a.id,
        tipo: a.tipo,
        fechaInicio: a.fechaInicio,
        motivo: a.motivo ?? undefined,
        adjuntos: (s.adjuntos ?? [])
          .filter((x) => x.atencionId === a.id)
          .map(adj),
        estadoReapertura: a.estadoReapertura ?? undefined,
        motivoRechazo: a.motivoRechazo ?? undefined,
        fechaEvaluacion: a.fechaEvaluacion ?? undefined,
        p2: a.p2 ?? undefined,
        diasEstimados: a.diasEstimados ?? undefined,
        otId: a.otId ?? undefined,
        trabajoRealizado: a.trabajoRealizado ?? undefined,
        fechaConclusion: a.fechaConclusion ?? undefined,
        fechaCierre: a.fechaCierre ?? undefined,
        cierreForzado: a.cierreForzado,
        calificacion: a.calificacion ?? undefined,
        comentarioCierre: a.comentarioCierre ?? undefined,
      })),
      eventos: [...(s.eventos ?? [])]
        .sort((a, b) => a.id - b.id)
        .map((e) => ({
          id: e.id,
          fecha: e.fecha,
          tipo: e.tipo,
          autor: e.autor,
          texto: e.texto,
        })),
    };
  }
}
