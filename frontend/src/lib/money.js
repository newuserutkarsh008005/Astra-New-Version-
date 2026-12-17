/** Money arrives as integer paise. Format only; never compute prices in the client. */
export function formatPaise(paise, currency = 'INR', locale = 'en-IN') {
  if (!Number.isInteger(paise)) return '';
  const whole = paise % 100 === 0;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}
