const MONTHS = [
  "OCAK", "ŞUBAT", "MART", "NİSAN", "MAYIS", "HAZİRAN",
  "TEMMUZ", "AĞUSTOS", "EYLÜL", "EKİM", "KASIM", "ARALIK",
];

export function dutyCardPhones(
  pages: readonly string[],
  dutyDate: string,
): string[] {
  const phones = new Set<string>();

  // Weekend cards can contain a separate dated roster on each page.
  for (const [index, page] of pages.entries()) {
    const numbers = page.match(/0\s*\(\d{3}\)\s*\d{3}-\d{2}-\d{2}/g) ?? [];
    if (numbers.length === 0) continue;

    const headings = [...page.normalize("NFC").matchAll(
      /^[ \t]*(\d{1,2})[ \t]+(\p{L}+)[ \t]+(\d{4})[ \t]+\p{L}+\s+NÖBETÇİ\s+ECZANELER\s+LİSTESİ[ \t]*$/gmu,
    )];
    const [, day, month, year] = headings[0] ?? [];
    const monthNumber = MONTHS.indexOf(month) + 1;
    if (headings.length !== 1 || monthNumber === 0) {
      throw new Error(`Cannot identify one duty date on card page ${index + 1}.`);
    }
    const pageDate = `${year}-${String(monthNumber).padStart(2, "0")}-${day.padStart(2, "0")}`;
    if (pageDate !== dutyDate) continue;

    for (const number of numbers) phones.add(number.replace(/\D/g, ""));
  }

  if (phones.size === 0) {
    throw new Error(`No pharmacy phones for ${dutyDate} on the duty card.`);
  }
  return [...phones];
}
