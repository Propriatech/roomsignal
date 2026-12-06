// Génère les icônes PNG (fond encre, monogramme « RS ») avec sharp.
import sharp from 'sharp'

const FOND = '#17283A'
const CLAIR = '#EDF1F0'

function svg(taille, marge) {
  const rayon = marge ? 0 : Math.round(taille * 0.22)
  const police = Math.round(taille * (marge ? 0.30 : 0.38))
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${taille}" height="${taille}">
  <rect width="${taille}" height="${taille}" rx="${rayon}" fill="${FOND}"/>
  <text x="50%" y="50%" dy=".35em" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="${police}" fill="${CLAIR}">RS</text>
</svg>`)
}

const sorties = [
  ['icone-192.png', 192, false],
  ['icone-512.png', 512, false],
  ['icone-maskable-512.png', 512, true], // plein cadre, monogramme dans la zone sûre
  ['apple-touch-icon.png', 180, true], // iOS arrondit lui-même : pas de coins
]
for (const [nom, taille, plein] of sorties) {
  await sharp(svg(taille, plein)).png().toFile(`public/icones/${nom}`)
}
