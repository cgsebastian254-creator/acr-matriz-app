// =====================================================================
// NUEVO ACR DESDE LA APP: formulario → Excel en la plantilla + correos
// =====================================================================
const acrForm = { personas: [], yo: null, cargado: false };
const BORRADOR_ACR = 'acr-borrador-v1';
const LINEAS_ACR = ['Forte', 'Futura', 'Hinnli', 'Pocket', 'Sincro 1', 'Sincro 2'];

async function cargarPersonasACR() {
    try {
        const d = await (await fetch('/api/acr-form/personas')).json();
        acrForm.personas = d.personas || [];
        acrForm.yo = d.yo || null;
        acrForm.cargado = true;
    } catch (e) { /* sin lista: se puede escribir el correo */ }
}

function opcionesResponsable(sel) {
    const grupos = {};
    acrForm.personas.forEach(p => (grupos[p.rol] = grupos[p.rol] || []).push(p));
    return `<option value="">Elegir responsable…</option>` +
        Object.keys(grupos).sort().map(r => `<optgroup label="${escaparHTML(r)}">${grupos[r].map(p =>
            `<option value="${escaparHTML(p.id)}" ${p.id === sel ? 'selected' : ''}>${escaparHTML(p.nombre)}</option>`).join('')}</optgroup>`).join('') +
        `<option value="__otro" ${sel === '__otro' ? 'selected' : ''}>✉️ Otra persona (escribir correo)</option>`;
}

function filaAccionACR(a = {}) {
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
    const div = document.createElement('div');
    div.className = 'acrf-accion';
    div.innerHTML = `
        <div class="acrf-accion-fila">
            <select class="form-control acrf-tipo">
                <option value="Accion Inmediata" ${a.tipo === 'Accion Inmediata' ? 'selected' : ''}>⚡ Inmediata</option>
                <option value="Accion Correctiva" ${!a.tipo || a.tipo === 'Accion Correctiva' ? 'selected' : ''}>🔧 Correctiva</option>
                <option value="Accion Preventiva" ${a.tipo === 'Accion Preventiva' ? 'selected' : ''}>🛡️ Preventiva</option>
            </select>
            <input type="text" class="form-control acrf-desc" placeholder="¿Qué hay que hacer?" value="${escaparHTML(a.descripcion || '')}">
            <button type="button" class="btn btn-secondary btn-sm acrf-quitar" title="Quitar acción">✕</button>
        </div>
        <div class="acrf-accion-fila acrf-sub">
            <select class="form-control acrf-resp">${opcionesResponsable(a.responsableId)}</select>
            <input type="date" class="form-control acrf-fecha" value="${escaparHTML(a.fecha || hoy)}" title="Fecha de compromiso">
            <input type="text" class="form-control acrf-ot" placeholder="N.º OT SAP (opcional)" value="${escaparHTML(a.ordenSAP || '')}">
        </div>
        <div class="acrf-accion-fila acrf-sub acrf-otro" style="display:${a.responsableId === '__otro' ? 'grid' : 'none'}">
            <input type="text" class="form-control acrf-otro-nombre" placeholder="Nombre" value="${escaparHTML(a.responsableNombre || '')}">
            <input type="email" class="form-control acrf-otro-correo" placeholder="correo@kcc.com" value="${escaparHTML(a.responsableCorreo || '')}">
        </div>`;
    div.querySelector('.acrf-quitar').onclick = () => { div.remove(); guardarBorradorACR(); };
    div.querySelector('.acrf-resp').onchange = e => { div.querySelector('.acrf-otro').style.display = e.target.value === '__otro' ? 'grid' : 'none'; };
    return div;
}

function agregarAccionACR(a) {
    document.getElementById('acrf-acciones').appendChild(filaAccionACR(a));
}

function construirModalACR() {
    if (document.getElementById('modal-nuevo-acr')) return;
    const m = document.createElement('div');
    m.className = 'modal-backdrop';
    m.id = 'modal-nuevo-acr';
    m.innerHTML = `
    <div class="modal-box acrf-caja">
        <div class="modal-header">
            <h2>📝 Nuevo ACR</h2>
            <button class="close-modal" onclick="cerrarNuevoACR()">&times;</button>
        </div>
        <p class="acrf-ayuda">Llena los espacios del formato. Al guardar, la app arma el Excel en la plantilla estándar, le manda un correo a cada responsable con su tarea y hace el seguimiento hasta que tú apruebes el cierre. Lo que escribes se guarda como borrador en este equipo.</p>
        <form id="form-nuevo-acr" oninput="guardarBorradorACR()" onsubmit="enviarNuevoACR(event)">
            <div class="acrf-seccion">
                <h3>Datos del ACR</h3>
                <div class="acrf-grid">
                    <div class="form-group"><label>Línea *</label><input class="form-control" id="acrf-linea" list="acrf-lineas" required placeholder="Ej.: Sincro 2"></div>
                    <div class="form-group"><label>Máquina / equipo *</label><input class="form-control" id="acrf-equipo" required placeholder="Ej.: Desenrollador interno"></div>
                    <div class="form-group"><label>Fecha del evento *</label><input type="date" class="form-control" id="acrf-fecha" required></div>
                    <div class="form-group acrf-ancho"><label>Título corto del problema *</label><input class="form-control" id="acrf-titulo" required maxlength="120" placeholder="Ej.: Falla drive desenrollador"></div>
                    <div class="form-group acrf-ancho"><label>Involucrados</label><input class="form-control" id="acrf-involucrados" placeholder="Nombres de quienes participaron en el análisis"></div>
                    <div class="form-group acrf-ancho" id="acrf-yo-grupo" style="display:none"><label>Tu correo corporativo * (para aprobar los cierres)</label><input type="email" class="form-control" id="acrf-yo-correo" placeholder="nombre@kcc.com"></div>
                </div>
                <datalist id="acrf-lineas"></datalist>
            </div>
            <div class="acrf-seccion">
                <h3>1. Descripción del problema</h3>
                <div class="form-group"><label>¿Qué pasó? *</label><textarea class="form-control" id="acrf-que" rows="2" required></textarea></div>
                <div class="acrf-grid">
                    <div class="form-group"><label>¿Cuándo?</label><input class="form-control" id="acrf-cuando"></div>
                    <div class="form-group"><label>¿Cómo?</label><input class="form-control" id="acrf-como"></div>
                    <div class="form-group"><label>¿Dónde?</label><input class="form-control" id="acrf-donde"></div>
                    <div class="form-group"><label>¿Hace cuánto?</label><input class="form-control" id="acrf-haceCuanto"></div>
                    <div class="form-group"><label>¿Después de?</label><input class="form-control" id="acrf-despuesDe"></div>
                    <div class="form-group"><label>¿Cuánto es?</label><input class="form-control" id="acrf-cuantoEs"></div>
                </div>
            </div>
            <div class="acrf-seccion acrf-grid2">
                <div class="form-group"><label>2. Síntomas <small>(uno por línea)</small></label><textarea class="form-control" id="acrf-sintomas" rows="4" placeholder="Qué veo, qué siento, qué huelo…"></textarea></div>
                <div class="form-group"><label>3. Causas potenciales <small>(una por línea)</small></label><textarea class="form-control" id="acrf-causas" rows="4"></textarea></div>
            </div>
            <div class="acrf-seccion">
                <h3>4. Análisis 5 ¿Por qué?</h3>
                <div class="acrf-porques">${[1, 2, 3, 4, 5].map(i => `<div class="acrf-porque"><span>${i}</span><input class="form-control" id="acrf-pq${i}" placeholder="${i}° ¿Por qué?"></div>`).join('')}</div>
            </div>
            <div class="acrf-seccion">
                <h3>6. Causa raíz *</h3>
                <textarea class="form-control" id="acrf-causaRaiz" rows="2" required></textarea>
            </div>
            <div class="acrf-seccion">
                <h3>Acciones <small>(cada responsable recibe un correo con la suya)</small></h3>
                <div id="acrf-acciones"></div>
                <button type="button" class="btn btn-secondary btn-sm" onclick="agregarAccionACR(); guardarBorradorACR();">➕ Agregar acción</button>
            </div>
            <div id="acrf-msg"></div>
            <div class="acrf-pie">
                <button type="button" class="btn btn-secondary" onclick="limpiarBorradorACR()">🧹 Limpiar</button>
                <button type="submit" class="btn btn-primary" id="acrf-guardar">💾 Guardar y enviar correos</button>
            </div>
        </form>
    </div>`;
    document.body.appendChild(m);
}

const CAMPOS_ACR = ['linea', 'equipo', 'fecha', 'titulo', 'involucrados', 'que', 'cuando', 'como', 'donde', 'haceCuanto', 'despuesDe', 'cuantoEs', 'sintomas', 'causas', 'causaRaiz', 'pq1', 'pq2', 'pq3', 'pq4', 'pq5', 'yo-correo'];
const valACR = id => (document.getElementById('acrf-' + id)?.value || '').trim();

function leerAccionesACR() {
    return [...document.querySelectorAll('#acrf-acciones .acrf-accion')].map(d => {
        const resp = d.querySelector('.acrf-resp').value;
        return {
            tipo: d.querySelector('.acrf-tipo').value,
            descripcion: d.querySelector('.acrf-desc').value.trim(),
            responsableId: resp,
            responsableNombre: d.querySelector('.acrf-otro-nombre').value.trim(),
            responsableCorreo: d.querySelector('.acrf-otro-correo').value.trim(),
            fecha: d.querySelector('.acrf-fecha').value,
            ordenSAP: d.querySelector('.acrf-ot').value.trim()
        };
    });
}

function guardarBorradorACR() {
    try {
        const b = Object.fromEntries(CAMPOS_ACR.map(c => [c, valACR(c)]));
        b.acciones = leerAccionesACR();
        localStorage.setItem(BORRADOR_ACR, JSON.stringify(b));
    } catch (e) { /* sin almacenamiento local */ }
}
function cargarBorradorACR() {
    let b = null;
    try { b = JSON.parse(localStorage.getItem(BORRADOR_ACR) || 'null'); } catch (e) { b = null; }
    CAMPOS_ACR.forEach(c => { const el = document.getElementById('acrf-' + c); if (el) el.value = (b && b[c]) || ''; });
    if (!valACR('fecha')) document.getElementById('acrf-fecha').value = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
    const cont = document.getElementById('acrf-acciones');
    cont.innerHTML = '';
    const acciones = b && b.acciones && b.acciones.length ? b.acciones : [{ tipo: 'Accion Inmediata' }, { tipo: 'Accion Preventiva' }];
    acciones.forEach(a => agregarAccionACR(a));
}
function limpiarBorradorACR() {
    if (!confirm('¿Borrar todo lo escrito en el formulario?')) return;
    try { localStorage.removeItem(BORRADOR_ACR); } catch (e) { /* nada */ }
    cargarBorradorACR();
}

async function abrirNuevoACR() {
    construirModalACR();
    if (!acrForm.cargado) await cargarPersonasACR();
    const lineas = [...new Set([...LINEAS_ACR, ...(typeof acrsData !== 'undefined' ? acrsData.map(a => a.linea).filter(Boolean) : [])])].sort((a, b) => a.localeCompare(b, 'es'));
    document.getElementById('acrf-lineas').innerHTML = lineas.map(l => `<option value="${escaparHTML(l)}">`).join('');
    document.getElementById('acrf-yo-grupo').style.display = acrForm.yo && acrForm.yo.correo ? 'none' : '';
    document.getElementById('acrf-msg').innerHTML = '';
    const f = document.getElementById('form-nuevo-acr');
    f.querySelectorAll('.acrf-seccion').forEach(s => { s.style.display = ''; });
    f.querySelector('.acrf-pie').style.display = '';
    cargarBorradorACR();
    document.getElementById('modal-nuevo-acr').classList.add('active');
}
function cerrarNuevoACR() {
    document.getElementById('modal-nuevo-acr')?.classList.remove('active');
}

async function enviarNuevoACR(e) {
    e.preventDefault();
    const msg = document.getElementById('acrf-msg');
    const acciones = leerAccionesACR().filter(a => a.descripcion);
    const error = t => { msg.innerHTML = `<div class="acrf-error">⚠️ ${escaparHTML(t)}</div>`; msg.scrollIntoView({ block: 'nearest' }); };
    if (!acciones.length) return error('Agrega al menos una acción.');
    const sinResp = acciones.findIndex(a => !a.responsableId || (a.responsableId === '__otro' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a.responsableCorreo)));
    if (sinResp >= 0) return error(`La acción ${sinResp + 1} necesita un responsable (o un correo válido).`);
    if (acciones.some(a => !a.fecha)) return error('Todas las acciones necesitan fecha de compromiso.');
    const datos = {
        linea: valACR('linea'), equipo: valACR('equipo'), fecha: valACR('fecha'), titulo: valACR('titulo'), involucrados: valACR('involucrados'),
        correoCreador: valACR('yo-correo'),
        descripcion: { que: valACR('que'), cuando: valACR('cuando'), como: valACR('como'), donde: valACR('donde'), haceCuanto: valACR('haceCuanto'), despuesDe: valACR('despuesDe'), cuantoEs: valACR('cuantoEs') },
        sintomas: valACR('sintomas'), causasPotenciales: valACR('causas'),
        porques: [1, 2, 3, 4, 5].map(i => valACR('pq' + i)),
        causaRaiz: valACR('causaRaiz'),
        acciones: acciones.map(a => a.responsableId === '__otro' ? { ...a, responsableId: '' } : a)
    };
    const btn = document.getElementById('acrf-guardar');
    btn.disabled = true; btn.textContent = 'Guardando…';
    try {
        const r = await fetch('/api/acr-form/crear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'No se pudo guardar.');
        try { localStorage.removeItem(BORRADOR_ACR); } catch (e2) { /* nada */ }
        msg.innerHTML = `<div class="acrf-ok">✅ ACR <b>${escaparHTML(j.codigoACR)}</b> guardado. Se enviaron correos a ${j.correos} responsable${j.correos === 1 ? '' : 's'} (salen desde Outlook en unos minutos).<br>
            <a class="btn btn-primary btn-sm" style="margin-top:8px;text-decoration:none" href="/api/acr-form/excel?id=${encodeURIComponent(j.id)}">⬇️ Descargar Excel</a>
            <button type="button" class="btn btn-secondary btn-sm" style="margin-top:8px" onclick="cerrarNuevoACR()">Cerrar</button></div>`;
        document.getElementById('form-nuevo-acr').querySelectorAll('.acrf-seccion').forEach(s => { s.style.display = 'none'; });
        document.querySelector('#form-nuevo-acr .acrf-pie').style.display = 'none';

    } catch (err) {
        error(err.message);
    } finally {
        btn.disabled = false; btn.textContent = '💾 Guardar y enviar correos';
    }
}

async function reenviarTareaACR(acrId, taskId) {
    if (!confirm('¿Reenviar el correo de esta acción al responsable?')) return;
    try {
        const r = await fetch('/api/acr-form/reenviar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ acrId, taskId }) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'No se pudo reenviar.');
        alert('📨 Correo en cola. Sale desde Outlook en unos minutos.');
    } catch (e) { alert('❌ ' + e.message); }
}

// Etiquetas de tipo y estado para todas las vistas
function badgeTipoTarea(t) {
    if (t.tipo === 'Accion Inmediata') return '<span class="badge badge-inmediata">⚡ Inmediata</span>';
    if (t.tipo === 'Accion Correctiva') return '<span class="badge badge-correctiva">🔧 Correctiva</span>';
    return '<span class="badge badge-preventiva">🛡️ Preventiva</span>';
}

async function enviarACRaSharePoint(acrId) {
    if (!confirm('¿Guardar otra vez el Excel de este ACR en la carpeta de su línea en SharePoint?')) return;
    try {
        const r = await fetch('/api/acr-form/sharepoint', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ acrId }) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'No se pudo enviar.');
        alert('📤 Listo. Power Automate lo guarda en SharePoint en unos minutos.');
    } catch (e) { alert('❌ ' + e.message); }
}
