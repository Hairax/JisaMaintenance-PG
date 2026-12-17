import { Injectable, Logger } from '@nestjs/common';
import { Client, InvalidCredentialsError } from 'ldapts';

// Inicio de sesión con el Active Directory de la empresa (LDAPS, puerto 636),
// con las mismas reglas que EPP e Inocuidad (manual "Inicio de sesión con
// Active Directory"):
//
//   - Existe en el AD y la contraseña es correcta  → ingresa.
//   - Existe en el AD y la contraseña es incorrecta, o la cuenta está
//     bloqueada, vencida o deshabilitada           → NO ingresa (no se prueba
//                                                     la contraseña local).
//   - No existe en el AD (ej. admin)              → contraseña local.
//   - El AD no responde o AD_HOST está vacío      → contraseña local.
//
// El AD no entrega roles: solo entra quien está registrado en el sistema, con
// el rol que tiene aquí. La cuenta de servicio (AD_CUENTA) solo se usa para
// buscar si el usuario existe; luego se valida su contraseña entrando al AD
// con su propia cuenta.
//
// Nunca se registran contraseñas en los logs.

export type ResultadoAD =
  /** Usuario y contraseña correctos en el AD. */
  | 'valido'
  /** Existe en el AD pero la contraseña no sirve (o la cuenta no está activa). */
  | 'invalido'
  /** El usuario no existe en el AD: se usa la contraseña local. */
  | 'no-existe'
  /** AD desactivado o sin respuesta: se usa la contraseña local. */
  | 'no-disponible';

/** Solo letras, números, punto, guion y guion bajo (como EPP e Inocuidad). */
const USUARIO_VALIDO = /^[A-Za-z0-9._-]{1,64}$/;

const texto = (v: string | undefined) => (v ?? '').trim();

@Injectable()
export class DirectorioActivoService {
  private readonly logger = new Logger('DirectorioActivo');

  private get config() {
    const host = texto(process.env.AD_HOST);
    const dominio = texto(process.env.AD_DOMINIO);
    const ssl = texto(process.env.AD_SSL).toLowerCase() !== 'false';
    const puerto = Number(texto(process.env.AD_PUERTO)) || (ssl ? 636 : 389);
    return {
      host,
      dominio,
      cuenta: texto(process.env.AD_CUENTA),
      // La clave no se recorta: podría terminar en espacio a propósito.
      clave: process.env.AD_CLAVE ?? '',
      ssl,
      puerto,
      verificarCertificado:
        texto(process.env.AD_VERIFICAR_CERTIFICADO).toLowerCase() === 'true',
      // Base de búsqueda: por defecto se arma con el dominio
      // (jisabolivia.com → DC=jisabolivia,DC=com).
      baseDN:
        texto(process.env.AD_BASE_DN) ||
        dominio
          .split('.')
          .filter(Boolean)
          .map((p) => `DC=${p}`)
          .join(','),
      tiempoMs: Number(texto(process.env.AD_TIEMPO_MS)) || 3000,
    };
  }

  /** El AD está activo si hay controlador y cuenta de servicio. */
  habilitado() {
    const c = this.config;
    return !!c.host && !!c.cuenta;
  }

  /** Resumen sin secretos, para el log de arranque. */
  resumen() {
    const c = this.config;
    if (!this.habilitado())
      return 'desactivado (AD_HOST o AD_CUENTA vacíos): solo contraseña local';
    return `${c.ssl ? 'ldaps' : 'ldap'}://${c.host}:${c.puerto}, dominio ${c.dominio || '(vacío)'}, base ${c.baseDN || '(vacía)'}, cuenta ${c.cuenta}`;
  }

  /** Valida usuario y contraseña contra el AD. */
  async validar(usuario: string, clave: string): Promise<ResultadoAD> {
    if (!this.habilitado()) return 'no-disponible';
    // Con caracteres raros no se consulta al AD (igual que EPP e Inocuidad).
    if (!USUARIO_VALIDO.test(usuario)) return 'no-disponible';
    // Una contraseña vacía haría un "bind anónimo" que el AD acepta: nunca
    // debe considerarse válida.
    if (!clave) return 'invalido';

    const c = this.config;

    // 1) La cuenta de servicio busca al usuario.
    const servicio = this.cliente();
    let dn: string;
    try {
      try {
        await servicio.bind(this.nombreCuenta(c.cuenta), c.clave);
      } catch (e) {
        this.logger.warn(
          `La cuenta de servicio no pudo entrar al AD: ${this.mensaje(e)}`,
        );
        return 'no-disponible';
      }
      try {
        const { searchEntries } = await servicio.search(c.baseDN, {
          scope: 'sub',
          filter: `(&(objectCategory=person)(objectClass=user)(sAMAccountName=${usuario}))`,
          attributes: ['distinguishedName', 'sAMAccountName'],
          sizeLimit: 2,
        });
        if (searchEntries.length === 0) return 'no-existe';
        dn = searchEntries[0].dn;
      } catch (e) {
        this.logger.warn(
          `No se pudo buscar el usuario en el AD: ${this.mensaje(e)}`,
        );
        return 'no-disponible';
      }
    } finally {
      await servicio.unbind().catch(() => undefined);
    }

    // 2) Se valida la contraseña entrando con la cuenta del usuario.
    const propio = this.cliente();
    try {
      await propio.bind(dn, clave);
      return 'valido';
    } catch (e) {
      // Contraseña incorrecta, cuenta bloqueada, vencida o deshabilitada: el
      // AD responde siempre "Invalid credentials" (código 49).
      if (e instanceof InvalidCredentialsError) return 'invalido';
      this.logger.warn(
        `El AD no respondió al validar credenciales: ${this.mensaje(e)}`,
      );
      return 'no-disponible';
    } finally {
      await propio.unbind().catch(() => undefined);
    }
  }

  private cliente() {
    const c = this.config;
    return new Client({
      url: `${c.ssl ? 'ldaps' : 'ldap'}://${c.host}:${c.puerto}`,
      timeout: c.tiempoMs,
      connectTimeout: c.tiempoMs,
      // ldapts usa TLS si recibe tlsOptions: solo se pasan con LDAPS.
      tlsOptions: c.ssl
        ? { rejectUnauthorized: c.verificarCertificado }
        : undefined,
      strictDN: false,
    });
  }

  /** "svc-sistemas" → "svc-sistemas@jisabolivia.com" (si no trae dominio). */
  private nombreCuenta(cuenta: string) {
    if (cuenta.includes('@') || cuenta.includes('\\') || cuenta.includes('='))
      return cuenta;
    const dominio = this.config.dominio;
    return dominio ? `${cuenta}@${dominio}` : cuenta;
  }

  private mensaje(e: unknown) {
    return e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  }
}
