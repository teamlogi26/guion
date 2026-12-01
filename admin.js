/* ===== ReelLab · Administración por proyecto (solo con MODO_PROYECTOS) =====
   - Equipo del proyecto: lo ve todo el equipo; el admin crea usuarios, da acceso con PIN,
     restablece PINs, cambia roles y quita personas.
   - Identidad del proyecto (admin): nombre, color y logo.
   - Proyectos (solo admin general): crear proyectos y asignar su administrador. */
(() => {
"use strict";
if (!window.MODO_PROYECTOS) return;
const L = window.__logi;
const { sb, h, $, toast, fallo } = L;
const S = L.state;
const esSuper = () => !!S.usuario?.es_superadmin;
const esAdmin = () => esSuper() || S.rol === "admin";
const pinOk = p => /^\d{6}$/.test(p);
const campoPin = ph => h("input", { type: "password", inputmode: "numeric", pattern: "\\d{6}", maxlength: "6", placeholder: ph || "PIN de 6 números", autocomplete: "new-password", class: "adm-pin" });

async function funcion(body) {
  const { data, error } = await sb.functions.invoke("admin-usuarios", { body });
  let msg = data?.error;
  if (error) { try { msg = (await error.context?.json())?.error; } catch { /* sin detalle */ } msg = msg || error.message; }
  if (msg) { toast("No se pudo: " + msg, true); return null; }
  return data;
}

// ---------- equipo del proyecto ----------
async function pintarEquipo() {
  const box = $("#panelEquipo"), p = S.proyecto;
  box.hidden = false;
  const [ms, vs] = await Promise.all([
    sb.from("miembro").select("votante_id, rol").eq("proyecto_id", p.id),
    sb.from("votante").select("id, nombre, nickname, user_id, activo, es_superadmin").order("nombre")]);
  if (ms.error || vs.error) return fallo(ms.error || vs.error, "cargar el equipo");
  const todos = vs.data || [], rol = new Map(ms.data.map(m => [m.votante_id, m.rol]));
  const equipo = todos.filter(v => rol.has(v.id));
  const fila = v => {
    const acciones = h("div", { class: "adm-acc" });
    if (esAdmin()) {
      const pin = campoPin(v.user_id ? "PIN nuevo" : "PIN para su acceso");
      acciones.append(pin,
        h("button", { type: "button", class: "btn small", onclick: async () => {
          if (!pinOk(pin.value)) return toast("El PIN debe tener 6 números", true);
          const r = await funcion({ accion: v.user_id ? "pin" : "activar", votante_id: v.id, pin: pin.value });
          if (r) { toast(v.user_id ? `PIN de ${v.nombre} cambiado` : `${v.nombre} ya puede entrar como @${r.nickname}`); pintarEquipo(); }
        } }, v.user_id ? "Cambiar PIN" : "Dar acceso"));
      if (v.id !== S.usuario.id) acciones.append(
        h("button", { type: "button", class: "btn small ghost", onclick: async () => {
          const nuevo = rol.get(v.id) === "admin" ? "miembro" : "admin";
          const { error } = await sb.from("miembro").update({ rol: nuevo }).eq("proyecto_id", p.id).eq("votante_id", v.id);
          if (error) return fallo(error, "cambiar el rol");
          toast(`${v.nombre}: ${nuevo === "admin" ? "administrador" : "miembro"}`); pintarEquipo();
        } }, rol.get(v.id) === "admin" ? "Quitar admin" : "Hacer admin"),
        h("button", { type: "button", class: "btn small bad", onclick: async () => {
          if (!confirm(`¿Quitar a ${v.nombre} de ${p.nombre}? Sus votos y notas se conservan.`)) return;
          const { error } = await sb.from("miembro").delete().eq("proyecto_id", p.id).eq("votante_id", v.id);
          if (error) return fallo(error, "quitar a la persona");
          toast(`${v.nombre} ya no está en ${p.nombre}`); pintarEquipo(); L.cargarTodo();
        } }, "Quitar"));
    }
    return h("div", { class: "adm-fila" },
      h("div", { class: "adm-quien" }, h("b", {}, v.nombre), h("small", {}, `@${v.nickname || "—"}`),
        h("span", { class: "chip " + (rol.get(v.id) === "admin" ? "adm-admin" : "") }, rol.get(v.id) === "admin" ? "Administrador" : "Miembro"),
        h("span", { class: "chip " + (v.user_id ? "adm-ok" : "adm-sin") }, v.user_id ? "Con acceso" : "Sin acceso")),
      acciones);
  };

  const hijos = [h("h3", {}, `Equipo de ${p.nombre}`),
    h("p", { class: "hint" }, esAdmin() ? "Cada persona entra con su usuario y un PIN de 6 números. Tú les das el acceso y puedes cambiarles el PIN." : "Las personas que trabajan en este proyecto."),
    h("div", { class: "adm-lista" }, equipo.map(fila))];

  // Dar acceso de una vez a todos los que aún no tienen, con un PIN temporal (cada quien lo cambia al entrar)
  const sinAcceso = equipo.filter(v => !v.user_id);
  if (esAdmin() && sinAcceso.length) {
    const pinT = campoPin("PIN para todos");
    hijos.push(h("div", { class: "adm-add adm-todos" },
      h("h4", {}, `Dar acceso a los ${sinAcceso.length} que aún no tienen`),
      h("p", { class: "hint" }, `${sinAcceso.map(v => v.nombre).join(", ")}. Todos reciben ese mismo PIN. Cada quien lo puede cambiar después en su menú → «Cambiar mi PIN».`),
      h("div", { class: "adm-acc" }, pinT, h("button", { type: "button", class: "btn primary", onclick: async e => { const btn = e.currentTarget;
        if (!pinOk(pinT.value)) return toast("El PIN debe tener 6 números", true);
        if (!confirm(`¿Dar acceso a ${sinAcceso.length} personas con ese PIN?`)) return;
        btn.disabled = true;
        const hechos = [];
        for (const v of sinAcceso) { const r = await funcion({ accion: "activar", votante_id: v.id, pin: pinT.value }); if (r) hechos.push(`@${r.nickname}`); }
        toast(hechos.length ? `Acceso listo: ${hechos.join(", ")}` : "No se pudo dar acceso", !hechos.length);
        pintarEquipo();
      } }, "Dar acceso a todos"))));
  }

  if (esAdmin()) {
    // Agregar: usuario nuevo o alguien que ya existe en otro proyecto
    const nom = h("input", { type: "text", placeholder: "Nombre y apellido" });
    const nick = h("input", { type: "text", placeholder: "usuario (ej. raultejada)", autocapitalize: "off", spellcheck: "false" });
    nom.addEventListener("input", () => { if (!nick.dataset.tocado) nick.value = nom.value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, ""); });
    nick.addEventListener("input", () => { nick.dataset.tocado = "1"; });
    const pin = campoPin();
    const rolSel = h("select", {}, h("option", { value: "miembro" }, "Miembro"), h("option", { value: "admin" }, "Administrador"));
    const fuera = todos.filter(v => !rol.has(v.id));
    const exSel = h("select", {}, h("option", { value: "" }, fuera.length ? "Elige a alguien…" : "No hay más usuarios"), fuera.map(v => h("option", { value: v.id }, `${v.nombre} (@${v.nickname || "—"})`)));
    const exRol = h("select", {}, h("option", { value: "miembro" }, "Miembro"), h("option", { value: "admin" }, "Administrador"));
    hijos.push(
      h("div", { class: "adm-add" }, h("h4", {}, "Agregar usuario nuevo"),
        h("div", { class: "adm-grid" }, nom, nick, pin, rolSel,
          h("button", { type: "button", class: "btn primary", onclick: async e => { const btn = e.currentTarget;
            if (!nom.value.trim() || nick.value.trim().length < 3) return toast("Escribe el nombre y un usuario de al menos 3 letras", true);
            if (!pinOk(pin.value)) return toast("El PIN debe tener 6 números", true);
            btn.disabled = true;
            const r = await funcion({ accion: "crear", nombre: nom.value.trim(), nickname: nick.value.trim(), pin: pin.value, proyecto_id: p.id, rol: rolSel.value });
            btn.disabled = false;
            if (r) { toast(`Listo: entra como @${r.nickname} con el PIN que le diste`); pintarEquipo(); L.cargarTodo(); }
          } }, "Crear usuario"))),
      h("div", { class: "adm-add" }, h("h4", {}, "Agregar a alguien que ya existe"),
        h("div", { class: "adm-grid dos" }, exSel, exRol,
          h("button", { type: "button", class: "btn", onclick: async () => {
            if (!exSel.value) return;
            const { error } = await sb.from("miembro").insert({ proyecto_id: p.id, votante_id: Number(exSel.value), rol: exRol.value });
            if (error) return fallo(error, "agregar a la persona");
            toast("Agregado al proyecto"); pintarEquipo(); L.cargarTodo();
          } }, "Agregar"))));
  }
  box.replaceChildren(...hijos);
}

// ---------- identidad del proyecto ----------
function pintarProyecto() {
  const box = $("#panelProyecto"), p = S.proyecto;
  box.hidden = !esAdmin();
  if (!esAdmin()) return;
  const nombre = h("input", { type: "text", value: p.nombre });
  const color = h("input", { type: "color", value: p.color || "#E5484D" });
  const archivo = h("input", { type: "file", accept: "image/*" });
  const vista = h("span", { class: "adm-logo", style: `background:${p.color}` }, p.logo_url ? h("img", { src: p.logo_url, alt: "" }) : p.nombre.slice(0, 1));
  color.addEventListener("input", () => { vista.style.background = color.value; });
  box.replaceChildren(h("h3", {}, "Identidad del proyecto"),
    h("p", { class: "hint" }, "El nombre, el color y el logo se ven en la barra y al elegir el proyecto."),
    h("div", { class: "adm-ident" }, vista,
      h("label", { class: "f" }, "Nombre", nombre),
      h("label", { class: "f" }, "Color", color),
      h("label", { class: "f" }, "Logo (imagen cuadrada)", archivo)),
    h("button", { type: "button", class: "btn primary", onclick: async e => { const btn = e.currentTarget;
      btn.disabled = true;
      const cambios = { nombre: nombre.value.trim() || p.nombre, color: color.value };
      const f = archivo.files[0];
      if (f) {
        const ext = (f.name.split(".").pop() || "png").toLowerCase();
        const ruta = `proyecto-${p.id}/logo-${Date.now()}.${ext}`;
        const up = await sb.storage.from("logos").upload(ruta, f, { upsert: true, contentType: f.type });
        if (up.error) { btn.disabled = false; return fallo(up.error, "subir el logo"); }
        cambios.logo_url = sb.storage.from("logos").getPublicUrl(ruta).data.publicUrl;
      }
      const { error } = await sb.from("proyecto").update(cambios).eq("id", p.id);
      btn.disabled = false;
      if (error) return fallo(error, "guardar el proyecto");
      Object.assign(p, cambios);
      const enLista = S.misProyectos?.find(x => x.id === p.id); if (enLista) Object.assign(enLista, cambios);
      L.aplicarIdentidad?.(p);
      toast("Proyecto actualizado"); pintarProyecto();
    } }, "Guardar cambios"),
    // Copia de seguridad: el plan gratis de Supabase no guarda copias restaurables
    h("div", { class: "adm-add" }, h("h4", {}, "Copia de seguridad"),
      h("p", { class: "hint" }, `Descarga todo ${p.nombre}: ideas, votos, notas, meses, guiones con sus escenas, ganchos, CTA y palabras clave. Sale un Excel para leer y un JSON completo para restaurar. Recomendado: una vez al mes. Las imágenes de los sketches no se incluyen (quedan en Supabase).`),
      h("button", { type: "button", class: "btn", onclick: async e => { const btn = e.currentTarget; btn.disabled = true; await window.__copiaSeguridad?.(); btn.disabled = false; } }, "Descargar copia")));
}

// ---------- todos los proyectos (admin general) ----------
async function pintarProyectos() {
  const box = $("#panelProyectos");
  box.hidden = !esSuper();
  if (!esSuper()) return;
  const [ps, ms, vs] = await Promise.all([
    sb.from("proyecto").select("*").order("id"),
    sb.from("miembro").select("proyecto_id, votante_id, rol"),
    sb.from("votante").select("id, nombre, nickname").order("nombre")]);
  if (ps.error) return fallo(ps.error, "cargar los proyectos");
  const nombreDe = id => vs.data?.find(v => v.id === id)?.nombre || "—";
  const nuevo = h("input", { type: "text", placeholder: "Nombre del proyecto" });
  const color = h("input", { type: "color", value: "#22D3EE" });
  box.replaceChildren(h("h3", {}, "Proyectos (administrador general)"),
    h("p", { class: "hint" }, "Crea proyectos y elige quién los administra. Cada administrador maneja su propio equipo."),
    h("div", { class: "adm-lista" }, ps.data.map(p => {
      const admins = (ms.data || []).filter(m => m.proyecto_id === p.id && m.rol === "admin").map(m => nombreDe(m.votante_id));
      const n = (ms.data || []).filter(m => m.proyecto_id === p.id).length;
      const sel = h("select", {}, h("option", { value: "" }, "Asignar administrador…"), (vs.data || []).map(v => h("option", { value: v.id }, v.nombre)));
      return h("div", { class: "adm-fila" },
        h("div", { class: "adm-quien" }, h("i", { class: "proy-dot", style: `background:${p.color}` }), h("b", {}, p.nombre),
          h("small", {}, `${n} persona${n === 1 ? "" : "s"} · admin: ${admins.join(", ") || "sin asignar"}`)),
        h("div", { class: "adm-acc" }, sel, h("button", { type: "button", class: "btn small", onclick: async () => {
          if (!sel.value) return;
          const { error } = await sb.from("miembro").upsert({ proyecto_id: p.id, votante_id: Number(sel.value), rol: "admin" });
          if (error) return fallo(error, "asignar el administrador");
          toast("Administrador asignado"); pintarProyectos();
        } }, "Asignar")));
    })),
    h("div", { class: "adm-add" }, h("h4", {}, "Crear proyecto"),
      h("div", { class: "adm-grid dos" }, nuevo, color, h("button", { type: "button", class: "btn primary", onclick: async () => {
        const nombre = nuevo.value.trim();
        if (!nombre) return toast("Escribe el nombre del proyecto", true);
        const slug = nombre.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        const { data, error } = await sb.from("proyecto").insert({ nombre, slug, color: color.value }).select().single();
        if (error) return fallo(error, "crear el proyecto");
        await sb.from("miembro").insert({ proyecto_id: data.id, votante_id: S.usuario.id, rol: "admin" });
        S.misProyectos?.push({ ...data, rol: "admin" });
        toast(`Proyecto ${nombre} creado`); pintarProyectos();
      } }, "Crear"))));
}

// ---------- montaje ----------
function pintarTodo() {
  if (!S.proyecto) return;
  $("#panelVotantes").hidden = true;                       // la lista vieja de votantes la reemplaza «Equipo»
  $("#savePesos").hidden = !esSuper();                     // los pesos son compartidos: solo el admin general
  pintarEquipo(); pintarProyecto(); pintarProyectos();
}
L.alCambiarProyecto = pintarTodo;
})();
