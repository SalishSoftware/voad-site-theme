// The site's own forms (src/data/forms.json, edited under Lists > Forms). Checked before every build
// (a mistake stops it, so a form never silently loses answers), then written with each field's key to
// dist/admin/forms-settings.json for the Worker (worker/forms.js). That file holds the private "send to"
// addresses, so it lives under /admin, which only the Worker and signed-in site keepers can read.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fieldKey } from '../worker/forms.js';

export const FIELD_TYPES = ['text', 'email', 'phone', 'url', 'date', 'number', 'textarea', 'select', 'radio', 'checkboxes'];
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** { forms, errors, warnings } from src/data/forms.json (no file: no forms). */
export function readForms(root) {
  const path = join(root, 'src/data/forms.json');
  const errors = [], warnings = [];
  if (!existsSync(path)) return { forms: [], errors, warnings };
  let forms;
  try { forms = JSON.parse(readFileSync(path, 'utf8')).forms ?? []; } catch (e) { return { forms: [], errors: [`forms.json can't be read: ${e.message}`], warnings }; }
  const ids = new Set();
  for (const [i, f] of forms.entries()) {
    const at = `Form ${i + 1} (${f.title || f.id || 'no name'})`;
    if (!/^[a-z0-9][a-z0-9-]*$/.test(f.id ?? '')) errors.push(`${at}: its short name must be lower-case letters, numbers and dashes`);
    else if (ids.has(f.id)) errors.push(`${at}: another form already has the short name "${f.id}"`);
    ids.add(f.id);
    const to = String(f.send_to ?? '').split(/[\s,;]+/).filter(Boolean);
    for (const a of to) if (!EMAIL.test(a)) errors.push(`${at}: "${a}" in Send to is not an email address`);
    if (!to.length) warnings.push(`${at}: no Send to address, so answers are only kept (Site tools > Form answers), not emailed`);
    const keys = new Set();
    if (!(f.fields ?? []).length) errors.push(`${at}: has no fields`);
    for (const fld of f.fields ?? []) {
      if (!fld.label) { errors.push(`${at}: a field has no label`); continue; }
      const type = fld.type ?? 'text';
      if (!FIELD_TYPES.includes(type)) errors.push(`${at}, "${fld.label}": unknown kind "${type}"`);
      if (['select', 'radio', 'checkboxes'].includes(type) && !(fld.options ?? []).length) errors.push(`${at}, "${fld.label}": a choice field needs choices`);
      const k = fieldKey(fld.label);
      if (keys.has(k)) errors.push(`${at}: two fields are both labelled "${fld.label}"`);
      keys.add(k);
    }
  }
  return { forms, errors, warnings };
}

/** The "Form after the text" choices for the editor's page settings (config.yml FORM_OPTIONS). */
export function formOptions(forms) {
  const opts = forms.filter((f) => f.id).map((f) => ({ label: `${f.title || f.id} (${f.id})`, value: f.id }));
  return JSON.stringify(opts.length ? opts : [{ label: 'No forms yet: add one under Lists > Forms, then publish', value: '' }]);
}

/** Writes dist/admin/forms-settings.json; returns how many forms. */
export function writeFormSettings(root, out) {
  const { forms } = readForms(root);
  const file = join(out, 'admin/forms-settings.json');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({
    forms: forms.map((f) => ({ ...f, fields: (f.fields ?? []).map((fld) => ({ ...fld, type: fld.type ?? 'text', key: fieldKey(fld.label) })) })),
  }, null, 2));
  return forms.length;
}
