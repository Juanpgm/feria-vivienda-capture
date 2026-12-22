import { beforeEach, describe, expect, it, vi } from "vitest";

// In-memory double of the users collection; nothing touches a real project.
/* eslint-disable @typescript-eslint/no-explicit-any */
const store = new Map<string, Record<string, any>>();
const DELETE = Symbol("delete");

vi.mock("firebase-admin/firestore", () => ({
  FieldValue: { serverTimestamp: () => "TS", delete: () => DELETE },
}));
const docRef = (path: string): any => ({
  path,
  get: async () => ({ exists: store.has(path), data: () => store.get(path) }),
  update: async (d: Record<string, any>) => {
    const next = { ...store.get(path) };
    for (const [k, v] of Object.entries(d)) {
      if (v === DELETE) delete next[k];
      else next[k] = v;
    }
    store.set(path, next);
  },
  collection: (n: string) => ({ add: async (d: Record<string, any>) => void store.set(`${path}/${n}/${store.size}`, d) }),
});
vi.mock("@/shared/firebase/admin", () => ({
  adminDb: () => ({
    collection: (c: string) => ({
      limit: () => ({ get: async () => ({ docs: [...store].filter(([k]) => k.split("/").length === 2 && k.startsWith(`${c}/`)).map(([k, v]) => ({ id: k.split("/")[1], data: () => v })) }) }),
      doc: (id: string) => docRef(`${c}/${id}`), add: async (d: Record<string, any>) => void store.set(`${c}/${store.size}`, d),
    }),
    batch: () => {
      const rutas: string[] = [];
      const lote = { delete: (r: { path: string }) => (rutas.push(r.path), lote), commit: async () => rutas.forEach((r) => store.delete(r)) };
      return lote;
    },
  }),
}));

import { aprobarUsuario, auditarEliminacion, borrarUsuario, estadoDe, listarUsuarios, rechazarUsuario } from "./usuarios.repo";

const pendiente = { correo: "p@x.co", nombre: "Pat", rol: "usuario", esta_aprobado: false, estado: "pendiente" };
const actor = { uid: "adm", correo: "adm@cali.gov.co" };
const auditorias = () =>
  [...store.entries()].filter(([k]) => k.startsWith("usuarios/u1/auditoria/")).map(([, v]) => v);

describe("rechazarUsuario / aprobarUsuario transitions", () => {
  beforeEach(() => {
    store.clear();
    store.set("usuarios/u1", { ...pendiente });
  });

  it("pending -> rejected: records who, when, motivo, and one audit entry", async () => {
    expect(await rechazarUsuario("u1", actor, "  Sin vínculo con la Alcaldía  ")).toBe("rechazado");
    expect(store.get("usuarios/u1")).toMatchObject({
      esta_aprobado: false,
      estado: "rechazado",
      rechazado_en: "TS",
      rechazado_por_uid: "adm",
      rechazado_por_correo: "adm@cali.gov.co",
      motivo: "Sin vínculo con la Alcaldía",
    });
    expect(auditorias()).toEqual([
      expect.objectContaining({ accion: "rechazado", id_usuario_actor: "adm", motivo: "Sin vínculo con la Alcaldía" }),
    ]);
  });

  it("motivo is optional: stored as null", async () => {
    await rechazarUsuario("u1", actor, "   ");
    expect(store.get("usuarios/u1")?.motivo).toBeNull();
    expect(auditorias()[0]).not.toHaveProperty("motivo");
  });

  it("idempotent: a second rejection changes nothing and adds no audit entry", async () => {
    await rechazarUsuario("u1", actor, "uno");
    const antes = structuredClone(store.get("usuarios/u1"));
    expect(await rechazarUsuario("u1", { uid: "otro", correo: "o@x.co" }, "dos")).toBe("ya_rechazado");
    expect(store.get("usuarios/u1")).toEqual(antes);
    expect(auditorias()).toHaveLength(1);
  });

  it("never touches approved or missing users", async () => {
    store.set("usuarios/u1", { ...pendiente, esta_aprobado: true, estado: "aprobado" });
    expect(await rechazarUsuario("u1", actor)).toBe("aprobado");
    expect(store.get("usuarios/u1")?.estado).toBe("aprobado");
    expect(await rechazarUsuario("nadie", actor)).toBe("no_existe");
  });

  it("rejected -> approved clears the rejection fields and audits both steps", async () => {
    await rechazarUsuario("u1", actor, "motivo");
    await aprobarUsuario("u1", "usuario", "sup");
    const doc = store.get("usuarios/u1")!;
    expect(doc).toMatchObject({ esta_aprobado: true, estado: "aprobado", id_usuario_aprobador: "sup" });
    for (const k of ["rechazado_en", "rechazado_por_uid", "rechazado_por_correo", "motivo"]) {
      expect(doc).not.toHaveProperty(k);
    }
    expect(auditorias().map((a) => a.accion)).toEqual(["rechazado", "aprobado"]);
  });
});

describe("estadoDe", () => {
  it("derives the state, including legacy docs without `estado`", () => {
    expect(estadoDe({ esta_aprobado: true })).toBe("aprobado");
    expect(estadoDe({ esta_aprobado: false })).toBe("pendiente");
    expect(estadoDe({ esta_aprobado: false, estado: "rechazado" })).toBe("rechazado");
    expect(estadoDe({ esta_aprobado: true, estado: "rechazado" })).toBe("aprobado"); // approval wins
  });
});

describe("deleting an account", () => {
  it("the list of users still loads when an upload in flight left a nameless document behind", async () => {
    store.clear();
    store.set("usuarios/u1", { firma_key: "inspectores/u1/firma.png" });
    store.set("usuarios/u2", { ...pendiente });
    expect((await listarUsuarios("superadmin")).map((u) => u.nombre)).toEqual(["Pat"]);
  });

  it("removes the account and its role request, and keeps its history, the other accounts and who deleted it", async () => {
    store.clear();
    const u = { ...pendiente, rol: "usuario" as const, proveedor: "password" as const, esta_aprobado: true, estado: "aprobado" as const };
    for (const k of ["usuarios/u1", "usuarios/u2", "solicitudes_rol/u1", "solicitudes_rol/u2", "usuarios/u1/auditoria/0"]) store.set(k, { ...u });
    await auditarEliminacion("u1", u, actor, "Cuenta de prueba");
    await borrarUsuario("u1");
    const borrados = [...store].filter(([k]) => k.startsWith("auditoria_borrado_usuarios/")).map(([, v]) => v);
    expect(borrados).toEqual([{ usuario_uid: "u1", nombre: "Pat", correo: "p@x.co", rol: "usuario", motivo: "Cuenta de prueba", por_uid: "adm", por_correo: "adm@cali.gov.co", en: "TS" }]);
    expect([...store.keys()].filter((k) => !k.startsWith("auditoria_borrado")).sort()).toEqual(["solicitudes_rol/u2", "usuarios/u1/auditoria/0", "usuarios/u2"]);
  });
});
