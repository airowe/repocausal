export function estimateTokens(text: string): number {
  if (!text) return 0;
  // Conservative mixed-code estimate. Savant tokenization is not public, so
  // receipts expose this as an estimate rather than a billed count.
  const ascii = text.replace(/[^\x00-\x7F]/g, "").length;
  const nonAscii = text.length - ascii;
  const codePunctuation = (text.match(/[{}()[\]<>;:=,.+\-*/\\|&!?]/g) ?? []).length;
  return Math.ceil(ascii / 4 + nonAscii / 2 + codePunctuation / 12);
}
