import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import { NOM_APPLICATION } from '@/lib/app'
import Fournisseurs from '@/composants/Fournisseurs'
import EnregistrerSw from './enregistrer-sw'
import './globals.css'

const atkinson = localFont({
  src: [
    { path: '../fonts/atkinson-hyperlegible-next-latin-400-normal.woff2', weight: '400', style: 'normal' },
    { path: '../fonts/atkinson-hyperlegible-next-latin-600-normal.woff2', weight: '600', style: 'normal' },
    { path: '../fonts/atkinson-hyperlegible-next-latin-700-normal.woff2', weight: '700', style: 'normal' },
    { path: '../fonts/atkinson-hyperlegible-next-latin-800-normal.woff2', weight: '800', style: 'normal' },
  ],
  variable: '--font-atkinson',
  display: 'swap',
})

export const metadata: Metadata = {
  title: NOM_APPLICATION,
  description: 'Suivi du ménage des chambres en temps réel.',
  manifest: '/manifest.webmanifest',
  icons: { apple: '/icones/apple-touch-icon.png' },
}

export const viewport: Viewport = {
  themeColor: '#17283A',
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={atkinson.variable}>
      <body>
        <Fournisseurs>{children}</Fournisseurs>
        <EnregistrerSw />
      </body>
    </html>
  )
}
