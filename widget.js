// TOJI_WIDGET
// Toji : widget de la journée (calories, protéines, prochaines prises).
// Lit le résumé que l'appli Toji enregistre dans sa base. Rien ne passe par Claude.
// Première utilisation : lance ce script dans Scriptable (bouton ▶) et connecte-toi avec ton compte Toji.
// Seul un jeton de session est gardé, dans le trousseau de l'iPhone. Le mot de passe n'est pas conservé.

const BASE = "https://tlemyzpzkekhmxahpbyx.supabase.co";
const KEY = "sb_publishable_NVzI1VQbG-N91QDFYhfQwA_5-9jJNsE";
// Une appli web de l'écran d'accueil ne s'ouvre pas par une adresse depuis un widget (essayé : webapp:// ne fait rien ici).
// Le seul chemin connu passe par un raccourci de l'appli Raccourcis, nommé « Ouvrir Toji », qui ouvre webapp://…
const APP = "shortcuts://run-shortcut?name=Ouvrir%20Toji";
const VERSION = 4;
const K_REFRESH = "toji.refresh";
const K_ACCESS = "toji.access";
const K_CACHE = "toji.cache";

const LAV = new Color("#B4AAFF");
const INK = new Color("#F3F1FF");
const SOFT = new Color("#C9C5E6");
const DIM = new Color("#FFFFFF", 0.14);

// ───────── connexion
function saved(k) {
  return Keychain.contains(k) ? Keychain.get(k) : null;
}
async function post(path, body) {
  const r = new Request(BASE + path);
  r.method = "POST";
  r.headers = { apikey: KEY, "Content-Type": "application/json" };
  r.body = JSON.stringify(body);
  r.timeoutInterval = 15;
  let j = null;
  try {
    j = await r.loadJSON();
  } catch (e) {
    if (!refusedStatus(r)) throw e;
  }
  if (!j || !j.access_token) {
    const err = new Error("refus");
    err.refused = true;
    throw err;
  }
  return j;
}
function refusedStatus(r) {
  const c = r.response && r.response.statusCode;
  return c >= 400 && c < 500;
}
function forget() {
  [K_REFRESH, K_ACCESS].forEach(k => Keychain.contains(k) && Keychain.remove(k));
}
function keep(session) {
  Keychain.set(K_REFRESH, session.refresh_token);
  Keychain.set(K_ACCESS, JSON.stringify({ t: session.access_token, until: Date.now() + (session.expires_in || 3600) * 1000 - 120000 }));
  return session.access_token;
}
async function token() {
  const a = saved(K_ACCESS);
  if (a) {
    try {
      const o = JSON.parse(a);
      if (o.until > Date.now()) return o.t;
    } catch (e) {}
  }
  const refresh = saved(K_REFRESH);
  if (!refresh) throw new Error("login");
  try {
    return keep(await post("/auth/v1/token?grant_type=refresh_token", { refresh_token: refresh }));
  } catch (e) {
    if (!e.refused) throw e;
    // Le serveur ne reconnaît plus la session : il faut se reconnecter, réessayer ne servirait à rien.
    forget();
    throw new Error("login");
  }
}
async function login() {
  const a = new Alert();
  a.title = "Toji";
  a.message = "Connecte-toi avec ton compte Toji.";
  a.addTextField("E-mail", "");
  a.addSecureTextField("Mot de passe", "");
  a.addAction("Se connecter");
  a.addCancelAction("Annuler");
  if ((await a.presentAlert()) === -1) return false;
  try {
    keep(await post("/auth/v1/token?grant_type=password", { email: a.textFieldValue(0).trim(), password: a.textFieldValue(1) }));
    return true;
  } catch (e) {
    const b = new Alert();
    b.title = "Connexion refusée";
    b.message = "Vérifie l'e-mail et le mot de passe.";
    b.addAction("OK");
    await b.presentAlert();
    return false;
  }
}

// ───────── données
async function rowsWith(access) {
  const r = new Request(BASE + "/rest/v1/docs?path=eq.app%2Fwidget&select=data");
  r.headers = { apikey: KEY, Authorization: "Bearer " + access };
  r.timeoutInterval = 15;
  try {
    return await r.loadJSON();
  } catch (e) {
    if (refusedStatus(r)) return null;
    throw e;
  }
}
async function summary() {
  try {
    let rows = await rowsWith(await token());
    if (!Array.isArray(rows)) {
      // Jeton refusé avant son heure : on en redemande un, une seule fois.
      if (Keychain.contains(K_ACCESS)) Keychain.remove(K_ACCESS);
      rows = await rowsWith(await token());
    }
    if (!Array.isArray(rows)) throw new Error("réponse");
    if (!rows.length) return { state: "empty" };
    Keychain.set(K_CACHE, JSON.stringify(rows[0].data));
    return { state: "ok", data: rows[0].data };
  } catch (e) {
    if (String(e.message) === "login") return { state: "login" };
    // Pas de réseau ou session perdue : on montre le dernier résumé connu plutôt qu'un widget vide.
    const c = saved(K_CACHE);
    if (c) return { state: "old", data: JSON.parse(c) };
    return { state: saved(K_REFRESH) ? "offline" : "login" };
  }
}
// La journée de l'appli déborde après minuit (shaker à 01:00) : une heure plus petite que la précédente est le lendemain.
function dayNow(data) {
  const now = Date.now();
  for (const d of data.days || []) {
    if (data.start && d.date < data.start) continue;
    const p = d.date.split("-").map(Number);
    let shift = 0;
    let prev = -1;
    const slots = (d.slots || []).map(s => {
      const hm = s.t.split(":").map(Number);
      const min = hm[0] * 60 + hm[1];
      if (min < prev) shift += 1;
      prev = min;
      return Object.assign({}, s, { at: new Date(p[0], p[1] - 1, p[2] + shift, hm[0], hm[1]).getTime() });
    });
    if (!slots.length) continue;
    // La journée reste affichée 3 h après sa dernière prise, puis la suivante prend sa place.
    if (slots[slots.length - 1].at + 3 * 3600000 > now) return Object.assign({}, d, { slots, begins: new Date(p[0], p[1] - 1, p[2]).getTime() });
  }
  return null;
}
function read(day) {
  const now = Date.now();
  // Une prise sautée (sk) n'est ni faite ni en retard : elle sort simplement de la journée.
  const live = day.slots.filter(s => !s.sk || s.ok);
  const done = live.filter(s => s.ok);
  const due = live.filter(s => s.at <= now);
  const late = due.filter(s => !s.ok).length;
  const kcal = Math.round(day.kcal || 0);
  const prot = Math.round(day.prot || 0);
  const target = day.target || 4000;
  let verdict = "Dans les temps";
  if (day.begins > now) verdict = "Ça commence demain";
  else if (done.length === live.length) verdict = "Journée bouclée";
  else if (late === 1) verdict = "En retard d'un repas";
  else if (late > 1) verdict = "En retard de " + late + " repas";
  else if (done.length > due.length) verdict = "En avance";
  const leftK = Math.max(0, target - kcal);
  const leftP = Math.max(0, (day.pMin || 0) - prot);
  const rest = leftK === 0 && leftP === 0 ? "Cible atteinte" : "Reste " + fmt(leftK) + " kcal et " + leftP + " g de protéines";
  return { kcal, prot, target, pMin: day.pMin || 0, done: done.length, total: live.length, verdict, rest, pct: target ? Math.round((kcal / target) * 100) : 0, next: live.filter(s => !s.ok) };
}
function fmt(n) {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

// ───────── dessin
function ring(day, info, px) {
  const c = new DrawContext();
  c.size = new Size(px, px);
  c.opaque = false;
  c.respectScreenScale = true;
  const w = px * 0.15;
  const r = px / 2 - w / 2 - 1;
  const cx = px / 2;
  const total = day.slots.reduce((t, s) => t + (s.k || 0), 0) || 1;
  const gap = 0.07;
  let a = -Math.PI / 2;
  c.setLineWidth(w);
  for (const s of day.slots) {
    const span = ((s.k || 0) / total) * Math.PI * 2;
    const from = a + gap / 2;
    const to = a + span - gap / 2;
    a += span;
    if (to <= from) continue;
    const path = new Path();
    const steps = Math.max(6, Math.ceil((to - from) / 0.05));
    for (let i = 0; i <= steps; i++) {
      const t = from + ((to - from) * i) / steps;
      const pt = new Point(cx + r * Math.cos(t), cx + r * Math.sin(t));
      if (i === 0) path.move(pt);
      else path.addLine(pt);
    }
    c.addPath(path);
    c.setStrokeColor(s.ok ? LAV : DIM);
    c.strokePath();
  }
  c.setTextAlignedCenter();
  c.setTextColor(INK);
  c.setFont(Font.semiboldSystemFont(px * 0.2));
  c.drawTextInRect(info.pct + " %", new Rect(0, px * 0.34, px, px * 0.26));
  c.setTextColor(SOFT);
  c.setFont(Font.systemFont(px * 0.085));
  c.drawTextInRect("des calories", new Rect(0, px * 0.57, px, px * 0.14));
  return c.getImage();
}
function bar(value, wpx, hpx) {
  const c = new DrawContext();
  c.size = new Size(wpx, hpx);
  c.opaque = false;
  c.respectScreenScale = true;
  const track = new Path();
  track.addRoundedRect(new Rect(0, 0, wpx, hpx), hpx / 2, hpx / 2);
  c.addPath(track);
  c.setFillColor(DIM);
  c.fillPath();
  const v = Math.max(0, Math.min(1, value));
  if (v > 0) {
    const fill = new Path();
    fill.addRoundedRect(new Rect(0, 0, Math.max(hpx, wpx * v), hpx), hpx / 2, hpx / 2);
    c.addPath(fill);
    c.setFillColor(INK);
    c.fillPath();
  }
  return c.getImage();
}
function label(stack, text, font, color, lines) {
  const t = stack.addText(text);
  t.font = font;
  t.textColor = color;
  t.lineLimit = lines || 1;
  t.minimumScaleFactor = 0.7;
  return t;
}
function figures(col, info, big) {
  label(col, "Calories", Font.systemFont(13), SOFT);
  const k = col.addStack();
  k.bottomAlignContent();
  label(k, fmt(info.kcal), Font.semiboldSystemFont(big ? 26 : 22), LAV);
  label(k, " / " + fmt(info.target), Font.systemFont(15), SOFT);
  if (big) label(col, info.done + " repas sur " + info.total, Font.systemFont(13), SOFT);
  col.addSpacer(big ? 12 : 6);
  label(col, "Protéines", Font.systemFont(13), SOFT);
  const p = col.addStack();
  p.bottomAlignContent();
  label(p, info.prot + " g", Font.semiboldSystemFont(big ? 22 : 19), INK);
  label(p, " / " + info.pMin + " g", Font.systemFont(15), SOFT);
  col.addSpacer(5);
  const bw = big ? 130 : 110;
  col.addImage(bar(info.pMin ? info.prot / info.pMin : 0, bw, 7)).imageSize = new Size(bw, 7);
}
function message(w, title, line) {
  label(w, title, Font.semiboldSystemFont(20), INK);
  w.addSpacer(6);
  label(w, line, Font.systemFont(14), SOFT, 3);
  w.addSpacer();
}

async function build(family) {
  const w = new ListWidget();
  const g = new LinearGradient();
  g.colors = [new Color("#3A3180"), new Color("#17142F"), new Color("#0B0A16")];
  g.locations = [0, 0.55, 1];
  g.startPoint = new Point(0, 0);
  g.endPoint = new Point(1, 1);
  w.backgroundGradient = g;
  w.url = APP;
  w.setPadding(16, 16, 16, 16);
  // iOS choisit le moment exact ; on demande à repasser dans 15 minutes.
  w.refreshAfterDate = new Date(Date.now() + 15 * 60000);

  const res = await summary();
  if (res.state === "login") return message(w, "Toji", "Ouvre Scriptable et lance le script Toji pour te connecter."), w;
  if (res.state === "offline") return message(w, "Toji", "Pas de réseau pour l'instant."), w;
  const day = res.data ? dayNow(res.data) : null;
  if (!day) return message(w, "Toji", "Ouvre Toji pour charger la journée."), w;
  const info = read(day);

  if (family === "small") {
    const top = w.addStack();
    top.addSpacer();
    top.addImage(ring(day, info, 88)).imageSize = new Size(88, 88);
    top.addSpacer();
    w.addSpacer(7);
    label(w, info.verdict, Font.semiboldSystemFont(14), INK);
    label(w, fmt(Math.max(0, info.target - info.kcal)) + " kcal à manger", Font.systemFont(12), SOFT);
    return w;
  }

  if (family === "large") {
    label(w, info.verdict, Font.semiboldSystemFont(22), INK);
    w.addSpacer(2);
    label(w, info.rest, Font.mediumSystemFont(14), SOFT);
    w.addSpacer(12);
  }
  const row = w.addStack();
  row.centerAlignContent();
  const side = family === "large" ? 136 : 112;
  row.addImage(ring(day, info, side)).imageSize = new Size(side, side);
  row.addSpacer(18);
  const col = row.addStack();
  col.layoutVertically();
  if (family !== "large") {
    label(col, info.verdict, Font.semiboldSystemFont(15), INK);
    col.addSpacer(5);
  }
  figures(col, info, family === "large");
  row.addSpacer();

  if (family === "large") {
    w.addSpacer(14);
    const list = info.next.slice(0, 3);
    if (!list.length) label(w, "Toutes les prises sont cochées.", Font.systemFont(14), SOFT);
    list.forEach((s, i) => {
      const line = w.addStack();
      line.centerAlignContent();
      const pill = line.addStack();
      pill.backgroundColor = i === 0 ? LAV : DIM;
      pill.cornerRadius = 9;
      pill.setPadding(4, 9, 4, 9);
      label(pill, s.t, Font.semiboldSystemFont(14), i === 0 ? new Color("#0D0A24") : INK);
      line.addSpacer(10);
      label(line, s.n, i === 0 ? Font.semiboldSystemFont(15) : Font.systemFont(15), i === 0 ? INK : SOFT);
      line.addSpacer();
      if (i < list.length - 1) w.addSpacer(7);
    });
  }
  if (res.state === "old" && family === "large") {
    w.addSpacer(8);
    label(w, "Dernier relevé connu", Font.systemFont(11), SOFT);
  }
  w.addSpacer();
  return w;
}

// ───────── lancement
if (config.runsInWidget) {
  Script.setWidget(await build(config.widgetFamily || "large"));
} else {
  let ok = !!saved(K_REFRESH);
  if (ok) {
    const m = new Alert();
    m.title = "Toji";
    m.message = "Version " + VERSION;
    m.addAction("Voir le grand widget");
    m.addAction("Voir le moyen");
    m.addAction("Voir le petit");
    m.addDestructiveAction("Se déconnecter");
    m.addCancelAction("Fermer");
    const pick = await m.presentSheet();
    if (pick === 3) {
      forget();
      if (Keychain.contains(K_CACHE)) Keychain.remove(K_CACHE);
    } else if (pick >= 0) {
      const fam = ["large", "medium", "small"][pick];
      const w = await build(fam);
      if (fam === "large") await w.presentLarge();
      else if (fam === "medium") await w.presentMedium();
      else await w.presentSmall();
    }
  } else if (await login()) {
    await (await build("large")).presentLarge();
  }
}
Script.complete();
