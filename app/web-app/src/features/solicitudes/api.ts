import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { API_URL } from '../../shared/config/api';
import { EVENTO_SESION_EXPIRADA } from '../../shared/contexts/AuthContext';
import {
  Adjunto,
  CatalogoItem,
  ConfigCalificacion,
  CorreoRegistro,
  EstadoBloqueo,
  EstadoCorreo,
  OtDisponible,
  Responsable,
  Solicitud,
  UsuarioBloqueo,
} from './types';

// Cliente de la API de Solicitudes de Servicio. Todas las rutas exigen la
// sesión: se envía el token (JWT) guardado al iniciar sesión.

const BASE = `${API_URL}/solicitudes`;
export const MAX_MB = 10;

function token() {
  try {
    return localStorage.getItem('token') ?? '';
  } catch {
    return '';
  }
}

async function req<T>(
  ruta: string,
  opciones: { method?: string; json?: unknown; form?: FormData } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token()}`,
  };
  let body: BodyInit | undefined;
  if (opciones.form) body = opciones.form;
  else if (opciones.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opciones.json);
  }
  let res: Response;
  try {
    res = await fetch(`${BASE}${ruta}`, {
      method: opciones.method ?? (body ? 'POST' : 'GET'),
      headers,
      body,
    });
  } catch {
    throw new Error('No se pudo conectar con el servidor.');
  }
  if (res.ok) {
    const t = await res.text();
    return (t ? JSON.parse(t) : undefined) as T;
  }
  if (res.status === 401) {
    // Sesión vencida o inválida: se cierra y se vuelve al login.
    window.dispatchEvent(new Event(EVENTO_SESION_EXPIRADA));
    throw new Error('Su sesión expiró. Vuelva a iniciar sesión.');
  }
  if (res.status === 413)
    throw new Error(`Un archivo supera el máximo de ${MAX_MB} MB.`);
  const data = await res.json().catch(() => null);
  const msg = Array.isArray(data?.message)
    ? data.message.join(' ')
    : data?.message;
  throw new Error(msg || `Error ${res.status}`);
}

// ---------------------------------------------------------------------------
// Aviso de cambios: tras cada acción se recargan todas las vistas montadas
// (listas, bloqueo, aviso de cierre pendiente).
// ---------------------------------------------------------------------------

let version = 0;
const oyentes = new Set<() => void>();
export function notificarCambio() {
  version++;
  oyentes.forEach((o) => o());
}
function useVersion() {
  return useSyncExternalStore(
    (o) => {
      oyentes.add(o);
      return () => oyentes.delete(o);
    },
    () => version,
  );
}

function useConsulta<T>(cargar: () => Promise<T>, inicial: T, activo = true) {
  const v = useVersion();
  const [datos, setDatos] = useState<T>(inicial);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!activo) return;
    let vigente = true;
    cargar()
      .then((d) => vigente && (setDatos(d), setError(null)))
      .catch((e: Error) => vigente && setError(e.message))
      .finally(() => vigente && setCargando(false));
    return () => {
      vigente = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v, n, activo]);
  const recargar = useCallback(() => setN((x) => x + 1), []);
  return { datos, cargando, error, recargar };
}

export const useMisSolicitudes = () =>
  useConsulta<Solicitud[]>(() => req('/mias'), []);
export const useTodasSolicitudes = () =>
  useConsulta<Solicitud[]>(() => req(''), []);
export const useMiBloqueo = (activo = true) =>
  useConsulta<EstadoBloqueo | null>(() => req('/mi-bloqueo'), null, activo);
export const useCatalogo = (tipo: 'area' | 'naturaleza') =>
  useConsulta<CatalogoItem[]>(() => req(`/catalogo/${tipo}`), []);
export const useResponsables = () =>
  useConsulta<Responsable[]>(() => req('/responsables'), []);
export const useOtsDisponibles = () =>
  useConsulta<OtDisponible[]>(() => req('/ots-disponibles'), []);
export const useConfigCalificacion = () =>
  useConsulta<ConfigCalificacion | null>(
    () => req('/config/calificacion'),
    null,
  );
export const useBloqueos = () =>
  useConsulta<UsuarioBloqueo[]>(() => req('/bloqueos'), []);

// ---------------------------------------------------------------------------
// Acciones
// ---------------------------------------------------------------------------

export interface DatosSolicitud {
  area: string;
  tipo: string;
  p1: number;
  descripcion: string;
  ubicacion: string;
  enlace?: string;
}

function formulario(campos: Record<string, string>, adjuntos: Adjunto[]) {
  const f = new FormData();
  Object.entries(campos).forEach(([k, v]) => f.append(k, v));
  adjuntos.forEach((a) => a.file && f.append('archivos', a.file, a.nombre));
  return f;
}

const tras = async <T>(p: Promise<T>) => {
  const r = await p;
  notificarCambio();
  // La solicitud se guardó pero algún archivo no se pudo subir (SharePoint).
  const aviso = (r as { advertencia?: string } | undefined)?.advertencia;
  if (aviso) window.alert(aviso);
  return r;
};

export const api = {
  una: (id: number) => req<Solicitud>(`/${id}`),

  crear: (d: DatosSolicitud, adjuntos: Adjunto[]) =>
    tras(
      req<Solicitud>('', {
        form: formulario({ datos: JSON.stringify(d) }, adjuntos),
      }),
    ),

  editar: (
    id: number,
    d: DatosSolicitud,
    nuevos: Adjunto[],
    quitar: number[],
  ) =>
    tras(
      req<Solicitud>(`/${id}`, {
        method: 'PUT',
        form: formulario(
          { datos: JSON.stringify(d), quitar: JSON.stringify(quitar) },
          nuevos,
        ),
      }),
    ),

  reabrir: (id: number, motivo: string, adjuntos: Adjunto[]) =>
    tras(
      req<Solicitud>(`/${id}/reabrir`, {
        form: formulario({ motivo }, adjuntos),
      }),
    ),

  /** Acciones simples: anular, aceptar, concluir, mensaje, etc. */
  accion: <T = Solicitud>(id: number, accion: string, datos: object = {}) =>
    tras(req<T>(`/${id}/${accion}`, { json: datos })),

  fijarBloqueo: (
    usuarioId: number,
    modo: 'permitir' | 'bloquear',
    motivo: string,
    hasta: string | null,
  ) =>
    tras(
      req(`/bloqueos/${usuarioId}`, {
        method: 'PUT',
        json: { modo, motivo, hasta },
      }),
    ),
  quitarBloqueo: (usuarioId: number) =>
    tras(req(`/bloqueos/${usuarioId}`, { method: 'DELETE' })),

  fijarConfigCalificacion: (d: {
    modo: ConfigCalificacion['modo'];
    desde?: string | null;
    hasta?: string | null;
  }) =>
    tras(
      req<ConfigCalificacion>('/config/calificacion', {
        method: 'PUT',
        json: d,
      }),
    ),

  crearCatalogo: (tipo: string, nombre: string) =>
    tras(req<CatalogoItem>(`/catalogo/${tipo}`, { json: { nombre } })),
  actualizarCatalogo: (id: number, nombre: string) =>
    tras(
      req<CatalogoItem>(`/catalogo/item/${id}`, {
        method: 'PUT',
        json: { nombre },
      }),
    ),
  eliminarCatalogo: (id: number) =>
    tras(req(`/catalogo/item/${id}`, { method: 'DELETE' })),

  estadoCorreo: () => req<EstadoCorreo>('/correos/estado'),
  correos: () => req<CorreoRegistro[]>('/correos'),
  reintentarCorreos: (ids: number[]) =>
    req<{ ok: boolean; error?: string; reintentados?: number }>(
      '/correos/reintentar',
      { json: { ids } },
    ),
  probarCorreo: (para: string) =>
    req<{ ok: boolean; error?: string }>('/correos/prueba', {
      json: { para },
    }),

  /** Descarga un adjunto con la sesión y devuelve una URL local (blob). */
  async urlAdjunto(id: number): Promise<string> {
    const res = await fetch(`${BASE}/adjuntos/${id}`, {
      headers: { Authorization: `Bearer ${token()}` },
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new Error(data?.message || 'No se pudo abrir el archivo.');
    }
    return URL.createObjectURL(await res.blob());
  },
};
