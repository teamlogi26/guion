/* ===== ReelLab · Campana de notificaciones (solo con MODO_PROYECTOS) =====
   Pendientes: lo que te falta hacer en el proyecto (ideas sin tu voto, notas nuevas).
   Actividad: lo que pasó en el proyecto (registro que escribe la base sola).
   Los miembros ven lo que se crea, se vota y se comenta; los admins, además, ediciones y borrados. */
(() => {
"use strict";
if (!window.MODO_PROYECTOS) return;
const L = window.__logi;
const { sb, h, $ } = L;
const S = L.state;
const C = { actividad: [], visto: null, nombres: new Map(), tab: "pend" };

const hace = s => {
  const m = Math.round((Date.now() - new Date(s)) / 60000);
  if (m < 1) return "ahora";
  if (m < 60) return `hace ${m} min`;
  const hh = Math.round(m / 60);
  if (hh < 24) return `hace ${hh} h`;
  return new Date(s).toLocaleDateString("es-CO", { day: "numeric", month: "short" });
};
const enGuion = i => i.estado === "en_guion" || i.guion_id != null;
const quien = id => id == null ? "Alguien" : (id === S.usuario?.id ? "Tú" : (C.nombres.get(id) || "Alguien"));

// ---------- datos ----------
async function cargar() {
  if (!S.proyecto || !S.usuario) return;
  const [act, lec, vs] = await Promise.all([
    sb.from("actividad").select("*").eq("proyecto_id", S.proyecto.id).order("creado_en", { ascending: false }).limit(60),
    sb.from("lectura").select("visto_hasta").eq("votante_id", S.usuario.id).eq("proyecto_id", S.proyecto.id).maybeSingle(),
    sb.from("votante").select("id, nombre")]);
  C.actividad = act.data || [];
  C.visto = lec.data?.visto_hasta || null;
  C.nombres = new Map((vs.data || []).map(v => [v.id, v.nombre]));
  pintar();
}
function pendientes() {
  const yo = S.usuario?.id;
  // Solo cuentan las ideas del mes más reciente: las de meses anteriores ya pasaron su votación
  const mesActual = [...(S.lotes || [])].sort((a, b) => b.numero - a.numero)[0]?.id;
  const ideas = (S.ideas || []).filter(i => !enGuion(i) && i.estado !== "descartada" && (mesActual == null || i.lote_id === mesActual));
  const sinVoto = ideas.filter(i => !(S.votos || []).some(v => v.idea_id === i.id && v.votante_id === yo));
  const nuevas = (S.ideas || []).map(i => ({ i, n: L.notasNuevas ? L.notasNuevas(i.id) : 0 })).filter(x => x.n > 0);
  return { sinVoto, nuevas };
}
const nuevasAct = () => C.actividad.filter(a => a.votante_id !== S.usuario?.id && (!C.visto || new Date(a.creado_en) > new Date(C.visto)));

// ---------- textos de la actividad ----------
function texto(a) {
  const t = a.titulo ? `«${a.titulo}»` : "";
  const estado = a.detalle?.estado ? ` (${String(a.detalle.estado).replace("_", " ")})` : "";
  const ent = { idea: "la idea", guion: "el guion" }[a.entidad] || a.entidad;
  // Si fuiste tú: «Creaste», «Votaste»… Si fue otra persona: «Thiago creó»…
  const yo = a.votante_id != null && a.votante_id === S.usuario?.id;
  const v = (el, tu) => yo ? tu : `${quien(a.votante_id)} ${el}`;
  switch (a.accion) {
    case "crear": return `${v("creó", "Creaste")} ${ent} ${t}`;
    case "editar": return `${v("editó", "Editaste")} ${ent} ${t}${estado}`;
    case "borrar": return a.entidad === "voto" ? `${v("quitó su voto de", "Quitaste tu voto de")} ${t}` : `${v("borró", "Borraste")} ${a.entidad === "nota" ? "una nota de" : ent} ${t}`;
    case "votar": return `${v("votó", "Votaste")} ★${a.detalle?.puntaje ?? ""} en ${t}`;
    case "nota": return `${v("dejó una nota en", "Dejaste una nota en")} ${t}`;
    case "mes": return `${v("abrió el mes", "Abriste el mes")} ${a.titulo || ""}`;
    default: return `${quien(a.votante_id)} · ${a.accion} ${t}`;
  }
}
function abrir(a) {
  cerrar();
  const ideaId = a.entidad === "idea" ? a.entidad_id : a.detalle?.idea_id ?? (a.entidad === "voto" ? a.entidad_id : null);
  if (ideaId && a.accion !== "borrar") {
    const idea = (S.ideas || []).find(i => i.id === ideaId);
    if (idea) { L.irA("ideas"); return L.abrirIdea(idea); }
  }
  if (a.entidad === "guion" && a.accion !== "borrar" && L.abrirGuion) return L.abrirGuion(a.entidad_id);
}

// ---------- pintar ----------
function pintar() {
  const { sinVoto, nuevas } = pendientes();
  const nAct = nuevasAct().length;
  const total = sinVoto.length + nuevas.length + nAct;
  const badge = $("#campanaN");
  badge.hidden = !total;
  badge.textContent = total > 9 ? "9+" : String(total);
  $("#campanaBtn").setAttribute("aria-label", total ? `Notificaciones: ${total}` : "Notificaciones");
  if ($("#campanaPanel").hidden) return;

  $("#cpTabPend").setAttribute("aria-selected", String(C.tab === "pend"));
  $("#cpTabAct").setAttribute("aria-selected", String(C.tab === "act"));
  $("#cpTabPend").textContent = `Pendientes${sinVoto.length + nuevas.length ? ` · ${sinVoto.length + nuevas.length}` : ""}`;
  $("#cpTabAct").textContent = `Actividad${nAct ? ` · ${nAct}` : ""}`;
  const cuerpo = $("#cpCuerpo");
  if (C.tab === "pend") {
    const items = [
      ...nuevas.map(x => h("button", { type: "button", class: "cp-item nuevo", onclick: () => { cerrar(); L.irA("ideas"); L.abrirIdea(x.i); } },
        h("span", { class: "cp-ico", "aria-hidden": "true" }, "💬"), h("span", {}, `${x.n} nota${x.n === 1 ? "" : "s"} nueva${x.n === 1 ? "" : "s"} en «${x.i.titulo}»`))),
      ...sinVoto.slice(0, 12).map(i => h("button", { type: "button", class: "cp-item", onclick: () => { cerrar(); L.irA("ideas"); L.abrirIdea(i); } },
        h("span", { class: "cp-ico", "aria-hidden": "true" }, "★"), h("span", {}, `Te falta votar #${i.numero ?? "–"} «${i.titulo}»`)))];
    if (sinVoto.length > 12) items.push(h("button", { type: "button", class: "cp-item mas", onclick: () => {
      cerrar(); L.irA("ideas"); const b = document.querySelector('#segVoto button[data-v="falta"]'); b?.click(); } },
      `Ver las ${sinVoto.length} ideas que te faltan por votar`));
    cuerpo.replaceChildren(...(items.length ? items : [h("p", { class: "cp-vacio" }, "Estás al día. No tienes nada pendiente.")]));
  } else {
    const nuevasIds = new Set(nuevasAct().map(a => a.id));
    cuerpo.replaceChildren(...(C.actividad.length ? C.actividad.map(a => h("button", { type: "button", class: "cp-item act" + (nuevasIds.has(a.id) ? " nuevo" : "") + (a.accion === "borrar" ? " borrar" : ""), onclick: () => abrir(a) },
      h("span", { class: "cp-ico", "aria-hidden": "true" }, { crear: "+", editar: "✎", borrar: "×", votar: "★", nota: "💬", mes: "▦" }[a.accion] || "·"),
      h("span", {}, texto(a), h("small", {}, hace(a.creado_en))))) : [h("p", { class: "cp-vacio" }, "Todavía no hay actividad en este proyecto.")]));
  }
}
async function marcarVisto() {
  if (!S.usuario || !S.proyecto) return;
  C.visto = new Date().toISOString();
  await sb.from("lectura").upsert({ votante_id: S.usuario.id, proyecto_id: S.proyecto.id, visto_hasta: C.visto });
}
function abrirPanel() {
  $("#campanaPanel").hidden = false;
  $("#campanaBtn").setAttribute("aria-expanded", "true");
  pintar();
  cargar();
}
function cerrar() {
  if ($("#campanaPanel").hidden) return;
  if (C.tab === "act") marcarVisto();
  $("#campanaPanel").hidden = true;
  $("#campanaBtn").setAttribute("aria-expanded", "false");
  pintar();
}

// ---------- eventos ----------
$("#campanaBtn").onclick = e => { e.stopPropagation(); $("#campanaPanel").hidden ? abrirPanel() : cerrar(); };
$("#cpTabPend").onclick = () => { if (C.tab === "act") marcarVisto(); C.tab = "pend"; pintar(); };
$("#cpTabAct").onclick = () => { C.tab = "act"; pintar(); };
document.addEventListener("click", e => { if (!e.target.closest("#campanaBox")) cerrar(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") cerrar(); });
addEventListener("focus", () => cargar());
setInterval(() => { if (!document.hidden) cargar(); }, 120000);

// Se muestra al entrar a un proyecto y se actualiza cuando cambian ideas, votos o notas
const antes = L.alCambiarProyecto;
L.alCambiarProyecto = () => { antes?.(); $("#campanaBox").hidden = false; cargar(); };
L.refrescarCampana = () => { pintar(); };
})();
