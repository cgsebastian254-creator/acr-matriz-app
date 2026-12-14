// =====================================================================
// ACR creados desde la app
//   - Formulario → ACR guardado en la matriz (origen 'app')
//   - Excel generado en la plantilla estándar (FORM-39579)
//   - Correo a cada responsable con un enlace personal para cerrar su acción
//   - Cierre con comentario → el creador del ACR aprueba o devuelve
//   - Recordatorios diarios y escalamiento (3 días: creador, 7 días: jefe)
// =====================================================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const JSZip = require('jszip');
const { ahoraBogota, hoyISO, sumarDias, aISO } = require('./fechas');

const PLANTILLA = path.join(__dirname, '..', 'plantillas', 'acr_nivel1.xlsx');
const TIPOS = {
    'Accion Inmediata': '⚡ Accion Inmediata',
    'Accion Correctiva': '🔧 Accion Correctiva',
    'Accion Preventiva': '🛡️ Accion Preventiva'
};
const ETIQUETA_TIPO = { 'Accion Inmediata': '⚡ Acción inmediata', 'Accion Correctiva': '🔧 Acción correctiva', 'Accion Preventiva': '🛡️ Acción preventiva' };
const MAX_POR_LADO = 8;                 // filas de acciones que trae la plantilla a cada lado
const DIAS_ESCALAR_CREADOR = Number(process.env.ACR_ESCALAR_CREADOR_DIAS || 3);
const DIAS_ESCALAR_JEFE = Number(process.env.ACR_ESCALAR_JEFE_DIAS || 7);
const HORA_RECORDATORIO = process.env.ACR_RECORDATORIO_HORA || '06:30';

const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const texto = (v, max = 500) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, max);
const token = () => crypto.randomBytes(18).toString('base64url');
const ddmmaaaa = iso => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || ''); };
const ahoraTexto = () => new Date().toLocaleString('es-ES', { timeZone: 'America/Bogota' });
const lineas = v => texto(v, 2000).split('\n').map(x => x.trim()).filter(Boolean);
const esAbierta = t => t.estado !== 'Realizado';

// ---------------------------------------------------------------------
// Excel en la plantilla estándar
// ---------------------------------------------------------------------
function xmlTexto(v) {
    return String(v == null ? '' : v).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}
function escribirCelda(xml, ref, valor) {
    const re = new RegExp(`<c r="${ref}"(?: [^>]*?)?(?:/>|>[\\s\\S]*?</c>)`);
    const m = xml.match(re);
    if (!m) return xml;
    const est = m[0].match(/ s="(\d+)"/);
    const nueva = valor === '' || valor == null
        ? `<c r="${ref}"${est ? ` s="${est[1]}"` : ''}/>`
        : `<c r="${ref}"${est ? ` s="${est[1]}"` : ''} t="inlineStr"><is><t xml:space="preserve">${xmlTexto(valor)}</t></is></c>`;
    return xml.slice(0, m.index) + nueva + xml.slice(m.index + m[0].length);
}

async function generarExcel(acr) {
    const zip = await JSZip.loadAsync(fs.readFileSync(PLANTILLA));
    let x = await zip.file('xl/worksheets/sheet1.xml').async('string');
    const d = acr.formulario || {};
    const desc = d.descripcion || {};
    x = escribirCelda(x, 'A5', `MÁQUINA: ${acr.equipo || ''}`);
    x = escribirCelda(x, 'C5', ddmmaaaa(acr.fechaISO) || acr.fechaACR || '');
    x = escribirCelda(x, 'E5', `RESPONSABLE: ${acr.responsableAcr || ''}`);
    x = escribirCelda(x, 'H5', `INVOLUCRADOS: ${acr.involucrados || ''}`);
    x = escribirCelda(x, 'O5', `No. ACR\n${acr.numeroACR || ''}`);
    const pares = [['Qué', desc.que], ['Cuándo', desc.cuando], ['Cómo', desc.como], ['Dónde', desc.donde],
        ['Hace cuánto', desc.haceCuanto], ['Después de', desc.despuesDe], ['Cuánto es', desc.cuantoEs]];
    x = escribirCelda(x, 'B8', pares.filter(p => texto(p[1])).map(p => `${p[0]}: ${texto(p[1], 1000)}`).join('\n'));
    x = escribirCelda(x, 'H8', (acr.sintomas || []).join('\n'));
    x = escribirCelda(x, 'L8', (acr.causasPotenciales || []).join('\n'));
    ['A24', 'D24', 'G24', 'J24', 'M24'].forEach((ref, i) => { x = escribirCelda(x, ref, (acr.porques || [])[i] || ''); });
    x = escribirCelda(x, 'M51', acr.causaRaiz || '');

    const izq = (acr.tareas || []).filter(t => t.tipo !== 'Accion Preventiva');
    const der = (acr.tareas || []).filter(t => t.tipo === 'Accion Preventiva');
    if (izq.some(t => t.tipo === 'Accion Correctiva')) x = escribirCelda(x, 'A51', ' Acciones Inmediatas / Correctivas:');
    const poner = (lista, cDesc, cFecha, cResp) => lista.slice(0, MAX_POR_LADO).forEach((t, i) => {
        const fila = 52 + i * 2;
        const etiqueta = t.tipo === 'Accion Correctiva' ? '[Correctiva] ' : '';
        x = escribirCelda(x, `${cDesc}${fila}`, etiqueta + t.descripcion);
        x = escribirCelda(x, `${cFecha}${fila}`, t.fechaCompromiso || '');
        x = escribirCelda(x, `${cResp}${fila}`, t.responsable || '');
    });
    poner(izq, 'A', 'E', 'F');
    poner(der, 'G', 'K', 'L');
    zip.file('xl/worksheets/sheet1.xml', x);
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

// ---------------------------------------------------------------------
// Correos
// ---------------------------------------------------------------------
function marco(titulo, cuerpo) {
    return `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:640px;margin:auto;color:#1e293b">
<div style="background:#1B2A4A;color:#fff;padding:14px 18px;border-radius:10px 10px 0 0;font-size:17px;font-weight:700">${esc(titulo)}</div>
<div style="border:1px solid #e2e8f0;border-top:0;border-radius:0 0 10px 10px;padding:16px 18px;font-size:14px;line-height:1.5">${cuerpo}</div>
<p style="font-size:11px;color:#94a3b8;text-align:center">Matriz de ACRs · Mantenimiento Arbex · correo automático</p></div>`;
}
function boton(url, txt, color = '#FF7A00') {
    return `<a href="${esc(url)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:700;padding:10px 18px;border-radius:8px">${esc(txt)}</a>`;
}
function filaTarea(acr, t, url, nota = '', textoEnlace = 'Cerrar tarea') {
    return `<tr><td style="padding:8px;border-bottom:1px solid #e2e8f0"><b>${esc(t.descripcion)}</b><br>
<span style="color:#64748b;font-size:12px">${esc(acr.codigoACR)} · ${esc(acr.linea)} · ${esc(acr.equipo)} · ${esc(ETIQUETA_TIPO[t.tipo] || t.tipo)}</span></td>
<td style="padding:8px;border-bottom:1px solid #e2e8f0;white-space:nowrap">${esc(t.fechaCompromiso)}${nota ? `<br><span style="font-size:12px">${nota}</span>` : ''}</td>
<td style="padding:8px;border-bottom:1px solid #e2e8f0">${url ? `<a href="${esc(url)}">${esc(textoEnlace)}</a>` : ''}</td></tr>`;
}
function tabla(filas) {
    return `<table style="width:100%;border-collapse:collapse;font-size:13px"><tr style="background:#f1f5f9;text-align:left"><th style="padding:8px">Acción</th><th style="padding:8px">Fecha</th><th style="padding:8px"></th></tr>${filas}</table>`;
}

// ---------------------------------------------------------------------
// Rutas
// ---------------------------------------------------------------------
function crear(ctx) {
    const { readAcrs, writeAcrs, sendJson, readBody, broadcastEvent, enviarNotificacion, urlPublica, docs } = ctx;

    function personas() {
        const lista = [];
        const tec = docs.obtener('tecnicos', () => ({ tecnicos: [] }));
        for (const t of tec.tecnicos || []) {
            if (t.activo === false || !t.correo) continue;
            lista.push({ id: 'tec:' + t.id, nombre: t.nombre, rol: t.rol || 'Técnico', correo: t.correo });
        }
        const notif = docs.obtener('notificaciones', () => ({ ingenieros: [] }));
        for (const i of notif.ingenieros || []) {
            if (!i.correo || lista.some(p => p.correo === i.correo.toLowerCase())) continue;
            lista.push({ id: 'ing:' + i.correo.toLowerCase(), nombre: i.nombre || ctx.nombreDesdeCorreo(i.correo), rol: 'Ingeniero', correo: i.correo.toLowerCase() });
        }
        const jefe = ctx.jefe();
        if (jefe.correo && !lista.some(p => p.correo === jefe.correo)) lista.push({ id: 'jefe', nombre: jefe.nombre, rol: 'Jefe de mantenimiento', correo: jefe.correo });
        return lista.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    }
    function resolverPersona(a) {
        const p = a.responsableId ? personas().find(x => x.id === a.responsableId) : null;
        if (p) return { nombre: p.nombre, correo: p.correo };
        const correo = texto(a.responsableCorreo, 120).toLowerCase();
        if (!correo) return null;
        if (!ctx.correoPermitido(correo)) throw new Error(`El correo ${correo} no es corporativo.`);
        return { nombre: texto(a.responsableNombre, 80) || ctx.nombreDesdeCorreo(correo), correo };
    }

    function buscarPorToken(tk, campo) {
        const acrs = readAcrs();
        for (const acr of acrs) for (const t of acr.tareas || []) if (tk && t[campo] === tk) return { acrs, acr, t };
        return null;
    }
    const enlaceTarea = t => `${urlPublica()}/tarea/${t.token}`;
    const enlaceVerificar = t => `${urlPublica()}/verificar/${t.tokenVerificar}`;

    // ---------- Copia del Excel en SharePoint (Power Automate la toma del feed de archivos) ----------
    async function encolarArchivo(acr, por) {
        const buf = await generarExcel(acr);
        const d = docs.obtener('acr_archivos', () => ({ cola: [] }));
        const limite = Date.now() - 3 * 86400000;
        d.cola = (d.cola || []).filter(x => Date.parse(x.fecha) > limite && x.acrId !== acr.id).slice(-19);
        d.cola.push({ id: 'arch-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex'), acrId: acr.id,
            nombre: acr.archivoOrigen, linea: acr.linea, fecha: new Date().toISOString(), base64: buf.toString('base64') });
        await docs.guardar('acr_archivos', d);
        acr.sharepoint = { encolado: ahoraTexto(), por: por || '' };
    }
    function feedArchivos() {
        const d = docs.obtener('acr_archivos', () => ({ cola: [] }));
        const limite = Date.now() - 3 * 86400000;
        return (d.cola || []).filter(x => Date.parse(x.fecha) > limite);
    }

    function hist(t, usuario, accion, correo) {
        t.historial = t.historial || [];
        t.historial.unshift({ fecha: ahoraTexto(), ts: Date.now(), usuario, correo: correo || undefined, accion });
    }

    async function avisarResponsables(acr, tareas, motivo) {
        const porCorreo = {};
        for (const t of tareas) if (t.responsableCorreo) (porCorreo[t.responsableCorreo] = porCorreo[t.responsableCorreo] || []).push(t);
        for (const [correo, ts] of Object.entries(porCorreo)) {
            const html = marco(`Tienes ${ts.length === 1 ? 'una acción asignada' : ts.length + ' acciones asignadas'} en un ACR`,
                `<p>Hola ${esc(ts[0].responsable)},</p><p>${esc(acr.creadoPor?.nombre || 'Un ingeniero')} registró el ACR <b>${esc(acr.codigoACR)}</b> y te asignó:</p>
${tabla(ts.map(t => filaTarea(acr, t, enlaceTarea(t))).join(''))}
<p><b>Causa raíz:</b> ${esc(acr.causaRaiz)}</p>
<p>Cuando termines, entra al enlace <b>Cerrar tarea</b>, escribe qué hiciste y envíalo. El ingeniero del ACR lo revisa y lo aprueba.</p>`);
            await enviarNotificacion({ para: [correo], cc: [], asunto: `ACR ${acr.linea}: ${ts.length === 1 ? 'tienes una acción asignada' : `tienes ${ts.length} acciones asignadas`} (${acr.equipo})`, html, motivo: motivo || 'acr-asignacion' });
            for (const t of ts) hist(t, 'Sistema', `Correo de asignación enviado a ${correo}`);
        }
    }

    // ---------- Rutas con sesión ----------
    function manejar(req, res, pathname, sesion) {
        if (pathname === '/api/acr-form/personas' && req.method === 'GET') {
            // Solo nombre y rol: el correo se resuelve en el servidor
            sendJson(res, 200, { personas: personas().map(({ id, nombre, rol }) => ({ id, nombre, rol })), yo: sesion ? { correo: sesion.correo || '', nombre: sesion.nombre || (sesion.correo ? ctx.nombreDesdeCorreo(sesion.correo) : '') } : null });
            return true;
        }
        if (pathname === '/api/acr-form/crear' && req.method === 'POST') {
            readBody(req, 2 * 1024 * 1024, async body => {
                try {
                    const p = JSON.parse(body || '{}');
                    const linea = texto(p.linea, 40), equipo = texto(p.equipo, 120), titulo = texto(p.titulo, 120);
                    const fechaISO = aISO(p.fecha) || hoyISO();
                    if (!linea || !equipo || !titulo) throw new Error('Completa línea, equipo y título del problema.');
                    const causaRaiz = texto(p.causaRaiz, 1500);
                    if (!causaRaiz) throw new Error('Escribe la causa raíz.');
                    const correoCreador = (sesion && sesion.correo) || texto(p.correoCreador, 120).toLowerCase();
                    if (!correoCreador || !ctx.correoPermitido(correoCreador)) throw new Error('Escribe tu correo corporativo para recibir las tareas a verificar.');
                    const creadoPor = { nombre: (sesion && sesion.nombre) || texto(p.nombreCreador, 80) || ctx.nombreDesdeCorreo(correoCreador), correo: correoCreador };

                    const acciones = (Array.isArray(p.acciones) ? p.acciones : []).filter(a => texto(a.descripcion));
                    if (!acciones.length) throw new Error('Agrega al menos una acción.');
                    const izq = acciones.filter(a => a.tipo !== 'Accion Preventiva').length, der = acciones.length - izq;
                    if (izq > MAX_POR_LADO || der > MAX_POR_LADO) throw new Error(`La plantilla admite hasta ${MAX_POR_LADO} acciones inmediatas/correctivas y ${MAX_POR_LADO} preventivas.`);

                    const tareas = acciones.map((a, i) => {
                        const tipo = TIPOS[a.tipo] ? a.tipo : 'Accion Correctiva';
                        const persona = resolverPersona(a);
                        if (!persona) throw new Error(`La acción ${i + 1} no tiene responsable con correo.`);
                        const f = aISO(a.fecha);
                        if (!f) throw new Error(`La acción ${i + 1} no tiene fecha de compromiso válida.`);
                        const t = {
                            idTarea: `T-${String(i + 1).padStart(2, '0')}`,
                            descripcion: texto(a.descripcion, 600), tipo, tipoBadge: TIPOS[tipo],
                            responsable: persona.nombre, responsableCorreo: persona.correo,
                            fechaCompromiso: ddmmaaaa(f), fechaCompromisoISO: f,
                            ordenSAP: texto(a.ordenSAP, 30),
                            estado: 'Pendiente', observaciones: '',
                            token: token(), tokenVerificar: token(), historial: []
                        };
                        hist(t, creadoPor.nombre, `Creada en el formulario de la app (responsable: ${persona.nombre})`, creadoPor.correo);
                        return t;
                    });

                    const acrs = readAcrs();
                    const anio = fechaISO.slice(0, 4);
                    const n = acrs.reduce((m, a) => Math.max(m, Number((String(a.id).match(/(\d+)$/) || [])[1] || 0)), 0) + 1;
                    const codigo = `ACR ${fechaISO.slice(8, 10)}${fechaISO.slice(5, 7)}${anio} ${titulo} - ${linea}`.replace(/[\\/:*?"<>|]/g, '-');
                    if (acrs.some(a => a.codigoACR === codigo)) throw new Error('Ya existe un ACR con ese título, línea y fecha. Cambia el título.');
                    const desc = p.descripcion || {};
                    const acr = {
                        id: `ACR-${anio}-${String(n).padStart(3, '0')}`,
                        codigoACR: codigo, falla: codigo, archivoOrigen: codigo + '.xlsx',
                        origen: 'app', titulo, linea, equipo, fechaISO, fechaACR: ddmmaaaa(fechaISO),
                        numeroACR: texto(p.numeroACR, 20) || String(n),
                        responsableAcr: creadoPor.nombre, involucrados: texto(p.involucrados, 300),
                        creadoPor, creado: new Date().toISOString(),
                        problema: texto(desc.que, 1000),
                        detalleProblema: [['Que', desc.que], ['Cuando', desc.cuando], ['Como', desc.como], ['Donde', desc.donde], ['Hace Cuanto', desc.haceCuanto], ['Después de', desc.despuesDe], ['Cuanto es', desc.cuantoEs]]
                            .filter(x => texto(x[1])).map(([pregunta, r]) => ({ pregunta, respuesta: texto(r, 1000) })),
                        sintomas: lineas(p.sintomas), causasPotenciales: lineas(p.causasPotenciales),
                        porques: (Array.isArray(p.porques) ? p.porques : []).slice(0, 5).map(x => texto(x, 600)),
                        causaRaiz,
                        formulario: { descripcion: Object.fromEntries(Object.entries(desc).map(([k, v]) => [k, texto(v, 1000)])) },
                        tareas
                    };
                    while (acr.porques.length && !acr.porques[acr.porques.length - 1]) acr.porques.pop();
                    acrs.push(acr);
                    await avisarResponsables(acr, tareas);
                    try { await encolarArchivo(acr, creadoPor.nombre); } catch (e) { console.error('Excel para SharePoint:', e.message); }
                    writeAcrs(acrs);
                    broadcastEvent({ type: 'data_updated', acrs, user: creadoPor.nombre, message: `Creó el ACR '${acr.codigoACR}' (${tareas.length} acciones).` });
                    sendJson(res, 200, { success: true, id: acr.id, codigoACR: acr.codigoACR, correos: new Set(tareas.map(t => t.responsableCorreo)).size });
                } catch (e) { sendJson(res, 400, { error: e.message }); }
            });
            return true;
        }
        if (pathname === '/api/acr-form/excel' && req.method === 'GET') {
            const id = new URL(req.url, 'http://x').searchParams.get('id');
            const acr = readAcrs().find(a => a.id === id);
            if (!acr) { sendJson(res, 404, { error: 'Ese ACR no existe.' }); return true; }
            generarExcel(acr).then(buf => {
                const nombre = (acr.archivoOrigen || acr.codigoACR + '.xlsx').replace(/[^\w.\- áéíóúÁÉÍÓÚñÑ()]/g, '_');
                res.writeHead(200, {
                    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    'Content-Disposition': `attachment; filename="acr.xlsx"; filename*=UTF-8''${encodeURIComponent(nombre)}`
                });
                res.end(buf);
            }).catch(e => sendJson(res, 500, { error: 'No se pudo generar el Excel: ' + e.message }));
            return true;
        }
        // Volver a mandar el Excel a la carpeta de SharePoint (por ejemplo, si se borró)
        if (pathname === '/api/acr-form/sharepoint' && req.method === 'POST') {
            readBody(req, 64 * 1024, async body => {
                try {
                    const { acrId } = JSON.parse(body || '{}');
                    const acrs = readAcrs();
                    const acr = acrs.find(a => a.id === acrId && a.origen === 'app');
                    if (!acr) throw new Error('Solo los ACR creados en la app se envían a SharePoint desde aquí.');
                    await encolarArchivo(acr, sesion && sesion.nombre);
                    writeAcrs(acrs);
                    broadcastEvent({ type: 'data_updated', acrs, user: (sesion && sesion.nombre) || 'Usuario', message: `Envió a SharePoint el Excel de '${acr.codigoACR}'.` });
                    sendJson(res, 200, { success: true });
                } catch (e) { sendJson(res, 400, { error: e.message }); }
            });
            return true;
        }
        // Reenviar el correo de una acción (desde la app)
        if (pathname === '/api/acr-form/reenviar' && req.method === 'POST') {
            readBody(req, 64 * 1024, async body => {
                try {
                    const { acrId, taskId } = JSON.parse(body || '{}');
                    const acrs = readAcrs();
                    const acr = acrs.find(a => a.id === acrId);
                    const t = acr && (acr.tareas || []).find(x => x.idTarea === taskId);
                    if (!t || !t.token) throw new Error('Esa acción no se creó desde la app.');
                    await avisarResponsables(acr, [t], 'acr-reenvio');
                    writeAcrs(acrs);
                    sendJson(res, 200, { success: true });
                } catch (e) { sendJson(res, 400, { error: e.message }); }
            });
            return true;
        }
        return false;
    }

    // ---------- Páginas públicas (enlace personal, sin usuario) ----------
    function pagina(titulo, cuerpo) {
        return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titulo)}</title><style>
body{margin:0;font-family:Segoe UI,system-ui,Arial,sans-serif;background:#0f172a;color:#e2e8f0}
.caja{max-width:640px;margin:0 auto;padding:18px 16px 40px}
h1{font-size:20px;margin:6px 0 4px}.sub{color:#94a3b8;font-size:13px;margin:0 0 14px}
.tarjeta{background:#1e293b;border:1px solid #334155;border-radius:12px;padding:14px 16px;margin:12px 0}
.tarjeta b{color:#fff}.etq{display:block;font-size:11px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.04em;margin-top:10px}
textarea{width:100%;box-sizing:border-box;min-height:110px;background:#0f172a;color:#e2e8f0;border:1px solid #475569;border-radius:10px;padding:10px;font:inherit}
button{font:inherit;font-weight:700;border:0;border-radius:10px;padding:12px 18px;cursor:pointer;color:#fff;background:#FF7A00;width:100%;margin-top:10px}
button.sec{background:#334155}button.ok{background:#16a34a}
.estado{display:inline-block;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700;background:#334155}
.hist{font-size:12px;color:#94a3b8;margin:4px 0}.aviso{background:#14532d;border-radius:10px;padding:12px;margin-top:12px}
.err{background:#7f1d1d;border-radius:10px;padding:12px;margin-top:12px}
</style></head><body><div class="caja">${cuerpo}</div></body></html>`;
    }
    function bloqueTarea(acr, t) {
        return `<div class="tarjeta"><span class="estado">${esc(t.estado)}</span>
<span class="etq">Acción</span><b>${esc(t.descripcion)}</b>
<span class="etq">Tipo · Fecha de compromiso</span>${esc(ETIQUETA_TIPO[t.tipo] || t.tipo)} · ${esc(t.fechaCompromiso)}
<span class="etq">Responsable</span>${esc(t.responsable)}
<span class="etq">ACR</span>${esc(acr.codigoACR)}<br><span style="color:#94a3b8">${esc(acr.linea)} · ${esc(acr.equipo)}</span>
<span class="etq">Causa raíz</span>${esc(acr.causaRaiz)}
${t.cierre ? `<span class="etq">Cierre del responsable</span>${esc(t.cierre.comentario)}<div class="hist">${esc(t.cierre.fecha)}</div>` : ''}
${t.devolucion ? `<span class="etq">Devuelta por el ingeniero</span>${esc(t.devolucion.motivo)}<div class="hist">${esc(t.devolucion.fecha)}</div>` : ''}
</div>`;
    }
    function html(res, code, cuerpo) {
        res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
        res.end(cuerpo);
    }
    const script = (url, campos) => `<script>
async function enviar(extra){const b=document.querySelector('#btn-'+(extra&&extra.decision||'enviar'));const m=document.getElementById('msg');
const datos=Object.assign({${campos}},extra||{});if(datos.comentario!==undefined&&datos.comentario.trim().length<5&&(!extra||extra.decision!=='aprobar')){m.innerHTML='<div class="err">Escribe qué hiciste (mínimo unas palabras).</div>';return;}
document.querySelectorAll('button').forEach(x=>x.disabled=true);
try{const r=await fetch(${JSON.stringify(url)},{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(datos)});const j=await r.json();
if(!r.ok)throw new Error(j.error||'Error');m.innerHTML='<div class="aviso">✅ '+j.mensaje+'</div>';setTimeout(()=>location.reload(),1800);}
catch(e){m.innerHTML='<div class="err">❌ '+e.message+'</div>';document.querySelectorAll('button').forEach(x=>x.disabled=false);}}
</script>`;

    function manejarPublico(req, res, pathname) {
        let m = pathname.match(/^\/tarea\/([\w-]{10,})$/);
        if (m) {
            const hit = buscarPorToken(m[1], 'token');
            if (!hit) { html(res, 404, pagina('Enlace no válido', '<h1>Enlace no válido</h1><p class="sub">Esta tarea ya no existe o el enlace cambió. Pide al ingeniero que te lo reenvíe.</p>')); return true; }
            const { acrs, acr, t } = hit;
            if (req.method === 'GET') {
                const puede = t.estado !== 'Realizado' && t.estado !== 'Por verificar';
                html(res, 200, pagina('Cerrar tarea ACR', `<h1>🔧 Tarea de ACR</h1><p class="sub">Cuéntanos qué hiciste para cerrar esta acción. El ingeniero del ACR lo revisa.</p>
${bloqueTarea(acr, t)}
${puede ? `<div class="tarjeta"><span class="etq" style="margin-top:0">¿Qué hiciste? (obligatorio)</span>
<textarea id="comentario" placeholder="Ej.: Se cambió el encoder y se ajustó el acople. OT 4001234567."></textarea>
<button id="btn-enviar" onclick="enviar()">Enviar para verificación</button><div id="msg"></div></div>${script(`/tarea/${t.token}`, "comentario:document.getElementById('comentario').value")}`
                    : `<div class="aviso">${t.estado === 'Realizado' ? '✅ Esta tarea ya está cerrada y aprobada.' : '⏳ Ya la enviaste. Está esperando que el ingeniero la apruebe.'}</div>`}`));
                return true;
            }
            if (req.method === 'POST') {
                readBody(req, 64 * 1024, async body => {
                    try {
                        const p = JSON.parse(body || '{}');
                        const comentario = texto(p.comentario, 2000);
                        if (comentario.length < 5) throw new Error('Escribe qué hiciste.');
                        if (t.estado === 'Realizado') throw new Error('Esta tarea ya está cerrada.');
                        if (t.estado === 'Por verificar') throw new Error('Ya la enviaste; está esperando aprobación.');
                        t.estado = 'Por verificar';
                        t.cierre = { comentario, fecha: ahoraTexto(), ts: Date.now() };
                        t.observaciones = comentario;
                        delete t.devolucion;
                        hist(t, t.responsable, `Envió la tarea para verificación: ${comentario}`, t.responsableCorreo);
                        if (acr.creadoPor && acr.creadoPor.correo) {
                            await enviarNotificacion({
                                para: [acr.creadoPor.correo], cc: [], motivo: 'acr-verificar',
                                asunto: `ACR ${acr.linea}: ${t.responsable} cerró una acción, revísala`,
                                html: marco('Una acción espera tu aprobación', `<p>${esc(t.responsable)} cerró esta acción del ACR <b>${esc(acr.codigoACR)}</b>:</p>
<p><b>${esc(t.descripcion)}</b></p><p style="background:#f1f5f9;border-radius:8px;padding:10px"><b>Qué hizo:</b> ${esc(comentario)}</p>
<p>${boton(enlaceVerificar(t), 'Revisar y aprobar')}</p>`)
                            });
                        }
                        ctx.writeAcrs(acrs);
                        broadcastEvent({ type: 'data_updated', acrs, user: t.responsable, message: `Envió para verificación: '${t.descripcion}'` });
                        sendJson(res, 200, { success: true, mensaje: 'Enviada. El ingeniero del ACR la revisará.' });
                    } catch (e) { sendJson(res, 400, { error: e.message }); }
                });
                return true;
            }
        }
        m = pathname.match(/^\/verificar\/([\w-]{10,})$/);
        if (m) {
            const hit = buscarPorToken(m[1], 'tokenVerificar');
            if (!hit) { html(res, 404, pagina('Enlace no válido', '<h1>Enlace no válido</h1><p class="sub">Esta tarea ya no existe.</p>')); return true; }
            const { acrs, acr, t } = hit;
            if (req.method === 'GET') {
                const puede = t.estado === 'Por verificar';
                html(res, 200, pagina('Verificar tarea ACR', `<h1>✅ Verificar tarea</h1><p class="sub">Revisa lo que reportó el responsable y apruébala o devuélvela.</p>
${bloqueTarea(acr, t)}
${puede ? `<div class="tarjeta"><span class="etq" style="margin-top:0">Motivo (solo si la devuelves)</span>
<textarea id="comentario" placeholder="Ej.: Falta adjuntar el N.º de OT / no se hizo la prueba de funcionamiento."></textarea>
<button id="btn-aprobar" class="ok" onclick="enviar({decision:'aprobar'})">Aprobar y cerrar</button>
<button id="btn-devolver" class="sec" onclick="enviar({decision:'devolver'})">Devolver al responsable</button><div id="msg"></div></div>${script(`/verificar/${t.tokenVerificar}`, "comentario:document.getElementById('comentario').value")}`
                    : `<div class="aviso">${t.estado === 'Realizado' ? '✅ Ya está aprobada y cerrada.' : 'Esta tarea no tiene un cierre pendiente de aprobar.'}</div>`}`));
                return true;
            }
            if (req.method === 'POST') {
                readBody(req, 64 * 1024, async body => {
                    try {
                        const p = JSON.parse(body || '{}');
                        if (t.estado !== 'Por verificar') throw new Error('Esta tarea no está esperando aprobación.');
                        const quien = acr.creadoPor ? acr.creadoPor.nombre : 'Ingeniero';
                        if (p.decision === 'aprobar') {
                            t.estado = 'Realizado';
                            t.fechaCierre = hoyISO();
                            t.aprobacion = { por: quien, fecha: ahoraTexto() };
                            hist(t, quien, 'Aprobó el cierre de la tarea', acr.creadoPor && acr.creadoPor.correo);
                            await enviarNotificacion({ para: [t.responsableCorreo], cc: [], motivo: 'acr-aprobada', asunto: `ACR ${acr.linea}: tu acción fue aprobada`,
                                html: marco('Acción aprobada ✅', `<p>${esc(quien)} aprobó el cierre de tu acción:</p><p><b>${esc(t.descripcion)}</b></p><p>¡Gracias!</p>`) });
                        } else if (p.decision === 'devolver') {
                            const motivo = texto(p.comentario, 1000);
                            if (motivo.length < 5) throw new Error('Escribe por qué la devuelves.');
                            t.estado = 'Pendiente';
                            t.devolucion = { motivo, fecha: ahoraTexto() };
                            hist(t, quien, `Devolvió la tarea: ${motivo}`, acr.creadoPor && acr.creadoPor.correo);
                            await enviarNotificacion({ para: [t.responsableCorreo], cc: [], motivo: 'acr-devuelta', asunto: `ACR ${acr.linea}: tu acción fue devuelta`,
                                html: marco('Acción devuelta', `<p>${esc(quien)} devolvió tu acción:</p><p><b>${esc(t.descripcion)}</b></p>
<p style="background:#fef3c7;border-radius:8px;padding:10px"><b>Motivo:</b> ${esc(motivo)}</p><p>${boton(enlaceTarea(t), 'Abrir la tarea')}</p>`) });
                        } else throw new Error('Decisión inválida.');
                        ctx.writeAcrs(acrs);
                        broadcastEvent({ type: 'data_updated', acrs, user: quien, message: `${p.decision === 'aprobar' ? 'Aprobó' : 'Devolvió'}: '${t.descripcion}'` });
                        sendJson(res, 200, { success: true, mensaje: p.decision === 'aprobar' ? 'Aprobada y cerrada.' : 'Devuelta al responsable.' });
                    } catch (e) { sendJson(res, 400, { error: e.message }); }
                });
                return true;
            }
        }
        return false;
    }

    // ---------- Recordatorios diarios y escalamiento ----------
    async function enviarRecordatorios() {
        const hoy = hoyISO();
        const acrs = readAcrs();
        const porResp = {}, porCreador = {}, porJefe = [];
        const jefe = ctx.jefe();
        for (const acr of acrs) {
            if (acr.origen !== 'app') continue;
            for (const t of acr.tareas || []) {
                if (t.estado === 'Por verificar' && acr.creadoPor?.correo) {
                    (porCreador[acr.creadoPor.correo] = porCreador[acr.creadoPor.correo] || { nombre: acr.creadoPor.nombre, verificar: [], vencidas: [] }).verificar.push({ acr, t });
                    continue;
                }
                if (!esAbierta(t) || !t.responsableCorreo) continue;
                const f = t.fechaCompromisoISO || aISO(t.fechaCompromiso);
                if (!f) continue;
                const atraso = Math.round((Date.parse(hoy) - Date.parse(f)) / 86400000);
                if (atraso < -3 || (atraso < 0 && atraso !== -3)) continue;      // 3 días antes, el día, y cada día vencida
                (porResp[t.responsableCorreo] = porResp[t.responsableCorreo] || []).push({ acr, t, atraso });
                if (atraso >= DIAS_ESCALAR_CREADOR && acr.creadoPor?.correo) (porCreador[acr.creadoPor.correo] = porCreador[acr.creadoPor.correo] || { nombre: acr.creadoPor.nombre, verificar: [], vencidas: [] }).vencidas.push({ acr, t, atraso });
                if (atraso >= DIAS_ESCALAR_JEFE && jefe.correo) porJefe.push({ acr, t, atraso });
            }
        }
        const etiqueta = a => a < 0 ? `vence en ${-a} día${a === -1 ? '' : 's'}` : a === 0 ? 'vence hoy' : `<b style="color:#dc2626">vencida hace ${a} día${a === 1 ? '' : 's'}</b>`;
        const filas = (lista, conEnlace, conNombre) => lista.map(({ acr, t, atraso }) =>
            filaTarea(acr, conNombre ? { ...t, descripcion: `${t.descripcion} — ${t.responsable}` } : t, conEnlace ? enlaceTarea(t) : '', etiqueta(atraso))).join('');
        let n = 0;
        for (const [correo, lista] of Object.entries(porResp)) {
            const vencidas = lista.filter(x => x.atraso > 0).length;
            await enviarNotificacion({ para: [correo], cc: [], motivo: 'acr-recordatorio',
                asunto: `Recordatorio ACR: ${vencidas ? `${vencidas} acción${vencidas === 1 ? '' : 'es'} vencida${vencidas === 1 ? '' : 's'}` : 'tienes acciones por cumplir'}`,
                html: marco('Acciones de ACR pendientes', `<p>Hola ${esc(lista[0].t.responsable)}, estas acciones están a tu cargo:</p>${tabla(filas(lista, true))}
<p>Ciérralas desde el enlace <b>Cerrar tarea</b>. ${vencidas ? `Si una sigue vencida, a los ${DIAS_ESCALAR_CREADOR} días se avisa al ingeniero del ACR y a los ${DIAS_ESCALAR_JEFE} días a la jefatura.` : ''}</p>`) });
            for (const { t } of lista) hist(t, 'Sistema', `Recordatorio enviado (${t.fechaCompromiso})`);
            n++;
        }
        for (const [correo, g] of Object.entries(porCreador)) {
            const partes = [];
            if (g.verificar.length) partes.push(`<p><b>Esperan tu aprobación (${g.verificar.length}):</b></p>${tabla(g.verificar.map(({ acr, t }) => filaTarea(acr, t, enlaceVerificar(t), '', 'Revisar')).join(''))}`);
            if (g.vencidas.length) partes.push(`<p><b>Acciones de tus ACR vencidas hace ${DIAS_ESCALAR_CREADOR} días o más (${g.vencidas.length}):</b></p>${tabla(filas(g.vencidas, false, true))}`);
            await enviarNotificacion({ para: [correo], cc: [], motivo: 'acr-escalamiento',
                asunto: `ACR: ${g.verificar.length ? `${g.verificar.length} por aprobar` : ''}${g.verificar.length && g.vencidas.length ? ' · ' : ''}${g.vencidas.length ? `${g.vencidas.length} vencidas` : ''}`,
                html: marco('Seguimiento de tus ACR', `<p>Hola ${esc(g.nombre)},</p>${partes.join('')}`) });
            n++;
        }
        if (porJefe.length) {
            await enviarNotificacion({ para: [jefe.correo], cc: [], motivo: 'acr-escalamiento-jefe',
                asunto: `ACR: ${porJefe.length} acción${porJefe.length === 1 ? '' : 'es'} vencida${porJefe.length === 1 ? '' : 's'} hace ${DIAS_ESCALAR_JEFE} días o más`,
                html: marco('Acciones de ACR muy vencidas', `<p>Hola ${esc(jefe.nombre)}, estas acciones llevan ${DIAS_ESCALAR_JEFE} días o más vencidas:</p>
${tabla(filas(porJefe, false, true))}`) });
            n++;
        }
        if (n) ctx.writeAcrs(acrs);
        return n;
    }

    let revisando = false;
    async function revisarHora() {
        if (revisando) return;
        revisando = true;
        try {
            const ahora = ahoraBogota();
            const [h, mi] = HORA_RECORDATORIO.split(':').map(Number);
            if (ahora.diaSemana === 0 || ahora.minutos < h * 60 + mi) return;        // lunes a sábado
            const estado = docs.obtener('acr_app', () => ({}));
            if (estado.ultimoRecordatorio === ahora.fecha) return;
            estado.ultimoRecordatorio = ahora.fecha;
            await docs.guardar('acr_app', estado);
            const n = await enviarRecordatorios();
            if (n) console.log(`📨 ACR app: ${n} recordatorios en cola.`);
        } catch (e) { console.error('Recordatorios ACR app:', e.message); }
        finally { revisando = false; }
    }
    function iniciar() {
        setTimeout(revisarHora, 30 * 1000);
        setInterval(revisarHora, 5 * 60 * 1000);
    }

    return { manejar, manejarPublico, iniciar, enviarRecordatorios, generarExcel, personas, feedArchivos };
}

module.exports = { crear, generarExcel, TIPOS };
