// The radio chosen in the wizard, shared with the app shell: the header follows it on the wizard page.
import { deviceOf, type DeviceId } from '../devices';
import { loadAnswers } from './storage';

// Undefined on the first visit: nobody gets a radio preselected
const startDevice = loadAnswers().device;
export const current = $state<{ device?: DeviceId }>({ device: startDevice ? deviceOf(startDevice).id : undefined });
