import type { scopedEn } from './scoped.en';
import type { ModuleDictionary } from './types';

export const scopedEs: ModuleDictionary<typeof scopedEn> = {
  'promptWizard.scoped.title.element': 'Prompt de una pieza (intercambio manual)',
  'promptWizard.scoped.title.style': 'Campos del estilo (intercambio manual)',
  'promptWizard.scoped.title.comparison': 'Comparación (intercambio manual)',
  'promptWizard.scoped.intro':
    'Entrega al agente el paquete o las instrucciones y pega aquí su JSON.',
  'promptWizard.scoped.cancel': 'Cancelar',
  'promptWizard.report.elements.promptHint': 'Déjalo vacío y el agente lo escribe para esta pieza.',
  'promptWizard.report.elements.asking': 'Pidiendo el prompt al agente…',
  'promptWizard.report.elements.ask': 'Pedir al agente',
  'promptWizard.report.elements.askFailed':
    'El agente no escribió el prompt: {reason} Puedes escribirlo tú o pedirlo otra vez.',
};
