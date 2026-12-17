import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { createSign, randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { createTransport } from 'nodemailer';
import { DataSource, In, LessThanOrEqual, Repository } from 'typeorm';
import { CorreoSalida } from './entities/solicitud.entities';

// Envío de correos con Microsoft 365 usando OAuth 2.0 "client credentials":
// el sistema se autentica como la aplicación registrada en Entra ID
// ("JISA - Sistemas Notificaciones"), sin la contraseña del buzón.
//
// Transporte (CORREO_TRANSPORTE):
//   smtp  (por defecto, lo configurado por TI): smtp.office365.com:587,
//         STARTTLS + SASL XOAUTH2, token con scope outlook.office365.com
//         (rol SMTP.SendAsApp limitado a servicios@jisabolivia.com).
//   graph: Microsoft Graph sendMail (requiere el permiso Mail.Send).
//
// Variables (ot-service/.env, ver .env.example):
//   CORREO_HABILITADO=true
//   MS_TENANT_ID, MS_CLIENT_ID
//   MS_CLIENT_SECRET (el "Valor" del secreto, no su Id.) o bien
//   MS_CERT_KEY_PATH + MS_CERT_THUMBPRINT (certificado)
//   CORREO_REMITENTE=servicios@jisabolivia.com
//   APP_URL=http://192.168.5.5:8095   (enlaces de los correos)
//
// Nunca se registran tokens, secretos ni cadenas XOAUTH2.
//
// Cada correo se guarda primero en `correo_salida` y un proceso en segundo
// plano lo envía, con reintentos y espera creciente ante fallos temporales.
// Si el correo está desactivado (o faltan datos), se registra como
// "omitido": así se ve qué se habría enviado, sin acumular envíos viejos.

const GRAPH = 'https://graph.microsoft.com/v1.0';
const transporte = () =>
  (process.env.CORREO_TRANSPORTE ?? 'smtp').trim().toLowerCase() === 'graph'
    ? 'graph'
    : 'smtp';
const SCOPES = {
  smtp: 'https://outlook.office365.com/.default',
  graph: 'https://graph.microsoft.com/.default',
};
const ESPERAS_MIN = [1, 5, 15, 60, 240]; // espera antes de cada reintento
const INTERVALO_MS = 60_000;

export interface EstadoCorreo {
  habilitado: boolean;
  configurado: boolean;
  remitente: string;
  metodo: 'certificado' | 'secreto' | null;
  transporte: 'smtp' | 'graph';
  faltan: string[];
}

class ErrorEnvio extends Error {
  constructor(
    message: string,
    readonly reintentable: boolean,
    readonly esperaSeg?: number,
  ) {
    super(message);
  }
}

@Injectable()
export class CorreoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Correo');
  private readonly repo: Repository<CorreoSalida>;
  private timer?: NodeJS.Timeout;
  private procesando = false;
  private token?: { valor: string; vence: number; scope: string };

  constructor(@Inject('DATA_SOURCE') ds: DataSource) {
    this.repo = ds.getRepository(CorreoSalida);
  }

  onModuleInit() {
    const e = this.estado();
    this.logger.log(
      e.habilitado && e.configurado
        ? `Correo habilitado (${e.transporte}, ${e.metodo}) desde ${e.remitente}`
        : `Correo desactivado${e.faltan.length ? ` (faltan: ${e.faltan.join(', ')})` : ''}: los correos se registran como omitidos`,
    );
    this.timer = setInterval(
      () => void this.procesarPendientes(),
      INTERVALO_MS,
    );
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  estado(): EstadoCorreo {
    const env = process.env;
    const cert = !!(env.MS_CERT_KEY_PATH && env.MS_CERT_THUMBPRINT);
    const secreto = !!env.MS_CLIENT_SECRET;
    const faltan = [
      !env.MS_TENANT_ID && 'MS_TENANT_ID',
      !env.MS_CLIENT_ID && 'MS_CLIENT_ID',
      !cert &&
        !secreto &&
        'MS_CLIENT_SECRET o MS_CERT_KEY_PATH/MS_CERT_THUMBPRINT',
      !env.CORREO_REMITENTE && 'CORREO_REMITENTE',
    ].filter(Boolean) as string[];
    return {
      habilitado: env.CORREO_HABILITADO === 'true',
      configurado: faltan.length === 0,
      remitente: env.CORREO_REMITENTE ?? '',
      metodo: cert ? 'certificado' : secreto ? 'secreto' : null,
      transporte: transporte(),
      faltan,
    };
  }

  urlApp(ruta: string) {
    const base = (process.env.APP_URL ?? '').replace(/\/+$/, '');
    return base ? `${base}${ruta}` : '';
  }

  /** Encola un correo por destinatario. Nunca lanza: un correo no debe romper el flujo. */
  async encolar(
    destinatarios: string[],
    asunto: string,
    html: string,
    referencia?: string,
  ) {
    try {
      const { habilitado, configurado, faltan } = this.estado();
      const activo = habilitado && configurado;
      const unicos = [
        ...new Set(destinatarios.map((d) => d?.trim()).filter(Boolean)),
      ];
      if (unicos.length === 0) return;
      await this.repo.save(
        unicos.map((para) =>
          this.repo.create({
            para,
            asunto: asunto.slice(0, 300),
            html: plantilla(asunto, html),
            referencia: referencia ?? null,
            estado: activo ? 'pendiente' : 'omitido',
            ultimoError: activo
              ? null
              : !habilitado
                ? 'Correo desactivado (CORREO_HABILITADO distinto de true)'
                : `Falta configurar: ${faltan.join(', ')}`,
            proximoIntento: activo ? new Date() : null,
          }),
        ),
      );
      if (activo) setImmediate(() => void this.procesarPendientes());
    } catch (err) {
      this.logger.error('No se pudo encolar el correo', err as Error);
    }
  }

  /** Vuelve a poner en cola correos con error (ej. tras corregir el secreto). */
  async reintentar(ids: number[]) {
    const { habilitado, configurado } = this.estado();
    if (!habilitado || !configurado)
      return { ok: false, error: 'El envío de correos no está activo.' };
    const res = await this.repo.update(
      { id: In(ids.map(Number)), estado: 'error' },
      {
        estado: 'pendiente',
        intentos: 0,
        proximoIntento: new Date(),
        ultimoError: null,
      },
    );
    setImmediate(() => void this.procesarPendientes());
    return { ok: true, reintentados: res.affected ?? 0 };
  }

  async listar(limite = 200) {
    return this.repo.find({
      order: { id: 'DESC' },
      take: limite,
      select: [
        'id',
        'para',
        'asunto',
        'estado',
        'intentos',
        'ultimoError',
        'enviadoEn',
        'messageId',
        'referencia',
        'createdAt',
      ],
    });
  }

  /** Envía un correo de prueba al instante y devuelve el resultado. */
  async probar(para: string) {
    const e = this.estado();
    if (!e.configurado)
      return { ok: false, error: `Falta configurar: ${e.faltan.join(', ')}` };
    try {
      await this.enviar(
        para,
        'Prueba de correo - Sistema de Mantenimiento',
        plantilla(
          'Prueba de correo',
          '<p>Si recibe este mensaje, el envío de correos del sistema funciona correctamente.</p>',
        ),
      );
      return { ok: true };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }

  async procesarPendientes() {
    if (this.procesando) return;
    const { habilitado, configurado } = this.estado();
    if (!habilitado || !configurado) return;
    this.procesando = true;
    try {
      const lote = await this.repo.find({
        where: {
          estado: In(['pendiente']),
          // +2 s: DATETIME redondea los milisegundos y el envío inmediato
          // podía quedar "en el futuro" hasta la siguiente vuelta (1 min).
          proximoIntento: LessThanOrEqual(new Date(Date.now() + 2000)),
        },
        order: { id: 'ASC' },
        take: 20,
      });
      for (const c of lote) await this.intentar(c);
    } catch (err) {
      this.logger.error('Error procesando la bandeja de correos', err as Error);
    } finally {
      this.procesando = false;
    }
  }

  private async intentar(c: CorreoSalida) {
    c.intentos += 1;
    try {
      c.messageId = (await this.enviar(c.para, c.asunto, c.html)) ?? null;
      c.estado = 'enviado';
      c.enviadoEn = new Date();
      c.ultimoError = null;
      c.proximoIntento = null;
    } catch (err) {
      const e =
        err instanceof ErrorEnvio
          ? err
          : new ErrorEnvio((err as Error).message, true);
      c.ultimoError = e.message.slice(0, 2000);
      if (e.reintentable && c.intentos <= ESPERAS_MIN.length) {
        const esperaMs =
          (e.esperaSeg ?? 0) * 1000 || ESPERAS_MIN[c.intentos - 1] * 60_000;
        c.proximoIntento = new Date(Date.now() + esperaMs);
      } else {
        c.estado = 'error';
        c.proximoIntento = null;
        this.logger.warn(`Correo #${c.id} a ${c.para} falló: ${e.message}`);
      }
    }
    await this.repo.save(c);
  }

  // -------------------------------------------------------------------------
  // Microsoft Graph
  // -------------------------------------------------------------------------

  /** Envía y devuelve el Message ID (o la respuesta del servidor). */
  private async enviar(para: string, asunto: string, html: string) {
    return transporte() === 'graph'
      ? this.enviarGraph(para, asunto, html)
      : this.enviarSmtp(para, asunto, html);
  }

  /** SMTP de Exchange Online con STARTTLS + XOAUTH2 (guía de TI). */
  private async enviarSmtp(para: string, asunto: string, html: string) {
    const remitente = process.env.CORREO_REMITENTE as string;
    const nombre = process.env.CORREO_NOMBRE?.trim() || 'Mantenimiento JISA';
    for (let intento = 0; intento < 2; intento++) {
      const accessToken = await this.obtenerToken(intento > 0);
      const smtp = createTransport({
        host: process.env.SMTP_HOST?.trim() || 'smtp.office365.com',
        port: Number(process.env.SMTP_PORT) || 587,
        secure: false,
        requireTLS: true, // STARTTLS obligatorio
        name: remitente.split('@')[1], // EHLO jisabolivia.com
        auth: { type: 'OAuth2', user: remitente, accessToken },
        connectionTimeout: 30_000,
        greetingTimeout: 30_000,
        socketTimeout: 60_000,
      });
      try {
        const info = await smtp.sendMail({
          from: { name: nombre, address: remitente },
          to: para,
          subject: asunto,
          html,
        });
        return String(info.messageId ?? info.response ?? '').slice(0, 250);
      } catch (err) {
        const e = err as {
          code?: string;
          responseCode?: number;
          response?: string;
          message: string;
        };
        const codigo = e.responseCode;
        // 535: token vencido/rechazado → se pide uno nuevo una vez.
        if (codigo === 535 && intento === 0) continue;
        const detalle = `SMTP ${codigo ?? e.code ?? ''}: ${(e.response ?? e.message).slice(0, 400)}`;
        // 4xx y fallas de conexión son temporales; 5xx (ej. 535 5.7.3,
        // 550 destinatario inexistente) son definitivas.
        const temporal =
          codigo === undefined ? true : codigo >= 400 && codigo < 500;
        throw new ErrorEnvio(detalle, temporal);
      } finally {
        smtp.close();
      }
    }
    throw new ErrorEnvio('SMTP 535: autenticación rechazada', false);
  }

  private async enviarGraph(para: string, asunto: string, html: string) {
    const remitente = process.env.CORREO_REMITENTE as string;
    const cuerpo = JSON.stringify({
      message: {
        subject: asunto,
        body: { contentType: 'HTML', content: html },
        toRecipients: [{ emailAddress: { address: para } }],
      },
      saveToSentItems: true,
    });
    for (let intento = 0; intento < 2; intento++) {
      const token = await this.obtenerToken(intento > 0);
      let res: Response;
      try {
        res = await fetch(
          `${GRAPH}/users/${encodeURIComponent(remitente)}/sendMail`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: cuerpo,
            signal: AbortSignal.timeout(30_000),
          },
        );
      } catch (err) {
        throw new ErrorEnvio(
          `Sin conexión con Microsoft Graph: ${(err as Error).message}`,
          true,
        );
      }
      if (res.status === 202 || res.ok)
        return res.headers.get('request-id') ?? 'Graph 202';
      const detalle = await res.text().catch(() => '');
      // Token vencido o revocado: se pide uno nuevo una vez.
      if (res.status === 401 && intento === 0) continue;
      const transitorio = res.status === 429 || res.status >= 500;
      throw new ErrorEnvio(
        `Graph ${res.status}: ${detalle.slice(0, 500)}`,
        transitorio,
        Number(res.headers.get('retry-after')) || undefined,
      );
    }
  }

  private async obtenerToken(renovar = false): Promise<string> {
    const scope = SCOPES[transporte()];
    if (
      !renovar &&
      this.token?.scope === scope &&
      this.token.vence > Date.now() + 60_000
    )
      return this.token.valor;
    const env = process.env;
    const url = `https://login.microsoftonline.com/${env.MS_TENANT_ID}/oauth2/v2.0/token`;
    const form = new URLSearchParams({
      client_id: env.MS_CLIENT_ID as string,
      scope,
      grant_type: 'client_credentials',
    });
    if (env.MS_CERT_KEY_PATH && env.MS_CERT_THUMBPRINT) {
      form.set(
        'client_assertion_type',
        'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      );
      form.set('client_assertion', this.firmarAsercion(url));
    } else {
      form.set('client_secret', env.MS_CLIENT_SECRET as string);
    }
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(30_000),
      });
    } catch (err) {
      throw new ErrorEnvio(
        `Sin conexión con login.microsoftonline.com: ${(err as Error).message}`,
        true,
      );
    }
    const data = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error_description?: string;
    };
    if (!res.ok || !data.access_token) {
      throw new ErrorEnvio(
        `No se obtuvo el token de Entra ID (${res.status}): ${data.error_description ?? ''}`.slice(
          0,
          600,
        ),
        res.status >= 500,
      );
    }
    this.token = {
      scope,
      valor: data.access_token,
      vence: Date.now() + (data.expires_in ?? 3600) * 1000,
    };
    return data.access_token;
  }

  /** JWT firmado con la clave privada del certificado (client assertion). */
  private firmarAsercion(audiencia: string) {
    const env = process.env;
    const b64url = (b: Buffer | string) =>
      (typeof b === 'string' ? Buffer.from(b, 'utf8') : b).toString(
        'base64url',
      );
    const huella = Buffer.from(
      (env.MS_CERT_THUMBPRINT as string).replace(/[^0-9a-f]/gi, ''),
      'hex',
    );
    const ahora = Math.floor(Date.now() / 1000);
    const cabecera = b64url(
      JSON.stringify({ alg: 'RS256', typ: 'JWT', x5t: b64url(huella) }),
    );
    const cuerpo = b64url(
      JSON.stringify({
        aud: audiencia,
        iss: env.MS_CLIENT_ID,
        sub: env.MS_CLIENT_ID,
        jti: randomUUID(),
        nbf: ahora,
        exp: ahora + 600,
      }),
    );
    const clave = readFileSync(env.MS_CERT_KEY_PATH as string, 'utf8');
    const firma = createSign('RSA-SHA256')
      .update(`${cabecera}.${cuerpo}`)
      .sign(clave);
    return `${cabecera}.${cuerpo}.${b64url(firma)}`;
  }
}

export const escaparHtml = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function plantilla(titulo: string, contenido: string) {
  return `<!doctype html><html><body style="margin:0;background:#f4f1ea;font-family:Segoe UI,Arial,sans-serif;color:#1a1a1a">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #e1cd9b">
<tr><td style="background:#9e5533;color:#ffffff;padding:14px 20px;font-size:15px;font-weight:600">Mantenimiento · Solicitudes de Servicio</td></tr>
<tr><td style="padding:20px;font-size:14px;line-height:1.5">
<h2 style="margin:0 0 12px;font-size:17px">${escaparHtml(titulo)}</h2>
${contenido}
</td></tr>
<tr><td style="padding:12px 20px;font-size:11px;color:#777;border-top:1px solid #eee">Correo automático del sistema de mantenimiento. No responda a este mensaje.</td></tr>
</table></td></tr></table></body></html>`;
}
