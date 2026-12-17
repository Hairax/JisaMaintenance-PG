import { useState } from 'react';
import { FaPaperPlane, FaSave } from 'react-icons/fa';
import {
  PrimaryButton,
  SecondaryButton,
} from '../../../shared/components/management/ManagementPage';
import { api, useCatalogo } from '../api';
import {
  Adjunto,
  EstadoBloqueo,
  MAX_ADJUNTOS,
  Persona,
  PRIORIDADES_SOLICITANTE,
  Solicitud,
  TIPOS_SOLICITUD,
} from '../types';
import {
  AdjuntosInput,
  AdjuntosLista,
  Aviso,
  Campo,
  inputClass,
  inputStyle,
  Modal,
} from './ui';

// Área usada la última vez: se precarga, pero siempre se puede cambiar
// (ej. alguien de Producción que pide como miembro del Comité de Seguridad).
const CLAVE_AREA = 'jisa-solicitudes-ultima-area';
const leerArea = () => {
  try {
    return localStorage.getItem(CLAVE_AREA) ?? '';
  } catch {
    return '';
  }
};

/** Crear una solicitud, o editarla (solo antes de que mantenimiento la evalúe). */
export function NuevaSolicitudModal({
  yo,
  bloqueo,
  editar,
  onClose,
  onGuardada,
}: {
  yo: Persona;
  bloqueo?: EstadoBloqueo | null;
  editar?: Solicitud;
  onClose: () => void;
  onGuardada: (s: Solicitud) => void;
}) {
  const areas = useCatalogo('area');
  const [area, setArea] = useState(editar?.area ?? leerArea());
  const [p1, setP1] = useState<1 | 2 | 3 | null>(editar?.p1 ?? null);
  const [tipo, setTipo] = useState(editar?.tipo ?? '');
  const [descripcion, setDescripcion] = useState(editar?.descripcion ?? '');
  const [ubicacion, setUbicacion] = useState(editar?.ubicacion ?? '');
  const [existentes, setExistentes] = useState<Adjunto[]>(
    editar?.adjuntos ?? [],
  );
  const [nuevos, setNuevos] = useState<Adjunto[]>([]);
  const [enlace, setEnlace] = useState(editar?.enlace ?? '');
  const [intento, setIntento] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bloqueado = !editar && !!bloqueo?.bloqueado;
  const faltan =
    !area || !p1 || !tipo || !descripcion.trim() || !ubicacion.trim();

  // Si el área recordada ya no existe en la lista, se pide elegir otra.
  const areaValida =
    !area || areas.cargando || areas.datos.some((a) => a.nombre === area);

  const enviar = async () => {
    setIntento(true);
    if (faltan || !p1 || !areaValida || bloqueado) return;
    setEnviando(true);
    setError(null);
    const datos = {
      area,
      tipo,
      p1,
      descripcion: descripcion.trim(),
      ubicacion: ubicacion.trim(),
      enlace: enlace.trim() || undefined,
    };
    try {
      const quitar = (editar?.adjuntos ?? [])
        .filter((a) => !existentes.some((e) => e.id === a.id))
        .map((a) => a.id as number);
      const s = editar
        ? await api.editar(editar.id, datos, nuevos, quitar)
        : await api.crear(datos, nuevos);
      try {
        localStorage.setItem(CLAVE_AREA, area);
      } catch {
        /* sin almacenamiento: no se recuerda el área */
      }
      onGuardada(s);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setEnviando(false);
    }
  };

  const marcar = (vacio: boolean) =>
    intento && vacio ? { ...inputStyle, borderColor: '#D32F2F' } : inputStyle;

  return (
    <Modal
      titulo={
        editar
          ? `Editar solicitud ${editar.numero}`
          : 'Nueva solicitud de servicio'
      }
      subtitulo={
        editar
          ? 'Puede modificarla mientras mantenimiento no la acepte o rechace.'
          : 'Mantenimiento revisará su solicitud y le avisará por correo.'
      }
      onClose={onClose}
      pie={
        <>
          <SecondaryButton onClick={onClose}>Cancelar</SecondaryButton>
          <PrimaryButton onClick={enviar} disabled={enviando || bloqueado}>
            {editar ? <FaSave /> : <FaPaperPlane />}{' '}
            {enviando
              ? 'Enviando...'
              : editar
                ? 'Guardar cambios'
                : 'Enviar solicitud'}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-4">
        {bloqueado && (
          <Aviso tono="danger">
            <strong>No puede crear nuevas solicitudes.</strong>{' '}
            {bloqueo?.motivo}
          </Aviso>
        )}

        <section>
          <h3
            className="text-xs font-semibold uppercase tracking-wide mb-2"
            style={{ color: 'var(--app-text-muted)' }}
          >
            Datos del solicitante
          </h3>
          <div className="grid sm:grid-cols-2 gap-3">
            <Campo label="Nombre y apellido">
              <input
                className={inputClass}
                style={inputStyle}
                value={editar?.solicitante.nombre ?? yo.nombre}
                disabled
              />
            </Campo>
            <Campo label="Correo electrónico">
              <input
                className={inputClass}
                style={inputStyle}
                value={editar?.solicitante.correo ?? yo.correo}
                disabled
              />
            </Campo>
          </div>
          {!editar && (
            <p
              className="text-xs mt-2"
              style={{ color: 'var(--app-text-muted)' }}
            >
              Se toman de su cuenta. Para reabrir una solicitud anterior, use el
              botón <strong>Reabrir</strong> en &ldquo;Mis solicitudes&rdquo;.
            </p>
          )}
        </section>

        <fieldset disabled={bloqueado} className="space-y-3">
          <h3
            className="text-xs font-semibold uppercase tracking-wide"
            style={{ color: 'var(--app-text-muted)' }}
          >
            Solicitud
          </h3>
          <div className="grid sm:grid-cols-2 gap-3">
            <Campo label="Área solicitante" requerido>
              <select
                className={inputClass}
                style={marcar(!area || !areaValida)}
                value={areaValida ? area : ''}
                onChange={(e) => setArea(e.target.value)}
              >
                <option value="">
                  {areas.cargando ? 'Cargando...' : 'Seleccione...'}
                </option>
                {areas.datos.map((a) => (
                  <option key={a.id}>{a.nombre}</option>
                ))}
              </select>
            </Campo>
            <Campo label="Tipo de solicitud" requerido>
              <select
                className={inputClass}
                style={marcar(!tipo)}
                value={tipo}
                onChange={(e) => setTipo(e.target.value)}
              >
                <option value="">Seleccione...</option>
                {TIPOS_SOLICITUD.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </Campo>
          </div>

          <fieldset>
            <legend
              className="block text-sm font-medium mb-1"
              style={{ color: 'var(--app-brand-text)' }}
            >
              Impacto (si no se corrige el problema){' '}
              <span style={{ color: 'var(--badge-danger)' }}>*</span>
            </legend>
            <p
              className="text-xs mb-2"
              style={{ color: 'var(--app-text-muted)' }}
            >
              Mantenimiento lo combina con la criticidad del activo para fijar
              la prioridad y el plazo de atención.
            </p>
            <div className="grid sm:grid-cols-3 gap-2">
              {PRIORIDADES_SOLICITANTE.map((p) => {
                const activo = p1 === p.valor;
                return (
                  <button
                    key={p.valor}
                    type="button"
                    onClick={() => setP1(p.valor)}
                    className="text-left rounded-lg border-2 p-3 transition disabled:opacity-40"
                    style={{
                      borderColor: activo
                        ? '#FBAF11'
                        : intento && !p1
                          ? '#D32F2F'
                          : 'var(--app-border-soft)',
                      background: activo
                        ? 'var(--app-accent-soft)'
                        : 'var(--app-surface)',
                    }}
                    aria-pressed={activo}
                  >
                    <span className="block font-semibold text-sm">
                      {p.label}
                    </span>
                    {p.criterios.map((c) => (
                      <span
                        key={c}
                        className="block text-xs mt-1"
                        style={{ color: 'var(--app-text-muted)' }}
                      >
                        • {c}
                      </span>
                    ))}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <Campo label="Descripción de la solicitud" requerido>
            <textarea
              className={inputClass}
              style={marcar(!descripcion.trim())}
              rows={3}
              maxLength={5000}
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder="¿Qué problema hay o qué se necesita?"
            />
          </Campo>
          <Campo
            label="Ubicación / equipo"
            requerido
            ayuda="Dónde está el problema, con sus palabras (ej. Línea 2, llenadora)."
          >
            <input
              className={inputClass}
              style={marcar(!ubicacion.trim())}
              maxLength={255}
              value={ubicacion}
              onChange={(e) => setUbicacion(e.target.value)}
            />
          </Campo>
          <Campo label="Archivos de referencia">
            <div className="space-y-2">
              <AdjuntosLista
                adjuntos={existentes}
                onQuitar={(i) =>
                  setExistentes(existentes.filter((_, j) => j !== i))
                }
              />
              <AdjuntosInput
                value={nuevos}
                onChange={setNuevos}
                max={MAX_ADJUNTOS - existentes.length}
              />
            </div>
          </Campo>
          <Campo
            label="Enlace (opcional)"
            ayuda="Por ejemplo, una carpeta de OneDrive/SharePoint con más archivos."
          >
            <input
              className={inputClass}
              style={inputStyle}
              value={enlace}
              maxLength={500}
              onChange={(e) => setEnlace(e.target.value)}
              placeholder="https://..."
            />
          </Campo>
          {intento && (faltan || !areaValida) && (
            <Aviso tono="danger">Complete los campos marcados con *.</Aviso>
          )}
          {error && <Aviso tono="danger">{error}</Aviso>}
        </fieldset>
      </div>
    </Modal>
  );
}
