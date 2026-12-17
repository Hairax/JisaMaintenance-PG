import { useState } from 'react';
import {
  PrimaryButton,
  SecondaryButton,
} from '../../../shared/components/management/ManagementPage';
import { api, useConfigCalificacion } from '../api';
import { describirCalificacion, fmtFechaHora } from '../logic';
import { ConfigCalificacion } from '../types';
import { Aviso, Campo, inputClass, inputStyle, Modal } from './ui';

type Modo = ConfigCalificacion['modo'];

const OPCIONES: { modo: Modo; titulo: string; detalle: string }[] = [
  {
    modo: 'opcional',
    titulo: 'Opcional',
    detalle: 'El solicitante puede confirmar el cierre sin calificar.',
  },
  {
    modo: 'rango',
    titulo: 'Obligatoria en un periodo',
    detalle: 'Se exige solo entre las fechas indicadas (inclusive).',
  },
  {
    modo: 'indefinido',
    titulo: 'Obligatoria indefinidamente',
    detalle: 'Se exige siempre, hasta que se vuelva a cambiar.',
  },
];

/**
 * Configura si la calificación del servicio es obligatoria al confirmar el
 * cierre conforme: opcional (por defecto), en un rango de fechas o siempre.
 */
export function CalificacionModal({ onClose }: { onClose: () => void }) {
  const { datos, cargando, error } = useConfigCalificacion();
  return (
    <Modal
      titulo="Calificación del servicio"
      subtitulo="Defina si el solicitante debe calificar el servicio para confirmar el cierre conforme."
      onClose={onClose}
    >
      {error ? (
        <Aviso tono="danger">{error}</Aviso>
      ) : cargando || !datos ? (
        <p className="text-sm">Cargando...</p>
      ) : (
        <Formulario actual={datos} onClose={onClose} />
      )}
    </Modal>
  );
}

function Formulario({
  actual,
  onClose,
}: {
  actual: ConfigCalificacion;
  onClose: () => void;
}) {
  const [modo, setModo] = useState<Modo>(actual.modo);
  const [desde, setDesde] = useState(actual.desde ?? actual.hoy);
  const [hasta, setHasta] = useState(actual.hasta ?? '');
  const [guardando, setGuardando] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const rangoValido =
    !!desde && !!hasta && desde <= hasta && hasta >= actual.hoy;
  const valido = modo !== 'rango' || rangoValido;

  const guardar = async () => {
    setGuardando(true);
    setErr(null);
    try {
      await api.fijarConfigCalificacion(
        modo === 'rango' ? { modo, desde, hasta } : { modo },
      );
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-4">
      <Aviso tono={actual.vigente ? 'warning' : 'info'}>
        Estado actual: <strong>{describirCalificacion(actual)}</strong>
        {actual.autor && actual.actualizado && (
          <span className="block text-xs mt-1 opacity-80">
            Último cambio: {actual.autor}, {fmtFechaHora(actual.actualizado)}
          </span>
        )}
      </Aviso>

      <div className="grid gap-2">
        {OPCIONES.map((o) => (
          <label
            key={o.modo}
            className="flex items-start gap-3 p-3 rounded-xl border cursor-pointer"
            style={{
              borderColor: modo === o.modo ? '#FBAF11' : 'var(--app-border)',
              background:
                modo === o.modo ? 'var(--app-accent-soft)' : 'transparent',
            }}
          >
            <input
              type="radio"
              name="modo-calificacion"
              checked={modo === o.modo}
              onChange={() => setModo(o.modo)}
              className="mt-1"
            />
            <span>
              <span className="block text-sm font-semibold">{o.titulo}</span>
              <span
                className="block text-xs"
                style={{ color: 'var(--app-text-subtle)' }}
              >
                {o.detalle}
              </span>
            </span>
          </label>
        ))}
      </div>

      {modo === 'rango' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Campo label="Desde" requerido>
            <input
              type="date"
              className={inputClass}
              style={inputStyle}
              value={desde}
              onChange={(e) => setDesde(e.target.value)}
            />
          </Campo>
          <Campo label="Hasta" requerido>
            <input
              type="date"
              className={inputClass}
              style={inputStyle}
              value={hasta}
              min={desde || actual.hoy}
              onChange={(e) => setHasta(e.target.value)}
            />
          </Campo>
          {!rangoValido && (desde || hasta) && (
            <div className="sm:col-span-2">
              <Aviso tono="warning">
                Indique ambas fechas; el fin no puede ser anterior al inicio ni
                a hoy.
              </Aviso>
            </div>
          )}
        </div>
      )}

      {err && <Aviso tono="danger">{err}</Aviso>}

      <div className="flex justify-end gap-2 pt-1">
        <SecondaryButton onClick={onClose}>Cancelar</SecondaryButton>
        <PrimaryButton
          onClick={() => void guardar()}
          disabled={!valido || guardando}
        >
          {guardando ? 'Guardando...' : 'Guardar'}
        </PrimaryButton>
      </div>
    </div>
  );
}
