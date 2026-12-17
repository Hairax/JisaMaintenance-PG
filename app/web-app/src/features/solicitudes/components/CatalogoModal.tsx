import { useState } from 'react';
import { FaCheck, FaPen, FaPlus, FaTimes, FaTrash } from 'react-icons/fa';
import { PrimaryButton } from '../../../shared/components/management/ManagementPage';
import { api, useCatalogo } from '../api';
import { Aviso, inputClass, inputStyle, Modal } from './ui';

const TITULOS = {
  area: { plural: 'Áreas solicitantes', ejemplo: 'Ej: Logística' },
  naturaleza: { plural: 'Naturalezas', ejemplo: 'Ej: Correctiva' },
};

/**
 * Lista editable (áreas o naturalezas), como el popup de unidades de medida
 * de Repuestos. Las solicitudes guardan el nombre como texto: renombrar o
 * eliminar no altera las solicitudes ya registradas.
 */
export function CatalogoModal({
  tipo,
  onClose,
}: {
  tipo: 'area' | 'naturaleza';
  onClose: () => void;
}) {
  const { datos, cargando, error: errorCarga } = useCatalogo(tipo);
  const [nuevo, setNuevo] = useState('');
  const [editando, setEditando] = useState<{
    id: number;
    nombre: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const ejecutar = async (accion: () => Promise<unknown>) => {
    setOcupado(true);
    setError(null);
    try {
      await accion();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setOcupado(false);
    }
  };

  const agregar = async () => {
    if (!nuevo.trim()) return;
    if (await ejecutar(() => api.crearCatalogo(tipo, nuevo.trim())))
      setNuevo('');
  };

  const guardarEdicion = async () => {
    if (!editando?.nombre.trim()) return;
    const { id, nombre } = editando;
    if (await ejecutar(() => api.actualizarCatalogo(id, nombre.trim())))
      setEditando(null);
  };

  return (
    <Modal
      ancho="max-w-md"
      titulo={TITULOS[tipo].plural}
      subtitulo="Opciones que se muestran al registrar y evaluar solicitudes."
      onClose={onClose}
    >
      <div className="space-y-3">
        <div className="flex gap-2">
          <input
            className={inputClass}
            style={inputStyle}
            placeholder={TITULOS[tipo].ejemplo}
            maxLength={100}
            value={nuevo}
            onChange={(e) => setNuevo(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && agregar()}
          />
          <PrimaryButton onClick={agregar} disabled={!nuevo.trim() || ocupado}>
            <FaPlus /> Agregar
          </PrimaryButton>
        </div>
        {(error || errorCarga) && (
          <Aviso tono="danger">{error || errorCarga}</Aviso>
        )}
        <ul
          className="rounded-lg border divide-y max-h-[50vh] overflow-y-auto"
          style={{ borderColor: 'var(--app-border-soft)' }}
        >
          {cargando && (
            <li
              className="px-3 py-2 text-sm"
              style={{ color: 'var(--app-text-muted)' }}
            >
              Cargando...
            </li>
          )}
          {!cargando && datos.length === 0 && (
            <li
              className="px-3 py-2 text-sm"
              style={{ color: 'var(--app-text-muted)' }}
            >
              No hay opciones registradas.
            </li>
          )}
          {datos.map((item) => (
            <li
              key={item.id}
              className="flex items-center gap-2 px-3 py-1.5"
              style={{ borderColor: 'var(--app-border-soft)' }}
            >
              {editando?.id === item.id ? (
                <>
                  <input
                    autoFocus
                    className={inputClass}
                    style={inputStyle}
                    maxLength={100}
                    value={editando.nombre}
                    onChange={(e) =>
                      setEditando({ id: item.id, nombre: e.target.value })
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setEditando(null);
                      if (e.key === 'Enter') guardarEdicion();
                    }}
                  />
                  <IconBtn label="Guardar" onClick={guardarEdicion}>
                    <FaCheck style={{ color: 'var(--badge-success)' }} />
                  </IconBtn>
                  <IconBtn label="Cancelar" onClick={() => setEditando(null)}>
                    <FaTimes />
                  </IconBtn>
                </>
              ) : (
                <>
                  <span className="flex-1 text-sm">{item.nombre}</span>
                  <IconBtn
                    label={`Editar ${item.nombre}`}
                    onClick={() =>
                      setEditando({ id: item.id, nombre: item.nombre })
                    }
                  >
                    <FaPen style={{ color: 'var(--app-brand-accent)' }} />
                  </IconBtn>
                  <IconBtn
                    label={`Eliminar ${item.nombre}`}
                    onClick={() =>
                      window.confirm(
                        `¿Eliminar "${item.nombre}"? Las solicitudes ya registradas no cambian.`,
                      ) && ejecutar(() => api.eliminarCatalogo(item.id))
                    }
                  >
                    <FaTrash style={{ color: 'var(--badge-danger)' }} />
                  </IconBtn>
                </>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

function IconBtn({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="p-2 rounded-lg hover:bg-[var(--app-surface-alt)] shrink-0"
    >
      {children}
    </button>
  );
}
