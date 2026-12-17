// Datos de DEMOSTRACIÓN del módulo de Solicitudes de Servicio (para mostrar
// el flujo y las notificaciones por correo). Solo para el entorno local de
// prueba: requiere `pnpm dev` corriendo y los datos de seed-test-data.mjs.
//
// Uso:
//   DEMO_EMAIL=correo@dominio.com node scripts/seed-demo-solicitudes.mjs
//
// - Pone DEMO_EMAIL a todos los usuarios de prueba (los de @jisa.com y los
//   de esta demo), para que TODAS las notificaciones lleguen a ese buzón y
//   ningún correo vaya a direcciones inventadas.
// - Crea los usuarios de la demo (solicitantes, supervisores, jefe).
// - Crea solicitudes en distintos estados pasando por la API real.
// Contraseña: la de los usuarios de prueba (DEMO_PASSWORD para otra).
// Es idempotente con los usuarios; las solicitudes se agregan cada vez.

const API = process.env.API_URL || 'http://localhost:3000';
const EMAIL = process.env.DEMO_EMAIL;
const PASSWORD = process.env.DEMO_PASSWORD || 'Password123'; // = seed-test-data.mjs
if (!EMAIL) {
  console.error('Falta DEMO_EMAIL (el buzón que recibirá todas las notificaciones).');
  process.exit(1);
}

async function req(method, path, body, token) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  let data = body;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    data = JSON.stringify(body);
  }
  const res = await fetch(`${API}${path}`, { method, headers, body: data });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

// ── Usuarios ────────────────────────────────────────────────────────────────
const DEMO = [
  { userName: 'pquispe', name: 'Pedro', lastName: 'Quispe', cargo: 'externo', area: 'Producción' },
  { userName: 'ltorrez', name: 'Lucía', lastName: 'Torrez', cargo: 'externo', area: 'Control de Calidad' },
  { userName: 'pcoronel', name: 'Paulino', lastName: 'Coronel', cargo: 'supervisor' },
  { userName: 'jmfernandez', name: 'José María', lastName: 'Fernández', cargo: 'supervisor' },
  { userName: 'ecallejas', name: 'Eddy', lastName: 'Callejas', cargo: 'jefe-mantenimiento' },
];

const existentes = await req('GET', '/users');
// Solo se tocan usuarios de prueba: dominio inventado @jisa.com o los de la demo.
for (const u of existentes) {
  const esPrueba =
    u.email?.endsWith('@jisa.com') || DEMO.some((d) => d.userName === u.userName);
  if (esPrueba && u.email !== EMAIL) {
    await req('PUT', `/users/${u.id}`, { email: EMAIL });
    console.log(`✔ correo actualizado: ${u.userName}`);
  }
}
for (const d of DEMO) {
  if (existentes.some((u) => u.userName === d.userName)) continue;
  await req('POST', '/users', {
    name: d.name,
    lastName: d.lastName,
    email: EMAIL,
    password: PASSWORD,
    cargo: d.cargo,
    userName: d.userName,
    phone: '+541112345678',
    celphone: '+541112345678',
    hora$: d.cargo === 'externo' ? 0 : 40,
    minutos$: 0,
    status: true,
  });
  console.log(`✔ usuario creado: ${d.userName} (${d.cargo})`);
}

const sesion = async (userName) =>
  (await req('POST', '/auth/login', { userName, password: PASSWORD })).access_token;
const tok = {};
for (const u of ['pquispe', 'ltorrez', 'pcoronel', 'ecallejas'])
  tok[u] = await sesion(u);
const usuarios = await req('GET', '/users');
const idDe = (userName) => usuarios.find((u) => u.userName === userName).id;

// ── Solicitudes ─────────────────────────────────────────────────────────────
const crear = (quien, datos) => {
  const f = new FormData();
  f.append('datos', JSON.stringify(datos));
  return req('POST', '/solicitudes', f, tok[quien]);
};
const accion = (quien, id, a, body = {}) =>
  req('POST', `/solicitudes/${id}/${a}`, body, tok[quien]);
const aceptar = (id, quien, p2, dias, responsable) =>
  accion(quien, id, 'aceptar', {
    naturaleza: 'Correctiva',
    responsableId: idDe(responsable),
    p2,
    diasEstimados: dias,
  });

const s1 = await crear('pquispe', {
  area: 'Producción', tipo: 'Reparación', p1: 3,
  descripcion: 'La guarda de seguridad de la llenadora 2 está suelta y vibra.',
  ubicacion: 'Línea 2, llenadora',
});
console.log(`✔ ${s1.numero}: Recepcionado (por revisar)`);

const s2 = await crear('ltorrez', {
  area: 'Control de Calidad', tipo: 'Reparación', p1: 2,
  descripcion: 'La balanza analítica del laboratorio marca valores inestables.',
  ubicacion: 'Laboratorio de calidad',
});
await aceptar(s2.id, 'pcoronel', 2, 10, 'pcoronel');
console.log(`✔ ${s2.numero}: Pendiente (aceptada)`);

const s3 = await crear('pquispe', {
  area: 'Producción', tipo: 'Instalación menor', p1: 1,
  descripcion: 'Instalar un tomacorriente adicional junto al tablero de la línea 1.',
  ubicacion: 'Línea 1, tablero de control',
});
await aceptar(s3.id, 'ecallejas', 2, 14, 'jmfernandez');
const ots = await req('GET', '/solicitudes/ots-disponibles', undefined, tok.ecallejas);
if (ots.length) {
  await accion('ecallejas', s3.id, 'asignar-ot', { otId: ots[0].id });
  console.log(`✔ ${s3.numero}: Programado (OT #${ots[0].id})`);
} else console.log(`✔ ${s3.numero}: Pendiente (no hay OTs abiertas para asignar)`);

const s4 = await crear('ltorrez', {
  area: 'Control de Calidad', tipo: 'Adecuación menor', p1: 1,
  descripcion: 'Colocar un estante para muestras en el área de recepción.',
  ubicacion: 'Recepción de muestras',
});
await aceptar(s4.id, 'pcoronel', 1, 20, 'pcoronel');
await accion('pcoronel', s4.id, 'concluir', {
  trabajo: 'Se instaló un estante metálico de 4 niveles con anclajes a la pared.',
});
console.log(`✔ ${s4.numero}: Concluido (Lucía debe confirmar el cierre)`);

const s5 = await crear('pquispe', {
  area: 'Producción', tipo: 'Reparación', p1: 2,
  descripcion: 'Fuga de agua en la tubería de lavado de la línea 1.',
  ubicacion: 'Línea 1, zona de lavado',
});
await aceptar(s5.id, 'ecallejas', 2, 7, 'ecallejas');
await accion('ecallejas', s5.id, 'concluir', {
  trabajo: 'Se cambió el tramo de tubería y la abrazadera.',
});
await accion('pquispe', s5.id, 'confirmar-cierre', {
  calificacion: 5,
  comentario: 'Muy rápido, gracias.',
});
console.log(`✔ ${s5.numero}: Cerrado (cierre conforme, calificación 5)`);

console.log(`\nListo. Usuarios de la demo: ${DEMO.map((d) => d.userName).join(', ')}, más admin.`);
console.log(`Todas las notificaciones van a ${EMAIL}.`);
