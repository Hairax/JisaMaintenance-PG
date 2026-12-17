import { useEffect, useState } from 'react';
import { FaPaperPlane, FaSyncAlt } from 'react-icons/fa';
import {
  PrimaryButton,
  SecondaryButton,
} from '../../../shared/components/management/ManagementPage';
import { Badge, BadgeTone } from '../../../shared/components/management/Badge';
import { usePermissions } from '../../../shared/hooks/usePermissions';
import { api } from '../api';
import { fmtFechaHora } from '../logic';
import { CorreoRegistro, EstadoCorreo } from '../types';
import { usePersonaActual } from '../usePersonaActual';
import { Aviso, inputClass, inputStyle, Modal } from './ui';

const TONO: Record<CorreoRegistro['estado'], BadgeTone> = {
  enviado: 'success',
  pendiente: 'info',
  error: 'danger',
  omitido: 'neutral',
};

/** Estado de la integración con Microsoft 365 y registro de envíos. */
export function CorreosModal({ onClose }: { onClose: () => void }) {
  const yo = usePersonaActual();
  const { role } = usePermissions();
  const [estado, setEstado] = useState<EstadoCorreo | null>(null);
  const [lista, setLista] = useState<CorreoRegistro[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [para, setPara] = useState(yo?.correo ?? '');
  const [prueba, setPrueba] = useState<string | null>(null);
  const [n, setN] = useState(0);

  useEffect(() => {
    Promise.all([api.estadoCorreo(), api.correos()])
      .then(([e, l]) => {
        setEstado(e);
        setLista(l);
      })
      .catch((e: Error) => setError(e.message));
  }, [n]);

  const probar = async () => {
    setPrueba('Enviando...');
    try {
      const r = await api.probarCorreo(para);
      setPrueba(
        r.ok ? `Correo de prueba enviado a ${para}.` : `Error: ${r.error}`,
      );
    } catch (e) {
      setPrueba(`Error: ${(e as Error).message}`);
    }
  };

  const conError = lista.filter((c) => c.estado === 'error');
  const reintentar = async () => {
    setPrueba(null);
    try {
      const r = await api.reintentarCorreos(conError.map((c) => c.id));
      setPrueba(
        r.ok
          ? `${r.reintentados} correo(s) puestos en cola nuevamente.`
          : `Error: ${r.error}`,
      );
      setTimeout(() => setN((x) => x + 1), 4000);
    } catch (e) {
      setPrueba(`Error: ${(e as Error).message}`);
    }
  };

  return (
    <Modal
      ancho="max-w-4xl"
      titulo="Correos de notificación"
      onClose={onClose}
      pie={
        <>
          {conError.length > 0 && estado?.habilitado && estado.configurado && (
            <SecondaryButton onClick={reintentar}>
              <FaPaperPlane /> Reintentar {conError.length} con error
            </SecondaryButton>
          )}
          <SecondaryButton onClick={() => setN((x) => x + 1)}>
            <FaSyncAlt /> Actualizar
          </SecondaryButton>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Aviso tono="danger">{error}</Aviso>}
        {prueba && <Aviso tono="info">{prueba}</Aviso>}
        {estado &&
          (estado.habilitado && estado.configurado ? (
            <Aviso tono="success">
              Envío activo con Microsoft 365 desde{' '}
              <strong>{estado.remitente}</strong> (
              {estado.transporte === 'smtp'
                ? 'SMTP STARTTLS + XOAUTH2'
                : 'Microsoft Graph'}
              , {estado.metodo} OAuth 2.0).
            </Aviso>
          ) : (
            <Aviso tono="warning">
              <strong>El envío de correos está desactivado.</strong> Los correos
              se registran como &ldquo;omitido&rdquo; y no se envían.{' '}
              {estado.faltan.length > 0 && (
                <>
                  Falta configurar en ot-service/.env:{' '}
                  {estado.faltan.join(', ')}.{' '}
                </>
              )}
              {!estado.habilitado && (
                <>
                  Cuando TI entregue los datos, complete el .env y ponga
                  CORREO_HABILITADO=true.
                </>
              )}
            </Aviso>
          ))}
        {role === 'admin' && estado?.configurado && (
          <div className="flex flex-wrap gap-2 items-center">
            <input
              className={`${inputClass} max-w-xs`}
              style={inputStyle}
              value={para}
              onChange={(e) => setPara(e.target.value)}
              placeholder="correo@jisabolivia.com"
            />
            <PrimaryButton onClick={probar} disabled={!para.trim()}>
              <FaPaperPlane /> Enviar prueba
            </PrimaryButton>
          </div>
        )}
        <div
          className="overflow-x-auto rounded-lg border"
          style={{ borderColor: 'var(--app-border-soft)' }}
        >
          <table className="w-full text-xs">
            <thead
              style={{
                background: 'var(--app-head-bg)',
                color: 'var(--app-head-text)',
              }}
            >
              <tr>
                {[
                  'Fecha',
                  'Para',
                  'Asunto',
                  'Estado',
                  'Intentos',
                  'Detalle',
                ].map((h) => (
                  <th
                    key={h}
                    className="px-3 py-2 text-left font-semibold whitespace-nowrap"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lista.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-3 py-3"
                    style={{ color: 'var(--app-text-muted)' }}
                  >
                    Sin correos registrados.
                  </td>
                </tr>
              )}
              {lista.map((c) => (
                <tr
                  key={c.id}
                  className="border-t align-top"
                  style={{ borderColor: 'var(--app-border-soft)' }}
                >
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    {fmtFechaHora(c.createdAt)}
                  </td>
                  <td className="px-3 py-1.5">{c.para}</td>
                  <td className="px-3 py-1.5">{c.asunto}</td>
                  <td className="px-3 py-1.5">
                    <Badge tone={TONO[c.estado]}>{c.estado}</Badge>
                  </td>
                  <td className="px-3 py-1.5">{c.intentos}</td>
                  <td
                    className="px-3 py-1.5"
                    style={{ color: 'var(--app-text-muted)' }}
                  >
                    {c.estado === 'enviado'
                      ? `${fmtFechaHora(c.enviadoEn ?? undefined)}${c.messageId ? ` · ${c.messageId}` : ''}`
                      : c.ultimoError}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}
