// Saved answers of the wizard (in the browser, localStorage). Pages that need the call sign or location
// read them here – one key for all.
import { mergeAnswers, type WizardAnswers } from '../planner';

export const WIZARD_KEY = 'anyway.wizard.v1';

export function loadAnswers(): WizardAnswers {
  try { return mergeAnswers(JSON.parse(localStorage.getItem(WIZARD_KEY) ?? 'null')); } catch { return mergeAnswers(null); }
}

export function saveAnswers(a: WizardAnswers) {
  try { localStorage.setItem(WIZARD_KEY, JSON.stringify(a)); } catch { /* for this session only */ }
}
