import { useState } from 'react';
import { FaLock, FaLockOpen, FaUndo } from 'react-icons/fa';
import {
  PrimaryButton,
  SecondaryButton,
} from '../../../shared/components/management/ManagementPage';
import { Badge } from '../../../shared/components/management/Badge';
import { ROLE_LABELS } from '../../../shared/permissions/permissions';
import { UserRole } from '../../../shared/types/user.types';
import { normalizarTexto } from '../../../shared/utils/search';
import { api, useBloqueos } from '../api';
import { fmtFecha, fmtFechaHora } from '../logic';
import { DIAS_BLOQUEO_CIERRE, UsuarioBloqueo } from '../types';
import { Aviso, Campo, inputClass, inputStyle, Modal } from './ui';

type Filtro = 'todos' | 'bloqueados' | 'porCierre' | 'pendientes' | 'manual';

const FILTROS: {
  clave: Filtro;
  label: string;
  cumple: (u: UsuarioBloqueo) => boolean;
}[] = [
  { clave: 'todos', label: 'Todos', cumple: () => true },
  { clave: 'bloqueados', label: 'Bloqueados', cumple: (u) => u.bloqueado },
  {
    clave: 'porCierre',
    label: 'Por no cerrar solicitudes',
    cumple: (u) => u.automatico,
  },
  {
    clave: 'pendientes',
    label: 'Con cierres pendientes',
    cumple: (u) => u.pendientes.length > 0,
  },
  { clave: 'manual', label: 'Excepción manual', cumple: (u) => !!u.excepcion },
];

/**
 * Todos los usuarios con su estado para crear solicitudes. Quien no confirma
 * el cierre de una solicitud concluida en DIAS_BLOQUEO_CIERRE días queda
 * bloqueado automáticamente; mantenimiento puede desbloquearlo (ej. ante una
 * emergencia) o bloquear a cualquier usuario a mano.
 */
export function BloqueosModal({ onClose }: { onClose: () => void }) {
  const { datos, cargando, error } = useBloqueos();
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [busqueda, setBusqueda] = useState('');
  const [accion, setAccion] = useState<{
    u: UsuarioBloqueo;
    modo: 'permitir' | 'bloquear';
  } | null>(null);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);

  const quitar = async (u: UsuarioBloqueo) => {
    setErrorAccion(null);
    try {
      await api.quitarBloqueo(u.usuarioId);
    } catch (e) {
      setErrorAccion((e as Error).message);
    }
  };

  const q = normalizarTexto(busqueda);
  const filtroActual = FILTROS.find((f) => f.clave === filtro)!;
  const lista = datos.filter(
    (u) =>
      filtroActual.cumple(u) &&
      (!q || normalizarTexto(`${u.nombre} ${u.correo}`).includes(q)),
  );

  return (
    <Modal
      ancho="max-w-4xl"
      titulo="Bloqueo de solicitantes"
      subtitulo={`Quien no confirma el cierre de una solicitud concluida en ${DIAS_BLOQUEO_CIERRE} días queda bloqueado automáticamente. Aquí puede desbloquear (ej. ante una emergencia) o bloquear a cualquier usuario.`}
      onClose={onClose}
    >
      <div className="space-y-3">
        {(error || errorAccion) && (
          <Aviso tono="danger">{error || errorAccion}</Aviso>
        )}
        <div className="flex flex-wrap gap-1.5">
          {FILTROS.map((f) => {
            const n = datos.filter(f.cumple).length;
            const activo = filtro === f.clave;
            return (
              <button
                key={f.clave}
                type="button"
                onClick={() => setFiltro(f.clave)}
                className="px-3 py-1.5 rounded-full border text-sm"
                style={{
                  borderColor: activo ? '#FBAF11' : 'var(--app-border)',
                  background: activo ? 'var(--app-accent-soft)' : 'transparent',
                }}
                aria-pressed={activo}
              >
                {f.label} <strong>({n})</strong>
              </button>
            );
          })}
        </div>
        <input
          className={inputClass}
          style={inputStyle}
          placeholder="Buscar por nombre o correo..."
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
        />
        {accion && (
          <FormBloqueo
            u={accion.u}
            modo={accion.modo}
            onCancel={() => setAccion(null)}
            onHecho={() => setAccion(null)}
          />
        )}
        {cargando && (
          <p className="text-sm" style={{ color: 'var(--app-text-muted)' }}>
            Cargando...
          </p>
        )}
        {!cargando && lista.length === 0 && (
          <p className="text-sm" style={{ color: 'var(--app-text-muted)' }}>
            Ningún usuario coincide.
          </p>
        )}
        <ul className="space-y-2">
          {lista.map((u) => {
            const maxDias = Math.max(0, ...u.pendientes.map((p) => p.dias));
            return (
              <li
                key={u.usuarioId}
                className="rounded-xl border p-3"
                style={{
                  borderColor: u.bloqueado
                    ? 'rgba(211,47,47,0.45)'
                    : 'var(--app-border-soft)',
                }}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{u.nombre}</span>
                      {u.bloqueado ? (
                        <Badge tone="danger">
                          <FaLock className="mr-1 h-2.5 w-2.5" />
                          {u.excepcion?.modo === 'bloquear'
                            ? 'Bloqueado manualmente'
                            : 'Bloqueado por no cerrar solicitudes'}
                        </Badge>
                      ) : (
                        <Badge tone="success">
                          <FaLockOpen className="mr-1 h-2.5 w-2.5" />
                          Puede crear
                        </Badge>
                      )}
                      {u.excepcion?.modo === 'permitir' && u.automatico && (
                        <Badge tone="info">Desbloqueado por excepción</Badge>
                      )}
                    </div>
                    <div
                      className="text-xs"
                      style={{ color: 'var(--app-text-muted)' }}
                    >
                      {u.correo}
                      {u.cargo &&
                        ` · ${ROLE_LABELS[u.cargo as UserRole] ?? u.cargo}`}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {u.excepcion && (
                      <SecondaryButton onClick={() => quitar(u)}>
                        <FaUndo /> Quitar excepción
                      </SecondaryButton>
                    )}
                    {u.bloqueado ? (
                      <PrimaryButton
                        onClick={() => setAccion({ u, modo: 'permitir' })}
                      >
                        <FaLockOpen /> Desbloquear
                      </PrimaryButton>
                    ) : (
                      <SecondaryButton
                        onClick={() => setAccion({ u, modo: 'bloquear' })}
                      >
                        <FaLock /> Bloquear
                      </SecondaryButton>
                    )}
                  </div>
                </div>
                {u.excepcion && (
                  <p
                    className="text-xs mt-2"
                    style={{ color: 'var(--app-text-muted)' }}
                  >
                    {u.excepcion.modo === 'permitir'
                      ? 'Desbloqueado'
                      : 'Bloqueado'}{' '}
                    por {u.excepcion.autor} el {fmtFechaHora(u.excepcion.fecha)}
                    {u.excepcion.hasta
                      ? ` hasta el ${fmtFechaHora(u.excepcion.hasta)}`
                      : ' (hasta quitar la excepción)'}
                    : &ldquo;{u.excepcion.motivo}&rdquo;
                  </p>
                )}
                {u.pendientes.length > 0 && (
                  <p className="text-xs mt-2">
                    <span
                      style={{
                        color:
                          maxDias >= DIAS_BLOQUEO_CIERRE
                            ? 'var(--badge-danger)'
                            : 'var(--app-text-muted)',
                      }}
                    >
                      Pendientes de cierre:
                    </span>{' '}
                    {u.pendientes
                      .map(
                        (p) =>
                          `${p.numero} (concluida el ${fmtFecha(p.fechaConclusion)}, hace ${p.dias} d)`,
                      )
                      .join(' · ')}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
}

function FormBloqueo({
  u,
  modo,
  onCancel,
  onHecho,
}: {
  u: UsuarioBloqueo;
  modo: 'permitir' | 'bloquear';
  onCancel: () => void;
  onHecho: () => void;
}) {
  const [motivo, setMotivo] = useState('');
  const [hasta, setHasta] = useState('');
  const [error, setError] = useState<string | null>(null);
  const guardar = async () => {
    setError(null);
    try {
      await api.fijarBloqueo(
        u.usuarioId,
        modo,
        motivo.trim(),
        hasta ? new Date(hasta).toISOString() : null,
      );
      onHecho();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <div
      className="rounded-xl border-2 p-4 space-y-3"
      style={{ borderColor: '#FBAF11', background: 'var(--app-surface-soft)' }}
    >
      <h3 className="font-semibold">
        {modo === 'permitir' ? 'Desbloquear' : 'Bloquear'} a {u.nombre}
      </h3>
      {modo === 'permitir' && u.automatico && (
        <p className="text-sm" style={{ color: 'var(--app-text-muted)' }}>
          Podrá crear solicitudes aunque tenga cierres pendientes, hasta la
          fecha indicada o hasta quitar la excepción.
        </p>
      )}
      <Campo label="Motivo" requerido>
        <textarea
          rows={2}
          className={inputClass}
          style={inputStyle}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          placeholder={
            modo === 'permitir'
              ? 'Ej: Emergencia en la línea 2, debe reportarla.'
              : ''
          }
        />
      </Campo>
      <Campo
        label="Hasta (opcional)"
        ayuda="Vacío = hasta que se quite la excepción."
      >
        <input
          type="datetime-local"
          className={inputClass}
          style={inputStyle}
          value={hasta}
          onChange={(e) => setHasta(e.target.value)}
        />
      </Campo>
      {error && <Aviso tono="danger">{error}</Aviso>}
      <div className="flex justify-end gap-2">
        <SecondaryButton onClick={onCancel}>Cancelar</SecondaryButton>
        <PrimaryButton disabled={!motivo.trim()} onClick={guardar}>
          Confirmar
        </PrimaryButton>
      </div>
    </div>
  );
}
