import { defineModule } from '../define-module';

// Módulo técnico de exemplo: prova o registry, sem funcionalidade de produto (F1_PLAN etapa 1).
export default defineModule({
  id: 'core.health',
  name: 'Saúde da plataforma',
  version: '0.1.0',
  core: true,
  dependsOn: [],
  permissions: [],
});
