import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { existsSync, mkdirSync } from 'fs';
import { readFile, unlink, writeFile } from 'fs/promises';
import { basename, extname, join, resolve } from 'path';

// Dónde se guardan los adjuntos de las Solicitudes de Servicio.
//
// ADJUNTOS_DESTINO=sharepoint → biblioteca de SharePoint por Microsoft Graph
//   (aplicación "JISA-Mantenimiento-Adjuntos", permiso Sites.Selected con rol
//   write, OAuth 2.0 client credentials). Cada solicitud tiene su carpeta:
//     Adjuntos Mantenimiento/SS-0001/foto.jpg
//   En la base se guarda la referencia "sp:<id del elemento>", que sigue
//   siendo válida aunque el archivo se mueva o se renombre en SharePoint.
// ADJUNTOS_DESTINO=local (por defecto) → disco del servidor (ADJUNTOS_DIR).
//
// Los adjuntos ya guardados en disco se siguen leyendo aunque se cambie a
// SharePoint: la referencia indica dónde está cada uno.
//
// El secreto (SP_CLIENT_SECRET) solo vive en el .env del servidor; nunca se
// registran tokens ni el secreto.

const GRAPH = 'https://graph.microsoft.com/v1.0';
const PREFIJO_SP = 'sp:';

export interface ArchivoGuardado {
  /** Referencia para la base: nombre en disco o "sp:<itemId>". */
  archivo: string;
}

export class AlmacenAdjuntos {
  private readonly logger = new Logger('Adjuntos');
  private readonly dir =
    process.env.ADJUNTOS_DIR?.trim() ||
    resolve(__dirname, '..', '..', '..', 'uploads', 'solicitudes');
  private token?: { valor: string; vence: number };

  constructor() {
    if (!existsSync(this.dir)) mkdirSync(this.dir, { recursive: true });
    const e = this.estado();
    this.logger.log(
      e.destino === 'sharepoint'
        ? e.faltan.length
          ? `SharePoint seleccionado pero faltan: ${e.faltan.join(', ')}`
          : 'Adjuntos en SharePoint (Microsoft Graph)'
        : `Adjuntos en disco: ${this.dir}`,
    );
  }

  estado() {
    const env = process.env;
    const destino: 'sharepoint' | 'local' =
      env.ADJUNTOS_DESTINO?.trim().toLowerCase() === 'sharepoint'
        ? 'sharepoint'
        : 'local';
    const faltan =
      destino === 'sharepoint'
        ? (
            [
              ['SP_TENANT_ID', env.SP_TENANT_ID],
              ['SP_CLIENT_ID', env.SP_CLIENT_ID],
              ['SP_CLIENT_SECRET', env.SP_CLIENT_SECRET],
            ] as const
          )
            .filter(([, v]) => !v?.trim())
            .map(([k]): string => k)
            .concat(
              env.SP_DRIVE_ID?.trim() || env.SP_SITE_ID?.trim()
                ? []
                : ['SP_SITE_ID (o SP_DRIVE_ID)'],
            )
        : [];
    return { destino, faltan };
  }

  /** Guarda un archivo de la solicitud `numero` (ej. "SS-0001"). */
  async guardar(
    numero: string,
    nombre: string,
    tipo: string,
    datos: Buffer,
  ): Promise<ArchivoGuardado> {
    const ext = extname(nombre).toLowerCase();
    if (this.estado().destino === 'local') {
      const archivo = `${Date.now()}-${randomUUID()}${ext}`;
      await writeFile(join(this.dir, archivo), datos);
      return { archivo };
    }
    const ruta = [this.carpetaRaiz(), numero, limpiarNombre(nombre)]
      .filter(Boolean)
      .map(encodeURIComponent)
      .join('/');
    // Subida simple (hasta 250 MB); si ya existe un archivo con ese nombre
    // en la carpeta, SharePoint lo renombra ("foto 1.jpg").
    const res = await this.graph(
      `/drives/${await this.driveId()}/root:/${ruta}:/content?@microsoft.graph.conflictBehavior=rename`,
      {
        method: 'PUT',
        headers: { 'Content-Type': tipo || 'application/octet-stream' },
        body: datos,
      },
    );
    const item = (await res.json()) as { id?: string };
    if (!item.id)
      throw new ServiceUnavailableException(
        'SharePoint no devolvió el archivo guardado.',
      );
    return { archivo: `${PREFIJO_SP}${item.id}` };
  }

  /** Contenido de un adjunto (de disco o de SharePoint). */
  async leer(archivo: string): Promise<Buffer | null> {
    if (!archivo.startsWith(PREFIJO_SP)) {
      const ruta = join(this.dir, basename(archivo));
      return existsSync(ruta) ? readFile(ruta) : null;
    }
    const id = archivo.slice(PREFIJO_SP.length);
    // Graph responde con una redirección a una URL de descarga temporal.
    const res = await this.graph(
      `/drives/${await this.driveId()}/items/${encodeURIComponent(id)}/content`,
      {},
      true,
    );
    if (res.status === 404) return null;
    return Buffer.from(await res.arrayBuffer());
  }

  /** Borra un adjunto. No lanza: un archivo huérfano no debe romper la acción. */
  async eliminar(archivo: string) {
    try {
      if (!archivo.startsWith(PREFIJO_SP)) {
        await unlink(join(this.dir, basename(archivo)));
        return;
      }
      const id = archivo.slice(PREFIJO_SP.length);
      await this.graph(
        `/drives/${await this.driveId()}/items/${encodeURIComponent(id)}`,
        { method: 'DELETE' },
        true,
      );
    } catch (err) {
      this.logger.warn(
        `No se pudo borrar el adjunto ${archivo}: ${(err as Error).message}`,
      );
    }
  }

  // -------------------------------------------------------------------------

  private drive?: string;

  /**
   * Biblioteca de documentos: SP_DRIVE_ID si se indica; si no, se busca por
   * nombre (SP_BIBLIOTECA, "Adjuntos Mantenimiento") en el sitio SP_SITE_ID.
   * Buscarla evita errores al copiar el Drive ID a mano.
   */
  private async driveId(): Promise<string> {
    const fijo = process.env.SP_DRIVE_ID?.trim();
    if (fijo) return fijo; // sin codificar: Graph no acepta "b%21"
    if (this.drive) return this.drive;
    const sitio = process.env.SP_SITE_ID!.trim();
    const nombre = (
      process.env.SP_BIBLIOTECA ?? 'Adjuntos Mantenimiento'
    ).trim();
    const res = await this.graph(`/sites/${sitio}/drives?$select=id,name`);
    const { value = [] } = (await res.json()) as {
      value?: { id: string; name: string }[];
    };
    const d = value.find((x) => x.name.toLowerCase() === nombre.toLowerCase());
    if (!d)
      throw new ServiceUnavailableException(
        `No se encontró la biblioteca "${nombre}" en SharePoint (hay: ${value.map((x) => x.name).join(', ')}).`,
      );
    this.drive = d.id;
    return d.id;
  }

  /** Subcarpeta opcional dentro de la biblioteca (SP_CARPETA). */
  private carpetaRaiz() {
    return (process.env.SP_CARPETA ?? '').trim().replace(/^\/+|\/+$/g, '');
  }

  /**
   * Llamada a Graph con el token de la aplicación. Ante 401 renueva el
   * token una vez. `permitir404`: devuelve la respuesta 404 sin lanzar.
   */
  private async graph(
    ruta: string,
    init: RequestInit = {},
    permitir404 = false,
  ): Promise<Response> {
    const { faltan } = this.estado();
    if (faltan.length)
      throw new ServiceUnavailableException(
        `Falta configurar SharePoint: ${faltan.join(', ')}`,
      );
    for (let intento = 0; intento < 2; intento++) {
      const token = await this.obtenerToken(intento > 0);
      let res: Response;
      try {
        res = await fetch(`${GRAPH}${ruta}`, {
          ...init,
          headers: {
            ...(init.headers as Record<string, string>),
            Authorization: `Bearer ${token}`,
          },
          signal: AbortSignal.timeout(60_000),
        });
      } catch (err) {
        throw new ServiceUnavailableException(
          `Sin conexión con SharePoint: ${(err as Error).message}`,
        );
      }
      if (res.status === 401 && intento === 0) continue;
      if (res.ok || (permitir404 && res.status === 404)) return res;
      const detalle = (await res.text().catch(() => '')).slice(0, 300);
      this.logger.warn(
        `Graph ${res.status} en ${init.method ?? 'GET'}: ${detalle}`,
      );
      throw new ServiceUnavailableException(
        res.status === 403
          ? 'SharePoint rechazó el acceso (permiso Sites.Selected/rol write).'
          : `Error de SharePoint (${res.status}). Intente nuevamente.`,
      );
    }
    throw new ServiceUnavailableException(
      'SharePoint rechazó la autenticación.',
    );
  }

  private async obtenerToken(renovar: boolean): Promise<string> {
    if (!renovar && this.token && this.token.vence > Date.now() + 60_000)
      return this.token.valor;
    const env = process.env;
    let res: Response;
    try {
      res = await fetch(
        `https://login.microsoftonline.com/${env.SP_TENANT_ID!.trim()}/oauth2/v2.0/token`,
        {
          method: 'POST',
          body: new URLSearchParams({
            client_id: env.SP_CLIENT_ID!.trim(),
            client_secret: env.SP_CLIENT_SECRET!.trim(),
            scope: 'https://graph.microsoft.com/.default',
            grant_type: 'client_credentials',
          }),
          signal: AbortSignal.timeout(30_000),
        },
      );
    } catch (err) {
      throw new ServiceUnavailableException(
        `Sin conexión con Microsoft Entra ID: ${(err as Error).message}`,
      );
    }
    const data = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error_description?: string;
    };
    if (!res.ok || !data.access_token) {
      this.logger.warn(
        `Token de SharePoint rechazado (${res.status}): ${(data.error_description ?? '').slice(0, 200)}`,
      );
      throw new ServiceUnavailableException(
        'No se pudo autenticar con SharePoint (revisar SP_CLIENT_ID / SP_CLIENT_SECRET).',
      );
    }
    this.token = {
      valor: data.access_token,
      vence: Date.now() + (data.expires_in ?? 3600) * 1000,
    };
    return data.access_token;
  }
}

/** Nombre seguro para SharePoint (sin caracteres no permitidos). */
function limpiarNombre(nombre: string) {
  const limpio = nombre
    .replace(/["*:<>?/\\|#%~&{}]/g, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 150);
  return limpio || `archivo${extname(nombre)}`;
}
