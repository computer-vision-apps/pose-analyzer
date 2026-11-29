import model from "../public/pose-analyzer.model.json";

type Message = keyof typeof model.locales.en;
const catalog = model.locales[model.defaultLocale as keyof typeof model.locales];
const number = new Intl.NumberFormat(model.defaultLocale, { maximumFractionDigits: 2 });

export function copy(key: Message, values: Record<string, string | number> = {}): string {
  return catalog[key].replace(/\{(\w+)\}/g, (_placeholder, name: string) => {
    const value = values[name];
    if (typeof value === "number") return number.format(value);
    if (typeof value === "string") return value;
    throw new Error(`Missing UI value: ${name}`);
  });
}

export function errorCopy(code: string): string {
  return Object.hasOwn(catalog, code) ? copy(code as Message) : copy("error");
}

export function seconds(ms: number): string {
  return number.format(ms / 1000);
}
