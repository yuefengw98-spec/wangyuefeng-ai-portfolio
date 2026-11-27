import { getTemplateDefinition, templateDefinitions } from './template-definitions.js';

export const builtInTemplates = templateDefinitions.filter(item => item.category === 'builtin');
const builtInMap = new Map(builtInTemplates.map(item => [item.id,item]));
export const allTemplatePresets = [...builtInTemplates];

export function getTemplatePreset(id) {
  return builtInMap.get(id) || builtInMap.get('classic');
}
export function isEditableTemplate(id) {
  const preset = getTemplatePreset(id);
  return Boolean(preset?.editable);
}
export function isValidTemplateId(id) {
  return builtInMap.has(id);
}
export function templateDisplayName(id) {
  return getTemplatePreset(id)?.name || '经典商务 · A4';
}
export function syncTemplateSelect(select, id) {
  if (!select) return;
  for (const option of [...select.options]) {
    if (option.dataset.dynamicTemplate === '1') option.remove();
  }
  select.value = isValidTemplateId(id) ? id : 'classic';
}

export function applyTemplatePreset(sheet, id) {
  if (!sheet) return;
  for (const cls of [...sheet.classList]) if (cls.startsWith('template-')) sheet.classList.remove(cls);
  const preset = getTemplatePreset(id);
  const definition = getTemplateDefinition(preset.id);
  sheet.classList.add(`template-${preset.id}`);
  return definition;
}
