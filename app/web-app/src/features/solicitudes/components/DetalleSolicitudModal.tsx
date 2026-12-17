import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FaBan,
  FaCheck,
  FaCheckDouble,
  FaClipboardCheck,
  FaEdit,
  FaLink,
  FaPaperPlane,
  FaPause,
  FaPlay,
  FaPlus,
  FaRedo,
  FaStar,
  FaTools,
  FaUnlink,
  FaUserCheck,
} from 'react-icons/fa';
import {
  PrimaryButton,
  SecondaryButton,
} from '../../../shared/components/management/ManagementPage';
import {
  api,
  useCatalogo,
  useConfigCalificacion,
  useOtsDisponibles,
  useResponsables,
} from '../api';
import {
  atencionActual,
  clasificarPrioridad,
  DIA_MS,
  fechaLimite,
  fmtDuracion,
  fmtFecha,
  fmtFechaHora,
  labelCalificacion,
  labelP1,
  prioridadTotal,
  puedeReabrir,
  reaperturaSolicitada,
  semaforo,
  tiempos,
} from '../logic';
import {
  Adjunto,
  Atencion,
  CALIFICACIONES,
  NIVELES_PRIORIDAD,
  PRIORIDADES_MANTENIMIENTO,
  Solicitud,
} from '../types';
import { usePersonaActual } from '../usePersonaActual';
import { CatalogoModal } from './CatalogoModal';
import {
  AdjuntosInput,
  AdjuntosLista,
  Aviso,
  Campo,
  EstadoBadge,
  Historial,
  inputClass,
  inputStyle,
  Modal,
  SemaforoBadge,
} from './ui';

export type Accion =
  | 'evaluar'
  | 'anular'
  | 'anularPropia'
  | 'postergar'
  | 'asignarOt'
  | 'concluir'
  | 'editarTrabajo'
  | 'forzarCierre'
  | 'rechazarReapertura'
  | 'confirmar'
  | 'reabrir';

interface Boton {
  accion?: Accion;
  label: string;
  icono: React.ReactNode;
  principal?: boolean;
  onClick?: () => void;
}

export function DetalleSolicitudModal({
  solicitud: s,
  modo,
  accionInicial,
  onClose,
  onEditar,
}: {
  solicitud: Solicitud;
  modo: 'solicitante' | 'gestion';
  accionInicial?: Accion;
  onClose: () => void;
  /** Abre el formulario de edición (solicitante, antes de la evaluación). */
  onEditar?: () => void;
}) {
  const yo = usePersonaActual();
  const navigate = useNavigate();
  const [accion, setAccion] = useState<Accion | null>(accionInicial ?? null);
  const [mensaje, setMensaje] = useState('');
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const a = atencionActual(s);
  const pt = prioridadTotal(s);
  const limite = fechaLimite(s);
  const reapPendiente = reaperturaSolicitada(s);
  const esDueno = s.solicitante.id === yo?.id;

  const ejecutar = async (fn: () => Promise<unknown>, ok: string) => {
    setOcupado(true);
    setError(null);
    try {
      await fn();
      setAccion(null);
      setAviso(ok);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setOcupado(false);
    }
  };

  const enviarMensaje = () =>
    mensaje.trim() &&
    ejecutar(
      () => api.accion(s.id, 'mensaje', { texto: mensaje.trim() }),
      'Mensaje enviado.',
    ).then((ok) => ok && setMensaje(''));

  // Botones disponibles según el estado y quién mira la solicitud.
  const botones: Boton[] = [];
  if (modo === 'gestion') {
    if (s.estado === 'Recepcionado' && reapPendiente) {
      botones.push(
        {
          accion: 'evaluar',
          label: 'Aceptar reapertura',
          icono: <FaCheck />,
          principal: true,
        },
        { accion: 'rechazarReapertura', label: 'No aceptar', icono: <FaBan /> },
      );
    } else if (s.estado === 'Recepcionado') {
      botones.push(
        {
          accion: 'evaluar',
          label: 'Aceptar y evaluar',
          icono: <FaCheck />,
          principal: true,
        },
        { accion: 'anular', label: 'Rechazar (anular)', icono: <FaBan /> },
      );
    } else if (s.estado === 'Pendiente') {
      botones.push(
        {
          label: 'Crear OT',
          icono: <FaTools />,
          principal: true,
          onClick: () => navigate(`/ot?desdeSolicitud=${s.id}`),
        },
        {
          accion: 'asignarOt',
          label: 'Asignar a OT existente',
          icono: <FaLink />,
        },
        {
          accion: 'concluir',
          label: 'Concluir sin OT',
          icono: <FaClipboardCheck />,
        },
        { accion: 'postergar', label: 'Postergar', icono: <FaPause /> },
        {
          accion: 'evaluar',
          label: 'Editar evaluación',
          icono: <FaUserCheck />,
        },
        { accion: 'anular', label: 'Anular', icono: <FaBan /> },
      );
    } else if (s.estado === 'Programado') {
      botones.push(
        {
          accion: 'concluir',
          label: 'Concluir',
          icono: <FaClipboardCheck />,
          principal: true,
        },
        { accion: 'asignarOt', label: 'Cambiar OT', icono: <FaLink /> },
        {
          label: 'Quitar OT',
          icono: <FaUnlink />,
          onClick: () =>
            window.confirm(
              `¿Desvincular la OT #${a.otId}? La solicitud vuelve a Pendiente.`,
            ) &&
            ejecutar(() => api.accion(s.id, 'quitar-ot'), 'OT desvinculada.'),
        },
        { accion: 'postergar', label: 'Postergar', icono: <FaPause /> },
        {
          accion: 'evaluar',
          label: 'Editar evaluación',
          icono: <FaUserCheck />,
        },
        { accion: 'anular', label: 'Anular', icono: <FaBan /> },
      );
    } else if (s.estado === 'Postergado') {
      botones.push(
        {
          label: 'Reanudar',
          icono: <FaPlay />,
          principal: true,
          onClick: () =>
            ejecutar(
              () => api.accion(s.id, 'reanudar'),
              'Solicitud reanudada.',
            ),
        },
        { accion: 'concluir', label: 'Concluir', icono: <FaClipboardCheck /> },
        { accion: 'anular', label: 'Anular', icono: <FaBan /> },
      );
    } else if (s.estado === 'Concluido') {
      botones.push(
        {
          accion: 'forzarCierre',
          label: 'Forzar cierre',
          icono: <FaCheckDouble />,
        },
        {
          accion: 'editarTrabajo',
          label: 'Editar trabajo realizado',
          icono: <FaEdit />,
        },
      );
    } else if (s.estado === 'Cerrado') {
      botones.push({
        accion: 'editarTrabajo',
        label: 'Editar trabajo realizado',
        icono: <FaEdit />,
      });
    }
  } else if (esDueno) {
    if (s.editable) {
      if (onEditar)
        botones.push({ label: 'Editar', icono: <FaEdit />, onClick: onEditar });
      botones.push({
        accion: 'anularPropia',
        label: 'Anular mi solicitud',
        icono: <FaBan />,
      });
    }
    if (s.estado === 'Concluido')
      botones.push({
        accion: 'confirmar',
        label: 'Confirmar cierre conforme',
        icono: <FaCheckDouble />,
        principal: true,
      });
    if (puedeReabrir(s))
      botones.push({ accion: 'reabrir', label: 'Reabrir', icono: <FaRedo /> });
  }

  return (
    <Modal
      ancho="max-w-5xl"
      onClose={onClose}
      titulo={
        <span className="flex flex-wrap items-center gap-2">
          {s.numero}
          <EstadoBadge estado={s.estado} reapertura={reapPendiente} />
        </span>
      }
      subtitulo={<SemaforoBadge s={semaforo(s)} />}
    >
      <div className="grid lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 space-y-5">
          {aviso && <Aviso tono="success">{aviso}</Aviso>}
          {error && !accion && <Aviso tono="danger">{error}</Aviso>}
          {s.estado === 'Concluido' &&
            modo === 'solicitante' &&
            esDueno &&
            !accion && (
              <Aviso tono="warning">
                Mantenimiento marcó esta solicitud como concluida. Confirme el
                cierre conforme si el trabajo quedó bien, o solicite la
                reapertura.
              </Aviso>
            )}

          {botones.length > 0 && !accion && (
            <div className="flex flex-wrap gap-2">
              {botones.map((b) => {
                const Btn = b.principal ? PrimaryButton : SecondaryButton;
                return (
                  <Btn
                    key={b.label}
                    disabled={ocupado}
                    onClick={
                      b.onClick ??
                      (() => {
                        setAviso(null);
                        setError(null);
                        setAccion(b.accion ?? null);
                      })
                    }
                  >
                    {b.icono} {b.label}
                  </Btn>
                );
              })}
            </div>
          )}

          {accion && (
            <PanelAccion
              accion={accion}
              s={s}
              ocupado={ocupado}
              error={error}
              ejecutar={ejecutar}
              onCancel={() => {
                setAccion(null);
                setError(null);
              }}
            />
          )}

          <Seccion titulo="Solicitante">
            <Dato label="Nombre" valor={s.solicitante.nombre} />
            <Dato label="Correo" valor={s.solicitante.correo} />
            <Dato label="Área" valor={s.area} />
            <Dato label="Enviada" valor={fmtFechaHora(s.fechaSolicitud)} />
          </Seccion>

          <Seccion titulo="Solicitud">
            <Dato label="Tipo" valor={s.tipo} />
            <Dato
              label="Impacto (según el solicitante)"
              valor={`${labelP1(s.p1)} (${s.p1})`}
            />
            <Dato label="Ubicación / equipo" valor={s.ubicacion} ancho />
            <Dato label="Descripción" valor={s.descripcion} ancho />
            {(s.adjuntos.length > 0 || s.enlace) && (
              <div className="sm:col-span-2 space-y-2">
                <AdjuntosLista adjuntos={s.adjuntos} />
                {s.enlace && (
                  <a
                    href={s.enlace}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-sm underline break-all"
                    style={{ color: 'var(--badge-info)' }}
                  >
                    <FaLink /> {s.enlace}
                  </a>
                )}
              </div>
            )}
          </Seccion>

          <Seccion titulo="Atención de mantenimiento">
            <Dato label="Naturaleza" valor={s.naturaleza} />
            <Dato label="Responsable" valor={s.responsable} />
            <Dato
              label="Criticidad del activo"
              valor={a.p2 ? String(a.p2) : undefined}
            />
            <Dato
              label="Prioridad"
              valor={
                pt
                  ? `${pt.clase} (impacto ${s.p1} × criticidad ${a.p2} = ${pt.p})`
                  : undefined
              }
            />
            <Dato
              label="Plazo"
              valor={
                a.diasEstimados
                  ? `${a.diasEstimados} días · hasta ${fmtFecha(limite?.toISOString())}`
                  : undefined
              }
            />
            <Dato
              label="Orden de trabajo"
              valor={
                s.atenciones
                  .map((x) => (x.otId ? `#${x.otId}` : ''))
                  .filter(Boolean)
                  .join(', ') || undefined
              }
            />
            {s.motivoPostergacion && (
              <Dato
                label="Motivo de postergación"
                valor={s.motivoPostergacion}
                ancho
              />
            )}
            {s.motivoAnulacion && (
              <Dato
                label="Motivo de anulación"
                valor={s.motivoAnulacion}
                ancho
              />
            )}
            <Dato
              label="Trabajo realizado"
              valor={s.atenciones[0].trabajoRealizado}
              ancho
            />
            {s.atenciones[0].fechaCierre && (
              <Dato label="Cierre" valor={textoCierre(s.atenciones[0])} ancho />
            )}
          </Seccion>

          <Tiempos a={s.atenciones[0]} titulo="Tiempos" />

          {s.atenciones.slice(1).map((r, i) => (
            <React.Fragment key={r.id}>
              <Seccion titulo={`Reapertura ${i + 1}`}>
                <Dato label="Fecha" valor={fmtFechaHora(r.fechaInicio)} />
                <Dato
                  label="Estado"
                  valor={
                    {
                      solicitada: 'Por evaluar',
                      aceptada: 'Aceptada',
                      rechazada: 'No aceptada',
                    }[r.estadoReapertura ?? 'solicitada']
                  }
                />
                <Dato label="Motivo" valor={r.motivo} ancho />
                {r.motivoRechazo && (
                  <Dato
                    label="Motivo de no aceptación"
                    valor={r.motivoRechazo}
                    ancho
                  />
                )}
                {r.adjuntos && r.adjuntos.length > 0 && (
                  <div className="sm:col-span-2">
                    <AdjuntosLista adjuntos={r.adjuntos} />
                  </div>
                )}
                {r.otId && (
                  <Dato label="Orden de trabajo" valor={`#${r.otId}`} />
                )}
                <Dato label="Re-atención" valor={r.trabajoRealizado} ancho />
                {r.fechaCierre && (
                  <Dato label="Cierre" valor={textoCierre(r)} ancho />
                )}
              </Seccion>
              {r.estadoReapertura !== 'rechazada' && (
                <Tiempos a={r} titulo={`Tiempos de la reapertura ${i + 1}`} />
              )}
            </React.Fragment>
          ))}
        </div>

        <div className="lg:col-span-2 space-y-4">
          <h3
            className="text-xs font-semibold uppercase tracking-wide"
            style={{ color: 'var(--app-text-muted)' }}
          >
            Historial y mensajes
          </h3>
          {s.estado !== 'Anulado' && (
            <div className="flex gap-2">
              <input
                className={inputClass}
                style={inputStyle}
                maxLength={2000}
                placeholder={
                  modo === 'gestion'
                    ? 'Mensaje al solicitante...'
                    : 'Mensaje a mantenimiento...'
                }
                value={mensaje}
                onChange={(e) => setMensaje(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && enviarMensaje()}
              />
              <PrimaryButton
                disabled={!mensaje.trim() || ocupado}
                onClick={enviarMensaje}
                aria-label="Enviar mensaje"
              >
                <FaPaperPlane />
              </PrimaryButton>
            </div>
          )}
          <Historial eventos={s.eventos} />
        </div>
      </div>
    </Modal>
  );
}

const textoCierre = (a: Atencion) =>
  a.cierreForzado
    ? `Forzado por mantenimiento el ${fmtFechaHora(a.fechaCierre)}`
    : `Conforme, confirmado el ${fmtFechaHora(a.fechaCierre)}${a.calificacion ? ` · ${labelCalificacion(a.calificacion)}` : ''}${a.comentarioCierre ? ` · "${a.comentarioCierre}"` : ''}`;

/** Los tres tiempos del proceso; los que siguen corriendo se marcan "en curso". */
function Tiempos({ a, titulo }: { a: Atencion; titulo: string }) {
  const fin = tiempos(a);
  const enCurso = tiempos(a, new Date());
  const fila = (
    label: string,
    ayuda: string,
    final: number | null,
    curso: number | null,
  ) => (
    <div
      className="rounded-lg px-3 py-2"
      style={{ background: 'var(--app-surface-alt)' }}
    >
      <div className="text-xs" style={{ color: 'var(--app-text-muted)' }}>
        {label}
      </div>
      <div className="text-sm font-semibold">
        {final !== null ? (
          fmtDuracion(final)
        ) : curso !== null ? (
          <span style={{ color: 'var(--badge-warning)' }}>
            {fmtDuracion(curso)} (en curso)
          </span>
        ) : (
          '—'
        )}
      </div>
      <div className="text-[11px]" style={{ color: 'var(--app-text-subtle)' }}>
        {ayuda}
      </div>
    </div>
  );
  return (
    <section
      className="rounded-xl border p-4"
      style={{ borderColor: 'var(--app-border-soft)' }}
    >
      <h3
        className="text-xs font-semibold uppercase tracking-wide mb-3"
        style={{ color: 'var(--app-text-muted)' }}
      >
        {titulo}
      </h3>
      <div className="grid sm:grid-cols-3 gap-2">
        {fila(
          'Respuesta',
          'Envío → aceptación o rechazo',
          fin.respuesta,
          a.fechaEvaluacion ? null : enCurso.respuesta,
        )}
        {fila(
          'Atención',
          'Aceptación → conclusión',
          fin.atencion,
          a.fechaConclusion || !a.fechaEvaluacion ? null : enCurso.atencion,
        )}
        {fila(
          'Cierre del solicitante',
          'Conclusión → cierre conforme',
          fin.cierre,
          a.fechaCierre || !a.fechaConclusion ? null : enCurso.cierre,
        )}
      </div>
    </section>
  );
}

function Seccion({
  titulo,
  children,
}: {
  titulo: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className="rounded-xl border p-4"
      style={{ borderColor: 'var(--app-border-soft)' }}
    >
      <h3
        className="text-xs font-semibold uppercase tracking-wide mb-3"
        style={{ color: 'var(--app-text-muted)' }}
      >
        {titulo}
      </h3>
      <dl className="grid sm:grid-cols-2 gap-x-4 gap-y-2">{children}</dl>
    </section>
  );
}

function Dato({
  label,
  valor,
  ancho,
}: {
  label: string;
  valor?: string;
  ancho?: boolean;
}) {
  return (
    <div className={ancho ? 'sm:col-span-2' : ''}>
      <dt className="text-xs" style={{ color: 'var(--app-text-muted)' }}>
        {label}
      </dt>
      <dd className="text-sm whitespace-pre-line break-words">
        {valor || <span style={{ color: 'var(--app-text-subtle)' }}>—</span>}
      </dd>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Formularios de cada acción
// ---------------------------------------------------------------------------

function PanelAccion({
  accion,
  s,
  ocupado,
  error,
  ejecutar,
  onCancel,
}: {
  accion: Accion;
  s: Solicitud;
  ocupado: boolean;
  error: string | null;
  ejecutar: (fn: () => Promise<unknown>, ok: string) => Promise<boolean>;
  onCancel: () => void;
}) {
  const a = atencionActual(s);
  const evaluandoReapertura = a.estadoReapertura === 'solicitada';
  const naturalezas = useCatalogo('naturaleza');
  const responsables = useResponsables();
  const { datos: configCalificacion } = useConfigCalificacion();
  const calificacionObligatoria = !!configCalificacion?.vigente;
  const [verNaturalezas, setVerNaturalezas] = useState(false);
  const [naturaleza, setNaturaleza] = useState(s.naturaleza ?? '');
  const [responsableId, setResponsableId] = useState<number | ''>(
    s.responsableId ?? '',
  );
  const [p2, setP2] = useState<1 | 2 | 3 | null>(
    evaluandoReapertura ? null : (a.p2 ?? null),
  );
  const [dias, setDias] = useState<number | ''>(
    evaluandoReapertura ? '' : (a.diasEstimados ?? ''),
  );
  const [texto, setTexto] = useState(
    accion === 'editarTrabajo' ? (a.trabajoRealizado ?? '') : '',
  );
  const [mensaje, setMensaje] = useState('');
  const [calificacion, setCalificacion] = useState<number | undefined>();
  const [crearNueva, setCrearNueva] = useState(true);
  const [adjuntos, setAdjuntos] = useState<Adjunto[]>([]);
  const [otId, setOtId] = useState<number | ''>('');

  const clase = p2 ? clasificarPrioridad(s.p1 * p2) : null;
  const diasEfectivos = dias === '' ? clase?.diasMaximos : dias;

  let titulo = '';
  let contenido: React.ReactNode = null;
  let valido = true;
  let ejecutarAccion = () => {};
  let textoBoton = 'Guardar';

  switch (accion) {
    case 'evaluar': {
      const primera = s.estado === 'Recepcionado';
      titulo = evaluandoReapertura
        ? 'Aceptar reapertura'
        : primera
          ? 'Aceptar y evaluar la solicitud'
          : 'Editar evaluación';
      valido =
        !!naturaleza &&
        !!responsableId &&
        !!p2 &&
        !!diasEfectivos &&
        diasEfectivos >= 1 &&
        !!clase &&
        diasEfectivos <= clase.diasMaximos;
      textoBoton = primera ? 'Aceptar' : 'Guardar';
      ejecutarAccion = () =>
        void ejecutar(
          () =>
            api.accion(s.id, 'aceptar', {
              naturaleza,
              responsableId,
              p2,
              diasEstimados: diasEfectivos,
              mensaje: mensaje.trim() || undefined,
            }),
          primera
            ? 'Solicitud aceptada. Se notificó al solicitante con el plazo estimado.'
            : 'Evaluación actualizada.',
        );
      contenido = (
        <>
          <div className="grid sm:grid-cols-2 gap-3">
            <Campo label="Naturaleza" requerido>
              <div className="flex gap-1">
                <select
                  className={inputClass}
                  style={inputStyle}
                  value={naturaleza}
                  onChange={(e) => setNaturaleza(e.target.value)}
                >
                  <option value="">Seleccione...</option>
                  {naturalezas.datos.map((n) => (
                    <option key={n.id}>{n.nombre}</option>
                  ))}
                </select>
                <button
                  type="button"
                  title="Administrar naturalezas"
                  aria-label="Administrar naturalezas"
                  onClick={() => setVerNaturalezas(true)}
                  className="px-3 rounded-lg border shrink-0 hover:bg-[var(--app-surface-alt)]"
                  style={{
                    borderColor: 'var(--app-border)',
                    color: 'var(--app-brand-accent)',
                  }}
                >
                  <FaPlus />
                </button>
              </div>
            </Campo>
            <Campo label="Responsable de atención" requerido>
              <select
                className={inputClass}
                style={inputStyle}
                value={responsableId}
                onChange={(e) =>
                  setResponsableId(e.target.value ? Number(e.target.value) : '')
                }
              >
                <option value="">
                  {responsables.cargando ? 'Cargando...' : 'Seleccione...'}
                </option>
                {responsables.datos.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nombre} (
                    {r.cargo === 'jefe-mantenimiento'
                      ? 'Jefe de Mantenimiento'
                      : 'Supervisor'}
                    )
                  </option>
                ))}
              </select>
            </Campo>
          </div>
          {!responsables.cargando && responsables.datos.length === 0 && (
            <Aviso tono="warning">
              No hay usuarios activos con rol Supervisor o Jefe de
              Mantenimiento.
            </Aviso>
          )}
          <fieldset>
            <legend
              className="block text-sm font-medium mb-1"
              style={{ color: 'var(--app-brand-text)' }}
            >
              Criticidad del activo{' '}
              <span style={{ color: 'var(--badge-danger)' }}>*</span>
            </legend>
            <p
              className="text-xs mb-2"
              style={{ color: 'var(--app-text-muted)' }}
            >
              Nivel de importancia del activo en el negocio. Impacto indicado
              por el solicitante:{' '}
              <strong>
                {labelP1(s.p1)} ({s.p1})
              </strong>
              .
            </p>
            <div className="space-y-1.5">
              {PRIORIDADES_MANTENIMIENTO.map((p) => (
                <label
                  key={p.valor}
                  className="flex items-start gap-2 text-sm cursor-pointer rounded-lg border px-3 py-2"
                  style={{
                    borderColor:
                      p2 === p.valor ? '#FBAF11' : 'var(--app-border-soft)',
                    background:
                      p2 === p.valor ? 'var(--app-accent-soft)' : 'transparent',
                  }}
                >
                  <input
                    type="radio"
                    name="p2"
                    checked={p2 === p.valor}
                    onChange={() => {
                      setP2(p.valor);
                      setDias('');
                    }}
                    className="mt-1"
                  />
                  <span className="flex gap-2">
                    <strong>{p.valor}</strong>
                    <span>
                      {p.criterios.map((c) => (
                        <span key={c} className="block">
                          • {c}
                        </span>
                      ))}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {clase && (
            <Aviso
              tono={
                clase.nivel === 1
                  ? 'danger'
                  : clase.nivel === 2
                    ? 'warning'
                    : 'info'
              }
            >
              Prioridad = impacto ({labelP1(s.p1)} = {s.p1}) × criticidad ({p2})
              = <strong>{s.p1 * p2!}</strong> →{' '}
              <strong>Prioridad {clase.clase}</strong>: atención en 1 a{' '}
              {clase.diasMaximos} días.
            </Aviso>
          )}
          <TablaPrioridad actual={clase?.nivel} />
          <Campo
            label="Tiempo aproximado de atención (días)"
            requerido
            ayuda={
              clase
                ? `Contados desde ${a.tipo === 'reapertura' ? 'la reapertura' : 'el envío'} (${fmtFecha(a.fechaInicio)}). Máximo ${clase.diasMaximos} días; fecha límite ${diasEfectivos ? fmtFecha(new Date(new Date(a.fechaInicio).getTime() + diasEfectivos * DIA_MS).toISOString()) : '—'}.`
                : 'Elija primero la criticidad del activo.'
            }
          >
            <input
              type="number"
              min={1}
              max={clase?.diasMaximos}
              className={inputClass}
              style={inputStyle}
              disabled={!clase}
              value={dias === '' ? (clase?.diasMaximos ?? '') : dias}
              onChange={(e) =>
                setDias(e.target.value === '' ? '' : Number(e.target.value))
              }
            />
          </Campo>
          <Campo
            label="Mensaje adicional al solicitante (opcional)"
            ayuda={
              primera
                ? `Se envía automáticamente: "Su solicitud ha sido aceptada. Tiempo aproximado de atención: ${diasEfectivos ?? '__'} días."`
                : undefined
            }
          >
            <textarea
              rows={2}
              className={inputClass}
              style={inputStyle}
              value={mensaje}
              onChange={(e) => setMensaje(e.target.value)}
            />
          </Campo>
          {verNaturalezas && (
            <CatalogoModal
              tipo="naturaleza"
              onClose={() => setVerNaturalezas(false)}
            />
          )}
        </>
      );
      break;
    }
    case 'anular':
    case 'anularPropia':
    case 'postergar':
    case 'forzarCierre': {
      const cfg = {
        anular: {
          t:
            s.estado === 'Recepcionado'
              ? 'Rechazar la solicitud'
              : 'Anular la solicitud',
          b: s.estado === 'Recepcionado' ? 'Rechazar' : 'Anular',
          r: 'anular',
        },
        anularPropia: {
          t: 'Anular mi solicitud',
          b: 'Anular',
          r: 'anular-propia',
        },
        postergar: {
          t: 'Postergar la solicitud',
          b: 'Postergar',
          r: 'postergar',
        },
        forzarCierre: {
          t: 'Forzar el cierre',
          b: 'Cerrar',
          r: 'forzar-cierre',
        },
      }[accion];
      titulo = cfg.t;
      textoBoton = cfg.b;
      valido = !!texto.trim();
      ejecutarAccion = () =>
        void ejecutar(
          () => api.accion(s.id, cfg.r, { motivo: texto.trim() }),
          `${cfg.t}: hecho.`,
        );
      contenido = (
        <Campo
          label="Motivo"
          requerido
          ayuda={
            accion === 'anularPropia' ? undefined : 'Se envía al solicitante.'
          }
        >
          <textarea
            rows={2}
            className={inputClass}
            style={inputStyle}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
        </Campo>
      );
      break;
    }
    case 'asignarOt':
      titulo = 'Asignar a una OT existente';
      textoBoton = 'Asignar';
      valido = !!otId;
      ejecutarAccion = () =>
        void ejecutar(
          () => api.accion(s.id, 'asignar-ot', { otId }),
          `Solicitud asignada a la OT #${otId}.`,
        );
      contenido = (
        <SelectorOt valor={otId} onChange={setOtId} actual={a.otId} />
      );
      break;
    case 'concluir':
    case 'editarTrabajo':
      titulo =
        accion === 'editarTrabajo'
          ? 'Editar el trabajo realizado'
          : 'Concluir la solicitud';
      valido = !!texto.trim();
      textoBoton = accion === 'editarTrabajo' ? 'Guardar' : 'Concluir';
      ejecutarAccion = () =>
        void ejecutar(
          () =>
            accion === 'editarTrabajo'
              ? api.accion(s.id, 'editar-trabajo', { trabajo: texto.trim() })
              : api.accion(s.id, 'concluir', {
                  trabajo: texto.trim(),
                  mensaje: mensaje.trim() || undefined,
                }),
          accion === 'editarTrabajo'
            ? 'Trabajo realizado actualizado.'
            : 'Solicitud concluida. Se notificó al solicitante para que confirme el cierre.',
        );
      contenido = (
        <>
          {accion === 'concluir' && a.otId && (
            <Aviso tono="info">
              Esta solicitud está en la OT #{a.otId}: al{' '}
              <strong>cerrar la OT</strong> se concluye sola con el trabajo
              registrado. Use esta opción solo si la quiere concluir antes.
            </Aviso>
          )}
          <Campo
            label={
              a.tipo === 'reapertura'
                ? 'Descripción de la re-atención'
                : 'Trabajo realizado'
            }
            requerido
          >
            <textarea
              rows={4}
              maxLength={5000}
              className={inputClass}
              style={inputStyle}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
            />
          </Campo>
          {accion === 'concluir' && (
            <Campo
              label="Mensaje al solicitante (opcional)"
              ayuda='Se envía automáticamente: "Su solicitud ha sido concluida".'
            >
              <textarea
                rows={2}
                className={inputClass}
                style={inputStyle}
                value={mensaje}
                onChange={(e) => setMensaje(e.target.value)}
              />
            </Campo>
          )}
        </>
      );
      break;
    case 'rechazarReapertura':
      titulo = 'No aceptar la reapertura';
      valido = !!texto.trim();
      textoBoton = 'Confirmar';
      ejecutarAccion = () =>
        void ejecutar(async () => {
          const r = await api.accion<{ nuevaNumero: string | null }>(
            s.id,
            'rechazar-reapertura',
            { motivo: texto.trim(), crearNueva },
          );
          if (r.nuevaNumero)
            window.alert(`Se creó la nueva solicitud ${r.nuevaNumero}.`);
        }, 'Reapertura no aceptada.');
      contenido = (
        <>
          <Campo label="Motivo" requerido ayuda="Se envía al solicitante.">
            <textarea
              rows={2}
              className={inputClass}
              style={inputStyle}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
            />
          </Campo>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={crearNueva}
              onChange={(e) => setCrearNueva(e.target.checked)}
              className="mt-1"
            />
            <span>
              Crear automáticamente una <strong>nueva solicitud</strong> con
              estos datos (en lugar de pedirle al solicitante que la llene de
              nuevo).
            </span>
          </label>
        </>
      );
      break;
    case 'confirmar':
      titulo = 'Confirmar cierre conforme';
      valido = !calificacionObligatoria || !!calificacion;
      textoBoton = 'Confirmar cierre conforme';
      ejecutarAccion = () =>
        void ejecutar(
          () =>
            api.accion(s.id, 'confirmar-cierre', {
              calificacion,
              comentario: texto.trim() || undefined,
            }),
          '¡Gracias! La solicitud quedó cerrada conforme.',
        );
      contenido = (
        <>
          <p className="text-sm">
            Al confirmar declara que el trabajo quedó <strong>conforme</strong>{' '}
            y la solicitud pasa a <strong>Cerrado</strong>. Si el problema
            persiste, cancele y use <strong>Reabrir</strong>.
          </p>
          <div>
            <span
              className="block text-sm font-medium mb-1"
              style={{ color: 'var(--app-brand-text)' }}
            >
              Calificación{' '}
              {calificacionObligatoria ? (
                <span style={{ color: 'var(--badge-danger)' }}>
                  (obligatoria) *
                </span>
              ) : (
                '(opcional)'
              )}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {CALIFICACIONES.map((c) => (
                <button
                  key={c.valor}
                  type="button"
                  onClick={() =>
                    setCalificacion(
                      calificacion === c.valor ? undefined : c.valor,
                    )
                  }
                  className="flex items-center gap-1 px-3 py-1.5 rounded-full border text-sm"
                  style={{
                    borderColor:
                      calificacion && calificacion >= c.valor
                        ? '#FBAF11'
                        : 'var(--app-border)',
                    background:
                      calificacion === c.valor
                        ? 'var(--app-accent-soft)'
                        : 'transparent',
                  }}
                >
                  <FaStar
                    style={{
                      color:
                        calificacion && calificacion >= c.valor
                          ? '#FBAF11'
                          : 'var(--app-text-subtle)',
                    }}
                  />{' '}
                  {c.label}
                </button>
              ))}
            </div>
          </div>
          <Campo label="Comentario (opcional)">
            <textarea
              rows={2}
              className={inputClass}
              style={inputStyle}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
            />
          </Campo>
        </>
      );
      break;
    case 'reabrir':
      titulo = 'Reabrir la solicitud';
      valido = !!texto.trim();
      textoBoton = 'Solicitar reapertura';
      ejecutarAccion = () =>
        void ejecutar(
          () => api.reabrir(s.id, texto.trim(), adjuntos),
          'Reapertura enviada a mantenimiento.',
        );
      contenido = (
        <>
          <p className="text-sm" style={{ color: 'var(--app-text-muted)' }}>
            Se reabre esta misma solicitud ({s.numero}); no hace falta llenar
            una nueva.
          </p>
          <Campo label="Motivo de la reapertura" requerido>
            <textarea
              rows={3}
              className={inputClass}
              style={inputStyle}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Describa brevemente qué sigue fallando."
            />
          </Campo>
          <Campo label="Archivos de referencia">
            <AdjuntosInput value={adjuntos} onChange={setAdjuntos} />
          </Campo>
        </>
      );
      break;
  }

  return (
    <div
      className="rounded-xl border-2 p-4 space-y-3"
      style={{ borderColor: '#FBAF11', background: 'var(--app-surface-soft)' }}
    >
      <h3 className="font-semibold">{titulo}</h3>
      {contenido}
      {error && <Aviso tono="danger">{error}</Aviso>}
      <div className="flex justify-end gap-2 pt-1">
        <SecondaryButton onClick={onCancel} disabled={ocupado}>
          Cancelar
        </SecondaryButton>
        <PrimaryButton disabled={!valido || ocupado} onClick={ejecutarAccion}>
          {ocupado ? 'Guardando...' : textoBoton}
        </PrimaryButton>
      </div>
    </div>
  );
}

/** Tabla de referencia: PRIORIDAD = IMPACTO × CRITICIDAD → plazo. */
function TablaPrioridad({ actual }: { actual?: number }) {
  return (
    <table
      className="w-full text-xs rounded-lg overflow-hidden"
      style={{ border: '1px solid var(--app-border-soft)' }}
    >
      <thead
        style={{
          background: 'var(--app-head-bg)',
          color: 'var(--app-head-text)',
        }}
      >
        <tr>
          <th className="px-2 py-1.5 text-left">Prioridad</th>
          <th className="px-2 py-1.5 text-left">Impacto × Criticidad</th>
          <th className="px-2 py-1.5 text-left">Plazo de atención</th>
        </tr>
      </thead>
      <tbody>
        {NIVELES_PRIORIDAD.map((n) => (
          <tr
            key={n.nivel}
            style={{
              background:
                actual === n.nivel ? 'var(--app-accent-soft)' : undefined,
              fontWeight: actual === n.nivel ? 600 : undefined,
            }}
          >
            <td className="px-2 py-1">
              {n.nivel}: {n.clase}
            </td>
            <td className="px-2 py-1">{n.rango}</td>
            <td className="px-2 py-1">1 a {n.diasMaximos} días</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SelectorOt({
  valor,
  onChange,
  actual,
}: {
  valor: number | '';
  onChange: (v: number | '') => void;
  actual?: number;
}) {
  const { datos, cargando, error } = useOtsDisponibles();
  const [filtro, setFiltro] = useState('');
  const f = filtro.trim().toLowerCase().replace(/^#/, '');
  const lista = datos.filter(
    (o) =>
      o.id !== actual &&
      (!f ||
        String(o.id).startsWith(f) ||
        o.descripcionTarea?.toLowerCase().includes(f) ||
        o.maquina?.toLowerCase().includes(f)),
  );
  return (
    <div className="space-y-2">
      <input
        className={inputClass}
        style={inputStyle}
        placeholder="Buscar por N° de OT, descripción o máquina..."
        value={filtro}
        onChange={(e) => setFiltro(e.target.value)}
      />
      {error && <Aviso tono="danger">{error}</Aviso>}
      <ul
        className="max-h-60 overflow-y-auto rounded-lg border divide-y"
        style={{ borderColor: 'var(--app-border-soft)' }}
      >
        {cargando && <li className="px-3 py-2 text-sm">Cargando OTs...</li>}
        {!cargando && lista.length === 0 && (
          <li
            className="px-3 py-2 text-sm"
            style={{ color: 'var(--app-text-muted)' }}
          >
            No hay OTs abiertas que coincidan.
          </li>
        )}
        {lista.map((o) => (
          <li key={o.id} style={{ borderColor: 'var(--app-border-soft)' }}>
            <label
              className="flex items-start gap-2 px-3 py-2 cursor-pointer text-sm"
              style={{
                background:
                  valor === o.id ? 'var(--app-accent-soft)' : undefined,
              }}
            >
              <input
                type="radio"
                name="ot"
                checked={valor === o.id}
                onChange={() => onChange(o.id)}
                className="mt-1"
              />
              <span className="min-w-0">
                <strong>OT #{o.id}</strong> · {o.estado}
                {o.maquina ? ` · ${o.maquina}` : ''}
                <span
                  className="block text-xs truncate"
                  style={{ color: 'var(--app-text-muted)' }}
                >
                  {o.descripcionTarea}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <p className="text-xs" style={{ color: 'var(--app-text-muted)' }}>
        Solo se listan OTs no cerradas. Al cerrar la OT, la solicitud se
        concluye automáticamente. Para una OT nueva use &ldquo;Crear OT&rdquo;.
      </p>
    </div>
  );
}
