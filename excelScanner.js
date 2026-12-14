const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

// Auto-detect candidate directories (SharePoint synced, OneDrive, Network share S:\, or local)
const CANDIDATE_DIRS = [
    path.join(process.env.USERPROFILE || '', 'Kimberly-Clark', 'Mantenimiento y Proyectos Cauca - General', 'ACRs 2026'),
    path.join(process.env.USERPROFILE || '', 'Kimberly-Clark', 'Mantenimiento y Proyectos Cauca - Documentos', 'General', 'ACRs 2026'),
    path.join(process.env.USERPROFILE || '', 'Kimberly-Clark', 'B636 - Documentos', 'General', 'ACRs 2026'),
    path.join(process.env.USERPROFILE || '', 'OneDrive - Kimberly-Clark', 'ACRs 2026'),
    "S:\\OP_01_Produccion_Conversion1\\03_Mejora_Continua\\14_IG_Solución_Problemas_Kaizen_N2\\12_IG_Solución_Problemas_Tiempo_Real\\ACRs 2026 Conversiones",
    path.join(__dirname, 'data', 'excels')
];

function getActiveScanDir() {
    for (const dir of CANDIDATE_DIRS) {
        if (dir && fs.existsSync(dir)) {
            return dir;
        }
    }
    return CANDIDATE_DIRS[CANDIDATE_DIRS.length - 1]; // fallback local
}

const TARGET_DIR = getActiveScanDir();
const LOCAL_DATA_FILE = path.join(__dirname, 'data', 'acrs.json');

function scanDirectoryForExcelFiles(dirPath) {
    let results = [];
    if (!fs.existsSync(dirPath)) return results;

    const list = fs.readdirSync(dirPath);
    for (const file of list) {
        const fullPath = path.join(dirPath, file);
        const stat = fs.statSync(fullPath);

        if (stat && stat.isDirectory()) {
            if (['node_modules', 'public', 'scratch', 'bin', '.git'].includes(file)) continue;
            results = results.concat(scanDirectoryForExcelFiles(fullPath));
        } else {
            const ext = path.extname(file).toLowerCase();
            if ((ext === '.xlsx' || ext === '.xls' || ext === '.xlsm') && !file.startsWith('~$')) {
                results.push(fullPath);
            }
        }
    }
    return results;
}

function formatDateValue(val) {
    if (!val) return '';
    if (val instanceof Date) {
        const d = String(val.getDate()).padStart(2, '0');
        const m = String(val.getMonth() + 1).padStart(2, '0');
        const y = val.getFullYear();
        return `${d}/${m}/${y}`;
    }
    const str = String(val).trim();
    const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
    if (str.includes('GMT') || str.includes('T')) {
        const dt = new Date(str);
        if (!isNaN(dt.getTime())) {
            const d = String(dt.getDate()).padStart(2, '0');
            const m = String(dt.getMonth() + 1).padStart(2, '0');
            const y = dt.getFullYear();
            return `${d}/${m}/${y}`;
        }
    }
    return str;
}


// ---------------------------------------------------------------
// Lectura del análisis (formato "Análisis 5 POR QUÉ")
// ---------------------------------------------------------------
function normalizar(v) {
    return String(v == null ? '' : v).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
}
function textoCelda(v) {
    if (v instanceof Date) return formatDateValue(v);
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
}
function buscarCelda(grid, prueba, desde = 0) {
    for (let r = desde; r < grid.length; r++) {
        const row = grid[r] || [];
        for (let c = 0; c < row.length; c++) {
            if (prueba(normalizar(row[c]))) return { r, c };
        }
    }
    return null;
}
// Etiquetas fijas del formato que no son respuestas
const ETIQUETAS = new Set(['QUE?', 'CUANDO?', 'COMO?', 'DONDE?', 'HACE CUANTO?', 'DESPUES DE?', 'CUANTO ES?',
    'QUE VEO?', 'QUE SIENTO?', 'QUE HUELO?', 'AGUJERO', 'MAL SELLADO', 'ARRUGA', 'MALA FORMACION', 'MAL CORTE',
    'PAQUETE QUEMADO', 'MAL LAMIMADO', 'MAL LAMINADO', 'MAL ESTIBADO', 'PIEZA AVERIADA']);
function esEtiqueta(v) {
    const n = normalizar(v).replace(/^¿/, '');
    // "2. Síntomas" es etiqueta; "1. Resistencia original con fatiga..." es una respuesta numerada
    return !n || ETIQUETAS.has(n) || (/^\d\.\s/.test(n) && n.length < 45 && !/\s\S+\s\S+\s\S+\s\S+\s/.test(n)) || /^\d\s*¿?POR QUE\?$/.test(n) || /POR QUE\?$/.test(n) && n.length < 30;
}

function extraerAnalisis(grid) {
    const out = { problema: '', detalleProblema: [], sintomas: [], causasPotenciales: [], porques: [] };

    const desc = buscarCelda(grid, n => n.includes('DESCRIPCION DEL PROBLEMA'));
    const sint = buscarCelda(grid, n => /^2\.?\s*SINTOMAS/.test(n));
    const caus = buscarCelda(grid, n => /CAUSAS (BASICAS )?POTENCIALES/.test(n));
    const porq = buscarCelda(grid, n => /^4\.?\s*1\s*¿?POR QUE/.test(n) || /^1\s*¿POR QUE/.test(n));
    const filaFin = porq ? porq.r : Math.min(grid.length, (desc ? desc.r : 0) + 20);

    if (desc) {
        const colFin = sint && sint.r === desc.r ? sint.c : desc.c + 6;
        for (let r = desc.r + 1; r < filaFin; r++) {
            const row = grid[r] || [];
            let pregunta = '';
            const respuestas = [];
            for (let c = desc.c; c < colFin; c++) {
                const t = textoCelda(row[c]);
                if (!t) continue;
                if (esEtiqueta(t)) { if (!pregunta) pregunta = t.replace(/[¿?:]/g, '').trim(); }
                else respuestas.push(t);
            }
            if (respuestas.length) out.detalleProblema.push({ pregunta: pregunta || 'Descripción', respuesta: respuestas.join(' ') });
        }
        const que = out.detalleProblema.find(d => normalizar(d.pregunta) === 'QUE') || out.detalleProblema[0];
        out.problema = que ? que.respuesta : '';
    }

    const recolectar = (inicio, colIni, colFin) => {
        const vals = [];
        if (!inicio) return vals;
        for (let r = inicio.r + 1; r < filaFin; r++) {
            const row = grid[r] || [];
            for (let c = colIni; c < colFin; c++) {
                // Una celda con varias líneas (un síntoma por línea) da varios elementos
                const partes = row[c] instanceof Date ? [textoCelda(row[c])] : String(row[c] == null ? '' : row[c]).split(/\r?\n/).map(textoCelda);
                for (const t of partes) if (t && !esEtiqueta(t) && !vals.includes(t)) vals.push(t);
            }
        }
        return vals;
    };
    if (sint) out.sintomas = recolectar(sint, sint.c, caus && caus.r === sint.r ? caus.c : sint.c + 5);
    if (caus) out.causasPotenciales = recolectar(caus, caus.c, caus.c + 6);

    if (porq) {
        const cab = grid[porq.r] || [];
        const columnas = [];
        cab.forEach((v, c) => { if (/POR QUE/.test(normalizar(v))) columnas.push(c); });
        const finPorques = (() => {
            // Fin de los porqués: el siguiente título del formato (no un texto que mencione "causa raíz")
            const f = buscarCelda(grid, n => n.length < 80 && (/^(\d\.?\s*)?CAUSA RAIZ/.test(n) || /^(\d\.?\s*)?ACCIONES (INMEDIATAS|CORRECTIVAS)/.test(n) || /^\d\.?\s*VERIFICAR/.test(n)), porq.r + 1);
            return f ? f.r : Math.min(grid.length, porq.r + 30);
        })();
        columnas.forEach((c, i) => {
            const vals = [];
            const hasta = columnas[i + 1] || c + 3;
            for (let r = porq.r + 1; r < finPorques; r++) {
                for (let cc = c; cc < hasta; cc++) {
                    const t = textoCelda((grid[r] || [])[cc]);
                    if (t && !esEtiqueta(t) && !vals.includes(t)) vals.push(t);
                }
            }
            out.porques.push(vals.join(' / '));
        });
        while (out.porques.length && !out.porques[out.porques.length - 1]) out.porques.pop();
    }
    return out;
}

function extraerCausaRaiz(grid) {
    const ini = buscarCelda(grid, n => /CAUSA RAIZ\s*:?$/.test(n) && !n.includes('ANALISIS'));
    if (!ini) return '';
    const etiqueta = textoCelda(grid[ini.r][ini.c]);
    const enLinea = etiqueta.replace(/^.*causa ra[ií]z\s*:?/i, '').trim();
    if (enLinea.length > 5) return enLinea;
    // Debajo (misma columna, hasta 4 filas), luego a la derecha
    for (let r = ini.r + 1; r <= Math.min(ini.r + 4, grid.length - 1); r++) {
        for (let c = ini.c; c <= ini.c + 3; c++) {
            const t = textoCelda((grid[r] || [])[c]);
            if (t.length > 5 && !/ACCIONES|FECHA|RESPONSABLE/.test(normalizar(t))) return t;
        }
    }
    for (let c = ini.c + 1; c < (grid[ini.r] || []).length; c++) {
        const t = textoCelda(grid[ini.r][c]);
        if (t.length > 5) return t;
    }
    return '';
}

function parseSingleACRExcel(filePath, index) {
    try {
        const workbook = XLSX.readFile(filePath, { cellDates: true, cellText: true });
        const sheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];
        
        const grid = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
        const fileName = path.basename(filePath, path.extname(filePath));
        const parentFolder = path.basename(path.dirname(filePath));

        // LINEA is strict folder name (FORTE, FUTURA, SINCRO 1, SINCRO 2, HINNLI, POCKET)
        let linea = parentFolder !== 'ACRs 2026 Conversiones' ? parentFolder : 'Conversión 1';
        let equipo = 'Equipo General';
        let fecha = new Date().toISOString().split('T')[0];
        let responsableAcr = 'No Hay Responsable';
        let causaRaiz = 'Sin causa raíz especificada en el formato';
        let fechaEncontrada = false;

        // Header Extraction
        for (let r = 0; r < Math.min(grid.length, 20); r++) {
            const row = grid[r] || [];
            for (let c = 0; c < row.length; c++) {
                const val = String(row[c] || '').trim();

                if (val.toUpperCase().includes('MÁQUINA:') || val.toUpperCase().includes('MAQUINA:')) {
                    let parsed = val.replace(/MÁQUINA:|MAQUINA:/gi, '').trim();
                    if (!parsed && row[c + 1]) parsed = String(row[c + 1]).trim();
                    if (parsed) equipo = parsed;
                }

                if (val.toUpperCase().includes('FECHA:')) {
                    fechaEncontrada = true;   // el formato tiene la etiqueta (aunque esté vacía)
                    let parsed = val.replace(/FECHA:/gi, '').trim();
                    if (!parsed && row[c + 1]) parsed = String(row[c + 1]).trim();
                    if (parsed) { fecha = formatDateValue(parsed); fechaEncontrada = true; }
                }

                if (val.toUpperCase().includes('RESPONSABLE:')) {
                    let parsed = val.replace(/RESPONSABLE:/gi, '').trim();
                    if (!parsed && row[c + 1]) parsed = String(row[c + 1]).trim();
                    if (parsed) responsableAcr = parsed;
                }

                if (val.includes('6. Causa Raíz') || val.includes('6. Causa Raiz')) {
                    if (grid[r + 1] && grid[r + 1][c] && String(grid[r + 1][c]).length > 10) {
                        causaRaiz = String(grid[r + 1][c]).trim();
                    } else if (row[c + 1] && String(row[c + 1]).length > 10) {
                        causaRaiz = String(row[c + 1]).trim();
                    }
                }
            }
        }

        // Fecha junto a "MÁQUINA:" cuando no hay etiqueta "FECHA:"
        const filaMaq = buscarCelda(grid, n => n.startsWith('MAQUINA'));
        if (filaMaq) {
            const row = grid[filaMaq.r] || [];
            for (let c = filaMaq.c + 1; c < row.length; c++) {
                const v = row[c];
                if (v instanceof Date || /^\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}$/.test(textoCelda(v))) { fecha = formatDateValue(v); fechaEncontrada = true; break; }
            }
        }
        let numeroACR = '';
        const celdaNum = buscarCelda(grid.slice(0, 20), n => /NO\.?\s*ACR/.test(n));
        if (celdaNum) {
            const t = textoCelda(grid[celdaNum.r][celdaNum.c]).replace(/^.*ACR\s*:?/i, '').trim()
                || textoCelda((grid[celdaNum.r] || [])[celdaNum.c + 1]);
            numeroACR = t;
        }
        const causaEncontrada = extraerCausaRaiz(grid);
        if (causaEncontrada) causaRaiz = causaEncontrada;
        // Formato "6. Causa Raíz Definida" (el texto va debajo o a la derecha, en cualquier fila)
        if (/^Sin causa ra/i.test(causaRaiz)) {
            const c6 = buscarCelda(grid, n => /^6\.?\s*CAUSA RAIZ/.test(n));
            if (c6) {
                for (const [r, c] of [[c6.r + 1, c6.c], [c6.r, c6.c + 1], [c6.r + 2, c6.c]]) {
                    const t = textoCelda((grid[r] || [])[c]);
                    if (t.length > 10) { causaRaiz = t; break; }
                }
            }
        }
        // Sin etiqueta "FECHA:": primera fecha que aparezca en el encabezado (ej. junto a la línea)
        if (!fechaEncontrada) {
            const enc = grid.slice(3, 10);   // sin las filas del encabezado del documento (Effective Date)
            buscar: for (const row of enc) {
                for (const v of row || []) {
                    const t = textoCelda(v);
                    if (v instanceof Date || /^(\d{4}-\d{2}-\d{2}|\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})$/.test(t)) { fecha = formatDateValue(v); break buscar; }
                }
            }
        }
        const analisis = extraerAnalisis(grid);

        // Clean up multi-line Responsable
        if (responsableAcr) {
            responsableAcr = responsableAcr.replace(/\r?\n|\r/g, ' / ').trim();
        }
        if (!responsableAcr || responsableAcr.trim() === '') {
            responsableAcr = 'No Hay Responsable';
        }

        // Parse Action Rows starting around row 45
        let tareas = [];
        let tIndex = 1;

        let inmedHeaderCol = 0;
        let prevHeaderCol = 6;
        let foundActionSection = false;

        // Encabezado de la tabla: "Acciones Inmediatas" o "Acciones Correctivas (Inmediatas)" y "Acciones Preventivas"
        const esCabInmed = n => n.length < 70 && /ACCIONES (CORRECTIVAS|INMEDIATAS)/.test(n);
        const esCabPrev = n => n.length < 70 && /ACCIONES PREVENTIVAS/.test(n);
        for (let r = 0; r < grid.length; r++) {
            const row = grid[r] || [];
            if (row.some(v => { const n = normalizar(v); return esCabInmed(n) || esCabPrev(n); })) {
                foundActionSection = true;

                // Determine column split between Inmediatas & Preventivas
                for (let c = 0; c < row.length; c++) {
                    const n = normalizar(row[c]);
                    if (esCabInmed(n)) inmedHeaderCol = c;
                    if (esCabPrev(n)) prevHeaderCol = c;
                }
                // Columnas "Fecha" y "Responsable" de cada lado, si el encabezado las trae
                const colEtiqueta = (patron, desde, hasta) => {
                    for (let c = desde + 1; c < Math.min(hasta, row.length); c++) if (patron.test(normalizar(row[c]))) return c;
                    return null;
                };
                const finInmed = prevHeaderCol > inmedHeaderCol ? prevHeaderCol : row.length;
                const finPrev = inmedHeaderCol > prevHeaderCol ? inmedHeaderCol : row.length;
                const colFechaI = colEtiqueta(/^FECHA/, inmedHeaderCol, finInmed);
                const colRespI = colEtiqueta(/^RESPONSABLE/, inmedHeaderCol, finInmed);
                const colFechaP = colEtiqueta(/^FECHA/, prevHeaderCol, finPrev);
                const colRespP = colEtiqueta(/^RESPONSABLE/, prevHeaderCol, finPrev);

                // Process rows below header
                for (let ar = r + 1; ar < Math.min(r + 30, grid.length); ar++) {
                    const aRow = grid[ar] || [];
                    if (aRow.every(v => v === '')) continue;
                    // Fin de la sección de acciones (pie del formato)
                    if (/PASOS PARA LA EJECUCION|ANALISIS CAUSA RAIZ|DOCUMENT NUMBER/.test(normalizar(aRow.join(' ')))) break;

                    // Acciones Inmediatas (left side cols: inmedHeaderCol to prevHeaderCol - 1)
                    const inmedDesc = String(aRow[inmedHeaderCol] || '').trim();
                    let inmedDate = formatDateValue(colFechaI != null ? aRow[colFechaI] : (aRow[inmedHeaderCol + 1] || aRow[inmedHeaderCol + 4] || ''));
                    let inmedResp = String((colRespI != null ? aRow[colRespI] : (aRow[inmedHeaderCol + 2] || aRow[inmedHeaderCol + 5])) || '').trim();

                    if (inmedDesc && !esCabInmed(normalizar(inmedDesc)) && inmedDesc.length > 3) {
                        if (!inmedResp || inmedResp.trim() === '') inmedResp = 'No Hay Responsable';
                        inmedResp = inmedResp.replace(/\r?\n|\r/g, ' / ').trim();

                        tareas.push({
                            idTarea: `T-${String(tIndex++).padStart(2, '0')}`,
                            descripcion: inmedDesc,
                            tipo: 'Accion Inmediata',
                            tipoBadge: '⚡ Accion Inmediata',
                            responsable: inmedResp,
                            fechaCompromiso: inmedDate || fecha,
                            estado: 'Pendiente',
                            observaciones: 'Acción inmediata del formato ACR',
                            historial: [
                                {
                                    fecha: new Date().toLocaleString('es-ES'),
                                    usuario: 'Sistema Auto-Sync Excel',
                                    responsableTarea: inmedResp,
                                    accion: 'Extraído automáticamente desde formato Excel de red'
                                }
                            ]
                        });
                    }

                    // Acciones Preventivas (right side cols: prevHeaderCol onwards)
                    const prevDesc = String(aRow[prevHeaderCol] || aRow[prevHeaderCol + 1] || '').trim();
                    let prevDate = formatDateValue(colFechaP != null ? aRow[colFechaP] : (aRow[prevHeaderCol + 1] || aRow[prevHeaderCol + 4] || ''));
                    let prevResp = String((colRespP != null ? aRow[colRespP] : (aRow[prevHeaderCol + 2] || aRow[prevHeaderCol + 5])) || '').trim();

                    if (prevDesc && !esCabPrev(normalizar(prevDesc)) && prevDesc.length > 3) {
                        if (!prevResp || prevResp.trim() === '') prevResp = 'No Hay Responsable';
                        prevResp = prevResp.replace(/\r?\n|\r/g, ' / ').trim();

                        tareas.push({
                            idTarea: `T-${String(tIndex++).padStart(2, '0')}`,
                            descripcion: prevDesc,
                            tipo: 'Accion Preventiva',
                            tipoBadge: '🛡️ Accion Preventiva',
                            responsable: prevResp,
                            fechaCompromiso: prevDate || fecha,
                            estado: 'Pendiente',
                            observaciones: 'Acción preventiva del formato ACR',
                            historial: [
                                {
                                    fecha: new Date().toLocaleString('es-ES'),
                                    usuario: 'Sistema Auto-Sync Excel',
                                    responsableTarea: prevResp,
                                    accion: 'Extraído automáticamente desde formato Excel de red'
                                }
                            ]
                        });
                    }
                }
                break;
            }
        }

        const acrId = `ACR-2026-${String(index).padStart(3, '0')}`;

        return {
            id: acrId,
            codigoACR: fileName,
            linea: linea,
            equipo: equipo,
            falla: fileName,
            causaRaiz: causaRaiz,
            problema: analisis.problema,
            detalleProblema: analisis.detalleProblema,
            sintomas: analisis.sintomas,
            causasPotenciales: analisis.causasPotenciales,
            porques: analisis.porques,
            numeroACR: numeroACR,
            fechaACR: fecha,
            responsableAcr: responsableAcr,
            archivoOrigen: fileName + path.extname(filePath),
            rutaCompleta: filePath,
            tareas: tareas
        };
    } catch (e) {
        console.error(`Error parsing Excel file ${filePath}:`, e.message);
        return null;
    }
}

function syncAllExcelFiles() {
    console.log(`🔍 Escaneando directorio de Excel en red: ${TARGET_DIR}`);
    const excelFiles = scanDirectoryForExcelFiles(TARGET_DIR);
    console.log(`📁 Encontrados ${excelFiles.length} archivos Excel de ACR.`);

    let parsedACRs = [];
    let count = 1;

    for (const filePath of excelFiles) {
        const acrObj = parseSingleACRExcel(filePath, count++);
        if (acrObj) {
            parsedACRs.push(acrObj);
        }
    }

    if (parsedACRs.length > 0) {
        let existingACRs = [];
        if (fs.existsSync(LOCAL_DATA_FILE)) {
            try {
                existingACRs = JSON.parse(fs.readFileSync(LOCAL_DATA_FILE, 'utf8'));
            } catch (e) {}
        }

        // Merge status & observations if task description matches
        for (const newAcr of parsedACRs) {
            const matchOldAcr = existingACRs.find(a => a.falla === newAcr.falla || a.archivoOrigen === newAcr.archivoOrigen);
            if (matchOldAcr) {
                for (const newT of newAcr.tareas) {
                    const matchOldT = matchOldAcr.tareas.find(ot => ot.descripcion === newT.descripcion);
                    if (matchOldT) {
                        newT.estado = matchOldT.estado;
                        newT.observaciones = matchOldT.observaciones;
                        if (matchOldT.historial) newT.historial = matchOldT.historial;
                    }
                }
            }
        }

        // Los ACR creados en la app (o subidos por la web) no vienen de la carpeta: se conservan
        for (const a of existingACRs) {
            if (['app', 'web', 'sharepoint'].includes(a.origen) && !parsedACRs.some(p => p.archivoOrigen === a.archivoOrigen)) parsedACRs.push(a);
        }
        fs.mkdirSync(path.dirname(LOCAL_DATA_FILE), { recursive: true });
        fs.writeFileSync(LOCAL_DATA_FILE, JSON.stringify(parsedACRs, null, 2), 'utf8');
        console.log(`✅ Base de datos acrs.json actualizada con ${parsedACRs.length} ACRs de Excel.`);
    }

    return parsedACRs;
}

module.exports = {
    syncAllExcelFiles,
    parseSingleACRExcel,
    TARGET_DIR
};
