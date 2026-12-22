import { writeFile } from "node:fs/promises";
import { PDFDocument, StandardFonts } from "pdf-lib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { armarDatos } from "../domain/armar";
import { celda } from "../domain/formatoPdf";
import { ajustar, imagenPdf, pdfPostulacion, soloFirma } from "./pdfPostulacion";

describe("ajustar", async () => {
  const fuente = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
  const ancho = (s: string, t: number) => fuente.widthOfTextAtSize(s, t);

  it("keeps a text that fits on one line at its size", () => {
    expect(ajustar("CC", fuente, 7, 40, 10)).toEqual({ lineas: ["CC"], tam: 7 });
  });

  it("wraps several condition codes of a member in their cell instead of cutting them", () => {
    const n = celda("N22");
    const r = ajustar("8,5,4,23", fuente, 5.5, n.w, n.h);
    expect(r.lineas.join("")).toBe("8,5,4,23");
    expect(r.lineas.length).toBe(2);
    expect(r.tam).toBeGreaterThanOrEqual(4);
    expect(r.lineas.length * r.tam * 1.1).toBeLessThanOrEqual(n.h);
    for (const l of r.lineas) expect(ancho(l, r.tam)).toBeLessThanOrEqual(n.w);
  });

  it("cuts with an ellipsis only what cannot fit even wrapped, and never overflows", () => {
    const r = ajustar("Supercalifragilisticoespialidoso", fuente, 7, 20, 6);
    expect(r.lineas).toHaveLength(1);
    expect(r.lineas[0].endsWith("…")).toBe(true);
    expect(ancho(r.lineas[0], r.tam)).toBeLessThanOrEqual(20);
  });
});

// A 1x1 PNG: enough to prove signatures are embedded.
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64"));

describe("imagenPdf", () => {
  it("embeds a JPEG that sits in the middle of a shared buffer, as Node gives the small files it downloads", async () => {
    // Start of image + frame header of a 2x1 picture: what the library reads to embed it.
    const jpeg = [0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 1, 0, 2, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9];
    const datos = Buffer.from([...Array(16).fill(0), ...jpeg]).subarray(16);
    const imagen = await imagenPdf(await PDFDocument.create(), { mime: "image/jpeg", datos });
    expect([imagen?.width, imagen?.height]).toEqual([2, 1]);
  });
});

describe("soloFirma (signatures kept as the photo of the whole sheet)", () => {
  const hoja = (trazo: string) =>
    sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="225" height="300"><rect width="225" height="300" fill="#bdb8ab"/>${trazo}</svg>`)).jpeg().toBuffer();

  it("prints the signature alone instead of a sheet reduced to a stamp", async () => {
    const datos = await hoja('<path d="M20 150 L50 125 L70 165 L100 130 L130 160 L170 140" fill="none" stroke="#222" stroke-width="2"/>');
    const r = await soloFirma({ mime: "image/jpeg", datos });
    const { width, height } = await sharp(r.datos).metadata();
    expect(r.mime).toBe("image/png");
    expect(width! / height!).toBeGreaterThan(3);
  });

  it("keeps the photo as it is when no signature is found or it cannot be read", async () => {
    const vacia = { mime: "image/jpeg", datos: await hoja("") };
    expect(await soloFirma(vacia)).toBe(vacia);
    const rota = { mime: "image/jpeg", datos: Buffer.from("no") };
    expect(await soloFirma(rota)).toBe(rota);
  });
});

describe("pdfPostulacion", () => {
  it("returns the 4 pages of the format with the values drawn, even with characters outside WinAnsi", async () => {
    const r = armarDatos({
      solicitante: {
        nombre_completo: "ana ŝofía pérez", tipo_documento: "cc", numero_documento: "1144555666", fecha_nacimiento: "1985-03-15", telefono: "3001234567",
        condiciones_especiales: ["ninguna"], lugar_expedicion: "76001", fecha_expedicion: "2003-04-01", lugar_nacimiento: "76001", ingreso_mensual: "1300000",
        genero: "otro", genero_otro: "no binario", ocupacion: "empleado", empresa: "Empresa de nombre muy largo que no cabe en la celda S.A.S.", telefono_empresa: "6023334455",
        direccion: "calle 12 # 5-20", codigo_division: "19", id_barrio_vereda: "1912", estrato: "4", anios_residencia: "20", correo: "ana@correo.com",
        notificacion_electronica: "si", caja_compensacion: "si", caja_cual: "Comfandi", sisben: "no",
      },
      hogar: { integrantes: [] },
      postulacion: {
        modalidad: "10", entidad_acreedora: "fev", numero_obligacion: "123", programa_obligacion: "Potrero Grande", saldo_adeudado: "2500000",
        estado_obligacion: "en_mora", autoriza_giro: true, fuentes: [], recursos: {},
      },
    });
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    const validacion = { codigo_validacion: "VAL-000001-ABCDEF", funcionario_nombre: "Pedro Funcionario", validado_en: "2026-11-21T10:30:00.000-05:00", folios_anexos: 3 };
    const pdf = await pdfPostulacion({ ...r.datos, radicado: "PSE-000001", validacion }, { solicitante: { mime: "image/png", datos: PNG }, funcionario: { mime: "image/webp", datos: PNG } });
    if (process.env.PDF_SALIDA) await writeFile(process.env.PDF_SALIDA, pdf);
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(4);
    expect(doc.getTitle()).toBe("Postulación PSE-000001");
  });
});
