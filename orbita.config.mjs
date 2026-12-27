// Configuração do próprio Órbita: serve de exemplo vivo do formato (veja docs/configuracao.md).
import { defineConfig } from '@codifytech/orbita'

export default defineConfig({
  nome: 'Codify Órbita',
  slogan: 'Ambiente local do seu projeto em um comando',
  gerenciador: 'npm',
  descricoes: {
    test: 'Roda os testes (node:test, sem framework externo)',
  },
})
