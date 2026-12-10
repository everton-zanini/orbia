// Catálogo de módulos contratáveis. Nova feature = nova entrada aqui + rotas com requireModule().
export const MODULES: Record<"clientes" | "agendamento", { name: string; requires: string[] }> = {
  clientes: { name: "Cadastro de clientes", requires: [] },
  agendamento: { name: "Agendamento", requires: ["clientes"] },
};

export type ModuleKey = keyof typeof MODULES;

export const isModuleKey = (k: string): k is ModuleKey => Object.hasOwn(MODULES, k);

/** Erro de dependência ao ligar/desligar `key`, ou null se ok. */
export function dependencyError(key: ModuleKey, enabled: boolean, current: string[]): string | null {
  if (enabled) {
    const missing = MODULES[key].requires.filter((r) => !current.includes(r));
    return missing.length ? `requer: ${missing.join(", ")}` : null;
  }
  const dependents = current.filter((m) => isModuleKey(m) && MODULES[m].requires.includes(key));
  return dependents.length ? `usado por: ${dependents.join(", ")}` : null;
}
