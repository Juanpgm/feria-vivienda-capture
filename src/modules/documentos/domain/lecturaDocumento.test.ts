import { describe, expect, it } from "vitest";
import { interpretarDocumento } from "./lecturaDocumento";

// Text shaped like what Tesseract returns for a yellow cédula; the person is invented. The front is read twice, at two
// sizes: the printed values come out in both, but the noise of the holograms changes, the small labels come and go,
// and the engine slips on capitals ("JoSE"), accents ("GÓMEZ"), spaces ("PEREZGOMEZ") and one digit of the number.
const FRENTE = [
  `Xx CEDULA DE CIUDADANIA ..
PEREZ GÓMEZ “* “_ f
Maria JoSE ” | '.< €
NOMBRES e l`,
  `Z CEDULA DE CIUDADANIA.
| o 12345678906 -—  - MET
 PEREZGOMEZ  . di
MARIA JOSE a. E y
FIRMA`,
];
const REVERSO = `2 MO E * ZN FECHA DE NACIMIENTO 25-MAY-1994
EE fi de __ BOGOTA D.C
— * UN (CUNDINAMARCA)
e dy LUGAR DE NACIMIENTO
| a AR 31-MAY-2012 IBAGUE Aa
FECHA Y LUGAR DE EXPEDICIÓN Vidy Y`;
const MUNICIPIOS = [
  { codigo: "73001", nombre: "Ibagué", departamento: "Tolima" },
  { codigo: "11001", nombre: "Bogotá, D.C.", departamento: "Bogotá, D.C." },
  { codigo: "76001", nombre: "Santiago de Cali", departamento: "Valle del Cauca" },
  { codigo: "18029", nombre: "Albania", departamento: "Caquetá" },
  { codigo: "44035", nombre: "Albania", departamento: "La Guajira" },
];
const leer = (frente = FRENTE, reverso = REVERSO, numero = "1234567890") => interpretarDocumento(frente, reverso, numero, MUNICIPIOS);

describe("interpretarDocumento", () => {
  it("reads type, name, birth date, issue date and issue place of a yellow cédula", () => {
    expect(leer()).toEqual({
      coincide: true,
      tipo_documento: "cc",
      nombre_completo: "Maria Jose Perez Gomez",
      fecha_nacimiento: "1994-05-25",
      fecha_expedicion: "2012-05-31",
      lugar_expedicion: "73001",
    });
  });

  it("returns nothing but the mismatch when the number of the postulación is not in the photos", () => {
    expect(leer(FRENTE, REVERSO, "9988776655")).toEqual({ coincide: false });
  });

  it("finds the number with one digit read wrong, missing or extra, and not with two", () => {
    const con = (leido: string) => leer([`CEDULA DE CIUDADANIA\n| eo ${leido} — MENU`], "", "1234567890").coincide;
    expect([con("14234567890"), con("1.234.567.89"), con("1.234.567.899")]).toEqual([true, true, true]);
    expect(con("1.234.567.988")).toBe(false);
    // A number with letters (cédula de extranjería) must be read exactly.
    expect(leer(["No. AB12345"], "", "AB12346").coincide).toBe(false);
  });

  it("leaves the issue place out when the municipality is unknown or shared by several departments", () => {
    const { lugar_expedicion: albania, ...resto } = leer(FRENTE, REVERSO.replace("IBAGUE", "ALBANIA"));
    expect(albania).toBeUndefined();
    expect(resto.fecha_expedicion).toBe("2012-05-31");
    expect(leer(FRENTE, REVERSO.replace("IBAGUE", "XYZQ")).lugar_expedicion).toBeUndefined();
  });

  it("matches a municipality printed with dots and no accents", () => {
    expect(leer(FRENTE, REVERSO.replace("IBAGUE", "BOGOTA D.C")).lugar_expedicion).toBe("11001");
  });

  it("knows Cali by the name the cards print", () => {
    expect(leer(FRENTE, REVERSO.replace("IBAGUE", "CALI")).lugar_expedicion).toBe("76001");
  });

  it("drops a date that does not exist instead of filling it", () => {
    const leido = leer(FRENTE, REVERSO.replace("31-MAY-2012", "31-FEB-2012"));
    expect(leido.fecha_expedicion).toBeUndefined();
    expect(leido.fecha_nacimiento).toBe("1994-05-25");
  });

  it("does not take a label read with a wrong letter for a name", () => {
    const frente = FRENTE.map((f) => f.replace("PEREZ", "APELLIDCS\nPEREZ"));
    expect(leer(frente).nombre_completo).toBe("Maria Jose Perez Gomez");
  });

  it("leaves out each field it cannot find instead of guessing", () => {
    expect(leer(["NUMERO 1.234.567.890"], "sin texto útil")).toEqual({ coincide: true });
  });

  it("does not build a name from words only one of the two readings of the front has", () => {
    expect(leer([FRENTE[0], "CEDULA DE CIUDADANIA\n1.234.567.890\nXYZ ABCD\nQWE RTYU"]).nombre_completo).toBeUndefined();
  });

  it("keeps the particles and the Ñ of a name, and drops short noise around it", () => {
    const frente = ["CEDULA DE CIUDADANIA\n1.234.567.890\nDE LA PEÑA\nANA LUZ", "CEDULA DE CIUDADANIA\nKK DE LA PEÑA di\nANA LUZ ZZ"];
    expect(leer(frente).nombre_completo).toBe("Ana Luz De La Peña");
  });

  it("takes the issue data from any reading that has it", () => {
    const sinFecha = "CEA omaYeonae f\nFECHA Y LUGAR DE EXPEDICIÓN Vid";
    expect(leer(FRENTE, `${sinFecha}\n${REVERSO}`)).toMatchObject({ fecha_expedicion: "2012-05-31", lugar_expedicion: "73001" });
  });

  it("reads name and birth date from the machine-readable zone of a cédula digital", () => {
    const reverso = `ICCOL0123456784<<<<<<<<<<<<<<<\n9405251F3505250COL1234567890<8\nPEREZ<GOMEZ<<MARIA<JOSE<<<<<<<`;
    expect(leer(["NUIP 1.234.567.890\nPEREZ GOMEZ\nMARIA JOSE"], reverso)).toEqual({ coincide: true, nombre_completo: "Maria Jose Perez Gomez", fecha_nacimiento: "1994-05-25" });
  });

  it("recognizes a cédula de extranjería by its title", () => {
    expect(leer(["CÉDULA DE EXTRANJERÍA\nNo. 1234567890"], "").tipo_documento).toBe("ce");
  });
});
