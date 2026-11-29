// Gespeicherte Antworten des Assistenten (im Browser, localStorage). Seiten, die Rufzeichen oder Standort brauchen,
// lesen sie hier – ein Schlüssel für alle.
import { mergeAnswers, type WizardAnswers } from '../planner';

export const WIZARD_KEY = 'anyway.wizard.v1';

export function loadAnswers(): WizardAnswers {
  try { return mergeAnswers(JSON.parse(localStorage.getItem(WIZARD_KEY) ?? 'null')); } catch { return mergeAnswers(null); }
}

export function saveAnswers(a: WizardAnswers) {
  try { localStorage.setItem(WIZARD_KEY, JSON.stringify(a)); } catch { /* nur für diese Sitzung */ }
}
