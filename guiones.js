/* ===== ReelLab · Fase 2-3: editor de guiones y storyboard ===== */
(() => {
"use strict";
const L = window.__logi;
const { sb, h, $, $$, toast, fallo } = L;

const PALABRAS_POR_SEG = 3;               // igual que el Excel del equipo
const TIPOS = { gancho: "Gancho", historia: "Historia", moraleja: "Moraleja", cta: "CTA", moraleja_cta: "Moraleja / CTA" };
const ESTADOS_G = { pendiente: "Pendiente", guion_listo: "Guion listo", grabado: "Grabado", editado: "Editado", publicado: "Publicado" };
const PLANOS = ["Medio frontal", "Medio corto (frontal)", "Medio (frontal)", "Medio (3/4)", "Medio (perfil ligero)", "Medio + B-roll", "Medio + insertos", "Medio + planos de apoyo", "Medio (detalle del celular)", "Cercano (directo a cámara)", "Medio (ligero contrapicado)"];
const CAMARAS = ["Estática", "Estática / B-roll", "Estática / leve acercamiento", "Estática (con sutil acercamiento)"];

const G = { lista: [], editando: null, escenas: [], sbGuion: null, colTexto: true };
// El espacio del sketch tiene texto propio (columna bloque.sketch_texto), independiente de la imagen.
// Si la columna aún no existe en Supabase, la web sigue funcionando sin ese campo.
// La columna bloque.sketch_texto ya existe en la base (antes se comprobaba aquí; sin sesión esa comprobación fallaba).
// Solo cuenta lo que se dice: no cuenta «Guía, no texto: …» ni lo que va entre paréntesis (indicaciones)
const hablado = s => String(s || "").replace(/Guía, no texto:[^«]*(«[^»]*»:)?/g, " ").replace(/\([^)]*\)/g, " ");
const palabras = s => { const t = hablado(s).trim(); return t ? t.split(/\s+/).length : 0; };
const seg = n => Math.round(n / PALABRAS_POR_SEG);
const fmtT = n => (n == null || n === "") ? "" : String(Number(n)).replace(".", ",");
const pilarClass = p => p === "Importación" ? "imp" : p === "E-commerce" ? "ecom" : "";

// ---------- datos ----------
async function cargarGuiones() {
  let q = sb.from("guion_resumen").select("*");
  if (L.MODO) q = q.eq("proyecto_id", L.proyId());
  const { data, error } = await q.order("numero", { nullsFirst: false }).order("id");
  if (error) { fallo(error, "cargar los guiones"); return []; }
  G.lista = data;
  // Tipo de gancho del banco que usa cada guion (para mostrarlo en la tarjeta)
  const ids = data.map(g => g.gancho_id).filter(Boolean);
  if (ids.length) {
    const r = await sb.from("pieza_resumen").select("id, tipo_nombre, tipo_numero").in("id", ids);
    G.ganchoTipo = new Map((r.data || []).map(p => [p.id, p]));
  }
  return data;
}
async function cargarEscenas(guionIds) {
  const { data, error } = await sb.from("bloque").select("*").in("guion_id", guionIds).order("guion_id").order("orden");
  if (error) { fallo(error, "cargar las escenas"); return []; }
  return data;
}

// =====================================================================
//  LISTA DE GUIONES
// =====================================================================
async function vistaGuiones() {
  $("#gEditor").hidden = true;
  $("#gLista").hidden = false;
  await cargarGuiones();
  pintarLista();
}
// ---------- estado: píldora de color + menú propio ----------
const ORDEN_G = Object.keys(ESTADOS_G);
const fmt1 = n => (Math.round(n * 10) / 10).toLocaleString("es-CO");
const estadoDe = g => ESTADOS_G[g.estado] ? g.estado : "pendiente";
const pildora = (estado, extra = "") => h("span", { class: "est-pill " + extra, "data-estado": estado },
  h("i", { class: "est-dot", "aria-hidden": "true" }), ESTADOS_G[estado] || estado);

// Un solo menú abierto a la vez; se cierra con Escape, clic fuera o al elegir
let menuAbierto = null;
function cerrarMenu(devolverFoco) {
  if (!menuAbierto) return;
  const { menu, btn } = menuAbierto;
  menu.hidden = true;
  btn.setAttribute("aria-expanded", "false");
  menuAbierto = null;
  if (devolverFoco) btn.focus();
}
function abrirMenu(btn, menu) {
  cerrarMenu();
  menu.hidden = false;
  btn.setAttribute("aria-expanded", "true");
  menuAbierto = { btn, menu };
  (menu.querySelector('[aria-checked="true"], [aria-selected="true"]') || menu.querySelector("button"))?.focus();
}
document.addEventListener("click", e => {
  if (menuAbierto && !menuAbierto.menu.contains(e.target) && !menuAbierto.btn.contains(e.target)) cerrarMenu();
});
document.addEventListener("keydown", e => {
  if (!menuAbierto) return;
  if (e.key === "Escape") { e.preventDefault(); cerrarMenu(true); return; }
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    const ops = [...menuAbierto.menu.querySelectorAll("button")];
    if (!ops.length) return;
    e.preventDefault();
    const i = ops.indexOf(document.activeElement);
    ops[(i + (e.key === "ArrowDown" ? 1 : -1) + ops.length) % ops.length].focus();
  }
});
// Al mover el foco fuera del menú (Tab) también se cierra
document.addEventListener("focusin", e => {
  if (menuAbierto && !menuAbierto.menu.contains(e.target) && !menuAbierto.btn.contains(e.target)) cerrarMenu();
});

function selectorEstado(g, alCambiar) {
  const est = estadoDe(g);
  const btn = h("button", { type: "button", class: "est-pill est-btn", "data-estado": est,
    "aria-haspopup": "menu", "aria-expanded": "false", title: "Cambiar estado",
    onclick: e => { e.stopPropagation(); menuAbierto?.btn === btn ? cerrarMenu() : abrirMenu(btn, menu); } },
    h("i", { class: "est-dot", "aria-hidden": "true" }), ESTADOS_G[est], h("span", { class: "est-caret", "aria-hidden": "true" }, "▾"));
  const menu = h("div", { class: "est-menu", role: "menu", "aria-label": "Estado del guion", hidden: true },
    ORDEN_G.map(k => h("button", { type: "button", role: "menuitemradio", "aria-checked": String(k === est), "data-estado": k,
      onclick: async e => {
        e.stopPropagation();
        cerrarMenu(true);
        if (k === g.estado) return;
        btn.disabled = true;
        const { error } = await sb.from("guion").update({ estado: k }).eq("id", g.id);
        btn.disabled = false;
        if (error) return fallo(error, "cambiar el estado");
        g.estado = k; toast("Estado: " + ESTADOS_G[k]);
        alCambiar?.();
      } }, h("i", { class: "est-dot", "aria-hidden": "true" }), ESTADOS_G[k])));
  return h("div", { class: "est-wrap" }, btn, menu);
}

// Mini stepper de 5 pasos con el avance del guion
function stepper(g) {
  const n = ORDEN_G.indexOf(estadoDe(g));
  return h("ol", { class: "g-stepper", "data-estado": estadoDe(g), "aria-label": `Paso ${n + 1} de ${ORDEN_G.length}: ${ESTADOS_G[estadoDe(g)]}` },
    ORDEN_G.map((k, i) => h("li", { class: i < n ? "hecho" : i === n ? "actual" : "", title: ESTADOS_G[k] })));
}

// Idea de origen: número, voto del equipo y calculadora (sutil)
// Con proyectos la numeración reinicia cada mes: el número se acompaña del mes («Dic 2026»)
const mesCorto = n => String(n || "").replace(/^(\w{3})\w*\s+(\d{4})$/, "$1 $2");
const mesIdea = idea => L.MODO && idea.lote_nombre ? " · " + mesCorto(idea.lote_nombre) : "";
function origenIdea(g) {
  if (g.idea_id == null) return null;
  const idea = (L.state.ideas || []).find(i => i.id === g.idea_id);
  if (!idea) return g.idea_numero != null ? h("div", { class: "g-origen" }, h("span", { class: "g-idea" }, `Idea #${g.idea_numero}`)) : null;
  const votos = L.votosDe ? L.votosDe(idea.id) : (L.state.votos || []).filter(v => v.idea_id === idea.id);
  const prom = votos.length ? votos.reduce((s, v) => s + v.puntaje, 0) / votos.length : null;
  const max = L.puntajeMax?.();
  const p = Number(idea.puntaje_total);
  const abrir = L.abrirIdea ? e => { e.stopPropagation(); L.abrirIdea(idea); } : null;
  return h("div", { class: "g-origen" },
    abrir ? h("button", { type: "button", class: "g-idea", title: "Abrir la idea de origen", onclick: abrir }, `Idea #${idea.numero ?? "–"}${mesIdea(idea)}`)
          : h("span", { class: "g-idea" }, `Idea #${idea.numero ?? "–"}${mesIdea(idea)}`),
    prom != null && h("span", { class: "g-met", title: `Voto del equipo · ${votos.length} voto${votos.length === 1 ? "" : "s"}` }, `★ ${fmt1(prom)}`),
    idea.calificada && !isNaN(p) && h("span", { class: "g-met", title: "Calculadora de viralidad" }, `${fmt1(p)}${max ? "/" + fmt1(max) : ""}`));
}

// ---------- agrupación por mes (según creado_en) ----------
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
function mesDe(g) {
  if (L.MODO && g.periodo_anio != null && g.periodo_mes != null) {
    return { clave: `${g.periodo_anio}-${String(g.periodo_mes).padStart(2, "0")}`, etiqueta: g.periodo_nombre || `${MESES[g.periodo_mes - 1]} ${g.periodo_anio}` };
  }
  const d = g.creado_en ? new Date(g.creado_en) : null;
  if (!d || isNaN(d)) return { clave: "0000-00", etiqueta: "Sin fecha" };
  return { clave: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, etiqueta: `${MESES[d.getMonth()]} ${d.getFullYear()}` };
}
function porMes(lista) {
  const grupos = new Map();
  for (const g of lista) {
    const m = mesDe(g);
    if (!grupos.has(m.clave)) grupos.set(m.clave, { ...m, items: [] });
    grupos.get(m.clave).items.push(g);
  }
  return [...grupos.values()].sort((a, b) => b.clave.localeCompare(a.clave));
}
// Meses plegados: comodidad por navegador, no es crítico si falla
const CLAVE_PLEGADOS = "guiones_meses_plegados";
let plegados = new Set();
try { plegados = new Set(JSON.parse(localStorage.getItem(CLAVE_PLEGADOS) || "[]")); } catch { /* sin almacenamiento */ }
const guardarPlegados = () => { try { localStorage.setItem(CLAVE_PLEGADOS, JSON.stringify([...plegados])); } catch { /* sin almacenamiento */ } };

const G_EXPANDIDOS = new Set();
function tarjetaGuion(g) {
  const dur = Number(g.duracion_estimada_s), max = Number(g.duracion_max_s) || 30;
  // En celular la ficha empieza comprimida; la flecha la expande
  const abierta = G_EXPANDIDOS.has(g.id);
  const plegar = h("button", { type: "button", class: "plegar", "aria-expanded": String(abierta), "aria-label": abierta ? "Comprimir ficha" : "Expandir ficha",
    onclick: ev => { const a = art.classList.toggle("abierta"); a ? G_EXPANDIDOS.add(g.id) : G_EXPANDIDOS.delete(g.id);
      ev.currentTarget.setAttribute("aria-expanded", String(a)); ev.currentTarget.setAttribute("aria-label", a ? "Comprimir ficha" : "Expandir ficha"); } }, "▾");
  // Tocar la tarjeta abre el editor (los botones de adentro mantienen su propia acción)
  const art = h("article", { class: "gcard g-est" + (abierta ? " abierta" : ""), "data-estado": estadoDe(g), "data-id": g.id, tabindex: 0,
    title: "Abrir el guion para editar",
    onclick: e => { if (!e.target.closest("button, a, select, input, .est-wrap, .est-menu")) abrirEditor(g.id); },
    onkeydown: e => { if (e.key === "Enter" && e.target === e.currentTarget) abrirEditor(g.id); } },
    h("div", { class: "gnum" }, String(g.numero ?? "–").padStart(2, "0")),
    h("div", { class: "gbody" },
      origenIdea(g),
      h("div", { class: "g-tit" }, h("h3", {}, g.titulo), plegar),
      h("div", { class: "resumen" }, pildora(estadoDe(g), "mini"), h("span", {}, `≈ ${dur} s`),
        h("span", {}, `Grabado ${g.escenas_grabadas ?? 0}/${g.escenas ?? 0}`)),
      h("div", { class: "chips" },
        (() => { const t = G.ganchoTipo?.get(g.gancho_id); return t?.tipo_nombre ? h("span", { class: "chip gancho-tipo", title: "Tipo de gancho del banco" }, `Gancho · ${t.tipo_nombre} #${t.tipo_numero}`) : null; })(),
        g.pilar && h("span", { class: "chip " + pilarClass(g.pilar) }, g.pilar),
        g.tematica && h("span", { class: "chip" }, g.tematica),
        g.objetivo && h("span", { class: "chip" }, g.objetivo),
        h("span", { class: "chip" + (dur > max ? " warn" : "") }, `≈ ${dur} s de ${max} s · ${g.palabras} palabras`)),
      stepper(g),
      h("div", { class: "progress" },
        barra("Grabado", g.escenas_grabadas, g.escenas),
        barra("Exportado", g.escenas_exportadas, g.escenas))),
    h("div", { class: "gactions" },
      selectorEstado(g, () => {
        const nueva = tarjetaGuion(g);
        art.replaceWith(nueva);
        nueva.querySelector(".est-btn")?.focus();
      }),
      h("button", { class: "btn small", onclick: () => abrirEditor(g.id) }, "Editar"),
      h("button", { class: "btn small", title: "Leer el guion en el teleprompter", onclick: () => L.abrirTeleprompter?.(g.id) }, "Teleprompter"),
      h("button", { class: "btn small primary", onclick: () => { G.sbGuion = g.id; L.irA("storyboard"); } }, "Storyboard")));
  return art;
}

function pintarLista() {
  const cont = $("#gCards");
  cerrarMenu();
  if (!G.lista.length) {
    cont.replaceChildren(h("div", { class: "empty" }, h("b", {}, "Todavía no hay guiones"),
      "Abre una idea y usa «Crear guion», o crea uno aquí con «+ Nuevo guion»."));
    return;
  }
  cont.replaceChildren(...porMes(G.lista).map(m => {
    const abierto = !plegados.has(m.clave);
    const idLista = "gMes-" + m.clave;
    const lista = h("div", { class: "list g-mes-lista", id: idLista, hidden: !abierto }, m.items.map(tarjetaGuion));
    const cab = h("button", { type: "button", class: "g-mes-head", "aria-expanded": String(abierto), "aria-controls": idLista,
      onclick: () => {
        const ab = lista.hidden;
        lista.hidden = !ab;
        cab.setAttribute("aria-expanded", String(ab));
        ab ? plegados.delete(m.clave) : plegados.add(m.clave);
        guardarPlegados();
      } },
      h("span", { class: "g-mes-caret", "aria-hidden": "true" }, "▾"),
      h("span", { class: "g-mes-nom" }, m.etiqueta),
      h("span", { class: "g-mes-n" }, `${m.items.length} guion${m.items.length === 1 ? "" : "es"}`));
    return h("section", { class: "g-mes" }, cab, lista);
  }));
}
function barra(nombre, n, total) {
  const pct = total ? Math.round(n / total * 100) : 0;
  return h("div", { class: "pbar" }, h("span", {}, `${nombre} ${n}/${total}`), h("i", {}, h("b", { style: `width:${pct}%` })));
}

// ---------- nuevo guion ----------
$("#btnNuevoGuion").onclick = () => {
  const ideas = L.state.ideas.filter(i => i.estado !== "descartada" && i.estado !== "en_guion" && i.guion_id == null);
  // Agrupadas por mes (el más reciente primero) y, dentro, de la más votada a la menos
  const prom = i => { const v = L.votosDe(i.id); return v.length ? v.reduce((s, x) => s + x.puntaje, 0) / v.length : -1; };
  const orden = Object.fromEntries((L.state.lotes || []).map(l => [l.id, l.numero]));
  const grupos = new Map();
  for (const i of ideas) { const k = i.lote_id ?? 0; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(i); }
  const sel = $("#ngIdea");
  sel.replaceChildren(...[...grupos.entries()].sort((a, b) => (orden[b[0]] ?? 0) - (orden[a[0]] ?? 0)).map(([k, lista]) =>
    h("optgroup", { label: (L.state.lotes || []).find(l => l.id === k)?.nombre || "Sin mes" },
      lista.sort((a, b) => prom(b) - prom(a) || Number(b.puntaje_total) - Number(a.puntaje_total)).map(i => {
        const p = prom(i);
        return h("option", { value: i.id }, `#${i.numero ?? ""} · ${i.titulo}${p >= 0 ? `  ★ ${fmt1(p)}` : "  (sin votos)"}${i.calificada ? ` · ${fmt1(Number(i.puntaje_total))}/14` : ""}`);
      }))));
  if (!ideas.length) return toast("Primero agrega una idea en la pestaña Ideas", true);
  $("#dlgNuevoGuion").showModal();
};
$("#nuevoGuionForm").addEventListener("submit", async e => {
  e.preventDefault();
  const idea = L.state.ideas.find(i => String(i.id) === $("#ngIdea").value);
  if (!idea) return;
  $("#dlgNuevoGuion").close();
  await crearGuion(idea);
});

// Crea un guion a partir de una idea, con el texto base como punto de partida
async function crearGuion(idea) {
  await cargarGuiones();
  const parte = 1 + G.lista.filter(g => g.idea_id === idea.id).length;
  const fila = { idea_id: idea.id, parte, titulo: idea.titulo, objetivo: null, estado: "pendiente", locacion: "Oficina / estudio", duracion_max_s: 60 };
  if (L.MODO) {
    fila.proyecto_id = L.proyId();
    if (idea.periodo_id) fila.periodo_id = idea.periodo_id;   // sin numero: lo asigna el disparador
  } else {
    fila.numero = Math.max(0, ...G.lista.map(g => g.numero || 0)) + 1;
  }
  const { data, error } = await sb.from("guion").insert(fila).select().single();
  if (error) return fallo(error, "crear el guion");
  // Reparte el texto base: 1.ª línea → gancho, penúltima → moraleja, última → CTA, el resto → historia.
  // Las líneas que son solo indicaciones (entre paréntesis) van a las notas del guion, no al diálogo.
  const todas = (idea.texto_base || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const indicaciones = todas.filter(s => /^\(.*\)$/.test(s)).map(s => s.slice(1, -1).trim());
  const lineas = todas.filter(s => !/^\(.*\)$/.test(s));
  const n = lineas.length;
  const textos = n >= 4 ? [lineas[0], lineas.slice(1, -2).join(" "), lineas[n - 2], lineas[n - 1]]
    : n === 3 ? [lineas[0], lineas[1], "", lineas[2]]
    : [lineas[0] || "", lineas[1] || "", "", ""];
  // Tiempos según lo que se dice (3 palabras ≈ 1 s), con un mínimo por escena
  const minimo = [4, 15, 6, 4], dur = textos.map((t, i) => Math.max(minimo[i], Math.round(palabras(t) / 3)));
  let t0 = 0;
  const tipos = ["gancho", "historia", "moraleja", "cta"];
  const { error: e2 } = await sb.from("bloque").insert(tipos.map((tipo, i) => {
    const fila = { guion_id: data.id, orden: i + 1, tipo, inicio_s: t0, fin_s: t0 + dur[i], dialogo: textos[i],
      texto_pantalla: i === 0 ? (idea.texto_pantalla || "") : "", plano: "Medio corto (frontal)", camara: "Estática" };
    t0 += dur[i];
    return fila;
  }));
  if (e2) return fallo(e2, "crear las escenas");
  // El gancho y el CTA escritos quedan también en el banco (en uso), para que el guion no figure «sin gancho»
  const piezas = [["gancho", textos[0]], ["cta", textos[3]]].filter(([, t]) => t);
  const enlaces = {};
  for (const [clase, texto] of piezas) {
    const fila = { clase, texto, guion_id: data.id, estado: "en_uso", checklist: {}, ...(L.MODO ? { proyecto_id: L.proyId() } : {}) };
    const r = await sb.from("pieza").insert(fila).select("id").single();
    if (!r.error) enlaces[clase === "gancho" ? "gancho_id" : "cta_id"] = r.data.id;
  }
  const extra = { ...enlaces, ...(indicaciones.length ? { notas: indicaciones } : {}) };
  if (Object.keys(extra).length) await sb.from("guion").update(extra).eq("id", data.id);
  await sb.from("idea").update({ estado: "en_guion" }).eq("id", idea.id);
  toast("Guion creado. Revisa cómo quedó repartido el texto en las escenas.");
  await cargarGuiones();
  abrirEditor(data.id);
}
L.crearGuion = crearGuion;
L.cargarGuiones = cargarGuiones;
L.G = G;
L.cargarEscenas = cargarEscenas;
L.resetGuiones = () => { G.lista = []; G.sbGuion = null; G.editando = null; };
L.porMes = lista => porMes(lista);
L.abrirGuion = id => abrirEditor(id);

// =====================================================================
//  EDITOR
// =====================================================================
async function abrirEditor(id) {
  await cargarGuiones();
  const g = G.lista.find(x => x.id === id);
  if (!g) return;
  G.editando = g;
  G.escenas = (await cargarEscenas([id])).map(e => ({ ...e, edicion: e.edicion || [] }));
  L.irA("guiones", true);
  $("#gLista").hidden = true;
  $("#gEditor").hidden = false;
  const f = $("#guionForm");
  f.titulo.value = g.titulo || "";
  f.numero.value = g.numero ?? "";
  f.objetivo.replaceChildren(h("option", { value: "" }, "—"), ...L.valores("objetivo").map(v => h("option", { value: v, selected: v === g.objetivo }, v)));
  f.estado.replaceChildren(...Object.entries(ESTADOS_G).map(([k, v]) => h("option", { value: k, selected: k === g.estado }, v)));
  f.estado.classList.add("est-select");
  f.estado.dataset.estado = estadoDe(g);
  f.duracion_max_s.value = String(g.duracion_max_s || 60);
  f.locacion.value = g.locacion || "";
  f.iluminacion.value = g.iluminacion || "";
  f.tono.value = g.tono || "";
  f.formato_grabacion.value = g.formato_grabacion || "";
  f.ganchos.value = (g.ganchos_alternativos || []).join("\n");
  f.notas.value = (g.notas || []).join("\n");
  $("#edMeta").textContent = [g.pilar, g.tematica, g.formato].filter(Boolean).join(" · ");
  pintarEscenas();
  L.pintarGanchoCta?.(g);
  G.sucio = false;
  G.abiertoEn = g.actualizado_en;      // para detectar si otra persona guardó mientras tanto
  scrollTo(0, 0);
}
// Cambios sin guardar: se avisa antes de salir del editor (volver, cambiar de pestaña o cerrar la página)
const editorAbierto = () => !$("#gEditor").hidden && !$("#view-guiones").hidden;
const salirSinGuardar = () => !G.sucio || !editorAbierto() || confirm("Tienes cambios sin guardar en este guion. ¿Salir sin guardar?");
$("#edVolver").onclick = () => { if (salirSinGuardar()) { G.sucio = false; vistaGuiones(); } };
document.addEventListener("click", e => {
  if (!e.target.closest("#tabs button, #tabbar button[data-view], #masSheet button[data-view], #proyMenu .pm-op")) return;
  if (!salirSinGuardar()) { e.stopPropagation(); e.preventDefault(); } else G.sucio = false;
}, true);
addEventListener("beforeunload", e => { if (G.sucio && editorAbierto()) { e.preventDefault(); e.returnValue = ""; } });
$("#guionForm").addEventListener("input", () => { G.sucio = true; });
$("#guionForm").addEventListener("change", () => { G.sucio = true; });
$("#edStoryboard").onclick = async () => { if (await guardarGuion(true)) { G.sbGuion = G.editando.id; L.irA("storyboard"); } };
$("#guionForm").addEventListener("input", actualizarConteo);
$("#guionForm").estado.addEventListener("change", e => { e.target.dataset.estado = e.target.value; });

function actualizarConteo() {
  const total = G.escenas.reduce((s, e) => s + palabras(e.dialogo), 0);
  const max = Number($("#guionForm").duracion_max_s.value) || 30;
  const s = seg(total);
  const el = $("#edConteo");
  el.textContent = `${total} palabras · ≈ ${s} s (curso: 50–60 s · máx. ${max} s)`;
  el.className = "conteo" + (s > max ? " warn" : "");
}

// ---------- sketches: prompt para generar y banco para reutilizar ----------
const ESTILO_SKETCH = "Boceto de storyboard a lápiz: grafito en blanco y negro sobre papel blanco, trazo limpio con sombreado suave, " +
  "formato horizontal 3:2, sin colores. El presentador es el hombre de la foto adjunta (usa su cara como referencia), " +
  "con camiseta oscura, en el lugar que diga la escena (si no dice ninguno, en una oficina). Si hay texto, que sea corto y en español. Escena: ";
function textoPrompt(e) {
  const pant = (e.texto_pantalla || "").replace(/^\d+:\d\d\s*/gm, "").trim();
  return ESTILO_SKETCH + (e.sketch_prompt || e.dialogo || "") + (e.plano ? ` Plano: ${e.plano}.` : "") + (pant ? ` Texto visible: «${pant}».` : "");
}
function copiarPrompt(e) {
  const t = textoPrompt(e);
  navigator.clipboard.writeText(t).then(() => toast("Prompt copiado. Pégalo en ChatGPT o Gemini con una foto del presentador."), () => prompt("Copia el prompt:", t));
}

// Todas las escenas en un solo texto, para pegar una vez en ChatGPT o Gemini y pedir «la escena 1», «la 2»…
$("#edPrompts").onclick = () => {
  if (!G.escenas.length) return toast("El guion no tiene escenas.");
  const t = ESTILO_SKETCH.replace(/ Escena: $/, "") + "\nVoy a pedirte un dibujo por escena. Usa siempre el mismo estilo y la misma cara.\n\n" +
    G.escenas.map((e, i) => {
      const pant = (e.texto_pantalla || "").replace(/^\d+:\d\d\s*/gm, "").replace(/\n/g, " · ").trim();
      return `Escena ${i + 1} (${TIPOS[e.tipo] || e.tipo}): ${e.sketch_prompt || hablado(e.dialogo).trim()}` + (e.plano ? ` Plano: ${e.plano}.` : "") + (pant ? ` Texto visible: «${pant}».` : "");
    }).join("\n");
  navigator.clipboard.writeText(t).then(() => toast(`Prompts de ${G.escenas.length} escenas copiados. Pégalos con una foto del presentador y pide «la escena 1».`),
    () => prompt("Copia los prompts:", t));
};
// Varias imágenes de una vez: se ordenan por nombre y van a las escenas sin sketch
// (si son tantas como escenas, van a todas en orden)
$("#edVarias").onclick = () => $("#edVariasFile").click();
$("#edVariasFile").onchange = async ev => {
  const files = [...ev.target.files].sort((a, b) => a.name.localeCompare(b.name, "es", { numeric: true }));
  ev.target.value = "";
  if (!files.length || !G.editando) return;
  const destino = files.length >= G.escenas.length ? G.escenas.map((e, i) => i) : G.escenas.map((e, i) => i).filter(i => !G.escenas[i].sketch_url);
  if (!destino.length) return toast("Todas las escenas ya tienen sketch. Elige tantas imágenes como escenas para reemplazarlas todas.");
  const n = Math.min(files.length, destino.length);
  if (!confirm(`Se van a poner ${n} imágenes en las escenas ${destino.slice(0, n).map(i => i + 1).join(", ")} (por orden de nombre del archivo). ¿Seguir?`)) return;
  toast("Subiendo imágenes…");
  for (let k = 0; k < n; k++) {
    const fl = files[k], i = destino[k];
    const ext = (fl.name.split(".").pop() || "jpg").toLowerCase();
    const path = `guion-${G.editando.id}/escena-${i + 1}-${Date.now()}.${ext}`;
    const { error } = await sb.storage.from("sketches").upload(path, fl, { upsert: true, contentType: fl.type });
    if (error) return fallo(error, `subir la imagen de la escena ${i + 1}`);
    G.escenas[i].sketch_url = sb.storage.from("sketches").getPublicUrl(path).data.publicUrl;
  }
  pintarEscenas();
  toast(`${n} imágenes puestas. Recuerda guardar.`);
};

// Banco genérico: 20 sketches reutilizables por proyecto (poses del presentador y apoyos visuales)
const GENERICOS = [
  ["senala", "Señalando a cámara", "Presentador señalando a la cámara con expresión segura, plano medio."],
  ["pensando", "Pensando", "Presentador con la mano en el mentón, pensando, mirada hacia arriba."],
  ["celular", "Mostrando el celular", "Presentador mostrando la pantalla de su celular a la cámara."],
  ["producto", "Mostrando un producto", "Presentador sosteniendo una caja de producto y mostrándola a cámara."],
  ["dedos", "Contando con los dedos", "Presentador levantando tres dedos para contar, mirando a cámara."],
  ["sorpresa", "Sorprendido", "Presentador con cara de sorpresa, cejas levantadas, boca abierta."],
  ["niega", "Negando con el dedo", "Presentador negando con el dedo índice, gesto de «no tan rápido»."],
  ["serio", "Serio, brazos cruzados", "Presentador serio con los brazos cruzados mirando a cámara."],
  ["camina", "Caminando hacia cámara", "Presentador caminando hacia la cámara, plano medio, en movimiento."],
  ["computador", "Trabajando en el computador", "Presentador sentado trabajando en un computador portátil en un escritorio."],
  ["bodega", "Bodega con cajas", "Bodega con estanterías y cajas de cartón apiladas, sin personas."],
  ["barco", "Barco con contenedores", "Barco de carga lleno de contenedores llegando a un puerto, grúas al fondo."],
  ["mapa", "Mapa China–Colombia", "Mapa simple con una línea punteada de China a Colombia, íconos de barco y avión."],
  ["tienda-ig", "Tienda en Instagram", "Celular con un perfil de tienda en Instagram y una cuadrícula de productos."],
  ["domicilio", "Domiciliario en moto", "Domiciliario en moto entregando un paquete en la puerta de una casa."],
  ["top5", "Tablero Top 5", "Tablero con cinco puestos numerados del 1 al 5, vacío."],
  ["checklist", "Lista con chulos", "Lista de tres puntos con chulos marcados, estilo pizarra."],
  ["grafica", "Gráfica que sube", "Gráfica de barras de ventas subiendo con una flecha hacia arriba."],
  ["plata", "Contando billetes", "Manos contando billetes sobre una mesa junto a una calculadora."],
  ["equipo", "Equipo desde arriba", "Vista cenital de un equipo de tres personas trabajando en una mesa con portátiles."]];
const carpetaGenericos = () => `genericos/${L.MODO && L.state.proyecto ? L.state.proyecto.slug : "general"}`;

let dlgBanco;
async function abrirBanco(alElegir) {
  let qb = sb.from("bloque").select("sketch_url, dialogo, plano, tipo, guion_id, orden").not("sketch_url", "is", null);
  if (L.MODO) {
    if (!G.lista.length) await cargarGuiones();
    qb = qb.in("guion_id", G.lista.length ? G.lista.map(g => g.id) : [-1]);
  }
  const { data, error } = await qb;
  if (error) return fallo(error, "cargar el banco de sketches");
  const vistos = new Map();
  for (const b of data) if (!vistos.has(b.sketch_url)) vistos.set(b.sketch_url, b);
  const items = [...vistos.values()].map(b => {
    const g = G.lista.find(x => x.id === b.guion_id);
    return { ...b, guion: g ? `Guion ${g.numero}` : "", generado: !/\/simples\//.test(b.sketch_url) };
  }).sort((a, b) => (b.generado - a.generado) || ((G.lista.find(x => x.id === a.guion_id)?.numero ?? 0) - (G.lista.find(x => x.id === b.guion_id)?.numero ?? 0)) || a.orden - b.orden);
  // Genéricos del proyecto (carpeta sketches/genericos/<proyecto>/): los subidos se pueden elegir; los demás, crear
  const carpeta = carpetaGenericos();
  const lst = await sb.storage.from("sketches").list(carpeta, { limit: 100 });
  const subidos = new Map((lst.data || []).filter(f => f.name && !f.name.startsWith(".")).map(f =>
    [f.name.replace(/\.[^.]+$/, ""), sb.storage.from("sketches").getPublicUrl(`${carpeta}/${f.name}`).data.publicUrl]));
  const genericos = GENERICOS.filter(([k]) => subidos.has(k)).map(([k, titulo, desc]) =>
    ({ sketch_url: subidos.get(k), dialogo: `${titulo} · ${desc}`, guion: "Genérico", orden: 0, tipo: "", plano: "", generado: true, generico: true }));
  const porCrear = GENERICOS.filter(([k]) => !subidos.has(k));
  const todos = [...genericos, ...items];

  if (!dlgBanco) { dlgBanco = h("dialog", { id: "dlgBanco" }); document.body.append(dlgBanco); }
  const grid = h("div", { class: "banco-grid" });
  const pintar = q => {
    const t = (q || "").toLowerCase();
    grid.replaceChildren(...todos.filter(b => !t || `${b.dialogo} ${b.plano} ${b.guion} ${b.tipo}`.toLowerCase().includes(t)).map(b =>
      h("button", { type: "button", class: "banco-item" + (b.generico ? " generico" : ""), title: b.dialogo || "", onclick: () => { dlgBanco.close(); alElegir(b.sketch_url); } },
        h("img", { src: b.sketch_url, alt: "", loading: "lazy" }),
        h("small", {}, b.generico ? "Genérico" : `${b.guion} · esc. ${b.orden} · ${b.generado ? "imagen" : "simple"}`),
        h("span", {}, (b.dialogo || "").slice(0, 70)))));
  };
  const tarjetaCrear = ([k, titulo, desc]) => {
    const fi = h("input", { type: "file", accept: "image/*", hidden: true, onchange: async ev => {
      const fl = ev.target.files[0]; if (!fl) return;
      const ext = (fl.name.split(".").pop() || "png").toLowerCase();
      const { error } = await sb.storage.from("sketches").upload(`${carpeta}/${k}.${ext}`, fl, { upsert: true, contentType: fl.type });
      if (error) return fallo(error, "subir el sketch genérico");
      toast(`«${titulo}» ya está en el banco`);
      abrirBanco(alElegir);
    } });
    return h("div", { class: "gen-crear" }, h("b", {}, titulo), h("small", {}, desc),
      h("div", { class: "gen-acc" },
        h("button", { type: "button", class: "btn small", onclick: () => navigator.clipboard.writeText(ESTILO_SKETCH + desc).then(() => toast("Prompt copiado. Pégalo con una foto del presentador."), () => prompt("Copia el prompt:", ESTILO_SKETCH + desc)) }, "Copiar prompt"),
        h("button", { type: "button", class: "btn small", onclick: () => fi.click() }, "Subir"), fi));
  };
  dlgBanco.replaceChildren(h("div", { class: "cloud banco" },
    h("div", { class: "dlg-head" }, h("h2", {}, "Banco de sketches"), h("button", { class: "x", type: "button", "aria-label": "Cerrar", onclick: () => dlgBanco.close() }, "×")),
    h("p", { class: "hint" }, `${genericos.length} genéricos y ${items.length} sketches usados en los guiones. Busca por lo que dice la escena, el plano o el guion, y haz clic para usarlo.`),
    h("input", { type: "search", placeholder: "Buscar: señalando, mapa, celular, Guion 7…", oninput: ev => pintar(ev.target.value) }),
    grid,
    porCrear.length ? h("details", { class: "gen-faltan" },
      h("summary", {}, `Sketches genéricos por crear · ${porCrear.length} de ${GENERICOS.length}`),
      h("p", { class: "hint" }, "Poses y apoyos que sirven para muchos guiones. Copia el prompt, genera la imagen en ChatGPT o Gemini con una foto del presentador y súbela aquí: queda en el banco de este proyecto."),
      h("div", { class: "gen-grid" }, porCrear.map(tarjetaCrear))) : null));
  pintar("");
  dlgBanco.showModal();
}

function pintarEscenas() {
  G.sucio = true;                      // mover, quitar o agregar escenas también son cambios (abrirEditor lo reinicia)
  const cont = $("#edEscenas");
  cont.replaceChildren(...G.escenas.map((e, i) => {
    const set = (k, v) => { e[k] = v; if (k === "dialogo") { actualizarConteo(); wc.textContent = `${palabras(v)} palabras · ≈ ${seg(palabras(v))} s`; } };
    const ta = (k, rows, ph, val) => h("textarea", { rows, placeholder: ph, oninput: ev => set(k, ev.target.value) }, val ?? e[k] ?? "");
    const wc = h("small", { class: "wc" }, `${palabras(e.dialogo)} palabras · ≈ ${seg(palabras(e.dialogo))} s`);
    const img = h("div", { class: "sk-prev" }, e.sketch_url ? h("img", { src: e.sketch_url, alt: "Sketch de la escena " + (i + 1) }) : h("span", {}, "Sin sketch"));
    const urlIn = h("input", { type: "text", placeholder: "URL o ruta del sketch", value: e.sketch_url || "", oninput: ev => {
      e.sketch_url = ev.target.value.trim() || null;
      img.replaceChildren(e.sketch_url ? h("img", { src: e.sketch_url, alt: "" }) : h("span", {}, "Sin sketch"));
    } });
    const file = h("input", { type: "file", accept: "image/*", hidden: true, onchange: async ev => {
      const fl = ev.target.files[0]; if (!fl) return;
      const ext = (fl.name.split(".").pop() || "jpg").toLowerCase();
      const path = `guion-${G.editando.id}/escena-${i + 1}-${Date.now()}.${ext}`;
      toast("Subiendo imagen…");
      const { error } = await sb.storage.from("sketches").upload(path, fl, { upsert: true, contentType: fl.type });
      if (error) return fallo(error, "subir la imagen");
      const url = sb.storage.from("sketches").getPublicUrl(path).data.publicUrl;
      e.sketch_url = url; urlIn.value = url;
      img.replaceChildren(h("img", { src: url, alt: "" }));
      toast("Imagen subida. Recuerda guardar.");
    } });
    const tipo = h("select", { onchange: ev => set("tipo", ev.target.value) },
      Object.entries(TIPOS).map(([k, v]) => h("option", { value: k, selected: k === e.tipo }, v)));
    const num = (k, ph) => h("input", { type: "number", step: "0.5", min: "0", placeholder: ph, value: e[k] ?? "", oninput: ev => set(k, ev.target.value === "" ? null : Number(ev.target.value)) });
    const mover = d => { const j = i + d; if (j < 0 || j >= G.escenas.length) return; [G.escenas[i], G.escenas[j]] = [G.escenas[j], G.escenas[i]]; pintarEscenas(); };
    const check = (k, label) => h("label", { class: "chk" }, h("input", { type: "checkbox", checked: !!e[k], onchange: ev => set(k, ev.target.checked) }), label);

    return h("section", { class: "escena t-" + e.tipo },
      h("div", { class: "esc-head" },
        h("b", {}, "Escena " + String(i + 1).padStart(2, "0")), tipo,
        h("span", { class: "tiempo" }, num("inicio_s", "inicio"), "–", num("fin_s", "fin"), " s"),
        h("span", { class: "sp" }),
        check("grabado", "Grabado"), check("exportado", "Exportado"),
        h("button", { type: "button", class: "btn small ghost", title: "Subir", onclick: () => mover(-1) }, "↑"),
        h("button", { type: "button", class: "btn small ghost", title: "Bajar", onclick: () => mover(1) }, "↓"),
        h("button", { type: "button", class: "btn small bad", title: "Quitar escena", onclick: () => { if (confirm("¿Quitar esta escena?")) { G.escenas.splice(i, 1); pintarEscenas(); } } }, "×")),
      h("div", { class: "esc-grid" },
        h("div", { class: "sk" }, img,
          h("div", { class: "sk-btns" },
            h("button", { type: "button", class: "btn small", onclick: () => file.click() }, "Subir imagen"), file,
            h("button", { type: "button", class: "btn small", onclick: () => abrirBanco(url => {
              e.sketch_url = url; urlIn.value = url;
              img.replaceChildren(h("img", { src: url, alt: "" }));
              toast("Sketch elegido. Recuerda guardar.");
            }) }, "Del banco"),
            h("button", { type: "button", class: "btn small", title: "Copia el prompt con el estilo lápiz para ChatGPT o Gemini", onclick: () => copiarPrompt(e) }, "Copiar prompt")),
          urlIn,
          G.colTexto ? h("label", { class: "f sk-texto-f" }, "Texto en el espacio del sketch (se ve junto a la imagen)",
            ta("sketch_texto", 3, "Ej.: Versión B: Errores al importar desde China…")) : null,
          h("details", {}, h("summary", {}, "Prompt del sketch"), ta("sketch_prompt", 3, "Descripción usada para generar la imagen"))),
        h("div", { class: "esc-fields" },
          h("label", { class: "f" }, h("span", {}, "Diálogo / voz en cámara ", wc), ta("dialogo", 4, "Lo que dice el presentador")),
          h("label", { class: "f" }, "Texto en pantalla (una línea por texto: «0:04 10 PEDIDOS»)", ta("texto_pantalla", 3, "0:00 TEXTO DEL GANCHO")),
          h("div", { class: "row2" },
            h("label", { class: "f" }, "Plano", h("input", { type: "text", list: "dlPlanos", value: e.plano || "", oninput: ev => set("plano", ev.target.value) })),
            h("label", { class: "f" }, "Cámara", h("input", { type: "text", list: "dlCamaras", value: e.camara || "", oninput: ev => set("camara", ev.target.value) }))),
          h("label", { class: "f" }, "Edición (una indicación por línea)",
            h("textarea", { rows: 3, oninput: ev => set("edicion", ev.target.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) }, (e.edicion || []).join("\n"))))));
  }));
  actualizarConteo();
}
$("#edAgregar").onclick = () => {
  const last = G.escenas.at(-1);
  G.escenas.push({ tipo: "historia", inicio_s: last?.fin_s ?? 0, fin_s: null, dialogo: "", texto_pantalla: "", plano: "Medio corto (frontal)", camara: "Estática", edicion: [], grabado: false, exportado: false });
  pintarEscenas();
};

async function guardarGuion(silencioso) {
  const f = $("#guionForm");
  if (!f.reportValidity()) return false;
  const lineas = s => s.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const g = G.editando;
  const datos = {
    titulo: f.titulo.value.trim(), numero: f.numero.value === "" ? null : Number(f.numero.value),
    objetivo: f.objetivo.value || null, estado: f.estado.value, duracion_max_s: Number(f.duracion_max_s.value) || 30,
    locacion: f.locacion.value.trim() || null, iluminacion: f.iluminacion.value.trim() || null, tono: f.tono.value.trim() || null,
    formato_grabacion: f.formato_grabacion.value.trim() || "1 toma en oficina + edición",
    ganchos_alternativos: lineas(f.ganchos.value), notas: lineas(f.notas.value)
  };
  // ¿Alguien más guardó este guion mientras lo tenías abierto?
  const act = await sb.from("guion").select("actualizado_en").eq("id", g.id).maybeSingle();
  if (act.data && G.abiertoEn && act.data.actualizado_en !== G.abiertoEn &&
      !confirm("Otra persona guardó este guion mientras lo editabas. Si guardas, se pierden sus cambios. ¿Guardar de todas formas?")) return false;
  const r1 = await sb.from("guion").update(datos).eq("id", g.id).select("actualizado_en").maybeSingle();
  if (r1.error) { fallo(r1.error, "guardar el guion"); return false; }
  G.abiertoEn = r1.data?.actualizado_en ?? G.abiertoEn;
  const filasSeguras = G.escenas.map((e, i) => ({
    orden: i + 1, tipo: e.tipo, inicio_s: e.inicio_s ?? null, fin_s: e.fin_s ?? null,
    dialogo: e.dialogo || "", texto_pantalla: e.texto_pantalla || "", plano: e.plano || null, camara: e.camara || null,
    edicion: e.edicion || [], sketch_url: e.sketch_url || null, sketch_prompt: e.sketch_prompt || null,
    sketch_texto: (e.sketch_texto || "").trim() || null, grabado: !!e.grabado, exportado: !!e.exportado }));
  // Guardado en un solo paso (función guardar_escenas, SQL 10): si algo falla, las escenas quedan como estaban
  const rpc = await sb.rpc("guardar_escenas", { p_guion: g.id, p_filas: filasSeguras });
  if (!rpc.error) { Object.assign(g, datos); G.sucio = false; if (!silencioso) toast("Guion guardado"); return true; }
  if (!/guardar_escenas|PGRST202|404/i.test(`${rpc.error.code} ${rpc.error.message}`)) { fallo(rpc.error, "guardar las escenas"); return false; }
  // (Si la función aún no existe en la base, se usa el método anterior)
  const r2 = await sb.from("bloque").delete().eq("guion_id", g.id);
  if (r2.error) { fallo(r2.error, "guardar las escenas"); return false; }
  if (G.escenas.length) {
    const filas = G.escenas.map((e, i) => ({
      guion_id: g.id, orden: i + 1, tipo: e.tipo, inicio_s: e.inicio_s ?? null, fin_s: e.fin_s ?? null,
      dialogo: e.dialogo || "", texto_pantalla: e.texto_pantalla || "", plano: e.plano || null, camara: e.camara || null,
      edicion: e.edicion || [], sketch_url: e.sketch_url || null, sketch_prompt: e.sketch_prompt || null,
      ...(G.colTexto ? { sketch_texto: (e.sketch_texto || "").trim() || null } : {}),
      grabado: !!e.grabado, exportado: !!e.exportado }));
    const r3 = await sb.from("bloque").insert(filas);
    if (r3.error) { fallo(r3.error, "guardar las escenas"); return false; }
  }
  Object.assign(g, datos);
  G.sucio = false;
  if (!silencioso) toast("Guion guardado");
  return true;
}
$("#guionForm").addEventListener("submit", e => { e.preventDefault(); guardarGuion(); });
$("#edBorrar").onclick = async () => {
  const g = G.editando;
  if (!g || !confirm(`¿Eliminar el guion «${g.titulo}» y sus escenas? Esto no se puede deshacer.`)) return;
  const { error } = await sb.from("guion").delete().eq("id", g.id);
  if (error) return fallo(error, "eliminar el guion");
  toast("Guion eliminado"); vistaGuiones();
};

// =====================================================================
//  STORYBOARD
// =====================================================================
// Selector propio: lista agrupada por mes (mismo orden que la pestaña Guiones) + Anterior / Siguiente
const ordenSb = () => porMes(G.lista).flatMap(m => m.items);
function pintarSelectorSb() {
  const btn = $("#sbPickerBtn"), menu = $("#sbMenu");
  const g = G.lista.find(x => x.id === G.sbGuion);
  const orden = ordenSb(), i = orden.findIndex(x => x.id === G.sbGuion);
  $("#sbNav").hidden = !G.lista.length;
  btn.replaceChildren(...[].concat(g
    ? [h("span", { class: "sb-pk-num" }, `Guion ${g.numero ?? "–"}`), h("span", { class: "sb-pk-tit" }, g.titulo),
       pildora(estadoDe(g), "mini"), h("span", { class: "sb-pk-caret", "aria-hidden": "true" }, "▾")]
    : h("span", { class: "sb-pk-tit" }, "Elige un guion")));
  $("#sbPrev").disabled = i <= 0;
  $("#sbNext").disabled = i < 0 || i >= orden.length - 1;
  menu.replaceChildren(...porMes(G.lista).map(m => h("div", { class: "sb-menu-grupo", role: "group", "aria-label": m.etiqueta },
    h("div", { class: "sb-menu-mes", "aria-hidden": "true" }, `${m.etiqueta} · ${m.items.length}`),
    m.items.map(x => h("button", { type: "button", role: "option", class: "sb-op", "aria-selected": String(x.id === G.sbGuion),
      onclick: e => { e.stopPropagation(); cerrarMenu(true); elegirSb(x.id); } },
      h("span", { class: "sb-pk-num" }, String(x.numero ?? "–").padStart(2, "0")),
      h("span", { class: "sb-pk-tit" }, x.titulo),
      pildora(estadoDe(x), "mini"))))));
}
async function elegirSb(id) {
  if (id == null) return;
  G.sbGuion = id;
  pintarSelectorSb();
  await pintarStoryboard([G.sbGuion]);
}
async function vistaStoryboard() {
  await cargarGuiones();
  cerrarMenu();
  if (!G.lista.length) {
    pintarSelectorSb();
    $("#sbHojas").replaceChildren(h("div", { class: "empty" }, h("b", {}, "No hay guiones para mostrar"), "Crea uno en la pestaña Guiones."));
    return;
  }
  if (!G.lista.some(g => g.id === G.sbGuion)) G.sbGuion = ordenSb()[0].id;
  pintarSelectorSb();
  await pintarStoryboard([G.sbGuion]);
}
$("#sbPickerBtn").onclick = e => {
  e.stopPropagation();
  const btn = e.currentTarget;
  menuAbierto?.btn === btn ? cerrarMenu() : abrirMenu(btn, $("#sbMenu"));
};
const pasoSb = d => { const o = ordenSb(), i = o.findIndex(x => x.id === G.sbGuion); elegirSb(o[i + d]?.id); };
$("#sbPrev").onclick = () => pasoSb(-1);
$("#sbNext").onclick = () => pasoSb(1);
const esperarImagenes = () => Promise.all($$("#sbHojas img").map(i => i.complete ? null : new Promise(r => { i.onload = i.onerror = r; })));
// En móvil los sketches salen en miniatura: tocar uno lo agranda o lo vuelve a minimizar
$("#sbHojas").addEventListener("click", e => {
  const img = e.target.closest(".c-sk img");
  if (img && matchMedia("(max-width: 820px)").matches) img.classList.toggle("grande");
});
$("#sbImprimir").onclick = async () => { await esperarImagenes(); window.print(); };
$("#sbTodos").onclick = async () => {
  await pintarStoryboard(G.lista.map(g => g.id));
  await esperarImagenes();
  window.print();
  pintarStoryboard([G.sbGuion]);
};
// Al imprimir: modo compacto y cada guion en una sola hoja.
// Si no cabe, se reduce con zoom, pero antes se ensancha para que siga ocupando todo el ancho de la hoja.
const ANCHO_HOJA = 733;  // px útiles de ancho (A4 con márgenes de 8 mm)
const ALTO_HOJA = 985;   // px útiles de alto, con holgura para que también quepa en tamaño Carta
function ajustarHoja(s) {
  s.style.zoom = "";
  let z = 1;
  for (let i = 0; i < 8; i++) {
    s.style.width = (ANCHO_HOJA / z) + "px";
    const nz = Math.min(1, ALTO_HOJA / s.offsetHeight);
    if (Math.abs(nz - z) < 0.003) break;
    z = (z + nz) / 2;
  }
  // Con el ancho ya fijo, el zoom final garantiza que el alto quepa
  z = Math.min(z, ALTO_HOJA / s.offsetHeight, 1);
  s.style.zoom = z < 1 ? (z * 0.99).toFixed(3) : "";
}
addEventListener("beforeprint", () => {
  document.body.classList.add("imprimiendo");
  $$(".sheet").forEach(ajustarHoja);
});
addEventListener("afterprint", () => {
  document.body.classList.remove("imprimiendo");
  $$(".sheet").forEach(s => { s.style.zoom = ""; s.style.width = ""; });
});
$("#sbEditar").onclick = () => abrirEditor(G.sbGuion);
$("#sbTele").onclick = () => L.abrirTeleprompter?.(G.sbGuion);

async function pintarStoryboard(ids) {
  const escenas = await cargarEscenas(ids);
  const total = G.lista.length;
  $("#sbHojas").replaceChildren(...ids.map(id => hoja(G.lista.find(g => g.id === id), escenas.filter(e => e.guion_id === id), total)));
}

// Espacio del sketch: imagen y texto son independientes; se muestra lo que haya (uno, otro o ambos).
// Si el texto empieza con «Algo:» (título corto), ese «Algo» sale como título pequeño.
function celdaSketch(e, i) {
  let txt = (e.sketch_texto || "").trim();
  if (!txt && /^Libreto original:/i.test(e.sketch_prompt || "")) txt = e.sketch_prompt.trim();   // guiones anteriores
  const partes = [];
  if (e.sketch_url) partes.push(h("img", { src: e.sketch_url, alt: "Sketch escena " + (i + 1) }));
  if (txt) {
    const m = txt.match(/^([^:\n]{2,30}):\s*([\s\S]*)$/);
    partes.push(h("div", { class: "sk-libreto" }, m ? h("b", {}, m[1].trim()) : null, m ? m[2] : txt));
  }
  return partes.length ? partes : [h("div", { class: "sk-vacio" }, "Sin sketch")];
}

function hoja(g, escenas, total) {
  const dur = Number(g.duracion_estimada_s);
  const meta = (icono, k, v) => h("div", { class: "m" }, h("span", { class: "ic", "aria-hidden": "true" }, icono), h("div", {}, h("b", {}, k), h("span", {}, v || "—")));
  const filas = escenas.map((e, i) => {
    const chk = (k, label) => h("label", { class: "sb-chk" + (e[k] ? " on" : "") },
      h("input", { type: "checkbox", checked: !!e[k], onchange: async ev => {
        const v = ev.target.checked;
        const { error } = await sb.from("bloque").update({ [k]: v }).eq("id", e.id);
        if (error) { ev.target.checked = !v; return fallo(error, "guardar el check"); }
        e[k] = v; ev.target.closest(".sb-chk").classList.toggle("on", v);
        const gl = G.lista.find(x => x.id === g.id);
        if (gl) gl[k === "grabado" ? "escenas_grabadas" : "escenas_exportadas"] += v ? 1 : -1;
      } }),
      h("span", { class: "box", "aria-hidden": "true" }), label);
    const textos = (e.texto_pantalla || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    return h("tr", {},
      h("td", { class: "c-num" },
        h("b", {}, String(i + 1).padStart(2, "0")),
        h("span", { class: "tag" }, TIPOS[e.tipo] || e.tipo),
        h("span", { class: "t" }, `${fmtT(e.inicio_s)} – ${fmtT(e.fin_s)} s`),
        h("div", { class: "checks" }, chk("grabado", "Grabado"), chk("exportado", "Exportado"))),
      h("td", { class: "c-sk" }, ...celdaSketch(e, i)),
      h("td", { class: "c-dlg" }, e.dialogo ? `“${e.dialogo}”` : h("i", {}, "Sin diálogo")),
      h("td", { class: "c-tec" },
        h("p", {}, h("b", {}, "Plano: "), e.plano || "—"),
        h("p", {}, h("b", {}, "Cámara: "), e.camara || "—"),
        (e.edicion || []).length ? [h("p", {}, h("b", {}, "Edición:")), h("ul", {}, e.edicion.map(x => h("li", {}, x)))] : null,
        textos.length ? [h("p", {}, h("b", {}, "Texto en pantalla:")), h("ul", { class: "tp" }, textos.map(x => h("li", {}, x)))] : null));
  });
  const escrito = tipos => escenas.some(e => tipos.includes(e.tipo) && hablado(e.dialogo).trim());
  const falta = [!g.gancho_id && !escrito(["gancho"]) && "el gancho", !g.cta_id && !escrito(["cta", "moraleja_cta"]) && "el CTA"].filter(Boolean);
  return h("article", { class: "sheet" },
    falta.length ? h("p", { class: "sb-falta no-print" }, `Falta escribir ${falta.join(" y ")}. Escríbelo en la escena del editor o elígelo del banco en «Gancho y CTA».`) : null,
    h("header", { class: "sh-head" },
      h("div", { class: "sh-tag" }, h("b", {}, "STORYBOARD"), h("span", {}, L.MODO && g.periodo_nombre ? `GUION ${g.numero ?? "–"} · ${g.periodo_nombre.toUpperCase()}` : `GUION ${g.numero ?? "–"} DE ${total}`)),
      h("h2", {}, g.titulo)),
    h("div", { class: "sh-meta" },
      meta("🛒", "Pilar", g.pilar), meta("◈", "Temática", g.tematica), meta("◎", "Objetivo", g.objetivo),
      meta("◷", "Duración", `≈ ${dur} s`), meta("▶", "Formato", g.formato_grabacion)),
    h("table", { class: "sh-tabla" },
      h("thead", {}, h("tr", {}, h("th", {}, "# / Tiempo"), h("th", {}, "Sketch (referencia visual)"), h("th", {}, "Diálogo / voz en cámara"), h("th", {}, "Plano / Cámara / Edición"))),
      h("tbody", {}, filas)),
    h("footer", { class: "sh-foot" },
      h("div", { class: "nt" }, h("b", {}, "Notas técnicas de producción"),
        h("ul", {}, h("li", {}, h("b", {}, "Locación: "), g.locacion || "—"), h("li", {}, h("b", {}, "Iluminación: "), g.iluminacion || "—"), h("li", {}, h("b", {}, "Tono: "), g.tono || "—"))),
      h("div", { class: "dt" }, "Duración total:", h("b", {}, `≈ ${dur} segundos`))));
}

// ---------- registro de vistas ----------
L.vistas.guiones = vistaGuiones;
L.vistas.storyboard = vistaStoryboard;

// listas de sugerencias para plano y cámara
document.body.append(
  h("datalist", { id: "dlPlanos" }, PLANOS.map(p => h("option", { value: p }))),
  h("datalist", { id: "dlCamaras" }, CAMARAS.map(c => h("option", { value: c }))));
})();
