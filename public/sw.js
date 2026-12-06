// Service worker : rend le site installable et affiche les alertes reçues téléphone verrouillé.
// Il ne met rien en cache.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

// Une alerte arrive (envoyée par la fonction `pousser`) : { id, titre, texte }.
// Chaque message reçu DOIT afficher une notification : sinon le téléphone finit par couper les envois.
self.addEventListener('push', (event) => {
  let d = {}
  try {
    d = event.data ? event.data.json() : {}
  } catch {
    d = {}
  }
  const titre = typeof d.titre === 'string' && d.titre ? d.titre : 'RoomSignal'
  const texte = typeof d.texte === 'string' && d.texte ? d.texte : 'Nouvelle alerte'
  event.waitUntil(
    self.registration.showNotification(titre, {
      body: texte,
      icon: '/icones/icone-192.png',
      badge: '/icones/icone-192.png',
      // Un tag par notification : deux alertes différentes ne se remplacent pas.
      tag: typeof d.id === 'string' ? d.id : undefined,
    }),
  )
})

// Toucher l'alerte : ramène l'application déjà ouverte au premier plan, sinon l'ouvre.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    (async () => {
      const fenetres = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const f of fenetres) {
        if (!('focus' in f)) continue
        try {
          return await f.focus()
        } catch {
          // fenêtre impossible à ramener : on essaie la suivante, puis on ouvre
        }
      }
      return self.clients.openWindow('/')
    })(),
  )
})
