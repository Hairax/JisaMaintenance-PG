/* eslint-disable */
// Diagnóstico de la conexión con el Active Directory (no cambia nada).
//
// Uso, en el servidor, desde app\auth-service:
//   node scripts\probar-ad.cjs            → prueba puerto y cuenta de servicio
//   node scripts\probar-ad.cjs SRengel    → además busca a ese usuario en el AD
//
// Lee las variables AD_* del .env de auth-service. Nunca muestra AD_CLAVE.

const { resolve } = require('path');
const net = require('net');
require('dotenv').config({ path: resolve(__dirname, '..', '.env'), quiet: true });
const { Client, InvalidCredentialsError } = require('ldapts');

const v = (k) => (process.env[k] ?? '').trim();
const host = v('AD_HOST');
const dominio = v('AD_DOMINIO');
const cuenta = v('AD_CUENTA');
const clave = process.env.AD_CLAVE ?? '';
const ssl = v('AD_SSL').toLowerCase() !== 'false';
const puerto = Number(v('AD_PUERTO')) || (ssl ? 636 : 389);
const verificar = v('AD_VERIFICAR_CERTIFICADO').toLowerCase() === 'true';
const baseDN =
  v('AD_BASE_DN') ||
  dominio
    .split('.')
    .filter(Boolean)
    .map((p) => `DC=${p}`)
    .join(',');
const usuario = process.argv[2];

const ok = (m) => console.log(`  [OK]    ${m}`);
const mal = (m) => console.log(`  [ERROR] ${m}`);

function puertoAbierto() {
  return new Promise((res) => {
    const s = net.connect({ host, port: puerto, timeout: 3000 });
    s.once('connect', () => (s.destroy(), res(true)));
    s.once('timeout', () => (s.destroy(), res(false)));
    s.once('error', () => res(false));
  });
}

(async () => {
  console.log('\nActive Directory - diagnóstico\n');
  console.log(`  AD_HOST                  ${host || '(vacío)'}`);
  console.log(`  AD_DOMINIO               ${dominio || '(vacío)'}`);
  console.log(`  AD_CUENTA                ${cuenta || '(vacío)'}`);
  console.log(`  AD_CLAVE                 ${clave ? `(${clave.length} caracteres)` : '(vacía)'}`);
  console.log(`  AD_SSL / puerto          ${ssl} / ${puerto}`);
  console.log(`  AD_VERIFICAR_CERTIFICADO ${verificar}`);
  console.log(`  Base de búsqueda         ${baseDN || '(vacía)'}\n`);

  if (!host || !cuenta) {
    mal('AD desactivado: AD_HOST o AD_CUENTA vacíos. Todos ingresan con la contraseña local.');
    process.exit(1);
  }
  if (/[$"#\s]/.test(clave))
    console.log('  [AVISO] AD_CLAVE contiene $, comillas dobles, # o espacios: puede leerse mal.\n');

  // 1) Puerto
  if (!(await puertoAbierto())) {
    mal(`El puerto ${puerto} de ${host} no responde (firewall o LDAPS sin configurar).`);
    process.exit(1);
  }
  ok(`El puerto ${puerto} de ${host} responde.`);

  // 2) Cuenta de servicio
  const c = new Client({
    url: `${ssl ? 'ldaps' : 'ldap'}://${host}:${puerto}`,
    timeout: 5000,
    connectTimeout: 5000,
    tlsOptions: ssl ? { rejectUnauthorized: verificar } : undefined,
    strictDN: false,
  });
  const nombre = /[@\\=]/.test(cuenta) ? cuenta : dominio ? `${cuenta}@${dominio}` : cuenta;
  try {
    await c.bind(nombre, clave);
    ok(`La cuenta de servicio ${nombre} entró al AD.`);
  } catch (e) {
    if (e instanceof InvalidCredentialsError)
      mal('Invalid credentials: AD_CLAVE no coincide con la contraseña de la cuenta de servicio.');
    else if (/Strong|stronger/i.test(e.message))
      mal('Strong(er) authentication required: use AD_SSL=true (puerto 636).');
    else mal(`No se pudo entrar al AD: ${e.name}: ${e.message}`);
    process.exit(1);
  }

  // 3) Usuario (opcional)
  if (usuario) {
    try {
      const { searchEntries } = await c.search(baseDN, {
        scope: 'sub',
        filter: `(&(objectCategory=person)(objectClass=user)(sAMAccountName=${usuario.replace(/[^A-Za-z0-9._-]/g, '')}))`,
        attributes: ['sAMAccountName', 'displayName', 'userPrincipalName', 'userAccountControl'],
        sizeLimit: 2,
      });
      if (searchEntries.length === 0) {
        mal(`"${usuario}" no existe en el AD: ingresará con la contraseña local del sistema.`);
      } else {
        const u = searchEntries[0];
        const deshabilitada = (Number(u.userAccountControl) & 2) === 2;
        ok(`Encontrado en el AD: ${[u.displayName, u.sAMAccountName || usuario, u.userPrincipalName].filter(Boolean).join(' / ')}`);
        console.log(`          DN: ${u.dn}`);
        if (deshabilitada) mal('La cuenta está DESHABILITADA en el AD: no podrá ingresar.');
      }
    } catch (e) {
      mal(`No se pudo buscar el usuario: ${e.name}: ${e.message}`);
    }
  }

  await c.unbind().catch(() => {});
  console.log('\nListo.\n');
})();
