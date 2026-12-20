import { describe, expect, it } from "vitest";
import { CARGA_SEGUNDOS, firmarAcceso, firmarCarga, vencimiento, verificarAcceso, verificarCarga } from "./accesoQr";

const clave = Buffer.from("clave-de-prueba");
const ahora = Date.UTC(2026, 10, 19, 15, 0, 0); // 10:00 in Bogota

describe("código de acceso del QR", () => {
  it("accepts a code of the current series before it expires", () => {
    const t = firmarAcceso(clave, 3, vencimiento(1, ahora));
    expect(verificarAcceso(clave, t, 3, ahora)).toMatchObject({ ok: true });
  });
  it("rejects an expired code (a shared photo stops working)", () => {
    const t = firmarAcceso(clave, 3, vencimiento(1, ahora));
    expect(verificarAcceso(clave, t, 3, ahora + 2 * 24 * 3600_000)).toEqual({ ok: false, motivo: "vencido" });
  });
  it("rejects a code of a voided series", () => {
    const t = firmarAcceso(clave, 3, vencimiento(7, ahora));
    expect(verificarAcceso(clave, t, 4, ahora)).toEqual({ ok: false, motivo: "anulado" });
  });
  it("rejects forged, tampered or missing codes", () => {
    const t = firmarAcceso(clave, 3, vencimiento(7, ahora));
    const [exp, v, f] = t.split(".");
    expect(verificarAcceso(clave, `${Number(exp) + 86400}.${v}.${f}`, 3, ahora)).toEqual({ ok: false, motivo: "invalido" });
    expect(verificarAcceso(Buffer.from("otra"), t, 3, ahora)).toEqual({ ok: false, motivo: "invalido" });
    expect(verificarAcceso(clave, undefined, 3, ahora)).toEqual({ ok: false, motivo: "invalido" });
  });
  it("expires at the end of the last day in Bogota", () => {
    expect(new Date(vencimiento(1, ahora) * 1000).toISOString()).toBe("2026-11-20T04:59:59.000Z"); // 19 Nov 23:59:59 Bogota
    expect(new Date(vencimiento(7, ahora) * 1000).toISOString()).toBe("2026-11-26T04:59:59.000Z");
  });
});

describe("permiso de carga del ciudadano", () => {
  const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  it("works for its own postulación during one hour", () => {
    const { token, exp } = firmarCarga(clave, A, ahora);
    expect(exp).toBe(Math.floor(ahora / 1000) + CARGA_SEGUNDOS);
    expect(verificarCarga(clave, token, A, ahora + 59 * 60_000)).toBe("ok");
  });
  it("is useless for another postulación", () => {
    expect(verificarCarga(clave, firmarCarga(clave, A, ahora).token, B, ahora)).toBe("invalido");
  });
  it("expires", () => {
    expect(verificarCarga(clave, firmarCarga(clave, A, ahora).token, A, ahora + 61 * 60_000)).toBe("vencido");
  });
  it("rejects forged, tampered or missing permissions", () => {
    const { token } = firmarCarga(clave, A, ahora);
    const tardio = `${Number(token.split(".")[0]) + 9999}.${token.split(".")[1]}`;
    for (const t of [undefined, null, "", "x", tardio, firmarCarga(Buffer.from("otra"), A, ahora).token]) expect(verificarCarga(clave, t, A, ahora)).toBe("invalido");
  });
});
