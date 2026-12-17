import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FaExclamationTriangle } from 'react-icons/fa';
import {
  PrimaryButton,
  SecondaryButton,
} from '../../../shared/components/management/ManagementPage';
import { useMiBloqueo } from '../api';
import { DIAS_BLOQUEO_CIERRE } from '../types';
import { Aviso, Modal } from './ui';

// Ventana emergente que recuerda al solicitante sus solicitudes concluidas
// por mantenimiento y sin confirmar. Aparece desde el primer día y vuelve a
// mostrarse en cada pantalla (salvo en "Mis solicitudes", que ya lo muestra).
export function AvisoCierrePendiente() {
  const location = useLocation();
  const navigate = useNavigate();
  const enSolicitudes = location.pathname.startsWith('/solicitudes');
  const { datos, recargar } = useMiBloqueo(!enSolicitudes);
  const [descartadoEn, setDescartadoEn] = useState<string | null>(null);

  // Se vuelve a consultar al cambiar de pantalla.
  useEffect(() => {
    setDescartadoEn(null);
    recargar();
  }, [location.pathname, recargar]);

  const pendientes = datos?.pendientes ?? [];
  if (
    enSolicitudes ||
    pendientes.length === 0 ||
    descartadoEn === location.pathname
  )
    return null;

  return (
    <Modal
      ancho="max-w-lg"
      titulo={
        <span className="flex items-center gap-2">
          <FaExclamationTriangle style={{ color: 'var(--badge-warning)' }} />
          Solicitudes pendientes de cierre
        </span>
      }
      onClose={() => setDescartadoEn(location.pathname)}
      pie={
        <SecondaryButton onClick={() => setDescartadoEn(location.pathname)}>
          Recordar más tarde
        </SecondaryButton>
      }
    >
      <div className="space-y-3">
        <p className="text-sm">
          Mantenimiento concluyó{' '}
          {pendientes.length === 1
            ? 'una solicitud suya'
            : `${pendientes.length} solicitudes suyas`}
          . Confirme el cierre conforme si el trabajo quedó bien, o solicite la
          reapertura.
        </p>
        {datos?.bloqueado && <Aviso tono="danger">{datos.motivo}</Aviso>}
        <ul className="space-y-2">
          {pendientes.map((p) => (
            <li
              key={p.id}
              className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2"
              style={{ borderColor: 'var(--app-border-soft)' }}
            >
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{p.numero}</span>
                <span
                  className="block text-xs truncate"
                  style={{ color: 'var(--app-text-muted)' }}
                >
                  {p.descripcion}
                </span>
                <span
                  className="block text-xs"
                  style={{
                    color:
                      p.dias >= DIAS_BLOQUEO_CIERRE
                        ? 'var(--badge-danger)'
                        : 'var(--app-text-muted)',
                  }}
                >
                  {p.dias === 0
                    ? 'Concluida hoy'
                    : `Concluida hace ${p.dias} día(s)`}
                </span>
              </span>
              <PrimaryButton
                className="shrink-0"
                onClick={() =>
                  navigate(`/solicitudes?ver=${p.id}&accion=confirmar`)
                }
              >
                Revisar
              </PrimaryButton>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
