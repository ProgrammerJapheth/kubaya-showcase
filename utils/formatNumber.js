// Compact number formatting for tallies (cups, etc.) that can grow large.
// 950 -> "950", 1234 -> "1.2K", 12345 -> "12.3K", 999950 -> "1M", 1234567 -> "1.2M"
export function formatCompactNumber(value) {
  const num = Math.floor(Number(value) || 0);
  if (Math.abs(num) < 1000) return String(num);

  const tiers = ['', 'K', 'M', 'B', 'T'];
  const tierIndex = Math.min(Math.floor(Math.log10(Math.abs(num)) / 3), tiers.length - 1);
  const format = (index) => {
    const scaled = num / Math.pow(1000, index);
    const rounded = Math.abs(scaled) >= 100 ? Math.round(scaled) : Math.round(scaled * 10) / 10;
    return { rounded, suffix: tiers[index] };
  };

  let { rounded, suffix } = format(tierIndex);
  // Rounding can push e.g. 999.95K up to 1000K — bump to the next tier instead.
  if (Math.abs(rounded) >= 1000 && tierIndex < tiers.length - 1) {
    ({ rounded, suffix } = format(tierIndex + 1));
  }
  return `${rounded}${suffix}`;
}
