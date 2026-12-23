export const MAX_AMOUNT = 999_999_999_999;

export const group = (digits) => String(digits).replace(/\B(?=(\d{3})+$)/g, '.');
export const rupiah = (amount) => `${amount < 0 ? '-' : ''}Rp${group(Math.abs(amount))}`;

/** 2177000 menjadi "2,2jt", supaya muat di atas batang. */
export const short = (amount) => {
  const tenths = (unit) => {
    const value = Math.floor((amount * 10 + unit / 2) / unit);
    return value % 10 === 0 ? `${value / 10}` : `${Math.floor(value / 10)},${value % 10}`;
  };
  if (amount >= 999_950_000) return `${tenths(1_000_000_000)}M`;
  if (amount >= 999_500) return `${tenths(1_000_000)}jt`;
  if (amount >= 1_000) return `${Math.floor((amount + 500) / 1_000)}rb`;
  return String(amount);
};
