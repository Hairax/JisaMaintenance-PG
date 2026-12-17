import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FaClipboardList } from 'react-icons/fa';
import { ManagementPage } from '../../../shared/components/management/ManagementPage';
import {
  Columna,
  ManagementTable,
} from '../../../shared/components/management/ManagementTable';
import { filtrarPorTexto } from '../../../shared/utils/search';
import { useMiBloqueo, useMisSolicitudes } from '../api';
import {
  Accion,
  DetalleSolicitudModal,
} from '../components/DetalleSolicitudModal';
import { NuevaSolicitudModal } from '../components/NuevaSolicitudModal';
import { Aviso, EstadoBadge, SemaforoBadge } from '../components/ui';
import {
  atencionActual,
  fmtFecha,
  reaperturaSolicitada,
  semaforo,
} from '../logic';
import { DIAS_BLOQUEO_CIERRE, Solicitud } from '../types';
import { usePersonaActual } from '../usePersonaActual';

const haceDias = (d: number) => (d === 0 ? 'hoy' : `hace ${d} días`);

export function MisSolicitudesPage() {
  const yo = usePersonaActual();
  const { datos: mias, cargando, error } = useMisSolicitudes();
  const bloqueo = useMiBloqueo();
  const [params, setParams] = useSearchParams();
  const [busqueda, setBusqueda] = useState('');
  const [nueva, setNueva] = useState(false);
  const [editando, setEditando] = useState<number | null>(null);
  const [abierta, setAbierta] = useState<{
    id: number;
    accion?: Accion;
  } | null>(null);

  // Los enlaces del menú, de los correos y del aviso de cierre abren el modal.
  useEffect(() => {
    if (params.get('nueva') === '1') setNueva(true);
    const ver = params.get('ver');
    if (ver)
      setAbierta({
        id: Number(ver),
        accion: params.get('accion') === 'confirmar' ? 'confirmar' : undefined,
      });
    if (params.toString()) setParams({}, { replace: true });
  }, [params, setParams]);

  if (!yo) return null;

  const pendientes = bloqueo.datos?.pendientes ?? [];
  const bloqueado = !!bloqueo.datos?.bloqueado;
  const filtradas = filtrarPorTexto(mias, busqueda, (s) => [
    s.numero,
    s.tipo,
    s.area,
    s.descripcion,
    s.ubicacion,
    s.estado,
    ...s.atenciones.map((a) => a.otId),
  ]);
  const seleccionada = abierta
    ? mias.find((s) => s.id === abierta.id)
    : undefined;
  const aEditar = editando ? mias.find((s) => s.id === editando) : undefined;

  const columnas: Columna<Solicitud>[] = [
    {
      header: 'Nro.',
      render: (s) => s.numero,
      className: 'font-semibold whitespace-nowrap',
    },
    {
      header: 'Descripción',
      render: (s) => <span className="line-clamp-2">{s.descripcion}</span>,
    },
    {
      header: 'Fecha',
      render: (s) => fmtFecha(s.fechaSolicitud),
      className: 'whitespace-nowrap',
    },
    {
      header: 'Tipo',
      render: (s) => s.tipo,
      className: 'hidden lg:table-cell',
    },
    {
      header: 'Estado',
      render: (s) => (
        <EstadoBadge estado={s.estado} reapertura={reaperturaSolicitada(s)} />
      ),
    },
    { header: 'Plazo', render: (s) => <SemaforoBadge s={semaforo(s)} /> },
    {
      header: 'OT',
      render: (s) =>
        atencionActual(s).otId ? `#${atencionActual(s).otId}` : '—',
      className: 'hidden lg:table-cell',
    },
  ];

  return (
    <>
      <ManagementPage
        title="Mis solicitudes"
        subtitle="Solicitudes de servicio que usted envió a mantenimiento."
        icon={<FaClipboardList />}
        total={mias.length}
        resultados={filtradas.length}
        busqueda={busqueda}
        onBusquedaChange={setBusqueda}
        searchPlaceholder="Buscar por número, descripción, estado u OT..."
        onAdd={() => setNueva(true)}
        addLabel="Nueva solicitud"
      >
        {(pendientes.length > 0 || bloqueado) && (
          <div className="px-4 pt-4">
            <Aviso tono={bloqueado ? 'danger' : 'warning'}>
              {pendientes.length > 0 && (
                <strong>
                  Tiene {pendientes.length} solicitud(es) pendiente(s) de
                  cierre.{' '}
                </strong>
              )}
              {bloqueado
                ? bloqueo.datos?.motivo
                : `Confirme el cierre conforme o solicite la reapertura. Después de ${DIAS_BLOQUEO_CIERRE} días sin confirmar no podrá crear nuevas solicitudes.`}
              {pendientes.length > 0 && (
                <span className="flex flex-wrap gap-2 mt-2">
                  {pendientes.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="underline font-semibold"
                      onClick={() =>
                        setAbierta({ id: p.id, accion: 'confirmar' })
                      }
                    >
                      {p.numero} (concluida {haceDias(p.dias)})
                    </button>
                  ))}
                </span>
              )}
            </Aviso>
          </div>
        )}
        <ManagementTable
          rows={filtradas}
          columns={columnas}
          onRowClick={(s) => setAbierta({ id: s.id })}
          loading={cargando}
          error={error}
          emptyMessage='Todavía no envió solicitudes. Use "Nueva solicitud" para crear la primera.'
        />
      </ManagementPage>

      {(nueva || aEditar) && (
        <NuevaSolicitudModal
          yo={yo}
          bloqueo={bloqueo.datos}
          editar={aEditar}
          onClose={() => {
            setNueva(false);
            setEditando(null);
          }}
          onGuardada={(s) => {
            setNueva(false);
            setEditando(null);
            setAbierta({ id: s.id });
          }}
        />
      )}
      {seleccionada && !aEditar && (
        <DetalleSolicitudModal
          key={`${seleccionada.id}-${abierta?.accion ?? ''}`}
          solicitud={seleccionada}
          modo="solicitante"
          accionInicial={
            abierta?.accion && seleccionada.estado === 'Concluido'
              ? abierta.accion
              : undefined
          }
          onClose={() => setAbierta(null)}
          onEditar={() => setEditando(seleccionada.id)}
        />
      )}
    </>
  );
}
