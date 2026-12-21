"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import { clienteAuth } from "@/shared/firebase/cliente";
import { ALLOWED_EMAIL_DOMAIN } from "@/shared/config";
import { Button } from "@/shared/ui/Button";
import { Field, TextInput } from "@/shared/ui/Field";
import { correoEnDominio } from "../domain/roles";
import { post } from "./post";

const ERRORES_FIREBASE: Record<string, string> = {
  "auth/invalid-credential": "Correo o contraseña incorrectos. Revise los datos e intente de nuevo.",
  "auth/wrong-password": "Correo o contraseña incorrectos. Revise los datos e intente de nuevo.",
  "auth/user-not-found": "Correo o contraseña incorrectos. Revise los datos e intente de nuevo.",
  "auth/invalid-email": "Escriba un correo válido, por ejemplo nombre@correo.com.",
  "auth/missing-email": "Escriba su correo.",
  "auth/missing-password": "Escriba su contraseña.",
  "auth/user-disabled": "Esta cuenta está desactivada. Comuníquese con un administrador.",
  "auth/email-already-in-use": "Ya existe una cuenta con este correo. Use Ingresar.",
  "auth/weak-password": "La contraseña debe tener al menos 8 caracteres.",
  "auth/too-many-requests": "Demasiados intentos. Espere unos minutos e intente de nuevo.",
  "auth/network-request-failed": "Sin conexión. Revise su conexión e intente de nuevo.",
  "auth/popup-closed-by-user": "Se cerró la ventana de Google antes de terminar. Intente de nuevo.",
  "auth/popup-blocked": "El navegador bloqueó la ventana de Google. Permita las ventanas emergentes e intente de nuevo.",
};

/** Our own errors carry a readable message; Firebase ones only a code (their text is in English and never shown). */
const mensajeDe = (e: unknown) => {
  const codigo = (e as { code?: string }).code;
  return codigo ? (ERRORES_FIREBASE[codigo] ?? "No se pudo completar la operación. Intente de nuevo en un momento.") : (e as Error).message;
};
const sinCambios = () => () => undefined;

const ERROR_DOMINIO = `El acceso con Google solo está disponible para cuentas @${ALLOWED_EMAIL_DOMAIN}. Use correo y contraseña si su correo es de otro dominio.`;

/** Exchanges the Firebase ID token for a session cookie. Retries once with a fresh token (claims may lag). */
async function abrirSesion(user: User): Promise<"pendiente" | "aprobado" | "lectura"> {
  let error = "No se pudo iniciar sesión.";
  for (const refrescar of [false, true]) {
    const r = await post("/api/auth/sesion", { idToken: await user.getIdToken(refrescar) });
    if (!r.error) return r.data.estado as "pendiente" | "aprobado" | "lectura";
    error = r.error;
    if (r.status !== 401) break; // only a stale-claims 401 is worth retrying with a fresh token
  }
  throw new Error(error);
}

export function FormAuth({ modo }: { modo: "login" | "registro" }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [enviando, setOcupado] = useState(false);
  const formulario = useRef<HTMLFormElement>(null);
  // Until React takes over, submitting would be a native POST to a page (405, and the person is stuck). A disabled submit
  // button stops the click and the Enter key alike; the typed values stay, the fields are not controlled.
  const listo = useSyncExternalStore(sinCambios, () => true, () => false);
  const ocupado = enviando || !listo;
  const registro = modo === "registro";
  const accion = registro ? "Crear cuenta" : "Ingresar";

  async function ejecutar(fn: () => Promise<User>) {
    setError("");
    setAviso("");
    setOcupado(true);
    try {
      const estado = await abrirSesion(await fn());
      await signOut(clienteAuth()); // the server cookie is the only session we use
      router.replace(estado === "pendiente" ? "/pendiente" : "/");
    } catch (e) {
      await signOut(clienteAuth()).catch(() => undefined);
      setError(mensajeDe(e));
      setOcupado(false);
    }
  }

  function enviar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const correo = String(f.get("correo")).trim().toLowerCase();
    const clave = String(f.get("clave"));
    const nombre = String(f.get("nombre") ?? "").trim();
    if (registro && nombre.length < 2) return setError("Escriba su nombre completo.");
    void ejecutar(async () => {
      const auth = clienteAuth();
      if (!registro) return (await signInWithEmailAndPassword(auth, correo, clave)).user;
      const { user } = await createUserWithEmailAndPassword(auth, correo, clave);
      await updateProfile(user, { displayName: nombre });
      return user;
    });
  }

  /** The answer is the same whether the account exists or not. */
  async function recuperar() {
    const correo = String(new FormData(formulario.current!).get("correo")).trim().toLowerCase();
    setError("");
    setAviso("");
    if (!correo) return setError("Escriba su correo y vuelva a pulsar «¿Olvidó su contraseña?».");
    setOcupado(true);
    try {
      const auth = clienteAuth();
      auth.languageCode = "es";
      await sendPasswordResetEmail(auth, correo).catch((e) => {
        if ((e as { code?: string }).code !== "auth/user-not-found") throw e;
      });
      setAviso("Si existe una cuenta con ese correo, le enviamos un enlace para crear una contraseña nueva. Revise también la carpeta de correo no deseado.");
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setOcupado(false);
    }
  }

  function google() {
    void ejecutar(async () => {
      const proveedor = new GoogleAuthProvider();
      proveedor.setCustomParameters({ hd: ALLOWED_EMAIL_DOMAIN }); // hint only; the server enforces the domain
      const { user } = await signInWithPopup(clienteAuth(), proveedor);
      // Early UX check only; the server enforces the rule (and deletes the account) regardless.
      if (!correoEnDominio(user.email)) throw new Error(ERROR_DOMINIO);
      return user;
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {/* method="post": if the JS has not loaded yet, a native submit must never put the credentials in the URL. */}
      <form ref={formulario} method="post" onSubmit={enviar} noValidate className="flex flex-col gap-4">
        {registro && (
          <Field label="Nombre completo">
            {(a) => <TextInput {...a} name="nombre" autoComplete="name" required />}
          </Field>
        )}
        <Field label="Correo">
          {(a) => <TextInput {...a} name="correo" type="email" autoComplete="username" required />}
        </Field>
        <Field label="Contraseña" hint={registro ? "Mínimo 8 caracteres" : undefined}>
          {(a) => (
            <TextInput
              {...a}
              name="clave"
              type="password"
              autoComplete={registro ? "new-password" : "current-password"}
              minLength={registro ? 8 : undefined}
              required
            />
          )}
        </Field>
        <p role="alert" className="text-sm font-medium text-danger empty:hidden">
          {error}
        </p>
        <p role="status" className="text-sm font-medium text-success empty:hidden">
          {aviso}
        </p>
        <Button type="submit" disabled={ocupado}>
          {accion}
        </Button>
        {!registro && (
          <button type="button" onClick={recuperar} disabled={ocupado} className="min-h-11 self-start font-semibold text-primary-strong underline disabled:opacity-50">
            ¿Olvidó su contraseña?
          </button>
        )}
      </form>
      <Button variant="secondary" onClick={google} disabled={ocupado} aria-label={`${accion} con Google`}>
        {accion} con Google
      </Button>
    </div>
  );
}
