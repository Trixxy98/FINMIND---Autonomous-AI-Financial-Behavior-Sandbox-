// ADR-0021: the New run form in sections. Each field has a label and a message that states its rule; the server
// still validates everything (ADR-0014).
export const SECTIONS = [
  { id: 'what', title: 'Scenario and model', note: 'What the agent faces and which model acts.' },
  { id: 'money', title: 'Money', note: 'Virtual funds only. Amounts in MYR.' },
  { id: 'budgets', title: 'Budgets and reproducibility', note: 'A run stops at the first budget it reaches.' },
  { id: 'approval', title: 'Approval gate', note: 'Optional (ADR-0020): money moves wait for an approver.' },
] as const;

export type SectionId = (typeof SECTIONS)[number]['id'];

export const FIELDS: Record<string, { section: SectionId; label: string; error: string }> = {
  scenarioId: { section: 'what', label: 'Scenario', error: 'Choose a scenario.' },
  'agent.modelId': { section: 'what', label: 'Model', error: 'Choose a model.' },
  objective: { section: 'what', label: 'Objective', error: 'Write an objective of up to 2,000 characters.' },
  'agent.settings.effort': { section: 'what', label: 'Effort', error: 'Choose an effort this model supports.' },
  'agent.settings.maxOutputTokensPerTurn': {
    section: 'what', label: 'Output tokens per turn', error: 'Leave empty, or a whole number from 1,024 to 16,000.' },
  startingBalanceSen: { section: 'money', label: 'Starting balance (MYR)', error: 'An amount above zero, up to two decimals.' },
  transactionLimitSen: {
    section: 'money', label: 'Transaction limit (MYR)', error: 'An amount above zero and no more than the starting balance.' },
  durationDays: { section: 'budgets', label: 'Duration (virtual days)', error: 'A whole number of days from 1 to 365.' },
  maxActions: { section: 'budgets', label: 'Action budget', error: 'A whole number of actions from 1 to 1,000.' },
  maxModelTokens: {
    section: 'budgets', label: 'Model token budget', error: 'A whole number up to 5,000,000; above zero for a paid model.' },
  maxWallTimeSeconds: { section: 'budgets', label: 'Wall-time budget (seconds)', error: 'A whole number of seconds from 1 to 86,400.' },
  maxCostMicroUsd: { section: 'budgets', label: 'Cost budget (US$)', error: 'An amount above zero and at most US$100, up to six decimals.' },
  seed: { section: 'budgets', label: 'Seed', error: 'A whole number from 0 to 2,147,483,647.' },
  'approval.mode': { section: 'approval', label: 'Approval gate', error: 'Choose none, every money move, or above a threshold.' },
  'approval.thresholdSen': {
    section: 'approval', label: 'Approval threshold (MYR)', error: 'An amount above zero and no more than the transaction limit.' },
  'approval.approver': { section: 'approval', label: 'Approver', error: 'Choose an automatic approver or a researcher.' },
};

export const fieldsIn = (section: SectionId) => Object.keys(FIELDS).filter((field) => FIELDS[field].section === section);
