import { beforeEach, describe, expect, it, vi } from "vitest";

// postulaciones.repo over an in-memory Firestore (no network): document number, signature and reopening of a validated one.
const { store } = vi.hoisted(() => ({ store: new Map<string, Record<string, unknown>>() }));
const BORRAR = vi.hoisted(() => Symbol("delete"));

vi.mock("firebase-admin/firestore", () => ({ FieldValue: { serverTimestamp: () => "ahora", delete: () => BORRAR, increment: (n: number) => n } }));
vi.mock("@/shared/firebase/admin", () => {
  let n = 0;
  type Datos = Record<string, unknown>;
  type Filtro = [string, string, unknown];
  const campo = (d: Datos, ruta: string) => ruta.split(".").reduce<unknown>((o, k) => (o as Datos | undefined)?.[k], d);
  const cumple = (d: Datos, [ruta, op, v]: Filtro) => {
    const x = campo(d, ruta);
    if (op === "==") return x === v;
    if (op === "in") return (v as unknown[]).includes(x);
    if (op === "array-contains") return Array.isArray(x) && x.includes(v);
    return Array.isArray(x) && x.some((y) => (v as unknown[]).includes(y));
  };
  const docRef = (path: string): unknown => ({
    path,
    id: path.split("/").pop(),
    get: async () => ({ id: path.split("/").pop(), exists: store.has(path), data: () => store.get(path) }),
    collection: (c: string) => colRef(`${path}/${c}`),
    set: async (v: Datos) => void store.set(path, v),
  });
  const colRef = (path: string, filtros: Filtro[] = [], tope = Infinity): unknown => ({
    doc: (id?: string) => docRef(`${path}/${id ?? `auto${n++}`}`),
    where: (a: string, b: string, c: unknown) => colRef(path, [...filtros, [a, b, c]], tope),
    limit: (n: number) => colRef(path, filtros, n),
    orderBy: () => colRef(path, filtros, tope),
    select: () => colRef(path, filtros, tope),
    get: async () => {
      const docs = [...store].filter(([k, d]) => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes("/") && filtros.every((f) => cumple(d, f))).slice(0, tope).map(([k, d]) => ({ id: k.split("/").pop(), data: () => d }));
      return { docs, empty: !docs.length };
    },
  });
  type Ref = { path: string; get: () => Promise<unknown> };
  const db = {
    collection: (c: string) => colRef(c),
    // Writes land together at the end, and only if nothing threw.
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const escrituras: (() => void)[] = [];
      const poner = (r: Ref, v: Datos) => {
        const d: Datos = { ...store.get(r.path) };
        for (const [k, x] of Object.entries(v)) if (x === BORRAR) delete d[k]; else d[k] = x;
        store.set(r.path, d);
      };
      const lectura = <T>(f: () => T) => { if (escrituras.length) throw new Error("read after write"); return f(); };
      const r = await fn({
        get: (x: Ref) => lectura(() => x.get()),
        getAll: (...xs: Ref[]) => lectura(() => Promise.all(xs.map((x) => x.get()))),
        set: (r: Ref, v: Datos) => void escrituras.push(() => void store.set(r.path, v)),
        update: (r: Ref, v: Datos) => void escrituras.push(() => poner(r, v)),
        create: (r: Ref, v: Datos) => { if (store.has(r.path)) throw new Error("ALREADY_EXISTS"); escrituras.push(() => void store.set(r.path, v)); },
      });
      escrituras.forEach((e) => e());
      return r;
    },
  };
  return { adminDb: () => db };
});
vi.mock("@/modules/auth/server/usuarios.repo", () => ({ obtenerUsuario: async () => ({ nombre: "Ana Funcionaria" }) }));
vi.mock("@/modules/ciudadano/server/ciudadanos.repo", () => ({ derivar: (t: string) => t }));
vi.mock("./config", () => ({ leerConfig: async () => ({}), refConfig: () => ({}) }));

import type { AdjuntoValidado } from "@/modules/documentos/server/adjuntos.repo";
import { COLECCION, COLECCION_VALIDACIONES, consultarPorDocumento, crearPostulacion, editarPostulacion, listarPostulaciones, postulacionIdDe, reabrirPostulacion, type Envio } from "./postulaciones.repo";

const actor = { uid: "u1", correo: "ana@example.com" };
const datos = (doc: string, integrantes: string[] = []) => ({ solicitante: { numero_documento: doc, nombre_completo: `Persona ${doc}` }, hogar: { integrantes: integrantes.map((numero_documento) => ({ numero_documento })) }, postulacion: {} }) as unknown as Envio["datos"];
const adjunto = (tipo: AdjuntoValidado["tipo"], texto = tipo as string): AdjuntoValidado => ({ tipo, mime: "image/png", datos: Buffer.from(texto) });
const envio = (doc: string, integrantes?: string[]): Envio => ({
  datos: datos(doc, integrantes), faltantes: [], consentimiento: { acepta_tratamiento: true, acepta_datos_sensibles: true, version: "1" }, firma: { metodo_firma: "dibujada", origen: "pantalla" },
  adjuntos: [adjunto("documento_frente"), adjunto("documento_reverso"), adjunto("firma")],
});
const edicion = (doc: string, extra: Partial<Envio> = {}) => ({ datos: datos(doc), faltantes: [], adjuntos: [], ...extra });
const leer = (id: string) => store.get(`${COLECCION}/${id}`)!;
const historial = (id: string) => [...store].filter(([k]) => k.startsWith(`${COLECCION}/${id}/historial/`)).map(([, v]) => v);

beforeEach(() => store.clear());

describe("editarPostulacion", () => {
  it("replaces the applicant's signature and photos when new ones come, and keeps them when they do not", async () => {
    const { id } = await crearPostulacion(envio("111"), actor);
    await editarPostulacion(id, edicion("111"), actor);
    expect(leer(id).firma).toEqual({ metodo_firma: "dibujada", origen: "pantalla" });
    expect(String(store.get(`${COLECCION}/${id}/adjuntos/firma`)!.datos)).toBe("firma");

    await editarPostulacion(id, edicion("111", { firma: { metodo_firma: "dibujada", origen: "imagen" }, adjuntos: [adjunto("firma", "nueva"), adjunto("documento_frente", "otro frente")] }), actor);
    expect(leer(id).firma).toEqual({ metodo_firma: "dibujada", origen: "imagen" });
    expect(String(store.get(`${COLECCION}/${id}/adjuntos/firma`)!.datos)).toBe("nueva");
    expect(String(store.get(`${COLECCION}/${id}/adjuntos/documento_frente`)!.datos)).toBe("otro frente");
    expect(String(store.get(`${COLECCION}/${id}/adjuntos/documento_reverso`)!.datos)).toBe("documento_reverso");
    expect(historial(id).at(-1)).toMatchObject({ tipo: "edicion", adjuntos: ["firma", "documento_frente"] });
  });

  it("changes the document number: the postulación is then found by the new one only", async () => {
    const { id, radicado } = await crearPostulacion(envio("111"), actor);
    await editarPostulacion(id, edicion("222"), actor);
    expect(await consultarPorDocumento("222")).toMatchObject({ existe: true, id, radicado });
    expect(await consultarPorDocumento("111")).toEqual({ existe: false });
    // The person who really holds the old number can apply, with a record of their own.
    const otra = await crearPostulacion(envio("111"), actor);
    expect(otra.id).not.toBe(id);
    expect(leer(id).solicitante).toMatchObject({ numero_documento: "222" });
    expect(await consultarPorDocumento("111")).toMatchObject({ existe: true, id: otra.id });
    // And the new number cannot be registered twice.
    await expect(crearPostulacion(envio("222"), actor)).rejects.toMatchObject({ status: 409, extra: { id, radicado } });
  });

  it("refuses a document number that is already in another postulación, as applicant or as member, and changes nothing", async () => {
    const { id } = await crearPostulacion(envio("111"), actor);
    await crearPostulacion(envio("222", ["333"]), actor);
    const antes = structuredClone(leer(id));
    for (const doc of ["222", "333"]) await expect(editarPostulacion(id, edicion(doc), actor)).rejects.toMatchObject({ status: 409 });
    expect(leer(id)).toEqual(antes);
  });

  it("sees the other household although the person is also listed in their own", async () => {
    const { id } = await crearPostulacion(envio("111", ["222"]), actor);
    store.set(`${COLECCION}/otra`, { ...leer(id), solicitante: { numero_documento: "444" }, documentos_integrantes: ["222"] });
    await expect(editarPostulacion(id, edicion("222"), actor)).rejects.toMatchObject({ status: 409 });
  });

  it("a member cannot be the applicant of another postulación, also when that one changed its number", async () => {
    const { id } = await crearPostulacion(envio("111"), actor);
    await editarPostulacion(id, edicion("222"), actor);
    await expect(crearPostulacion(envio("444", ["222"]), actor)).rejects.toMatchObject({ status: 409 });
    await expect(crearPostulacion(envio("444", ["111"]), actor)).resolves.toMatchObject({ id: postulacionIdDe("444") });
  });
});

describe("reabrirPostulacion", () => {
  const validada = async () => {
    const { id } = await crearPostulacion(envio("111"), actor);
    store.set(`${COLECCION}/${id}`, { ...leer(id), estado: "valido", validacion_codigo: "VAL-000001-AAAAAA", validado_en: "2026-12-01", validado_por_nombre: "Luis" });
    store.set(`${COLECCION_VALIDACIONES}/VAL-000001-AAAAAA`, { codigo_validacion: "VAL-000001-AAAAAA", postulacion_id: id, funcionario_nombre: "Luis" });
    return id;
  };

  it("a validated one is not edited until it is reopened", async () => {
    const id = await validada();
    await expect(editarPostulacion(id, edicion("111"), actor)).rejects.toMatchObject({ status: 409 });
  });

  it("returns it to not validated, keeps the validation marked as voided and logs who did it", async () => {
    const id = await validada();
    await reabrirPostulacion(id, actor);
    const d = leer(id);
    expect(d.estado).toBe("sin_validar");
    for (const k of ["validacion_codigo", "validado_en", "validado_por_nombre"]) expect(d).not.toHaveProperty(k);
    expect(store.get(`${COLECCION_VALIDACIONES}/VAL-000001-AAAAAA`)).toMatchObject({ funcionario_nombre: "Luis", anulada: true, anulada_por_uid: "u1", anulada_por_nombre: "Ana Funcionaria" });
    expect(historial(id).at(-1)).toMatchObject({ tipo: "reapertura", por_uid: "u1", codigo: "VAL-000001-AAAAAA" });
    await expect(editarPostulacion(id, edicion("111"), actor)).resolves.toBeUndefined();
  });

  it("refuses one that is not validated or does not exist, and writes nothing", async () => {
    const { id } = await crearPostulacion(envio("111"), actor);
    const antes = store.size;
    await expect(reabrirPostulacion(id, actor)).rejects.toMatchObject({ status: 409 });
    await expect(reabrirPostulacion("no-existe", actor)).rejects.toMatchObject({ status: 404 });
    expect(store.size).toBe(antes);
  });
});

describe("listarPostulaciones", () => {
  beforeEach(() => {
    store.clear();
    store.set(`${COLECCION}/a`, { radicado: "PSE-000001", estado: "valido", solicitante: { nombre_completo: "Luz María González Núñez", numero_documento: "30704845" } });
    store.set(`${COLECCION}/b`, { radicado: "PSE-000002", estado: "valido", solicitante: { nombre_completo: "Pedro Gomez", numero_documento: "AB12345" } });
  });
  const ids = async (q: string) => (await listarPostulaciones({ q })).map((f) => f.id);

  it("finds a name with or without accents, on either side and in any case", async () => {
    for (const q of ["GONZALEZ", "gonzález", "maria gonzalez", "NUNEZ", "  Luz   María "]) expect(await ids(q), q).toEqual(["a"]);
    expect(await ids("Gómez")).toEqual(["b"]);
  });

  it("still finds by document number, with or without dots, and by radicado", async () => {
    for (const q of ["30704845", "30.704.845", "pse-000001"]) expect(await ids(q), q).toEqual(["a"]);
    expect(await ids("ab123")).toEqual(["b"]);
    expect(await ids("")).toEqual(["a", "b"]);
    expect(await ids("nadie")).toEqual([]);
  });
});
