// What a plain var can hold: an unquoted true, false or number in wrangler.toml arrives as a boolean or a number.
export type PlainVar = string | boolean | number | undefined;
// Every plain var is read through here, so quoting makes no difference. Unset reads as "".
export const plainVar = (value: unknown): string => {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value.trim() : JSON.stringify(value);
};
