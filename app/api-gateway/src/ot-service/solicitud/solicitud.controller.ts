import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Inject,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Res,
  UnauthorizedException,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { extname } from 'path';
import { firstValueFrom } from 'rxjs';
import { AlmacenAdjuntos } from './almacen-adjuntos';

// Solicitudes de Servicio. A diferencia del resto de la API, aquí cada
// petición exige la sesión (JWT): el usuario sale del token, validado por
// auth-service, y se envía al ot-service como `actor`.
//
// Adjuntos: se guardan en SharePoint o en disco según ADJUNTOS_DESTINO (ver
// almacen-adjuntos.ts). Primero se crea/edita/reabre la solicitud y después
// se suben sus archivos a la carpeta de esa solicitud (SS-0001/...); en la
// base solo quedan sus datos y la referencia.

const MAX_MB = Number(process.env.ADJUNTOS_MAX_MB) || 10;
const MAX_ARCHIVOS = 5;
const EXTENSIONES = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.heic',
  '.heif',
  '.bmp',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.txt',
  '.csv',
  '.mp4',
  '.mov',
]);

interface Archivo {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

interface Actor {
  id: number;
  nombre: string;
  correo: string;
  cargo: string;
}

interface AdjuntoGuardado {
  nombre: string;
  archivo: string;
  tipo: string;
  tamano: number;
}

interface SolicitudResp {
  id: number;
  numero: string;
  atenciones?: { id: number }[];
  archivosEliminados?: string[];
  advertencia?: string;
}

const almacen = new AlmacenAdjuntos();

const subida = FilesInterceptor('archivos', MAX_ARCHIVOS, {
  limits: { fileSize: MAX_MB * 1024 * 1024, files: MAX_ARCHIVOS },
});

/** Acciones simples (JSON) → mensaje del ot-service. */
const ACCIONES: Record<string, string> = {
  'anular-propia': 'solicitud.anularPropia',
  'confirmar-cierre': 'solicitud.confirmarCierre',
  mensaje: 'solicitud.mensaje',
  aceptar: 'solicitud.aceptar',
  anular: 'solicitud.anular',
  postergar: 'solicitud.postergar',
  reanudar: 'solicitud.reanudar',
  'asignar-ot': 'solicitud.asignarOt',
  'quitar-ot': 'solicitud.quitarOt',
  concluir: 'solicitud.concluir',
  'editar-trabajo': 'solicitud.editarTrabajo',
  'forzar-cierre': 'solicitud.forzarCierre',
  'rechazar-reapertura': 'solicitud.rechazarReapertura',
};

@Controller('solicitudes')
export class SolicitudHttpController {
  constructor(
    @Inject('OT_MICROSERVICE') private readonly ot: ClientProxy,
    @Inject('AUTH_SERVICE') private readonly auth: ClientProxy,
  ) {}

  // ----- Lecturas (las rutas fijas van antes de ':id') -----

  @Get('mias')
  async mias(@Headers('authorization') h?: string) {
    return this.enviar('solicitud.mias', { actor: await this.actor(h) });
  }

  @Get()
  async todas(@Headers('authorization') h?: string) {
    return this.enviar('solicitud.todas', { actor: await this.actor(h) });
  }

  @Get('responsables')
  async responsables(@Headers('authorization') h?: string) {
    await this.actor(h);
    return this.enviar('solicitud.responsables', {});
  }

  @Get('ots-disponibles')
  async otsDisponibles(@Headers('authorization') h?: string) {
    return this.enviar('solicitud.otsDisponibles', {
      actor: await this.actor(h),
    });
  }

  @Get('mi-bloqueo')
  async miBloqueo(@Headers('authorization') h?: string) {
    return this.enviar('solicitud.miBloqueo', { actor: await this.actor(h) });
  }

  @Get('bloqueos')
  async bloqueos(@Headers('authorization') h?: string) {
    return this.enviar('solicitud.bloqueos', { actor: await this.actor(h) });
  }

  @Put('bloqueos/:usuarioId')
  async fijarBloqueo(
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
    @Body() b: { modo?: string; motivo?: string; hasta?: string | null },
    @Headers('authorization') h?: string,
  ) {
    return this.enviar('solicitud.fijarBloqueo', {
      actor: await this.actor(h),
      usuarioId,
      modo: b?.modo,
      motivo: b?.motivo,
      hasta: b?.hasta ?? null,
    });
  }

  @Delete('bloqueos/:usuarioId')
  async quitarBloqueo(
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
    @Headers('authorization') h?: string,
  ) {
    return this.enviar('solicitud.quitarBloqueo', {
      actor: await this.actor(h),
      usuarioId,
    });
  }

  /** Si la calificación del servicio es obligatoria al confirmar el cierre. */
  @Get('config/calificacion')
  async configCalificacion(@Headers('authorization') h?: string) {
    await this.actor(h);
    return this.enviar('solicitud.config.calificacion', {});
  }

  @Put('config/calificacion')
  async fijarConfigCalificacion(
    @Body() b: { modo?: string; desde?: string | null; hasta?: string | null },
    @Headers('authorization') h?: string,
  ) {
    return this.enviar('solicitud.config.fijarCalificacion', {
      actor: await this.actor(h),
      modo: b?.modo,
      desde: b?.desde ?? null,
      hasta: b?.hasta ?? null,
    });
  }

  @Get('catalogo/:tipo')
  async catalogo(
    @Param('tipo') tipo: string,
    @Headers('authorization') h?: string,
  ) {
    await this.actor(h);
    return this.enviar('solicitud.catalogo.listar', { tipo });
  }

  @Post('catalogo/:tipo')
  async crearCatalogo(
    @Param('tipo') tipo: string,
    @Body() b: { nombre?: string },
    @Headers('authorization') h?: string,
  ) {
    return this.enviar('solicitud.catalogo.crear', {
      actor: await this.actor(h),
      tipo,
      nombre: b?.nombre,
    });
  }

  @Put('catalogo/item/:id')
  async actualizarCatalogo(
    @Param('id', ParseIntPipe) id: number,
    @Body() b: { nombre?: string },
    @Headers('authorization') h?: string,
  ) {
    return this.enviar('solicitud.catalogo.actualizar', {
      actor: await this.actor(h),
      id,
      nombre: b?.nombre,
    });
  }

  @Delete('catalogo/item/:id')
  async eliminarCatalogo(
    @Param('id', ParseIntPipe) id: number,
    @Headers('authorization') h?: string,
  ) {
    return this.enviar('solicitud.catalogo.eliminar', {
      actor: await this.actor(h),
      id,
    });
  }

  @Get('correos/estado')
  async estadoCorreo(@Headers('authorization') h?: string) {
    await this.actor(h);
    return this.enviar('solicitud.correo.estado', {});
  }

  @Get('correos')
  async correos(@Headers('authorization') h?: string) {
    return this.enviar('solicitud.correo.listar', {
      actor: await this.actor(h),
    });
  }

  @Post('correos/reintentar')
  async reintentarCorreos(
    @Body() b: { ids?: number[] },
    @Headers('authorization') h?: string,
  ) {
    return this.enviar('solicitud.correo.reintentar', {
      actor: await this.actor(h),
      ids: Array.isArray(b?.ids) ? b.ids : [],
    });
  }

  @Post('correos/prueba')
  async probarCorreo(
    @Body() b: { para?: string },
    @Headers('authorization') h?: string,
  ) {
    return this.enviar('solicitud.correo.probar', {
      actor: await this.actor(h),
      para: b?.para,
    });
  }

  /** Descarga/visualiza un adjunto (con la sesión de quien puede ver la solicitud). */
  @Get('adjuntos/:id')
  async descargar(
    @Param('id', ParseIntPipe) id: number,
    @Res() res: Response,
    @Headers('authorization') h?: string,
  ) {
    const a = await this.enviar<{
      nombre: string;
      archivo: string;
      tipo: string;
    }>('solicitud.adjunto', { actor: await this.actor(h), id });
    const datos = await almacen.leer(a.archivo);
    if (!datos) throw new NotFoundException('El archivo ya no existe.');
    res.setHeader('Content-Type', a.tipo || 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${a.nombre.replace(/[^\w.-]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(a.nombre)}`,
    );
    res.send(datos);
  }

  @Get(':id')
  async una(
    @Param('id', ParseIntPipe) id: number,
    @Headers('authorization') h?: string,
  ) {
    return this.enviar('solicitud.una', { actor: await this.actor(h), id });
  }

  // ----- Escrituras con archivos (multipart: campo "datos" JSON + "archivos") -----

  @Post()
  @UseInterceptors(subida)
  async crear(
    @Body('datos') datos: string,
    @UploadedFiles() archivos: Archivo[] = [],
    @Headers('authorization') h?: string,
  ) {
    const actor = await this.actor(h);
    const validos = validarArchivos(archivos);
    const s = await this.enviar<SolicitudResp>('solicitud.crear', {
      actor,
      datos: json(datos),
    });
    return this.subirYRegistrar(actor, s, validos);
  }

  @Put(':id')
  @UseInterceptors(subida)
  async editar(
    @Param('id', ParseIntPipe) id: number,
    @Body('datos') datos: string,
    @Body('quitar') quitar: string,
    @UploadedFiles() archivos: Archivo[] = [],
    @Headers('authorization') h?: string,
  ) {
    const actor = await this.actor(h);
    const validos = validarArchivos(archivos);
    const r = await this.enviar<SolicitudResp>('solicitud.editar', {
      actor,
      id,
      datos: json(datos),
      adjuntos: [],
      quitar: json(quitar) ?? [],
    });
    for (const f of r.archivosEliminados ?? []) await almacen.eliminar(f);
    delete r.archivosEliminados;
    return this.subirYRegistrar(actor, r, validos);
  }

  @Post(':id/reabrir')
  @UseInterceptors(subida)
  async reabrir(
    @Param('id', ParseIntPipe) id: number,
    @Body('motivo') motivo: string,
    @UploadedFiles() archivos: Archivo[] = [],
    @Headers('authorization') h?: string,
  ) {
    const actor = await this.actor(h);
    const validos = validarArchivos(archivos);
    const s = await this.enviar<SolicitudResp>('solicitud.reabrir', {
      actor,
      id,
      motivo,
      adjuntos: [],
    });
    const reapertura = s.atenciones?.[s.atenciones.length - 1]?.id;
    return this.subirYRegistrar(actor, s, validos, reapertura);
  }

  // ----- Acciones simples -----

  @Post(':id/:accion')
  async accion(
    @Param('id', ParseIntPipe) id: number,
    @Param('accion') accion: string,
    @Body() body: Record<string, unknown>,
    @Headers('authorization') h?: string,
  ) {
    const patron = ACCIONES[accion];
    if (!patron) throw new NotFoundException('Acción no válida.');
    return this.enviar(patron, {
      ...(body ?? {}),
      actor: await this.actor(h),
      id,
    });
  }

  // ----- Internos -----

  private async actor(authorization?: string): Promise<Actor> {
    const token = authorization?.startsWith('Bearer ')
      ? authorization.slice(7)
      : undefined;
    if (!token)
      throw new UnauthorizedException(
        'Sesión requerida. Vuelva a iniciar sesión.',
      );
    let u: {
      id: number;
      name?: string;
      lastName?: string;
      email?: string;
      cargo?: string;
    };
    try {
      u = await firstValueFrom(this.auth.send('auth.verify', { token }));
    } catch {
      throw new UnauthorizedException(
        'Su sesión expiró. Vuelva a iniciar sesión.',
      );
    }
    return {
      id: u.id,
      nombre:
        `${u.name ?? ''} ${u.lastName ?? ''}`.trim() || `Usuario #${u.id}`,
      correo: u.email ?? '',
      cargo: u.cargo ?? '',
    };
  }

  private enviar<T = unknown>(patron: string, datos: unknown): Promise<T> {
    return firstValueFrom(this.ot.send<T>(patron, datos));
  }

  /**
   * Sube los archivos a la carpeta de la solicitud y los registra. La
   * solicitud ya quedó guardada: si la subida falla se devuelve igual, con
   * una advertencia, para no perder lo que el usuario escribió.
   */
  private async subirYRegistrar(
    actor: Actor,
    s: SolicitudResp,
    archivos: (Archivo & { nombre: string })[],
    atencionId?: number,
  ): Promise<SolicitudResp> {
    if (!archivos.length) return s;
    const guardados: AdjuntoGuardado[] = [];
    try {
      for (const f of archivos) {
        const { archivo } = await almacen.guardar(
          s.numero,
          f.nombre,
          f.mimetype,
          f.buffer,
        );
        guardados.push({
          nombre: f.nombre,
          archivo,
          tipo: f.mimetype || 'application/octet-stream',
          tamano: f.size,
        });
      }
      return await this.enviar<SolicitudResp>('solicitud.agregarAdjuntos', {
        actor,
        id: s.id,
        adjuntos: guardados,
        atencionId: atencionId ?? null,
      });
    } catch (err) {
      await Promise.all(guardados.map((g) => almacen.eliminar(g.archivo)));
      const motivo =
        (err as { message?: string })?.message ?? 'error desconocido';
      return {
        ...s,
        advertencia: `${s.numero} se guardó, pero no se pudieron subir los archivos (${motivo}). Intente adjuntarlos de nuevo.`,
      };
    }
  }
}

/** Tipos permitidos; recupera el nombre con tildes (multer lo da en latin1). */
function validarArchivos(archivos: Archivo[] = []) {
  return archivos.map((f) => {
    const nombre = Buffer.from(f.originalname, 'latin1')
      .toString('utf8')
      .slice(0, 200);
    if (!EXTENSIONES.has(extname(nombre).toLowerCase()))
      throw new BadRequestException(`Tipo de archivo no permitido: ${nombre}`);
    return { ...f, nombre };
  });
}

function json(v?: string) {
  if (!v) return undefined;
  try {
    return JSON.parse(v) as unknown;
  } catch {
    throw new BadRequestException('Datos con formato inválido.');
  }
}
