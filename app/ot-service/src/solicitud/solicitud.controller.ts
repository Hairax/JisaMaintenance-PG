import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { CorreoService } from './correo.service';
import {
  Actor,
  AdjuntoNuevo,
  DatosSolicitud,
  SolicitudService,
} from './solicitud.service';

// El api-gateway valida el token y envía siempre `actor` (el usuario de la
// sesión): quién crea, edita o gestiona sale de ahí, no del navegador.
interface P {
  actor: Actor;
  id: number;
}

@Controller()
export class SolicitudController {
  constructor(
    private readonly svc: SolicitudService,
    private readonly correo: CorreoService,
  ) {}

  @MessagePattern('solicitud.mias')
  mias(@Payload() p: P) {
    return this.svc.mias(p.actor);
  }

  @MessagePattern('solicitud.todas')
  todas(@Payload() p: P) {
    return this.svc.todas(p.actor);
  }

  @MessagePattern('solicitud.una')
  una(@Payload() p: P) {
    return this.svc.una(p.actor, p.id);
  }

  @MessagePattern('solicitud.adjunto')
  adjunto(@Payload() p: P) {
    return this.svc.adjunto(p.actor, p.id);
  }

  @MessagePattern('solicitud.responsables')
  responsables() {
    return this.svc.responsables();
  }

  @MessagePattern('solicitud.otsDisponibles')
  otsDisponibles(@Payload() p: P) {
    return this.svc.otsDisponibles(p.actor);
  }

  @MessagePattern('solicitud.crear')
  crear(
    @Payload() p: P & { datos: DatosSolicitud; adjuntos?: AdjuntoNuevo[] },
  ) {
    return this.svc.crear(p.actor, p.datos, p.adjuntos ?? []);
  }

  @MessagePattern('solicitud.editar')
  editar(
    @Payload()
    p: P & {
      datos: DatosSolicitud;
      adjuntos?: AdjuntoNuevo[];
      quitar?: number[];
    },
  ) {
    return this.svc.editar(
      p.actor,
      p.id,
      p.datos,
      p.adjuntos ?? [],
      p.quitar ?? [],
    );
  }

  @MessagePattern('solicitud.agregarAdjuntos')
  agregarAdjuntos(
    @Payload() p: P & { adjuntos: AdjuntoNuevo[]; atencionId?: number | null },
  ) {
    return this.svc.agregarAdjuntos(p.actor, p.id, p.adjuntos, p.atencionId);
  }

  @MessagePattern('solicitud.anularPropia')
  anularPropia(@Payload() p: P & { motivo: string }) {
    return this.svc.anularPropia(p.actor, p.id, p.motivo);
  }

  @MessagePattern('solicitud.confirmarCierre')
  confirmarCierre(
    @Payload() p: P & { calificacion?: number; comentario?: string },
  ) {
    return this.svc.confirmarCierre(
      p.actor,
      p.id,
      p.calificacion,
      p.comentario,
    );
  }

  @MessagePattern('solicitud.reabrir')
  reabrir(@Payload() p: P & { motivo: string; adjuntos?: AdjuntoNuevo[] }) {
    return this.svc.reabrir(p.actor, p.id, p.motivo, p.adjuntos ?? []);
  }

  @MessagePattern('solicitud.mensaje')
  mensaje(@Payload() p: P & { texto: string }) {
    return this.svc.mensaje(p.actor, p.id, p.texto);
  }

  @MessagePattern('solicitud.aceptar')
  aceptar(
    @Payload()
    p: P & {
      naturaleza?: string;
      responsableId?: number;
      p2?: number;
      diasEstimados?: number;
      mensaje?: string;
    },
  ) {
    return this.svc.aceptar(p.actor, p.id, p);
  }

  @MessagePattern('solicitud.anular')
  anular(@Payload() p: P & { motivo: string }) {
    return this.svc.anular(p.actor, p.id, p.motivo);
  }

  @MessagePattern('solicitud.postergar')
  postergar(@Payload() p: P & { motivo: string }) {
    return this.svc.postergar(p.actor, p.id, p.motivo);
  }

  @MessagePattern('solicitud.reanudar')
  reanudar(@Payload() p: P) {
    return this.svc.reanudar(p.actor, p.id);
  }

  @MessagePattern('solicitud.asignarOt')
  asignarOt(@Payload() p: P & { otId: number }) {
    return this.svc.asignarOt(p.actor, p.id, p.otId);
  }

  @MessagePattern('solicitud.quitarOt')
  quitarOt(@Payload() p: P) {
    return this.svc.quitarOt(p.actor, p.id);
  }

  @MessagePattern('solicitud.concluir')
  concluir(@Payload() p: P & { trabajo: string; mensaje?: string }) {
    return this.svc.concluir(p.actor, p.id, p.trabajo, p.mensaje);
  }

  @MessagePattern('solicitud.editarTrabajo')
  editarTrabajo(@Payload() p: P & { trabajo: string }) {
    return this.svc.editarTrabajo(p.actor, p.id, p.trabajo);
  }

  @MessagePattern('solicitud.forzarCierre')
  forzarCierre(@Payload() p: P & { motivo: string }) {
    return this.svc.forzarCierre(p.actor, p.id, p.motivo);
  }

  @MessagePattern('solicitud.rechazarReapertura')
  rechazarReapertura(
    @Payload() p: P & { motivo: string; crearNueva?: boolean },
  ) {
    return this.svc.rechazarReapertura(p.actor, p.id, p.motivo, !!p.crearNueva);
  }

  // --- Bloqueo por cierres pendientes ---

  @MessagePattern('solicitud.miBloqueo')
  miBloqueo(@Payload() p: P) {
    return this.svc.estadoBloqueo(p.actor?.id);
  }

  @MessagePattern('solicitud.bloqueos')
  bloqueos(@Payload() p: P) {
    return this.svc.listaBloqueos(p.actor);
  }

  @MessagePattern('solicitud.fijarBloqueo')
  fijarBloqueo(
    @Payload()
    p: P & {
      usuarioId: number;
      modo: 'permitir' | 'bloquear';
      motivo: string;
      hasta?: string | null;
    },
  ) {
    return this.svc.fijarBloqueo(
      p.actor,
      p.usuarioId,
      p.modo,
      p.motivo,
      p.hasta,
    );
  }

  @MessagePattern('solicitud.quitarBloqueo')
  quitarBloqueo(@Payload() p: P & { usuarioId: number }) {
    return this.svc.quitarBloqueo(p.actor, p.usuarioId);
  }

  // --- Listas: áreas y naturalezas ---

  @MessagePattern('solicitud.config.calificacion')
  configCalificacion() {
    return this.svc.calificacionObligatoria();
  }

  @MessagePattern('solicitud.config.fijarCalificacion')
  fijarConfigCalificacion(
    @Payload()
    p: P & { modo?: string; desde?: string | null; hasta?: string | null },
  ) {
    return this.svc.fijarCalificacionObligatoria(p.actor, p);
  }

  @MessagePattern('solicitud.catalogo.listar')
  listarCatalogo(@Payload() p: { tipo: string }) {
    return this.svc.listarCatalogo(p.tipo);
  }

  @MessagePattern('solicitud.catalogo.crear')
  crearCatalogo(@Payload() p: P & { tipo: string; nombre: string }) {
    return this.svc.crearCatalogo(p.actor, p.tipo, p.nombre);
  }

  @MessagePattern('solicitud.catalogo.actualizar')
  actualizarCatalogo(@Payload() p: P & { nombre: string }) {
    return this.svc.actualizarCatalogo(p.actor, p.id, p.nombre);
  }

  @MessagePattern('solicitud.catalogo.eliminar')
  eliminarCatalogo(@Payload() p: P) {
    return this.svc.eliminarCatalogo(p.actor, p.id);
  }

  // --- Correo ---

  @MessagePattern('solicitud.correo.estado')
  estadoCorreo() {
    return this.correo.estado();
  }

  @MessagePattern('solicitud.correo.listar')
  listarCorreos(@Payload() p: P) {
    this.svc.exigirGestor(p.actor);
    return this.correo.listar();
  }

  @MessagePattern('solicitud.correo.reintentar')
  reintentarCorreos(@Payload() p: P & { ids: number[] }) {
    this.svc.exigirGestor(p.actor);
    return this.correo.reintentar(p.ids ?? []);
  }

  @MessagePattern('solicitud.correo.probar')
  async probarCorreo(@Payload() p: P & { para: string }) {
    if (p.actor?.cargo !== 'admin')
      return {
        ok: false,
        error: 'Solo un administrador puede probar el correo.',
      };
    return this.correo.probar(p.para || p.actor.correo);
  }
}
