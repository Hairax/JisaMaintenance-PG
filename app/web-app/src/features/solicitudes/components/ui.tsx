import React, { useEffect, useRef, useState } from 'react';
import {
  FaExchangeAlt,
  FaFileAlt,
  FaPaperclip,
  FaRedo,
  FaTimes,
  FaCommentDots,
} from 'react-icons/fa';
import { Badge, BadgeTone } from '../../../shared/components/management/Badge';
import { api, MAX_MB } from '../api';
import { fmtFechaHora, fmtTamano, Semaforo } from '../logic';
import { Adjunto, EstadoSolicitud, Evento, MAX_ADJUNTOS } from '../types';
import { usePersonaActual } from '../usePersonaActual';

// ---------------------------------------------------------------------------
// Estilos comunes de formulario (tokens de index.css → modo oscuro incluido)
// ---------------------------------------------------------------------------

export const inputClass =
  'w-full px-3 py-2 rounded-lg border text-sm focus:outline-none focus:ring-2 focus:ring-[#FBAF11]';
export const inputStyle: React.CSSProperties = {
  background: 'var(--app-input-bg)',
  borderColor: 'var(--app-border)',
  color: 'var(--app-text)',
};

export function Campo({
  label,
  ayuda,
  children,
  requerido,
}: {
  label: string;
  ayuda?: string;
  requerido?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span
        className="block text-sm font-medium mb-1"
        style={{ color: 'var(--app-brand-text)' }}
      >
        {label}
        {requerido && <span style={{ color: 'var(--badge-danger)' }}> *</span>}
      </span>
      {children}
      {ayuda && (
        <span
          className="block text-xs mt-1"
          style={{ color: 'var(--app-text-muted)' }}
        >
          {ayuda}
        </span>
      )}
    </label>
  );
}

export function Modal({
  titulo,
  subtitulo,
  onClose,
  children,
  pie,
  ancho = 'max-w-2xl',
}: {
  titulo: React.ReactNode;
  subtitulo?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  pie?: React.ReactNode;
  ancho?: string;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 backdrop-blur-sm"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.55)' }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className={`w-full ${ancho} max-h-[94vh] flex flex-col rounded-2xl shadow-2xl border border-black/5 dark:border-white/10`}
        style={{ background: 'var(--app-surface)', color: 'var(--app-text)' }}
        role="dialog"
        aria-modal="true"
      >
        <div
          className="flex items-start justify-between gap-3 px-5 pt-5 pb-3 border-b"
          style={{ borderColor: 'var(--app-border-soft)' }}
        >
          <div className="min-w-0">
            <h2 className="text-lg font-semibold leading-tight">{titulo}</h2>
            {subtitulo && (
              <div
                className="text-sm mt-1"
                style={{ color: 'var(--app-text-muted)' }}
              >
                {subtitulo}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="hover:opacity-70 shrink-0 p-1"
            aria-label="Cerrar"
            style={{ color: 'var(--app-brand-accent)' }}
          >
            <FaTimes className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {pie && (
          <div
            className="px-5 py-3 border-t flex flex-wrap justify-end gap-2"
            style={{ borderColor: 'var(--app-border-soft)' }}
          >
            {pie}
          </div>
        )}
      </div>
    </div>
  );
}

export function Aviso({
  tono,
  children,
}: {
  tono: 'info' | 'warning' | 'danger' | 'success';
  children: React.ReactNode;
}) {
  const colores = {
    info: [
      'rgba(21, 101, 192, 0.08)',
      'rgba(21, 101, 192, 0.35)',
      'var(--badge-info)',
    ],
    warning: [
      'rgba(230, 81, 0, 0.08)',
      'rgba(230, 81, 0, 0.35)',
      'var(--badge-warning)',
    ],
    danger: [
      'rgba(211, 47, 47, 0.08)',
      'rgba(211, 47, 47, 0.35)',
      'var(--badge-danger)',
    ],
    success: [
      'rgba(46, 125, 50, 0.08)',
      'rgba(46, 125, 50, 0.35)',
      'var(--badge-success)',
    ],
  }[tono];
  return (
    <div
      className="px-4 py-3 rounded-lg text-sm border"
      style={{
        background: colores[0],
        borderColor: colores[1],
        color: colores[2],
      }}
      role={tono === 'danger' ? 'alert' : undefined}
    >
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Estado y semáforo
// ---------------------------------------------------------------------------

const TONO_ESTADO: Record<EstadoSolicitud, BadgeTone> = {
  Recepcionado: 'info',
  Pendiente: 'warning',
  Programado: 'info',
  Postergado: 'neutral',
  Concluido: 'success',
  Cerrado: 'neutral',
  Anulado: 'danger',
};

export function EstadoBadge({
  estado,
  reapertura,
}: {
  estado: EstadoSolicitud;
  reapertura?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-1 flex-wrap">
      <Badge tone={TONO_ESTADO[estado]}>{estado}</Badge>
      {reapertura && (
        <Badge tone="warning">
          <FaRedo className="mr-1 h-2.5 w-2.5" /> Reapertura
        </Badge>
      )}
    </span>
  );
}

const COLOR_SEMAFORO = {
  verde: '#2E7D32',
  ambar: '#F9A825',
  rojo: '#D32F2F',
  gris: '#9E9E9E',
};

export function SemaforoBadge({ s }: { s: Semaforo | null }) {
  if (!s) return <span style={{ color: 'var(--app-text-subtle)' }}>—</span>;
  return (
    <span className="inline-flex items-center gap-2 text-xs whitespace-nowrap">
      <span
        className="inline-block w-3 h-3 rounded-full shrink-0"
        style={{
          background: COLOR_SEMAFORO[s.color],
          boxShadow: `0 0 0 3px ${COLOR_SEMAFORO[s.color]}33`,
        }}
        aria-hidden="true"
      />
      <span style={{ color: 'var(--app-text-muted)' }}>{s.texto}</span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Adjuntos
// ---------------------------------------------------------------------------

const MAX_TAMANO = MAX_MB * 1024 * 1024;
export const TIPOS_ACEPTADOS =
  'image/*,.heic,.heif,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.mp4,.mov';

/** Reduce la foto para la vista previa (las fotos del celular pesan MB). */
function miniatura(file: File): Promise<string | undefined> {
  if (!file.type.startsWith('image/')) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const escala = Math.min(1, 480 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * escala);
      c.height = Math.round(img.height * escala);
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(undefined);
    };
    img.src = url;
  });
}

export function AdjuntosInput({
  value,
  onChange,
  max = MAX_ADJUNTOS,
}: {
  value: Adjunto[];
  onChange: (v: Adjunto[]) => void;
  /** Cupo disponible (ej. al editar, descontando los ya guardados). */
  max?: number;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  const agregar = async (files: FileList | null) => {
    if (!files) return;
    setError(null);
    const nuevos: Adjunto[] = [];
    for (const f of Array.from(files)) {
      if (value.length + nuevos.length >= max) {
        setError(`Máximo ${MAX_ADJUNTOS} archivos por solicitud.`);
        break;
      }
      if (f.size > MAX_TAMANO) {
        setError(`"${f.name}" supera los ${MAX_MB} MB.`);
        continue;
      }
      nuevos.push({
        file: f,
        nombre: f.name,
        tipo: f.type,
        tamano: f.size,
        vistaPrevia: await miniatura(f),
      });
    }
    onChange([...value, ...nuevos]);
    if (ref.current) ref.current.value = '';
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => ref.current?.click()}
        className="w-full flex items-center justify-center gap-2 px-3 py-3 rounded-lg border-2 border-dashed text-sm hover:bg-[var(--app-surface-alt)]"
        style={{
          borderColor: 'var(--app-border)',
          color: 'var(--app-text-muted)',
        }}
      >
        <FaPaperclip /> Adjuntar fotos o documentos (opcional)
      </button>
      <input
        ref={ref}
        type="file"
        multiple
        accept={TIPOS_ACEPTADOS}
        className="hidden"
        onChange={(e) => agregar(e.target.files)}
      />
      {error && (
        <p className="text-xs" style={{ color: 'var(--badge-danger)' }}>
          {error}
        </p>
      )}
      <AdjuntosLista
        adjuntos={value}
        onQuitar={(i) => onChange(value.filter((_, j) => j !== i))}
      />
      <p className="text-xs" style={{ color: 'var(--app-text-muted)' }}>
        Hasta {MAX_ADJUNTOS} archivos de máximo {MAX_MB} MB cada uno: fotos,
        PDF, Word, Excel, videos cortos. En el celular se puede tomar la foto
        directamente.
      </p>
    </div>
  );
}

/** Miniatura de un adjunto ya guardado (se descarga con la sesión). */
function MiniaturaRemota({ id, nombre }: { id: number; nombre: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let u: string | null = null;
    let vigente = true;
    api
      .urlAdjunto(id)
      .then((x) => {
        u = x;
        if (vigente) setUrl(x);
        else URL.revokeObjectURL(x);
      })
      .catch(() => undefined);
    return () => {
      vigente = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [id]);
  return url ? (
    <img src={url} alt={nombre} className="w-12 h-12 object-cover rounded" />
  ) : (
    <span
      className="w-12 h-12 rounded animate-pulse"
      style={{ background: 'var(--app-surface)' }}
    />
  );
}

async function abrirAdjunto(a: Adjunto) {
  if (!a.id) return;
  // Se abre la pestaña antes de la descarga (si no, el navegador la bloquea).
  const ventana = window.open('', '_blank');
  try {
    const url = await api.urlAdjunto(a.id);
    if (ventana) ventana.location.href = url;
    else window.location.href = url;
  } catch (e) {
    ventana?.close();
    window.alert((e as Error).message);
  }
}

export function AdjuntosLista({
  adjuntos,
  onQuitar,
}: {
  adjuntos: Adjunto[];
  onQuitar?: (i: number) => void;
}) {
  if (adjuntos.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {adjuntos.map((a, i) => (
        <li
          key={`${a.id ?? a.nombre}-${i}`}
          className="relative flex items-center gap-2 rounded-lg border p-1.5 pr-3 max-w-full"
          style={{
            borderColor: 'var(--app-border-soft)',
            background: 'var(--app-surface-alt)',
          }}
        >
          <button
            type="button"
            className="flex items-center gap-2 min-w-0 text-left disabled:cursor-default"
            onClick={() => abrirAdjunto(a)}
            disabled={!a.id}
            title={a.id ? 'Abrir archivo' : undefined}
          >
            {a.vistaPrevia ? (
              <img
                src={a.vistaPrevia}
                alt={a.nombre}
                className="w-12 h-12 object-cover rounded"
              />
            ) : a.id && a.tipo.startsWith('image/') ? (
              <MiniaturaRemota id={a.id} nombre={a.nombre} />
            ) : (
              <span
                className="w-12 h-12 rounded flex items-center justify-center"
                style={{ background: 'var(--app-surface)' }}
              >
                <FaFileAlt style={{ color: 'var(--app-brand-accent)' }} />
              </span>
            )}
            <span className="min-w-0">
              <span
                className={`block text-xs font-medium truncate max-w-[160px] ${a.id ? 'underline' : ''}`}
              >
                {a.nombre}
              </span>
              <span
                className="block text-[11px]"
                style={{ color: 'var(--app-text-muted)' }}
              >
                {fmtTamano(a.tamano)}
              </span>
            </span>
          </button>
          {onQuitar && (
            <button
              type="button"
              onClick={() => onQuitar(i)}
              className="absolute -top-2 -right-2 w-5 h-5 rounded-full flex items-center justify-center text-white"
              style={{ background: '#D32F2F' }}
              aria-label={`Quitar ${a.nombre}`}
            >
              <FaTimes className="w-2.5 h-2.5" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Historial (cambios de estado y mensajes)
// ---------------------------------------------------------------------------

export function Historial({ eventos }: { eventos: Evento[] }) {
  const yo = usePersonaActual();
  const ordenados = [...eventos].sort((a, b) => b.id - a.id);
  return (
    <ol
      className="relative border-l ml-2 space-y-4"
      style={{ borderColor: 'var(--app-border)' }}
    >
      {ordenados.map((ev) => (
        <li key={ev.id} className="ml-5">
          <span
            className="absolute -left-[11px] w-[22px] h-[22px] rounded-full flex items-center justify-center text-[10px]"
            style={{
              background:
                ev.tipo === 'mensaje'
                  ? 'var(--app-accent-soft)'
                  : 'var(--app-surface-alt)',
              color: 'var(--app-brand-accent)',
              border: '1px solid var(--app-border)',
            }}
          >
            {ev.tipo === 'mensaje' ? <FaCommentDots /> : <FaExchangeAlt />}
          </span>
          <div className="text-xs" style={{ color: 'var(--app-text-muted)' }}>
            {fmtFechaHora(ev.fecha)} · {ev.autor}
          </div>
          <div
            className={`text-sm mt-0.5 whitespace-pre-line ${ev.tipo === 'mensaje' ? 'px-3 py-2 rounded-lg inline-block' : ''}`}
            style={
              ev.tipo === 'mensaje'
                ? {
                    background:
                      ev.autor === yo?.nombre
                        ? 'var(--app-accent-soft)'
                        : 'var(--app-surface-alt)',
                  }
                : undefined
            }
          >
            {ev.texto}
          </div>
        </li>
      ))}
    </ol>
  );
}
