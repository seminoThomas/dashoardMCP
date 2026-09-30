const MARCA = "[redacted]";
// Un secreto más corto que esto podría coincidir con texto normal y mutilarlo.
const LARGO_MINIMO = 8;

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Tapa secretos en un texto que va a salir hacia el navegador: los secretos
 * literales configurados, los tokens Bearer y las keys estilo OpenAI (incluso
 * parcialmente enmascaradas). Función pura, sin I/O.
 */
export function redactSecrets(text: string, secrets: string[] = []): string {
  let out = text;
  for (const secret of secrets) {
    if (secret.length >= LARGO_MINIMO) out = out.replace(new RegExp(escapar(secret), "g"), MARCA);
  }
  return out
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, MARCA)
    .replace(/\bsk-[A-Za-z0-9_\-.…*]{4,}/g, MARCA);
}
