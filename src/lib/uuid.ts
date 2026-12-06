/**
 * Identifiant aléatoire au format UUID v4.
 *
 * `crypto.randomUUID()` n'existe que sur une page servie en https (ou sur localhost).
 * Sur une adresse en http (essai sur le Wi-Fi, vieil appareil), elle manque : on fabrique
 * alors le même format avec `crypto.getRandomValues()`, qui, elle, existe partout.
 */
export function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const o = crypto.getRandomValues(new Uint8Array(16))
  o[6] = (o[6] & 0x0f) | 0x40 // version 4
  o[8] = (o[8] & 0x3f) | 0x80 // variante RFC 4122
  const h = Array.from(o, (n) => n.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
