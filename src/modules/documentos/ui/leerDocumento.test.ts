import { afterEach, expect, it, vi } from "vitest";
import { leerDocumento } from "./leerDocumento";

// An engine that never answers, as on a device too slow or without connection to fetch it.
vi.mock("tesseract.js", () => ({ createWorker: () => new Promise(() => {}) }));

afterEach(() => vi.useRealTimers());

it("gives up after 45 seconds so the person can type the data", async () => {
  vi.useFakeTimers();
  const lectura = leerDocumento(new Blob(), new Blob(), "1234567890");
  const resultado = expect(lectura).rejects.toThrow("timeout");
  await vi.advanceTimersByTimeAsync(45_000);
  await resultado;
});
