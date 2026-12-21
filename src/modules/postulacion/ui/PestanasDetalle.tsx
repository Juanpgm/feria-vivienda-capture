"use client";

// The detail of a postulación in two tabs, so the data and the documents are read apart. Both panels stay mounted
// (the documents load once); a link to #documentos (a missing document), clicked or typed in the address, opens that tab.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { enfocarCampo } from "./PorCompletar";

const PESTANAS = [
  { id: "datos", titulo: "Datos del postulante" },
  { id: "documentos", titulo: "Documentos aportados" },
] as const;
type Id = (typeof PESTANAS)[number]["id"];

export function PestanasDetalle({ datos, documentos }: { datos: ReactNode; documentos: ReactNode }) {
  const [activa, setActiva] = useState<Id>("datos");
  const botones = useRef<Record<Id, HTMLButtonElement | null>>({ datos: null, documentos: null });

  useEffect(() => {
    const segunHash = () => {
      if (window.location.hash.startsWith("#documentos")) abrir(window.location.hash);
    };
    // "#documentos" opens the tab; "#documentos.<requirement>" also goes to that requirement of the list.
    const abrir = (hash: string) => {
      setActiva("documentos");
      if (hash.includes(".")) enfocarCampo(decodeURIComponent(hash.slice(1)));
    };
    segunHash();
    // next/link goes to a hash with pushState, which fires no hashchange: the click on the link opens the tab too.
    const alHacerClic = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest('a[href^="#documentos"]');
      if (a) abrir(a.getAttribute("href")!);
    };
    window.addEventListener("hashchange", segunHash);
    document.addEventListener("click", alHacerClic);
    return () => {
      window.removeEventListener("hashchange", segunHash);
      document.removeEventListener("click", alHacerClic);
    };
  }, []);

  // Arrow keys move between the tabs, as in the ARIA tabs pattern.
  function teclas(e: KeyboardEvent, i: number) {
    const paso = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!paso) return;
    e.preventDefault();
    const siguiente = PESTANAS[(i + paso + PESTANAS.length) % PESTANAS.length].id;
    setActiva(siguiente);
    botones.current[siguiente]?.focus();
  }

  return (
    <div className="flex flex-col gap-6">
      <div role="tablist" aria-label="Detalle de la postulación" className="flex gap-1 border-b border-border">
        {PESTANAS.map((p, i) => (
          <button
            key={p.id}
            ref={(el) => {
              botones.current[p.id] = el;
            }}
            type="button"
            role="tab"
            id={`pestana-${p.id}`}
            aria-selected={activa === p.id}
            aria-controls={`panel-${p.id}`}
            tabIndex={activa === p.id ? 0 : -1}
            onClick={() => setActiva(p.id)}
            onKeyDown={(e) => teclas(e, i)}
            className={`-mb-px min-h-11 border-b-2 px-4 font-semibold ${
              activa === p.id ? "border-primary text-primary-strong" : "border-transparent text-muted hover:text-text"
            }`}
          >
            {p.titulo}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="panel-datos" aria-labelledby="pestana-datos" hidden={activa !== "datos"} className="flex flex-col gap-8">
        {datos}
      </div>
      <div role="tabpanel" id="panel-documentos" aria-labelledby="pestana-documentos" hidden={activa !== "documentos"} className="flex scroll-mt-4 flex-col gap-6">
        {documentos}
      </div>
    </div>
  );
}
