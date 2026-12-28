/**
 * Phone numbers and email addresses are taken out of text before it is indexed or sent to the AI
 * (docs/05 section 4, docs/07 section E). A Chennai mobile number is 10 digits starting 6 to 9, with an optional +91.
 */
const phone = /(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g;
const email = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

export function stripContacts(text: string): string {
  return text.replace(email, '[email]').replace(phone, '[phone]');
}
