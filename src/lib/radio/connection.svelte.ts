// Shared connection state for the status bar and the device pages.
import { AnytoneLink, webSerialSupported } from './serial';
import type { Identity } from './protocol';
import { tr } from '../i18n.svelte';

export const radio = $state<{
  link: AnytoneLink | null;
  identity: Identity | null;
  state: 'disconnected' | 'connecting' | 'connected' | 'restarting';
  /** An operation is using the cable. Commands and replies must never mix, so only one may run at a time. */
  busy: boolean;
  error: string | null;
}>({ link: null, identity: null, state: 'disconnected', busy: false, error: null });

export const serialSupported = webSerialSupported();

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function connect() {
  if (radio.state === 'connecting' || radio.state === 'connected') return;
  radio.error = null;
  radio.state = 'connecting';
  let link: AnytoneLink | null = null;
  try {
    link = await AnytoneLink.request();
    link.onLost = () => void connectionLost(link!);
    await link.open();
    await link.enterProgramMode();
    radio.identity = await link.identify();
    radio.link = link;
    radio.state = 'connected';
  } catch (e) {
    await link?.close();
    radio.state = 'disconnected';
    // Cancelling the selection dialog is not an error
    if (!(e instanceof DOMException && e.name === 'NotFoundError')) radio.error = message(e);
  }
}

/** Runs one operation with exclusive use of the cable. Returns undefined without a connection or while another one runs. */
export async function withLink<T>(fn: (link: AnytoneLink, identity: Identity) => Promise<T>): Promise<T | undefined> {
  const { link, identity } = radio;
  if (!link || !identity || radio.busy) return undefined;
  radio.busy = true;
  try { return await fn(link, identity); }
  finally { radio.busy = false; }
}

/** "Disconnect" button. Refused during an operation: END in the middle of a write would apply half of it. */
export async function disconnect() {
  if (!radio.busy) await endSession();
}

/** Leaves program mode (END). The radio then applies what was written and restarts (about 15 s). */
export async function endSession() {
  const link = radio.link;
  if (!link) return;
  radio.link = null;
  radio.identity = null;
  radio.state = 'restarting';
  await link.close();
  setTimeout(() => { if (radio.state === 'restarting') radio.state = 'disconnected'; }, 15000);
}

/** Cable pulled or radio switched off. After END this is expected; `radio.link` is already null then. */
async function connectionLost(link: AnytoneLink) {
  if (radio.link !== link) return;
  radio.link = null;
  radio.identity = null;
  radio.state = 'disconnected';
  radio.error = tr('Die Verbindung zum Funkgerät ist abgebrochen (Kabel gezogen oder Gerät ausgeschaltet).', 'The connection to the radio was lost (cable pulled or radio switched off).');
  await link.close(false);
}
