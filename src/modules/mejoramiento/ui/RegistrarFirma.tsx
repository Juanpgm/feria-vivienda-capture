"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { post } from "@/modules/auth/ui/post";
import { CapturaFirma } from "@/modules/firma/ui/CapturaFirma";
import { Button } from "@/shared/ui/Button";
import { Card } from "@/shared/ui/Card";

/** Shown instead of any page to an inspector who has no registered signature yet (S8). */
export function RegistrarFirma({ nombre }: { nombre: string }) {
  const router = useRouter();
  const [firma, setFirma] = useState("");
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function guardar() {
    if (!firma) return;
    setOcupado(true);
    setError("");
    const r = await post("/api/cuenta/firma", { firma });
    setOcupado(false);
    if (r.error) return setError(r.error);
    router.refresh();
  }

  return (
    <Card title="Registre su firma de inspector">
      <div className="flex flex-col gap-4">
        <p className="text-sm">
          {nombre}, su cuenta ahora tiene el rol <span className="font-semibold">Inspector</span>. Antes de continuar, firme a mano en el recuadro.
          Esta firma se usará como firma del funcionario en todas sus visitas; solo se pide una vez.
        </p>
        <CapturaFirma valor={firma} onCambio={setFirma} alt="Vista previa de su firma" />
        <div>
          <Button onClick={guardar} disabled={ocupado || !firma}>
            Guardar firma
          </Button>
        </div>
        <p role="alert" className="text-sm font-medium text-danger empty:hidden">
          {error}
        </p>
      </div>
    </Card>
  );
}
