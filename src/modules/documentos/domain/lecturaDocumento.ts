// What several readings (OCR passes) of the two photos of an identity document say together. Pure: the engine lives in
// ui/leerDocumento. A blurred or badly lit photo is read differently each time, and wrong in a different place each
// time: readings are combined BY PLACE on the card, and a value counts when more than one agrees on it.
// A field that is not found is left out, never guessed: the form then asks for it.
//
// Layouts checked against real photos: yellow cédula (values above their small labels, issue data on the back), cédula
// digital (values under their labels, everything on the front) and cédula de extranjería (values beside their labels).
import { normalizarDocumento, normalizarNombre } from "@/shared/normalizacion/texto";

export type Municipio = { codigo: string; nombre: string; departamento: string };
/** A word and where it is. Every measure is a share of the WIDTH of the photo, so passes at different sizes compare. */
export type Palabra = { texto: string; confianza: number; x0: number; x1: number; y0: number; y1: number };
/** One reading of one photo: its lines, top to bottom. */
export type Pasada = readonly (readonly Palabra[])[];
export type LecturaDocumento = {
  /** The document number of the postulación appears in the photos: it is this person's document and it is legible. Without it, what was read is only a proposal. */
  coincide: boolean;
  tipo_documento?: "cc" | "ce";
  nombre_completo?: string;
  fecha_nacimiento?: string;
  fecha_expedicion?: string;
  /** DIVIPOLA code. */
  lugar_expedicion?: string;
};

const sinTildes = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
const soloLetras = (s: string) => sinTildes(s).replace(/[^A-Z]/g, "");
/** Capitals as the cards print them: no accents (the engine invents some), the Ñ kept. */
const comoImpreso = (s: string) => s.normalize("NFD").replace(/[\u0300\u0301\u0308]/g, "").normalize("NFC").toUpperCase();

/** Edit distance, for words that came out with a letter or two wrong. */
function distancia(a: string, b: string): number {
  let fila = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const nueva = [i];
    for (let j = 1; j <= b.length; j++) nueva[j] = Math.min(fila[j] + 1, nueva[j - 1] + 1, fila[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    fila = nueva;
  }
  return fila[b.length];
}
/** Wrong letters a word of this length may have and still be recognized. */
const holgura = (largo: number) => (largo >= 9 ? 2 : largo >= 5 ? 1 : 0);
const parecida = (a: string, b: string) => Math.abs(a.length - b.length) <= 2 && distancia(a, b) <= holgura(Math.min(a.length, b.length));

// ---- Lines and labels ----

type Linea = { palabras: readonly Palabra[]; texto: string; y: number; alto: number; pasada: number };
const mediana = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;

const aLineas = (pasadas: readonly Pasada[]): Linea[] =>
  pasadas.flatMap((p, pasada) =>
    p.filter((l) => l.length > 0).map((palabras) => ({
      palabras,
      texto: palabras.map((w) => w.texto).join(" "),
      y: mediana(palabras.map((w) => (w.y0 + w.y1) / 2)),
      alto: mediana(palabras.map((w) => w.y1 - w.y0)),
      pasada,
    })),
  );

/** Printed words that are not data. Recognized with some letters wrong: they are the smallest print of the card. */
const ETIQUETAS = [
  "REPUBLICA", "COLOMBIA", "IDENTIFICACION", "PERSONAL", "CEDULA", "CIUDADANIA", "EXTRANJERIA", "TARJETA", "IDENTIDAD", "NUMERO", "NUIP", "APELLIDOS", "NOMBRES", "FIRMA", "FECHA",
  "NACIMIENTO", "LUGAR", "EXPEDICION", "NACIONALIDAD", "ESTATURA", "SEXO", "VENCIMIENTO", "EXPIRACION", "REGISTRADOR", "REGISTRADORA", "NACIONAL", "INDICE", "DERECHO", "RESIDENTE", "MIGRANTE",
] as const;
type Etiqueta = (typeof ETIQUETAS)[number];
function etiquetaDe(palabra: string): Etiqueta | undefined {
  const p = soloLetras(palabra);
  return p.length < 4 ? undefined : ETIQUETAS.find((e) => parecida(p, e));
}
const alturasDe = (lineas: readonly Linea[], etiqueta: Etiqueta) => lineas.flatMap((l) => l.palabras.filter((p) => etiquetaDe(p.texto) === etiqueta).map((p) => (p.y0 + p.y1) / 2));
const tiene = (lineas: readonly Linea[], etiqueta: Etiqueta) => alturasDe(lineas, etiqueta).length > 0;

// ---- Document number ----

/** Letters the engine writes in place of digits, undone only inside something that is mostly digits. */
const COMO_DIGITO: Record<string, string> = { O: "0", Q: "0", D: "0", I: "1", L: "1", T: "1", "|": "1", Z: "2", S: "5", G: "6", B: "8" };
const COMO_LETRA: Record<string, string> = { "0": "O", "1": "I", "5": "S", "6": "G", "8": "B" };
const aDigitos = (s: string) => sinTildes(s).replace(/[A-Z|]/g, (c) => COMO_DIGITO[c] ?? c);

/** The same digits, allowing one read wrong, missing or extra: the engine often slips one on the number line. */
function casiIgual(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + (a.length >= b.length ? 1 : 0)) === b.slice(i + (b.length >= a.length ? 1 : 0));
}
/** Is the document number in this line? Thousand separators and stray marks sit between the digits. */
function tieneNumero(linea: string, numero: string) {
  if (normalizarDocumento(linea).includes(numero)) return true;
  // ponytail: the tolerance also accepts another person's number that differs in one digit; it only decides the
  // prefill and the automatic attachment, and staff still review the document.
  if (!/^\d{8,}$/.test(numero)) return false;
  const conLetras = linea.split(/\s+/).map((t) => (t.replace(/\D/g, "").length * 2 >= t.length ? aDigitos(t) : t)).join(" ");
  return [linea, conLetras].some((l) => {
    const digitos = l.replace(/\D/g, "");
    for (const largo of [numero.length - 1, numero.length, numero.length + 1])
      for (let i = 0; i + largo <= digitos.length; i++) if (casiIgual(digitos.slice(i, i + largo), numero)) return true;
    return false;
  });
}

// ---- Votes ----

type Voto<T> = { valor: T; pasada: number; confianza: number };
/** The value most readings agree on. Undefined when only one weak reading has it, or when two values tie. */
function masVotado<T extends string>(votos: readonly Voto<T>[], sola = 80): T | undefined {
  const cuenta = new Map<T, { pasadas: Set<number>; confianza: number }>();
  for (const v of votos) {
    const c = cuenta.get(v.valor) ?? { pasadas: new Set(), confianza: 0 };
    c.pasadas.add(v.pasada);
    c.confianza = Math.max(c.confianza, v.confianza);
    cuenta.set(v.valor, c);
  }
  const [primero, segundo] = [...cuenta].sort((a, b) => b[1].pasadas.size - a[1].pasadas.size || b[1].confianza - a[1].confianza);
  if (!primero) return undefined;
  if (segundo && segundo[1].pasadas.size === primero[1].pasadas.size) return undefined;
  return primero[1].pasadas.size > 1 || primero[1].confianza >= sola ? primero[0] : undefined;
}

// ---- Dates ----

const MESES = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];
const dos = (n: number | string) => String(n).padStart(2, "0");
/** A real calendar day (31-FEB is a misreading, not a date). */
function existe(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso);
}
/** The month these letters mean, when only one is that close ("MAV", "0CT", "D1C"). */
function mesDe(s: string): number {
  const m = s.replace(/[01568]/g, (c) => COMO_LETRA[c]);
  const exacto = MESES.indexOf(m);
  if (exacto >= 0) return exacto + 1;
  const cerca = MESES.flatMap((x, i) => (distancia(x, m) === 1 ? [i + 1] : []));
  return cerca.length === 1 ? cerca[0] : 0;
}
type Fecha = { iso: string; x: number; y: number; pasada: number; confianza: number; resto: string; linea: Linea };
const D = "[0-9OQDILTZSGB|]";
const CON_MES = new RegExp(`(${D}{1,2})[-\\s./,_~—]{0,3}([A-Z0158]{3})[A-Z]{0,2}[-\\s./,_~—]{0,3}(${D}{4})(?![0-9])`, "g");
const NUMERICA = /(?<!\d)(\d{4})[/.-](\d{2})[/.-](\d{2})(?!\d)/g;
/** Every date in a line, as "25-MAY-1994" (yellow), "25 MAY 1994" (digital) or "1994/05/25" (extranjería). */
function fechasDe(l: Linea): Fecha[] {
  const t = l.palabras.map((p) => comoImpreso(p.texto)).join(" ");
  const confianza = mediana(l.palabras.filter((p) => /\d/.test(p.texto)).map((p) => p.confianza));
  const xDe = (i: number) => l.palabras[t.slice(0, i).split(" ").length - 1].x0;
  const hallada = (iso: string, { index, 0: { length } }: RegExpExecArray) => (existe(iso) ? [{ iso, x: xDe(index), y: l.y, pasada: l.pasada, confianza, resto: t.slice(index + length), linea: l }] : []);
  return [
    ...[...t.matchAll(CON_MES)].flatMap((m) => {
      const mes = mesDe(m[2]);
      return mes ? hallada(`${aDigitos(m[3])}-${dos(mes)}-${dos(aDigitos(m[1]))}`, m) : [];
    }),
    ...[...t.matchAll(NUMERICA)].flatMap((m) => hallada(`${m[1]}-${m[2]}-${m[3]}`, m)),
  ];
}

/** Readings of the same printed date: the ones at the same place. Two dates may share a line (issue and expiry). */
function agrupar(fechas: readonly Fecha[]): Fecha[][] {
  const grupos: Fecha[][] = [];
  for (const f of [...fechas].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const g = grupos.find((h) => f.y - h[h.length - 1].y < Math.max(0.018, f.linea.alto * 0.7) && Math.abs(f.x - h[0].x) < 0.15);
    if (g) g.push(f);
    else grupos.push([f]);
  }
  return grupos;
}

type FechaLeida = { iso: string; y: number; restos: Voto<string>[] };
const ANIOS = (a: string, b: string) => Number(b.slice(0, 4)) - Number(a.slice(0, 4));

/**
 * Birth and issue date of one side. Each printed date takes the role of the label next to it (same line, the line under
 * it on the yellow card, the line over it on the others). With no label in sight, two dates a youth apart can only be
 * birth and issue, in that order.
 */
function fechasDelLado(lineas: readonly Linea[], amarilla: boolean, hoy: string): { nacimiento?: FechaLeida; expedicion?: FechaLeida } {
  const leidas = agrupar(lineas.flatMap(fechasDe)).flatMap((g): FechaLeida[] => {
    const iso = masVotado(g.map((f) => ({ valor: f.iso, pasada: f.pasada, confianza: f.confianza })), 70);
    return iso ? [{ iso, y: mediana(g.map((f) => f.y)), restos: g.map((f) => ({ valor: f.resto, pasada: f.pasada, confianza: f.confianza })) }] : [];
  });
  const rol = (e: Etiqueta, arriba: boolean) => {
    const alturas = alturasDe(lineas, e);
    const lejos = (f: FechaLeida) => Math.min(...alturas.map((y) => (Math.abs(f.y - y) < 0.02 ? 0 : (arriba ? y - f.y : f.y - y) > 0 ? Math.abs(f.y - y) : Infinity)));
    return leidas.filter((f) => lejos(f) < 0.085 && f.iso <= hoy).sort((a, b) => lejos(a) - lejos(b))[0];
  };
  let expedicion = rol("EXPEDICION", amarilla);
  let nacimiento = [rol("NACIMIENTO", false)].find((f) => f !== expedicion);
  const pasadas = leidas.filter((f) => f.iso <= hoy);
  if ((!nacimiento || !expedicion) && pasadas.length === 2 && Math.abs(ANIOS(pasadas[0].iso, pasadas[1].iso)) >= 7) {
    const [a, b] = [...pasadas].sort((x, y) => x.iso.localeCompare(y.iso));
    if ((!nacimiento || nacimiento === a) && (!expedicion || expedicion === b)) [nacimiento, expedicion] = [a, b];
  }
  // Nobody gets an identity card before being born, nor a birth date less than some years before it.
  if (nacimiento && expedicion && ANIOS(nacimiento.iso, expedicion.iso) < 7) return {};
  return { nacimiento, expedicion };
}

// ---- Issue place ----

/** Names the cards print that differ from the official one of the catalog. */
const ALIAS: Record<string, string> = { CALI: "76001", CARTAGENA: "13001", BOGOTA: "11001" };
/** The municipality printed after the issue date, when exactly one has that name (a letter or two may be wrong). */
function municipio(resto: string, municipios: readonly Municipio[]): string | undefined {
  const tokens = resto.replace(/[^\p{L}. ]/gu, " ").trim().split(/\s+/).filter(Boolean).slice(0, 5);
  const nombres = [...municipios.map((m) => [soloLetras(m.nombre), m.codigo] as const), ...Object.entries(ALIAS)];
  for (const cerca of [false, true])
    for (let n = tokens.length; n > 0; n--) {
      const buscada = soloLetras(tokens.slice(0, n).join(""));
      if (buscada.length < 3) continue;
      const codigos = new Set(nombres.filter(([m]) => (cerca ? parecida(m, buscada) : m === buscada)).map(([, c]) => c));
      if (codigos.size) return codigos.size === 1 ? [...codigos][0] : undefined;
    }
  return undefined;
}

// ---- Name ----

const PARTICULAS = new Set(["DE", "LA", "DA", "DI", "DO", "EL", "DEL", "LAS", "LOS", "SAN"]);
type Trozo = { t: string; x0: number; x1: number; y: number; alto: number; pasada: number; confianza: number };

/** Words of the front that can be part of a name, with their place. */
function trozosDeNombre(lineas: readonly Linea[], desde: number, hasta: number): Trozo[] {
  return lineas
    .filter((l) => l.y > desde && l.y < hasta && !/\d{3}/.test(l.texto))
    .flatMap((l) =>
      l.palabras.flatMap((p) => {
        const t = comoImpreso(p.texto).replace(/[^\p{L}]/gu, "");
        const util = (t.length >= 3 || PARTICULAS.has(t)) && !etiquetaDe(t);
        return util ? [{ t, x0: p.x0, x1: p.x1, y: (p.y0 + p.y1) / 2, alto: p.y1 - p.y0, pasada: l.pasada, confianza: p.confianza }] : [];
      }),
    );
}

type Leida = Trozo & {
  /** Readings that have exactly this word here. */
  apoyo: number;
  /** Another spelling, one or two letters away, has nearly as many: which one is printed cannot be told. */
  dudosa: boolean;
};
const encima = (a: Trozo, b: Trozo) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
const mismoRenglon = (a: Trozo, b: Trozo) => Math.abs(a.y - b.y) < Math.max(0.012, Math.max(a.alto, b.alto) * 0.6);

/** Words printed at the same place according to different readings: the most repeated spelling of each, best first. */
function consenso(trozos: readonly Trozo[]): Leida[] {
  const lugares: Trozo[][] = [];
  for (const t of [...trozos].sort((a, b) => b.confianza - a.confianza)) {
    const mismo = lugares.find((g) => mismoRenglon(g[0], t) && encima(g[0], t) > 0.6 * Math.max(g[0].x1 - g[0].x0, t.x1 - t.x0));
    if (mismo) mismo.push(t);
    else lugares.push([t]);
  }
  const leidas = lugares.flatMap((g) => {
    const apoyo = (t: string) => new Set(g.filter((w) => w.t === t).map((w) => w.pasada)).size;
    const formas = [...new Set(g.map((w) => w.t))];
    return formas.map((t) => ({ ...g.find((w) => w.t === t)!, apoyo: apoyo(t), dudosa: formas.some((o) => o !== t && t.length >= 4 && distancia(o, t) <= 2 && apoyo(o) >= 2 && apoyo(o) * 1.5 > apoyo(t)) }));
  });
  // Two words the engine glued ("PEREZGOMEZ") support both when another reading has them apart.
  for (const w of leidas) {
    const partes = leidas.filter((a) => a !== w && a.apoyo > 0 && w.t.startsWith(a.t) && mismoRenglon(a, w) && encima(a, w) > 0).flatMap((a) => leidas.filter((b) => a.t + b.t === w.t && mismoRenglon(b, w) && b.x0 > a.x0).map((b) => [a, b]))[0];
    if (partes) {
      for (const q of partes) q.apoyo += w.apoyo;
      w.apoyo = 0;
    }
  }
  // One word per place: whatever overlaps a better supported one is another reading of it (or both words glued).
  return leidas
    .sort((a, b) => b.apoyo - a.apoyo || b.confianza - a.confianza)
    .reduce<Leida[]>((quedan, w) => (quedan.some((q) => mismoRenglon(q, w) && encima(q, w) > 0.25 * Math.min(q.x1 - q.x0, w.x1 - w.x0)) ? quedan : [...quedan, w]), []);
}

/** Something else is printed on this line, seen by several readings that do not agree on what it says. */
function faltaAlgo(renglon: readonly Leida[], trozos: readonly Trozo[], pasadas: number) {
  const alto = mediana(renglon.map((w) => w.alto));
  const sueltos = trozos.filter((t) => t.t.length >= 3 && mismoRenglon(renglon[0], t) && Math.abs(t.alto - alto) < alto * 0.5 && renglon.every((w) => encima(w, t) < 0.25 * Math.min(w.x1 - w.x0, t.x1 - t.x0)));
  return sueltos.some((t) => new Set(sueltos.filter((o) => encima(o, t) > 0).map((o) => o.pasada)).size >= Math.max(1, pasadas * 0.25));
}

/**
 * Name on the front: surnames on the first value line, names on the second, in every layout. The holograms add words
 * that change from one reading to the next, so a line starts from words a good share of the readings have at the same
 * place; a word fewer of them have joins only right beside those, and as tall.
 */
function nombreDelFrente(lineas: readonly Linea[], numero: string, pasadas: number, amarilla: boolean): string | undefined {
  const deTitulo = [...alturasDe(lineas, "CIUDADANIA"), ...alturasDe(lineas, "EXTRANJERIA")];
  const deNumero = lineas.filter((l) => tieneNumero(l.texto, numero)).map((l) => l.y);
  // Only the yellow card prints the values over their labels: in the others nothing over "Apellidos" is a name.
  const rotulo = amarilla ? [] : alturasDe(lineas, "APELLIDOS").map((y) => y - 0.015);
  const desde = Math.max(0, ...[deTitulo, deNumero, rotulo].filter((y) => y.length > 0).map(mediana));
  const fines = (["NACIONALIDAD", "FECHA", "FIRMA", "ESTATURA"] as const).flatMap((e) => alturasDe(lineas, e)).filter((y) => y > desde + 0.08);
  const trozos = trozosDeNombre(lineas, desde + 0.005, fines.length ? mediana(fines) : Infinity);
  const leidas = consenso(trozos).filter((w) => w.apoyo >= 2);
  const firmes = leidas.filter((w) => w.apoyo >= Math.max(2, pasadas * 0.5) && w.t.length >= 3).sort((a, b) => a.y - b.y);
  const renglones: Leida[][] = [];
  for (const w of firmes) {
    const r = renglones.at(-1);
    if (r && mismoRenglon(r[0], w)) r.push(w);
    else renglones.push([w]);
  }
  for (const r of renglones) {
    const alto = mediana(r.map((w) => w.alto));
    for (let crece = true; crece; ) {
      const junto = leidas.find((w) => !r.includes(w) && mismoRenglon(r[0], w) && Math.abs(w.alto - alto) < alto * 0.4 && r.some((q) => Math.max(w.x0 - q.x1, q.x0 - w.x1) < alto * 1.3));
      if (junto) r.push(junto);
      crece = !!junto;
    }
  }
  const [apellidos, nombres] = renglones;
  if (!nombres || [apellidos, nombres].some((r) => r.some((w) => w.dudosa) || faltaAlgo(r, trozos, pasadas))) return undefined;
  return [nombres, apellidos].map((r) => r.sort((a, b) => a.x0 - b.x0).map((p) => p.t).join(" ")).join(" ");
}

/** Machine-readable zone (TD1, three lines): surnames<<names on the last line, birth date YYMMDD opening the second. */
function zonaMecanica(lineas: readonly Linea[], pasada: number, hoy: string): { nombre?: string; nacimiento?: string } {
  const zona = lineas.filter((l) => l.pasada === pasada).map((l) => l.texto.replace(/\s/g, "")).filter((l) => /^[A-Z0-9<]{28,32}$/.test(l) && l.includes("<"));
  if (zona.length < 3) return {};
  const [apellidos, nombres] = zona[zona.length - 1].split("<<").map((p) => p.replace(/</g, " ").trim());
  const n = /^(\d{2})(\d{2})(\d{2})/.exec(zona[zona.length - 2]);
  const este = n && `20${n[1]}-${n[2]}-${n[3]}`;
  return {
    nombre: apellidos && nombres ? `${nombres} ${apellidos}` : undefined,
    nacimiento: n && este && existe(este) ? (este > hoy ? `19${este.slice(2)}` : este) : undefined,
  };
}

/** A clearly read number that is not the one of the postulación: the photos are of somebody else's document. */
function esDeOtro(lineas: readonly Linea[], numero: string) {
  const votos = lineas.flatMap((l) => [...l.texto.matchAll(/(?<![\d.,])(?:\d{1,3}(?:[.,]\d{3}){2,3}|\d{8,10})(?![\d.,]*\d)/g)].map((m) => ({ valor: m[0].replace(/\D/g, ""), pasada: l.pasada, confianza: 0 })));
  const leido = masVotado(votos);
  return !!leido && !tieneNumero(leido, numero);
}

// ---- How well a photo is being read (the browser side uses it to straighten it) ----

/** Labels of an identity document recognized in a reading: the more there are, the better the photo is oriented. */
export const etiquetasLeidas = (p: Pasada) => new Set(p.flatMap((l) => l.flatMap((w) => etiquetaDe(w.texto) ?? []))).size;
/** Slope of the printed lines, in radians: how much the photo is tilted. */
export function inclinacion(p: Pasada): number {
  const pendientes = p.flatMap((l) => {
    const [a, b] = [l[0], l[l.length - 1]];
    return l.length >= 2 && b.x1 - a.x0 > 0.2 ? [Math.atan2((b.y0 + b.y1 - a.y0 - a.y1) / 2, (b.x0 + b.x1 - a.x0 - a.x1) / 2)] : [];
  });
  return pendientes.length >= 3 ? mediana(pendientes) : 0;
}

/** `frentes` and `reversos`: every reading of each side. */
export function interpretarDocumento(frentes: readonly Pasada[], reversos: readonly Pasada[], numero: string, municipios: readonly Municipio[], hoy = new Date().toISOString().slice(0, 10)): LecturaDocumento {
  const [frente, reverso] = [aLineas(frentes), aLineas(reversos)];
  const todas = [...frente, ...reverso];
  const coincide = !!numero && todas.some((l) => tieneNumero(l.texto, numero));
  // The number may just be cut or under a glare: the rest is still worth proposing, unless another number is in plain view.
  if (!coincide && (!numero || esDeOtro(frente, numero))) return { coincide: false };

  const zonas = reversos.map((_, i) => ({ ...zonaMecanica(reverso, i, hoy), pasada: i }));
  const deZona = (k: "nombre" | "nacimiento") => masVotado(zonas.flatMap((z) => (z[k] ? [{ valor: z[k], pasada: z.pasada, confianza: 100 }] : [])));
  // The yellow card prints dates, height and the registrar's signature on the back.
  const amarilla = !tiene(frente, "NACIMIENTO") && (["EXPEDICION", "ESTATURA", "INDICE", "REGISTRADOR"] as const).some((e) => tiene(reverso, e));
  const { nacimiento, expedicion } = fechasDelLado(amarilla ? reverso : frente, amarilla, hoy);
  const lugar = expedicion && masVotado(expedicion.restos.flatMap((r) => { const m = municipio(r.valor, municipios); return m ? [{ ...r, valor: m }] : []; }), 60);
  const nombre = nombreDelFrente(frente, numero, frentes.length, amarilla) ?? deZona("nombre");
  const tipo = tiene(todas, "EXTRANJERIA") ? "ce" : tiene(todas, "TARJETA") ? undefined : tiene(todas, "CIUDADANIA") || amarilla ? "cc" : undefined;
  const nacio = nacimiento?.iso ?? deZona("nacimiento");

  return {
    coincide,
    ...(tipo ? { tipo_documento: tipo } : {}),
    ...(nombre ? { nombre_completo: normalizarNombre(nombre) } : {}),
    ...(nacio ? { fecha_nacimiento: nacio } : {}),
    ...(expedicion ? { fecha_expedicion: expedicion.iso } : {}),
    ...(lugar ? { lugar_expedicion: lugar } : {}),
  };
}
