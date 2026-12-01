/* ===== ReelLab · Inicio de sesión con usuario + PIN y selector de proyecto =====
   Solo actúa si config.js tiene MODO_PROYECTOS = true. Si no, la web sigue como antes. */
(() => {
"use strict";
if (!window.MODO_PROYECTOS) return;
const L = window.__logi;
const { sb, h, $, $$, toast, fallo } = L;
const S = L.state;
const DOMINIO = "reellab.invalid";            // correo interno: nickname@reellab.invalid
const limpiarNick = s => String(s || "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9._-]/g, "");
const leer = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } };
const iniciales = n => String(n || "?").split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]).join("").toUpperCase();

// ---------- pantallas ----------
function soloAuth(id) {
  $("#app").hidden = true; $("#auth").hidden = false;
  ["#userForm", "#loginForm", "#resetForm", "#newPassForm", "#authMsg", "#perfilesBox", "#pinForm", "#proySelector"].forEach(s => { const e = $(s); if (e) e.hidden = true; });
  if (id) $(id).hidden = false;
}
function mensaje(txt, ok) { const m = $("#authMsg"); m.hidden = !txt; m.textContent = txt || ""; m.className = "msg " + (ok ? "ok" : "err"); }

function mostrarLogin(nick) {
  const perfiles = leer("perfiles", []);
  soloAuth(perfiles.length && !nick ? "#perfilesBox" : "#pinForm");
  $("#authTitle").textContent = "Entrar";
  $("#authSub").textContent = perfiles.length && !nick ? "¿Quién eres?" : "Escribe tu usuario y tu PIN de 6 números.";
  $("#perfiles").replaceChildren(...perfiles.map(p => h("button", { type: "button", class: "perfil", onclick: () => mostrarLogin(p.nickname) },
      h("span", { class: "perfil-av", "aria-hidden": "true" }, iniciales(p.nombre)), h("b", {}, p.nombre))),
    h("button", { type: "button", class: "perfil otro", onclick: () => mostrarLogin(" ") },
      h("span", { class: "perfil-av", "aria-hidden": "true" }, "+"), h("b", {}, "Otro usuario")));
  if (!$("#pinForm").hidden) {
    $("#pinUser").value = (nick || "").trim();
    $("#pinPin").value = "";
    ($("#pinUser").value ? $("#pinPin") : $("#pinUser")).focus();
  }
  $("#pinVolver").hidden = !perfiles.length;
}

$("#pinForm").onsubmit = async e => {
  e.preventDefault();
  const nick = limpiarNick($("#pinUser").value), pin = $("#pinPin").value.trim();
  if (!nick) return mensaje("Escribe tu usuario.");
  if (!/^\d{6}$/.test(pin)) return mensaje("El PIN tiene 6 números.");
  const btn = $("#pinForm button[type=submit]"); btn.disabled = true; mensaje("");
  const { data, error } = await sb.auth.signInWithPassword({ email: `${nick}@${DOMINIO}`, password: pin });
  btn.disabled = false;
  if (error) return mensaje(/invalid/i.test(error.message) ? "Usuario o PIN incorrectos." : "No se pudo entrar: " + error.message);
  despues(data.session);
};
$("#pinVolver").onclick = () => mostrarLogin();

// ---------- después de iniciar sesión ----------
let primeraVez = true;
async function despues(session) {
  const { data: yo, error } = await sb.from("votante").select("*").eq("user_id", session.user.id).maybeSingle();
  if (error || !yo) { await sb.auth.signOut(); mostrarLogin(); return mensaje("Tu usuario no está enlazado a ReelLab. Habla con tu administrador."); }
  S.usuario = yo;
  // Recordar el perfil en este dispositivo (nunca el PIN)
  const perfiles = leer("perfiles", []).filter(p => p.nickname !== yo.nickname);
  guardar("perfiles", [{ nickname: yo.nickname, nombre: yo.nombre }, ...perfiles].slice(0, 6));

  const [ps, ms] = await Promise.all([
    sb.from("proyecto").select("*").order("id"),
    sb.from("miembro").select("proyecto_id, rol").eq("votante_id", yo.id)]);
  if (ps.error) return fallo(ps.error, "cargar tus proyectos");
  const rol = new Map((ms.data || []).map(m => [m.proyecto_id, m.rol]));
  S.misProyectos = (ps.data || []).filter(p => yo.es_superadmin || rol.has(p.id))
    .map(p => ({ ...p, rol: yo.es_superadmin ? "admin" : rol.get(p.id) }));
  if (!S.misProyectos.length) { soloAuth("#authMsg"); return mensaje("Todavía no tienes proyectos asignados. Pídele a tu administrador que te agregue."); }

  const porEnlace = (location.hash.match(/p=([\w-]+)/) || [])[1];
  const ultimo = leer("proyecto", null);
  const elegido = S.misProyectos.find(p => p.slug === porEnlace) || S.misProyectos.find(p => p.id === ultimo)
    || (S.misProyectos.length === 1 ? S.misProyectos[0] : null);
  if (elegido) return usar(elegido, session);
  mostrarSelector(session);
}

function mostrarSelector(session) {
  soloAuth("#proySelector");
  $("#authTitle").textContent = `Hola, ${S.usuario.nombre.split(" ")[0]}`;
  $("#authSub").textContent = "Elige el proyecto en el que vas a trabajar.";
  $("#proyTarjetas").replaceChildren(...S.misProyectos.map(p => h("button", { type: "button", class: "proy-tarjeta", style: `--c:${p.color}`, onclick: () => usar(p, session) },
    p.logo_url ? h("img", { src: p.logo_url, alt: "" }) : h("span", { class: "proy-av", "aria-hidden": "true" }, iniciales(p.nombre)),
    h("b", {}, p.nombre), h("small", {}, p.rol === "admin" ? "Administrador" : "Miembro"))));
}

async function usar(p, session) {
  S.proyecto = p;
  S.rol = p.rol;
  guardar("proyecto", p.id);
  identidad(p);
  pintarCuenta();
  // Al cambiar de proyecto no debe quedar nada del anterior en memoria
  L.resetGuiones?.(); L.resetGanchos?.();
  if (primeraVez) { primeraVez = false; await L.entrar(session || (await sb.auth.getSession()).data.session); }
  else { await L.cargarTodo(); L.irA("ideas"); }
  L.alCambiarProyecto?.();
  toast(`Proyecto: ${p.nombre}`);
}

// Nombre, color y logo del proyecto en la barra
function identidad(p) {
  document.documentElement.style.setProperty("--proy", p.color || "#E5484D");
  $(".brand b").textContent = p.nombre;
  $(".brand small").textContent = "ReelLab";
  const logo = $(".brand .logo");
  logo.style.background = p.color || "#E5484D";
  logo.replaceChildren(p.logo_url ? h("img", { src: p.logo_url, alt: "" }) : "");
  logo.classList.toggle("con-img", !!p.logo_url);
  document.title = `${p.nombre} · ReelLab`;
}

// ---------- menú de cuenta: cambiar de proyecto, PIN y salir ----------
function pintarCuenta() {
  $("#cambiarUsuario").hidden = true;
  $("#logout").hidden = true;
  $("#proyBox").hidden = false;
  $("#proyBtn").replaceChildren(h("i", { class: "proy-dot", style: `background:${S.proyecto.color}` }), h("span", {}, S.proyecto.nombre), h("span", { "aria-hidden": "true" }, " ▾"));
  $("#proyMenu").replaceChildren(
    h("div", { class: "pm-quien" }, h("b", {}, S.usuario.nombre), h("small", {}, `@${S.usuario.nickname} · ${S.rol === "admin" ? "Administrador" : "Miembro"}`)),
    ...(S.misProyectos.length > 1 ? [h("div", { class: "pm-tit" }, "Cambiar de proyecto"),
      ...S.misProyectos.map(p => h("button", { type: "button", class: "pm-op" + (p.id === S.proyecto.id ? " on" : ""), onclick: () => { cerrarMenu(); if (p.id !== S.proyecto.id) usar(p); } },
        h("i", { class: "proy-dot", style: `background:${p.color}` }), p.nombre))] : []),
    h("button", { type: "button", class: "pm-op", onclick: () => { cerrarMenu(); abrirPin(); } }, "Cambiar mi PIN"),
    h("button", { type: "button", class: "pm-op salir", onclick: salir }, "Salir"));
}
const cerrarMenu = () => { $("#proyMenu").hidden = true; $("#proyBtn").setAttribute("aria-expanded", "false"); };
$("#proyBtn").onclick = e => { e.stopPropagation(); const abrir = $("#proyMenu").hidden; $("#proyMenu").hidden = !abrir; $("#proyBtn").setAttribute("aria-expanded", String(abrir)); };
document.addEventListener("click", e => { if (!e.target.closest("#proyBox")) cerrarMenu(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") cerrarMenu(); });
// En celular, «Más → Cambiar de usuario» abre este mismo menú
const masUsuario = $("#masUsuario");
if (masUsuario) { masUsuario.textContent = "Mi cuenta y proyecto"; masUsuario.onclick = e => { e.stopPropagation(); $("#masSheet").hidden = true; $("#masFondo").hidden = true; scrollTo(0, 0); $("#proyBtn").click(); }; }

async function salir() {
  cerrarMenu();
  await sb.auth.signOut();
  location.hash = ""; location.reload();
}

// Cambiar el propio PIN (también el obligatorio cuando el PIN es temporal)
const FACILES = new Set(["123456", "654321", "000000", "111111", "222222", "333333", "444444", "555555", "666666", "777777", "888888", "999999", "123123", "112233"]);
let alCambiarPin = null;
function abrirPin(obligatorio) {
  const d = $("#dlgPin");
  d.querySelector("form").reset();
  $("#pinMsg").hidden = true;
  d.classList.toggle("obligatorio", !!obligatorio);
  d.querySelector("h2").textContent = obligatorio ? "Crea tu PIN personal" : "Cambiar mi PIN";
  $("#pinAviso").hidden = !obligatorio;
  d.showModal();
}
// El PIN temporal no se puede saltar: el diálogo no se cierra hasta que se cambie
const pedirPinNuevo = () => new Promise(res => { alCambiarPin = res; abrirPin(true); });
$("#dlgPin").addEventListener("cancel", e => { if ($("#dlgPin").classList.contains("obligatorio")) e.preventDefault(); });
$("#dlgPin [data-close]").addEventListener("click", e => {
  if ($("#dlgPin").classList.contains("obligatorio")) { e.stopImmediatePropagation(); $("#dlgPin").showModal?.(); }
}, true);
$("#pinCambio").onsubmit = async e => {
  e.preventDefault();
  const a = $("#pinNuevo").value.trim(), b = $("#pinRepite").value.trim();
  const msg = t => { $("#pinMsg").hidden = false; $("#pinMsg").textContent = t; };
  if (!/^\d{6}$/.test(a)) return msg("El PIN debe tener 6 números.");
  if (a !== b) return msg("Los dos PIN no coinciden.");
  if (FACILES.has(a)) return msg("Ese PIN es muy fácil de adivinar. Elige otro.");
  const { error } = await sb.auth.updateUser({ password: a, data: { pin_temporal: false } });
  if (error) return msg(/same|different/i.test(error.message) ? "Elige un PIN distinto al temporal." : "No se pudo cambiar: " + error.message);
  $("#dlgPin").classList.remove("obligatorio");
  $("#dlgPin").close();
  toast("PIN guardado");
  if (alCambiarPin) { const r = alCambiarPin; alCambiarPin = null; r(); }
};

// Con proyectos, los «lotes» son los meses: se cambian los textos de la pantalla
(() => {
  const pill = $("#fLote")?.closest("label");
  if (pill?.firstChild?.nodeType === 3) pill.firstChild.textContent = "Mes ";
  const dl = document.querySelector('#ideaForm select[name="lote_id"]')?.closest("label");
  if (dl?.firstChild?.nodeType === 3) dl.firstChild.textContent = "Mes ";
})();

// ---------- arranque ----------
sb.auth.onAuthStateChange(ev => { if (ev === "SIGNED_OUT") mostrarLogin(); });
(async () => {
  const { data } = await sb.auth.getSession();
  if (data.session) despues(data.session); else mostrarLogin();
})();
L.usarProyecto = usar;
L.aplicarIdentidad = p => { identidad(p); pintarCuenta(); };
})();
