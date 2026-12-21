import { describe, expect, it } from "vitest";
import { aValores, migrarBorrador, valoresIniciales } from "./formulario";

describe("a name held in two fields (records and device drafts from before the single name field)", () => {
  it("a stored record is edited with its full name in the single field", () => {
    const v = aValores({
      solicitante: { nombres: "Ana María", apellidos: "Pérez Gómez", nombre_completo: "Ana María Pérez Gómez", numero_documento: "1144555666" },
      hogar: { integrantes: [] },
      postulacion: { modalidad: "1", obligacion: null, proyecto: null, fuentes: [], recursos: {} },
    });
    expect(v.solicitante.nombre_completo).toBe("Ana María Pérez Gómez");
    expect(v.solicitante).not.toHaveProperty("nombres");
  });
  it("a draft with first names and surnames is migrated to the single field, and a new one is left alone", () => {
    const viejo = valoresIniciales("1144555666") as { solicitante: Record<string, unknown> };
    viejo.solicitante = { ...viejo.solicitante, nombres: "Ana", apellidos: "Pérez" };
    delete viejo.solicitante.nombre_completo;
    const m = migrarBorrador(viejo as never);
    expect(m.solicitante.nombre_completo).toBe("Ana Pérez");
    expect(m.solicitante).not.toHaveProperty("nombres");
    expect(m.solicitante).not.toHaveProperty("apellidos");
    const nuevo = { ...valoresIniciales("1"), solicitante: { ...valoresIniciales("1").solicitante, nombre_completo: "Luis Roa" } };
    expect(migrarBorrador(nuevo).solicitante.nombre_completo).toBe("Luis Roa");
  });
});
