import type { ModuleManifest } from './define-module';
import health from './health/manifest';

// Module Registry (MODULES §2): lista estática de manifestos; novo módulo = novo diretório + entrada aqui.
export const modules: readonly ModuleManifest[] = [health];
