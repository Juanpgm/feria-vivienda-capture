import { describe, expect, it } from "vitest";
import { etiquetasLeidas, inclinacion, interpretarDocumento, type Pasada } from "./lecturaDocumento";

/**
 * A reading of a card, drawn as text: each character is 2 % of the width and each line 6 %, so a word keeps its place
 * from one reading to the next as it does in a photo. `giro`: how much every line falls, per unit of width.
 */
const pasada = (texto: string, confianza = 90, giro = 0): Pasada =>
  texto.split("\n").flatMap((linea, i) => {
    const palabras = [...linea.matchAll(/\S+/g)].map((m) => {
      const [x0, x1] = [m.index * 0.02, (m.index + m[0].length) * 0.02];
      const y = i * 0.06 + ((x0 + x1) / 2) * giro;
      return { texto: m[0], confianza, x0, x1, y0: y, y1: y + 0.035 };
    });
    return palabras.length ? [palabras] : [];
  });

// The person is invented. Shaped like what Tesseract returns for each kind of card.
const FRENTE = `
CEDULA DE CIUDADANIA
NUMERO 1.234.567.890
PEREZ GOMEZ
APELLIDOS
MARIA JOSE
NOMBRES`;
const REVERSO = `FECHA DE NACIMIENTO 25-MAY-1994
BOGOTA D.C
(CUNDINAMARCA)
LUGAR DE NACIMIENTO
1.60 O+ F
ESTATURA
31-MAY-2012 IBAGUE
FECHA Y LUGAR DE EXPEDICION`;
const DIGITAL = `REPUBLICA DE COLOMBIA
CEDULA DE CIUDADANIA NUIP 1.234.567.890
APELLIDOS
PEREZ GOMEZ
NOMBRES
MARIA JOSE
NACIONALIDAD ESTATURA SEXO
COL 1.60 F
FECHA DE NACIMIENTO
25 MAY 1994
LUGAR DE NACIMIENTO
BOGOTA D.C
FECHA Y LUGAR DE EXPEDICION
31 MAY 2012, IBAGUE
FECHA DE EXPIRACION
30 MAY 2032`;
const EXTRANJERIA = `REPUBLICA DE COLOMBIA
CEDULA DE EXTRANJERIA
RESIDENTE NO. 1234567890
APELLIDOS: PEREZ GOMEZ
NOMBRES: MARIA JOSE
NACIONALIDAD: PERU
FECHA DE NACIMIENTO: 1994/05/25
EXPEDICION 2012/05/31 VENCIMIENTO 2032/05/31`;
const MUNICIPIOS = [
  { codigo: "73001", nombre: "Ibagué", departamento: "Tolima" },
  { codigo: "11001", nombre: "Bogotá, D.C.", departamento: "Bogotá, D.C." },
  { codigo: "76001", nombre: "Santiago de Cali", departamento: "Valle del Cauca" },
  { codigo: "18029", nombre: "Albania", departamento: "Caquetá" },
  { codigo: "44035", nombre: "Albania", departamento: "La Guajira" },
];
/** Each string is one reading of that side. */
const leer = (frentes: string[] = [FRENTE, FRENTE], reversos: string[] = [REVERSO, REVERSO], numero = "1234567890") =>
  interpretarDocumento(frentes.map((t) => pasada(t)), reversos.map((t) => pasada(t)), numero, MUNICIPIOS, "2026-12-21");
const conReverso = (de: string, a: string) => leer(undefined, [REVERSO.replace(de, a), REVERSO.replace(de, a)]);
const TODO = { coincide: true, tipo_documento: "cc", nombre_completo: "Maria Jose Perez Gomez", fecha_nacimiento: "1994-05-25", fecha_expedicion: "2012-05-31", lugar_expedicion: "73001" };

describe("each kind of card", () => {
  it("reads every field of a yellow cédula", () => expect(leer()).toEqual(TODO));

  it("reads every field of a cédula digital from its front, and never takes the expiry date", () => {
    expect(leer([DIGITAL, DIGITAL], [""])).toEqual(TODO);
  });

  it("reads a cédula de extranjería, with values beside their labels and numeric dates", () => {
    expect(leer([EXTRANJERIA, EXTRANJERIA], [""])).toEqual({ coincide: true, tipo_documento: "ce", nombre_completo: "Maria Jose Perez Gomez", fecha_nacimiento: "1994-05-25", fecha_expedicion: "2012-05-31" });
  });

  it("falls back to the machine-readable zone when the front gives no name nor birth date", () => {
    const reverso = "ICCOL0123456784<<<<<<<<<<<<<<<\n9405251F3505250COL1234567890<8\nPEREZ<GOMEZ<<MARIA<JOSE<<<<<<<";
    expect(leer(["NUIP 1.234.567.890"], [reverso])).toMatchObject({ coincide: true, nombre_completo: "Maria Jose Perez Gomez", fecha_nacimiento: "1994-05-25" });
  });
});

describe("bad photos", () => {
  it("keeps the spelling most readings agree on", () => {
    const mala = FRENTE.replace("GOMEZ", "GQMEZ").replace("MARIA", "MARLA");
    expect(leer([FRENTE, mala, FRENTE, FRENTE.replace("JOSE", "J0SE")]).nombre_completo).toBe("Maria Jose Perez Gomez");
    expect(leer(undefined, [REVERSO, REVERSO.replace("25-MAY", "26-MAY"), REVERSO]).fecha_nacimiento).toBe("1994-05-25");
  });

  it("completes one reading with another: each field may be legible in a different one", () => {
    const [arriba, abajo] = [REVERSO.split("\n").slice(0, 5).join("\n"), "\n\n\n\n" + REVERSO.split("\n").slice(4).join("\n")];
    expect(leer(undefined, [arriba, abajo])).toEqual(TODO);
  });

  it("leaves the name empty when two spellings are as likely", () => {
    const otra = FRENTE.replace("PEREZ", "PERES");
    expect(leer([FRENTE, otra, FRENTE, otra]).nombre_completo).toBeUndefined();
  });

  it("leaves the name empty when a word of it is there but cannot be told", () => {
    const con = (w: string) => FRENTE.replace("PEREZ GOMEZ", `PEREZ ${w}`);
    expect(leer([con("GOMEZ"), con("CQWEZ"), con("GDNFZ"), con("BOWLZ")]).nombre_completo).toBeUndefined();
  });

  it("does not build a name from words only one reading has", () => {
    expect(leer([FRENTE, "\nCEDULA DE CIUDADANIA\n1.234.567.890\nXYZKW ABCDF\n\nQWEPL RTYUV"]).nombre_completo).toBeUndefined();
  });

  it("splits two words one of the readings glued", () => {
    expect(leer([FRENTE, FRENTE.replace("PEREZ GOMEZ", "PEREZGOMEZ"), FRENTE]).nombre_completo).toBe("Maria Jose Perez Gomez");
  });

  it("keeps the particles and the Ñ of a name", () => {
    const frente = FRENTE.replace("PEREZ GOMEZ", "DE LA PEÑA");
    expect(leer([frente, frente]).nombre_completo).toBe("Maria Jose De La Peña");
  });

  it("does not take a label read with a wrong letter for a name", () => {
    const frente = FRENTE.replace("APELLIDOS", "APELLIDCS").replace("CIUDADANIA", "CIUDAOANIA");
    expect(leer([frente, frente]).nombre_completo).toBe("Maria Jose Perez Gomez");
  });

  it("reads a date with letters in place of digits and a digit in the month", () => {
    expect(conReverso("31-MAY-2012", "3I-D1C-2O12").fecha_expedicion).toBe("2012-12-31");
    // MAR or MAY: not told apart, not filled.
    expect(conReverso("31-MAY-2012", "31-MAV-2012").fecha_expedicion).toBeUndefined();
    expect(conReverso("25-MAY-1994", "25-0CT-1994").fecha_nacimiento).toBe("1994-10-25");
  });

  it("drops an impossible date and keeps the rest of the reading", () => {
    for (const mala of ["31-FEB-2012", "99-MAY-2012"]) {
      const { fecha_expedicion, fecha_nacimiento } = conReverso("31-MAY-2012", mala);
      expect([fecha_expedicion, fecha_nacimiento]).toEqual([undefined, "1994-05-25"]);
    }
  });

  it("tells birth from issue by their years when the labels are not legible", () => {
    const sinRotulos = "XX 25-MAY-1994\n\n\n\n1.60 ESTATURA\n\n31-MAY-2012 IBAGUE";
    expect(leer(undefined, [sinRotulos, sinRotulos])).toMatchObject({ fecha_nacimiento: "1994-05-25", fecha_expedicion: "2012-05-31" });
  });

  it("leaves out each field it cannot find instead of guessing", () => {
    expect(leer(["NUMERO 1.234.567.890"], ["sin texto útil"])).toEqual({ coincide: true });
  });
});

describe("whose document it is", () => {
  const numero = (leido: string) => leer([`CEDULA DE CIUDADANIA\n| eo ${leido} — MENU`], [""]).coincide;

  it("finds the number with one digit read wrong, missing or extra, and not with two", () => {
    expect([numero("14234567890"), numero("1.234.567.89"), numero("1.234.567.899"), numero("I.234.S67.890")]).toEqual([true, true, true, true]);
    expect(numero("1.234.567.988")).toBe(false);
    // A number with letters must be read exactly.
    expect(leer(["No. AB12345"], [""], "AB12346").coincide).toBe(false);
  });

  it("returns nothing but the mismatch when another number is in plain view", () => {
    expect(leer(undefined, undefined, "9988776655")).toEqual({ coincide: false });
  });

  it("still proposes what it read when the number is not legible, without vouching for the document", () => {
    const sinNumero = FRENTE.replace("1.234.567.890", "1.2");
    expect(leer([sinNumero, sinNumero])).toEqual({ ...TODO, coincide: false });
  });
});

describe("issue place", () => {
  it("leaves it out when the municipality is unknown or shared by several departments", () => {
    expect(conReverso("IBAGUE", "ALBANIA")).toEqual({ ...TODO, lugar_expedicion: undefined });
    expect(conReverso("IBAGUE", "XYZQ").lugar_expedicion).toBeUndefined();
  });

  it("matches it with dots, no accents, a wrong letter or the short name the cards print", () => {
    expect(["BOGOTA D.C", "IBAGUF", "CALI"].map((l) => conReverso("IBAGUE", l).lugar_expedicion)).toEqual(["11001", "73001", "76001"]);
  });
});

describe("how the photo is placed", () => {
  it("counts the labels it recognizes, more in the right orientation", () => {
    expect(etiquetasLeidas(pasada(FRENTE))).toBeGreaterThan(3);
    expect(etiquetasLeidas(pasada("VINVGVGNIO 30 VINQ3J\n068 L9S"))).toBe(0);
  });

  it("measures how much the lines are tilted, and nothing with too few of them", () => {
    expect(inclinacion(pasada(REVERSO, 90, 0.1))).toBeCloseTo(Math.atan(0.1), 2);
    expect(inclinacion(pasada("FECHA DE NACIMIENTO", 90, 0.1))).toBe(0);
  });
});
