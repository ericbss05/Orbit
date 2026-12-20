import { Inngest } from 'inngest';

// Create an Inngest client to send and receive events
export const inngest = new Inngest({
  id: 'fastnext-app',
  eventKey: process.env.INNGEST_EVENT_KEY,
  // En local, les événements vont au serveur de dev (`npm run inngest:dev`, port 8288). Sans ce réglage, la
  // présence d'une clé d'événement envoie tout à Inngest Cloud, qui ne peut pas joindre localhost : les plans
  // restent « en file » pour toujours.
  isDev: process.env.NODE_ENV !== 'production',
});
