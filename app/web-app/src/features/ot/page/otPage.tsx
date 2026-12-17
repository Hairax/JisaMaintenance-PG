import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../shared/contexts/AuthContext';
import { api as apiSolicitudes } from '../../solicitudes/api';
import { Solicitud } from '../../solicitudes/types';
import { ManagementPage } from '../../../shared/components/management/ManagementPage';
import { FaClipboardList } from 'react-icons/fa';
import { filtrarPorTexto } from '../../../shared/utils/search';
import { useTheme } from '../../../shared/contexts/ThemeContext';
import { useOt } from '../hooks/useOt';
import { exportOtsToExcel } from '../functions/exportExcel';
import { OtTable } from '../components/otTable';
import { OtModal } from '../components/otModal';

export const colors = {
  brown: '#9E5533',
  beige: '#E1CD9B',
  gold: '#FBAF11',
  darkBg: '#1A1A1A',
  lightBg: '#E6E6E6',
  darkText: '#000000',
  lightText: '#FFFFFF',
};

export const OtPage: React.FC = () => {
  const { theme } = useTheme();
  const [busqueda, setBusqueda] = React.useState('');
  const navigate = useNavigate();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  // OT creada desde una Solicitud de Servicio (/ot?desdeSolicitud=ID): el
  // formulario se abre con los datos de la solicitud y, al guardar, la OT
  // queda vinculada y se vuelve a la solicitud.
  const [origen, setOrigen] = React.useState<Solicitud | null>(null);
  const [errorOrigen, setErrorOrigen] = React.useState<string | null>(null);
  const {
    state,
    handleOpenModal,
    handleCloseModal,
    handleInputChange,
    handleCreateOt,
    handleUpdateOt,
    handleDeleteClick,
    handleDeleteOt,
    tiposMantenimiento,
    centrosCosto,
    procesos,
    maquinas,
    tecnicos,
    departamentos,
    objetos,
    supervisores,
    subUnidades,
  } = useOt(
    origen
      ? {
          id: origen.id,
          autor: [user?.name, user?.lastName].filter(Boolean).join(' '),
          onCreada: () => {
            const id = origen.id;
            setOrigen(null);
            navigate(`/solicitudes/gestion?ver=${id}`);
          },
        }
      : null,
  );

  const desdeSolicitud = params.get('desdeSolicitud');
  React.useEffect(() => {
    if (!desdeSolicitud) return;
    setParams({}, { replace: true });
    apiSolicitudes
      .una(Number(desdeSolicitud))
      .then((s) => {
        setOrigen(s);
        const ahora = new Date();
        ahora.setMinutes(ahora.getMinutes() - ahora.getTimezoneOffset());
        handleOpenModal('create', null, {
          descripcionTarea: `[${s.numero}] ${s.descripcion}`,
          indicacionesEspeciales: `Ubicación: ${s.ubicacion}. Solicitante: ${s.solicitante.nombre} (${s.area}).`,
          tipoEjecucion: 'correctivo',
          supervisor_id: s.responsableId,
          fechaHora: ahora.toISOString().slice(0, 16),
          estado: 'Abierta',
        });
      })
      .catch((e: Error) => setErrorOrigen(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desdeSolicitud]);

  // Estilos de la página según el tema

  const filtrados = filtrarPorTexto(state.ots, busqueda, (o) => [
    o.descripcionTarea,
    o.indicacionesEspeciales,
    o.maquina?.name ?? o.maquina?.nombre,
    o.tipoOT?.nombre,
    o.costCenter?.name ?? o.centroCosto?.nombre,
    o.proceso?.name ?? o.proceso?.nombre,
    o.departamento?.nombre,
    o.objeto?.nombre,
    o.tipoEjecucion,
    o.estado,
  ]);

  return (
    <>
      <ManagementPage
        title="Órdenes de Trabajo"
        subtitle="Órdenes de mantenimiento registradas y su estado actual."
        icon={<FaClipboardList />}
        total={state.ots.length}
        resultados={filtrados.length}
        busqueda={busqueda}
        onBusquedaChange={setBusqueda}
        searchPlaceholder="Buscar por N° de OT, descripción, máquina, tipo, centro de costo, estado..."
        onExport={() => exportOtsToExcel(state.ots)}
        onAdd={() => handleOpenModal('create')}
        addLabel="Nueva OT"
      >
        {(origen || errorOrigen) && (
          <div
            className="mx-4 mt-4 px-4 py-3 rounded-lg text-sm border"
            style={{
              background: errorOrigen
                ? 'rgba(211,47,47,0.08)'
                : 'var(--app-accent-soft)',
              borderColor: errorOrigen
                ? 'rgba(211,47,47,0.35)'
                : 'rgba(251,175,17,0.5)',
            }}
          >
            {errorOrigen
              ? `No se pudo cargar la solicitud: ${errorOrigen}`
              : `Creando una OT desde la solicitud ${origen?.numero}. Complete los datos que faltan (tipo, centro de costo, proceso, máquina, objeto...). Al guardar, la solicitud queda vinculada a la OT.`}{' '}
            <button
              type="button"
              className="underline font-semibold"
              onClick={() => {
                const id = origen?.id;
                setOrigen(null);
                setErrorOrigen(null);
                handleCloseModal();
                if (id) navigate(`/solicitudes/gestion?ver=${id}`);
              }}
            >
              Volver a la solicitud
            </button>
          </div>
        )}
        <OtTable
          ots={filtrados}
          onViewOt={(ot) => handleOpenModal('view', ot)}
          loading={state.loading}
          error={state.error}
          tiposMantenimiento={tiposMantenimiento}
          centrosCosto={centrosCosto}
        />
      </ManagementPage>
      <OtModal
        isOpen={state.isModalOpen}
        mode={state.modalMode}
        selectedOT={state.selectedOT}
        formData={state.formData}
        theme={theme}
        showDeleteConfirm={state.showDeleteConfirm}
        deleteCountdown={state.deleteCountdown}
        canConfirmDelete={state.canConfirmDelete}
        loading={state.loading}
        onClose={handleCloseModal}
        onInputChange={handleInputChange}
        onCreateOt={handleCreateOt}
        onUpdateOt={handleUpdateOt}
        onDeleteClick={handleDeleteClick}
        onDelete={handleDeleteOt}
        onEditMode={() =>
          state.selectedOT && handleOpenModal('edit', state.selectedOT)
        }
        tiposMantenimiento={tiposMantenimiento}
        centrosCosto={centrosCosto}
        procesos={procesos}
        maquinas={maquinas}
        tecnicos={tecnicos}
        departamentos={departamentos}
        objetos={objetos}
        supervisores={supervisores}
        subUnidades={subUnidades}
      />
    </>
  );
};
