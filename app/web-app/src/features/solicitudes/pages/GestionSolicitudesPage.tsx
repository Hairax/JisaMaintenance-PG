import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  FaEnvelope,
  FaInbox,
  FaListUl,
  FaMapMarkerAlt,
  FaStar,
  FaUserLock,
} from 'react-icons/fa';
import {
  ManagementPage,
  SecondaryButton,
} from '../../../shared/components/management/ManagementPage';
import {
  Columna,
  ManagementTable,
} from '../../../shared/components/management/ManagementTable';
import { filtrarPorTexto } from '../../../shared/utils/search';
import {
  useCatalogo,
  useConfigCalificacion,
  useTodasSolicitudes,
} from '../api';
import { BloqueosModal } from '../components/BloqueosModal';
import { CalificacionModal } from '../components/CalificacionModal';
import { CatalogoModal } from '../components/CatalogoModal';
import { CorreosModal } from '../components/CorreosModal';
import { DetalleSolicitudModal } from '../components/DetalleSolicitudModal';
import {
  EstadoBadge,
  inputClass,
  inputStyle,
  SemaforoBadge,
} from '../components/ui';
import {
  atencionActual,
  ColorSemaforo,
  describirCalificacion,
  exportarSolicitudes,
  fmtDuracion,
  fmtFecha,
  labelP1,
  prioridadTotal,
  promedio,
  reaperturaSolicitada,
  semaforo,
  tiempos,
} from '../logic';
import { ESTADOS, Solicitud } from '../types';

type FiltroRapido =
  | 'todas'
  | 'porRevisar'
  | 'enAtencion'
  | 'vencidas'
  | 'porCerrar';
type Ventana =
  | 'area'
  | 'naturaleza'
  | 'bloqueos'
  | 'correos'
  | 'calificacion'
  | null;

const EN_ATENCION = ['Pendiente', 'Programado', 'Postergado'];

export function GestionSolicitudesPage() {
  const { datos: todas, cargando, error } = useTodasSolicitudes();
  const areas = useCatalogo('area');
  const { datos: configCalificacion } = useConfigCalificacion();
  const [params, setParams] = useSearchParams();
  const [busqueda, setBusqueda] = useState('');
  const [rapido, setRapido] = useState<FiltroRapido>('todas');
  const [estado, setEstado] = useState('');
  const [area, setArea] = useState('');
  const [color, setColor] = useState<ColorSemaforo | ''>('');
  const [abiertaId, setAbiertaId] = useState<number | null>(null);
  const [ventana, setVentana] = useState<Ventana>(null);

  useEffect(() => {
    const ver = params.get('ver');
    if (ver) setAbiertaId(Number(ver));
    if (params.toString()) setParams({}, { replace: true });
  }, [params, setParams]);

  const conSemaforo = useMemo(
    () => todas.map((s) => ({ s, sem: semaforo(s) })),
    [todas],
  );

  const abierta_ = (s: Solicitud) => !['Cerrado', 'Anulado'].includes(s.estado);
  const vencida = (s: Solicitud, c?: ColorSemaforo) =>
    abierta_(s) && c === 'rojo' && !atencionActual(s).fechaConclusion;
  const indicadores = {
    todas: todas.length,
    porRevisar: todas.filter((s) => s.estado === 'Recepcionado').length,
    enAtencion: todas.filter((s) => EN_ATENCION.includes(s.estado)).length,
    vencidas: conSemaforo.filter(({ s, sem }) => vencida(s, sem?.color)).length,
    porCerrar: todas.filter((s) => s.estado === 'Concluido').length,
  };
  const calificadas = todas.flatMap((s) =>
    s.atenciones.map((a) => a.calificacion).filter((c): c is number => !!c),
  );
  const promCalif = calificadas.length
    ? (calificadas.reduce((a, b) => a + b, 0) / calificadas.length).toFixed(1)
    : '—';
  const ts = todas.map((s) => tiempos(s.atenciones[0]));
  const promedios = [
    {
      label: 'Respuesta promedio',
      ayuda: 'envío → aceptación/rechazo',
      v: promedio(ts.map((t) => t.respuesta)),
    },
    {
      label: 'Atención promedio',
      ayuda: 'aceptación → conclusión',
      v: promedio(ts.map((t) => t.atencion)),
    },
    {
      label: 'Cierre promedio',
      ayuda: 'conclusión → cierre conforme',
      v: promedio(ts.map((t) => t.cierre)),
    },
  ];

  const filtradas = filtrarPorTexto(
    conSemaforo
      .filter(({ s, sem }) => {
        if (rapido === 'porRevisar' && s.estado !== 'Recepcionado')
          return false;
        if (rapido === 'enAtencion' && !EN_ATENCION.includes(s.estado))
          return false;
        if (rapido === 'vencidas' && !vencida(s, sem?.color)) return false;
        if (rapido === 'porCerrar' && s.estado !== 'Concluido') return false;
        if (estado && s.estado !== estado) return false;
        if (area && s.area !== area) return false;
        if (color && sem?.color !== color) return false;
        return true;
      })
      .map(({ s }) => s),
    busqueda,
    (s) => [
      s.numero,
      s.solicitante.nombre,
      s.area,
      s.tipo,
      s.descripcion,
      s.ubicacion,
      s.responsable,
      ...s.atenciones.map((a) => a.otId),
    ],
  );

  const abierta = abiertaId ? todas.find((s) => s.id === abiertaId) : undefined;

  const columnas: Columna<Solicitud>[] = [
    {
      header: 'Nro.',
      render: (s) => s.numero,
      className: 'font-semibold whitespace-nowrap',
    },
    {
      header: 'Solicitante',
      render: (s) => (
        <span>
          <span className="block font-medium">{s.solicitante.nombre}</span>
          <span
            className="block text-xs"
            style={{ color: 'var(--app-text-muted)' }}
          >
            {s.area}
          </span>
        </span>
      ),
    },
    {
      header: 'Descripción',
      render: (s) => <span className="line-clamp-2">{s.descripcion}</span>,
      className: 'hidden xl:table-cell',
    },
    {
      header: 'Fecha',
      render: (s) => fmtFecha(s.fechaSolicitud),
      className: 'whitespace-nowrap',
    },
    {
      header: 'Prioridad',
      render: (s) => {
        const pt = prioridadTotal(s);
        return pt ? (
          `${pt.clase} (${pt.p})`
        ) : (
          <span style={{ color: 'var(--app-text-muted)' }}>
            Sin evaluar · impacto {labelP1(s.p1)}
          </span>
        );
      },
    },
    {
      header: 'Responsable',
      render: (s) => s.responsable ?? '—',
      className: 'hidden xl:table-cell',
    },
    {
      header: 'Estado',
      render: (s) => (
        <EstadoBadge estado={s.estado} reapertura={reaperturaSolicitada(s)} />
      ),
    },
    { header: 'Plazo', render: (s) => <SemaforoBadge s={semaforo(s)} /> },
  ];

  const tarjetas: {
    clave: FiltroRapido;
    label: string;
    valor: number;
    color: string;
  }[] = [
    {
      clave: 'todas',
      label: 'Total',
      valor: indicadores.todas,
      color: 'var(--app-text)',
    },
    {
      clave: 'porRevisar',
      label: 'Por revisar',
      valor: indicadores.porRevisar,
      color: 'var(--badge-info)',
    },
    {
      clave: 'enAtencion',
      label: 'En atención',
      valor: indicadores.enAtencion,
      color: 'var(--badge-warning)',
    },
    {
      clave: 'vencidas',
      label: 'Vencidas',
      valor: indicadores.vencidas,
      color: 'var(--badge-danger)',
    },
    {
      clave: 'porCerrar',
      label: 'Esperando cierre',
      valor: indicadores.porCerrar,
      color: 'var(--badge-success)',
    },
  ];

  return (
    <>
      <ManagementPage
        title="Gestión de solicitudes"
        subtitle="Revise, priorice y atienda las solicitudes de servicio."
        icon={<FaInbox />}
        total={todas.length}
        resultados={filtradas.length}
        busqueda={busqueda}
        onBusquedaChange={setBusqueda}
        searchPlaceholder="Buscar por número, solicitante, área, responsable u OT..."
        onExport={() => exportarSolicitudes(filtradas)}
        extraActions={
          <>
            <SecondaryButton onClick={() => setVentana('bloqueos')}>
              <FaUserLock /> Bloqueos
            </SecondaryButton>
            <SecondaryButton onClick={() => setVentana('area')}>
              <FaMapMarkerAlt /> Áreas
            </SecondaryButton>
            <SecondaryButton onClick={() => setVentana('naturaleza')}>
              <FaListUl /> Naturalezas
            </SecondaryButton>
            <SecondaryButton
              onClick={() => setVentana('calificacion')}
              title={
                configCalificacion
                  ? `Calificación: ${describirCalificacion(configCalificacion)}`
                  : undefined
              }
            >
              <FaStar
                style={
                  configCalificacion?.vigente ? { color: '#FBAF11' } : undefined
                }
              />{' '}
              Calificación
              {configCalificacion?.vigente ? ' (obligatoria)' : ''}
            </SecondaryButton>
            <SecondaryButton onClick={() => setVentana('correos')}>
              <FaEnvelope /> Correos
            </SecondaryButton>
          </>
        }
      >
        <div className="px-4 pt-4 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {tarjetas.map((t) => (
              <button
                key={t.clave}
                type="button"
                onClick={() =>
                  setRapido(rapido === t.clave ? 'todas' : t.clave)
                }
                className="rounded-xl border px-3 py-2.5 text-left transition"
                style={{
                  borderColor:
                    rapido === t.clave && t.clave !== 'todas'
                      ? '#FBAF11'
                      : 'var(--app-border-soft)',
                  background:
                    rapido === t.clave && t.clave !== 'todas'
                      ? 'var(--app-accent-soft)'
                      : 'var(--app-surface-alt)',
                }}
                aria-pressed={rapido === t.clave}
              >
                <span
                  className="block text-2xl font-bold"
                  style={{ color: t.color }}
                >
                  {t.valor}
                </span>
                <span
                  className="block text-xs"
                  style={{ color: 'var(--app-text-muted)' }}
                >
                  {t.label}
                </span>
              </button>
            ))}
            <div
              className="rounded-xl border px-3 py-2.5"
              style={{
                borderColor: 'var(--app-border-soft)',
                background: 'var(--app-surface-alt)',
              }}
            >
              <span
                className="block text-2xl font-bold"
                style={{ color: '#FBAF11' }}
              >
                {promCalif}
              </span>
              <span
                className="block text-xs"
                style={{ color: 'var(--app-text-muted)' }}
              >
                Calificación promedio (1–5)
              </span>
            </div>
          </div>
          <div className="grid sm:grid-cols-3 gap-2">
            {promedios.map((p) => (
              <div
                key={p.label}
                className="rounded-xl border px-3 py-2"
                style={{ borderColor: 'var(--app-border-soft)' }}
              >
                <span
                  className="block text-xs"
                  style={{ color: 'var(--app-text-muted)' }}
                >
                  {p.label}
                </span>
                <span className="block text-lg font-semibold">
                  {p.v !== null ? fmtDuracion(p.v) : '—'}
                </span>
                <span
                  className="block text-[11px]"
                  style={{ color: 'var(--app-text-subtle)' }}
                >
                  {p.ayuda}
                </span>
              </div>
            ))}
          </div>
          <div className="grid sm:grid-cols-3 gap-2">
            <select
              className={inputClass}
              style={inputStyle}
              value={estado}
              onChange={(e) => setEstado(e.target.value)}
              aria-label="Filtrar por estado"
            >
              <option value="">Todos los estados</option>
              {ESTADOS.map((e) => (
                <option key={e}>{e}</option>
              ))}
            </select>
            <select
              className={inputClass}
              style={inputStyle}
              value={area}
              onChange={(e) => setArea(e.target.value)}
              aria-label="Filtrar por área"
            >
              <option value="">Todas las áreas</option>
              {areas.datos.map((a) => (
                <option key={a.id}>{a.nombre}</option>
              ))}
            </select>
            <select
              className={inputClass}
              style={inputStyle}
              value={color}
              onChange={(e) => setColor(e.target.value as ColorSemaforo | '')}
              aria-label="Filtrar por semáforo"
            >
              <option value="">Todo el semáforo</option>
              <option value="verde">🟢 En plazo</option>
              <option value="ambar">🟡 Por vencer</option>
              <option value="rojo">🔴 Vencidas / fuera de plazo</option>
              <option value="gris">⚪ Por evaluar</option>
            </select>
          </div>
        </div>
        <ManagementTable
          rows={filtradas}
          columns={columnas}
          onRowClick={(s) => setAbiertaId(s.id)}
          loading={cargando}
          error={error}
          emptyMessage="No hay solicitudes."
        />
      </ManagementPage>
      {abierta && (
        <DetalleSolicitudModal
          key={abierta.id}
          solicitud={abierta}
          modo="gestion"
          onClose={() => setAbiertaId(null)}
        />
      )}
      {(ventana === 'area' || ventana === 'naturaleza') && (
        <CatalogoModal tipo={ventana} onClose={() => setVentana(null)} />
      )}
      {ventana === 'bloqueos' && (
        <BloqueosModal onClose={() => setVentana(null)} />
      )}
      {ventana === 'calificacion' && (
        <CalificacionModal onClose={() => setVentana(null)} />
      )}
      {ventana === 'correos' && (
        <CorreosModal onClose={() => setVentana(null)} />
      )}
    </>
  );
}
