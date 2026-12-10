import { FIELD_HELP, helpId } from "../lib/fieldHelp";

/** Texto de ayuda visible bajo un campo; el control lo enlaza con aria-describedby={helpId(field, suffix)}. */
export function Hint({ field, suffix, children }: { field: string; suffix?: string; children?: string }) {
  return <p id={helpId(field, suffix)} className="hint">{children ?? FIELD_HELP[field].hint}</p>;
}
