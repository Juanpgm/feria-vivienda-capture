import { NextResponse, type NextRequest } from "next/server";
import { COOKIE_SESION } from "@/modules/auth/domain/roles";

// /postulacion is the public application form reached by QR (it checks its own on/off switch).
const PUBLICAS = ["/login", "/registro", "/pendiente", "/postulacion"];

// Presence-only guard for pages. Real verification happens in requireSesion (node runtime).
// API routes are excluded: they answer 401/403 JSON themselves.
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // /ciudadano/* is the separate citizen area: its pages verify their own cookie and never touch staff pages.
  if (req.cookies.has(COOKIE_SESION) || PUBLICAS.includes(pathname) || pathname.startsWith("/postulacion/") || pathname === "/ciudadano" || pathname.startsWith("/ciudadano/")) return NextResponse.next();
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|brand|ocr/|pdfjs/|icon.svg|favicon.ico).*)"],
};
