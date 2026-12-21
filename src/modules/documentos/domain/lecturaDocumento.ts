// What the text read from the two photos of an identity document says. Pure: the OCR itself lives in ui/leerDocumento.
// A field that is not found is left out, never guessed: the form then asks for it.
//
// Checked against a real yellow cédula (surnames then names under the title, dates as 25-MAY-1994, issue data on the back).
// ponytail: the cédula digital, cédula de extranjería and tarjeta de identidad were written from public descriptions
// (ICAO 9303 TD1 zone, titles) with no real photo to test; adjust the patterns when samples are available.
import { normalizarDocumento, normalizarNombre } from "@/shared/normalizacion/texto";

export type Municipio = { codigo: string; nombre: string; departamento: string };
export type LecturaDocumento = {
  /** The document number of the postulación appears in the photos: it is this person's document and it is legible. */
  coincide: boolean;
  tipo_documento?: "cc" | "ce";
  nombre_completo?: string;
  fecha_nacimiento?: string;
  fecha_expedicion?: string;
  /** DIVIPOLA code. */
  lugar_expedicion?: string;
};

const MESES = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];
const FECHA = new RegExp(`(\\d{1,2})[-\\s./]+(${MESES.join("|")})[A-Z]*[-\\s./]+(\\d{4})`);
const dos = (n: number | string) => String(n).padStart(2, "0");
const sinTildes = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
const clave = (s: string) => sinTildes(s).replace(/[^A-Z]/g, "");

/** A real calendar day (31-FEB is a misreading, not a date). */
const existe = (iso: string) => new Date(`${iso}T00:00:00Z`).toISOString().startsWith(iso);

function fecha(linea: string | undefined) {
  const m = linea && FECHA.exec(sinTildes(linea));
  const iso = m && `${m[3]}-${dos(MESES.indexOf(m[2]) + 1)}-${dos(m[1])}`;
  return m && iso && existe(iso) ? { iso, resto: linea.slice(m.index + m[0].length) } : null;
}

/** Printed words that are not part of a name, by their start: the engine often gets their last letters wrong. */
const ETIQUETA = /^(APELLID|NOMBRE|NUMER|FIRMA|REPUBL|COLOMB|CEDULA|CIUDADAN|IDENTI|PERSONAL|TARJETA|REGISTRAD|NACIONAL)/;
const PARTICULAS = new Set(["DE", "LA", "DA", "DI", "DO", "EL"]);
/** Capitals as the cards print them: no accents (the engine invents some), the Ñ kept. */
const comoImpreso = (s: string) => s.normalize("NFD").replace(/[\u0300\u0301\u0308]/g, "").normalize("NFC").toUpperCase();

/**
 * Lines of the front under its title that can hold a name, as words. Case is ignored (the engine reads "JoSE"), and a
 * word needs three letters unless it is a particle: most of the noise is one or two letters long.
 */
function lineasDeNombre(texto: string): string[][] {
  const lineas = texto.split("\n");
  return lineas
    .slice(lineas.findIndex((l) => /CEDULA DE|TARJETA DE/.test(sinTildes(l))) + 1)
    .filter((l) => !/\d{3}/.test(l))
    .map((l) => comoImpreso(l).split(/[^\p{L}]+/u).filter((t) => (t.length >= 3 || PARTICULAS.has(t)) && !ETIQUETA.test(sinTildes(t))))
    .filter((p) => p.some((t) => t.length >= 3));
}

/**
 * Name on the front of a card of the yellow family: surnames on the first value line, names on the second. The small
 * labels are often not read, so the lines go by position. The holograms add words that change from one reading to the
 * next, so a word counts only when the other reading has it too (inside a longer word as well: the engine also drops
 * spaces); where both readings have the same letters, the one that kept more spaces is used.
 */
function nombreDelFrente(pasadas: readonly string[]): string | undefined {
  if (pasadas.length < 2) return undefined;
  const [a, b] = pasadas.map(lineasDeNombre);
  const comunes = (x: string[][], y: string[][]) => x.map((l) => l.filter((p) => y.some((o) => (p.length >= 3 ? o.join("").includes(p) : o.includes(p))))).filter((l) => l.length > 0);
  const [enA, enB] = [comunes(a, b), comunes(b, a)];
  const [base, otra] = enA.length >= 2 ? [enA, enB] : [enB, enA];
  if (base.length < 2) return undefined;
  const linea = (i: number) => (otra[i] && otra[i].join("") === base[i].join("") && otra[i].length > base[i].length ? otra[i] : base[i]).join(" ");
  return `${linea(1)} ${linea(0)}`;
}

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
  const digitos = linea.replace(/\D/g, "");
  for (const largo of [numero.length - 1, numero.length, numero.length + 1])
    for (let i = 0; i + largo <= digitos.length; i++) if (casiIgual(digitos.slice(i, i + largo), numero)) return true;
  return false;
}

/** Names the cards print that differ from the official one of the catalog. */
const ALIAS: Record<string, string> = { CALI: "76001", CARTAGENA: "13001" };
/** The municipality printed after the issue date, when exactly one has that name. */
function municipio(resto: string, municipios: readonly Municipio[]): string | undefined {
  const tokens = resto.trim().split(/\s+/);
  const fin = tokens.findIndex((t) => !/^[\p{Lu}.]+$/u.test(t));
  const propios = fin < 0 ? tokens : tokens.slice(0, fin);
  for (let n = propios.length; n > 0; n--) {
    const buscada = clave(propios.slice(0, n).join(""));
    if (ALIAS[buscada]) return ALIAS[buscada];
    const hallados = municipios.filter((m) => clave(m.nombre) === buscada);
    if (hallados.length) return hallados.length === 1 ? hallados[0].codigo : undefined;
  }
  return undefined;
}

/** Machine-readable zone (TD1, three lines): surnames<<names on the last line, birth date YYMMDD opening the second. */
function zonaMecanica(lineas: readonly string[], hoy: string) {
  const zona = lineas.map((l) => l.replace(/\s/g, "")).filter((l) => /^[A-Z0-9<]{28,32}$/.test(l) && l.includes("<"));
  if (zona.length < 3) return {};
  const [apellidos, nombres] = zona[zona.length - 1].split("<<").map((p) => p.replace(/</g, " ").trim());
  const n = /^(\d{2})(\d{2})(\d{2})/.exec(zona[zona.length - 2]);
  const este = n && `20${n[1]}-${n[2]}-${n[3]}`;
  return {
    nombre: apellidos && nombres ? `${nombres} ${apellidos}` : undefined,
    nacimiento: n && este && existe(este) ? (este > hoy ? `19${este.slice(2)}` : este) : undefined,
  };
}

/** `frentes`: the front read more than once (different sizes); `reverso`: the back, read once. */
export function interpretarDocumento(frentes: readonly string[], reverso: string, numero: string, municipios: readonly Municipio[], hoy = new Date().toISOString().slice(0, 10)): LecturaDocumento {
  const lineas = `${frentes.join("\n")}\n${reverso}`.split("\n").map((l) => l.trim()).filter(Boolean);
  if (!numero || !lineas.some((l) => tieneNumero(l, numero))) return { coincide: false };

  const todo = sinTildes(lineas.join("\n"));
  const zona = zonaMecanica(lineas, hoy);
  // The yellow family prints the issue data on the back; a card with a machine-readable zone carries the name there.
  const nombre = zona.nombre ?? (/EXPEDICI/.test(sinTildes(reverso)) ? nombreDelFrente(frentes) : undefined);
  // The date sits on the line of its label or next to it (never the birth line); any reading that has it will do.
  const vecina = (i: number) => (/NACIMIENTO/.test(sinTildes(lineas[i] ?? "")) ? null : fecha(lineas[i]));
  const expedicion = lineas.flatMap((l, i) => (/EXPEDICI/.test(sinTildes(l)) ? [fecha(l) ?? vecina(i - 1) ?? vecina(i + 1)] : [])).find(Boolean);
  const nacimiento = lineas.filter((l) => /NACIMIENTO/.test(sinTildes(l))).map(fecha).find(Boolean);
  const lugar = expedicion ? municipio(expedicion.resto, municipios) : undefined;

  return {
    coincide: true,
    ...(/CEDULA DE EXTRANJERIA/.test(todo) ? { tipo_documento: "ce" as const } : /CEDULA DE CIUDADANIA/.test(todo) ? { tipo_documento: "cc" as const } : {}),
    ...(nombre ? { nombre_completo: normalizarNombre(nombre) } : {}),
    ...(nacimiento || zona.nacimiento ? { fecha_nacimiento: nacimiento?.iso ?? zona.nacimiento } : {}),
    ...(expedicion ? { fecha_expedicion: expedicion.iso } : {}),
    ...(lugar ? { lugar_expedicion: lugar } : {}),
  };
}
