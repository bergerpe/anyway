// Gemeinsamer Verbindungszustand für Statusleiste und Geräteseite.
import { AnytoneLink, webSerialSupported } from './serial';
import type { Identity } from './protocol';

export const radio = $state<{
  link: AnytoneLink | null;
  identity: Identity | null;
  state: 'disconnected' | 'connecting' | 'connected' | 'restarting';
  error: string | null;
}>({ link: null, identity: null, state: 'disconnected', error: null });

export const serialSupported = webSerialSupported();

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function connect() {
  if (radio.state === 'connecting' || radio.state === 'connected') return;
  radio.error = null;
  radio.state = 'connecting';
  let link: AnytoneLink | null = null;
  try {
    link = await AnytoneLink.request();
    await link.open();
    await link.enterProgramMode();
    radio.identity = await link.identify();
    radio.link = link;
    radio.state = 'connected';
  } catch (e) {
    await link?.close();
    radio.state = 'disconnected';
    // Abbruch im Auswahldialog ist kein Fehler
    if (!(e instanceof DOMException && e.name === 'NotFoundError')) radio.error = message(e);
  }
}

/** Programmiermodus verlassen. Das Gerät startet danach neu (ca. 15 s). */
export async function disconnect() {
  const link = radio.link;
  radio.link = null;
  radio.identity = null;
  radio.state = 'restarting';
  await link?.close();
  setTimeout(() => { if (radio.state === 'restarting') radio.state = 'disconnected'; }, 15000);
}
