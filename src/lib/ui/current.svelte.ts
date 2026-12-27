// The radio chosen in the wizard, shared with the app shell: sidebar, cable connection and pages follow it.
import { deviceOf, type DeviceId } from '../devices';
import { loadAnswers } from './storage';

export const current = $state<{ device: DeviceId }>({ device: deviceOf(loadAnswers().device).id });
