// `codify completar --linha=<texto>`: o que o Tab sugere. É a ponte dos scripts de shell
// (PowerShell, zsh, bash) com o Órbita: recebe a linha digitada até o cursor e escreve os candidatos,
// um por linha. Nunca falha nem escreve erro: um Tab que quebra atrapalha mais do que ajuda.
import { candidatosDe, separarLinha } from '../completar/candidatos.mjs'
import { carregarProjeto } from '../config/carregar-config.mjs'

/** @type {import('./tipos.mjs').Comando} */
export default {
  nome: 'completar',
  descricao: 'Lista as sugestões do Tab (usado pelos scripts do `codify completion`)',
  banner: false,
  oculto: true,
  usaConfig: false,
  async executar({ argumentos: { opcoes }, comandos, projeto, saida }) {
    if (typeof opcoes.linha !== 'string') {
      return 0
    }

    const { linha } = opcoes
    const { anteriores, atual } = separarLinha(linha)
    let nomes = null

    // A config só é importada quando o Tab pede serviços (--only=, --except=).
    const servicos = () => nomes ?? []
    if (/^--(only|except)=/.test(atual)) {
      try {
        nomes = Object.keys((await carregarProjeto(projeto.raiz)).config.servicos)
      } catch {
        nomes = []
      }
    }

    const candidatos = candidatosDe({ anteriores, atual, comandos, servicos })

    if (candidatos.length) {
      saida.write(`${candidatos.join('\n')}\n`)
    }

    return 0
  },
}
