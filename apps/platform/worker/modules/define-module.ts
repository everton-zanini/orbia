// Manifesto mínimo (MODULES §2). settingsSchema, api, nav e provision entram nas etapas/fases que os usam.
export interface ModuleManifest {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly core: boolean;
  readonly dependsOn: readonly string[];
  readonly permissions: readonly string[];
}

export const defineModule = <const M extends ModuleManifest>(manifest: M): M => manifest;
