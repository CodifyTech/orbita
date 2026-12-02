// `codify completion`: liga o autocomplete (Tab) e a sugestão do próximo comando no terminal.
//
//   codify completion instalar [--shell=powershell,zsh,bash]   grava o script e o bloco no perfil
//   codify completion remover  [--shell=…]                     desfaz
//   codify completion powershell|zsh|bash                      só imprime o script (para ver ou usar à mão)
//
// Sem --shell, usa o shell em que o dev está. A lógica está em src/completar/.
import { comandosParaSugerir } from '../completar/candidatos.mjs'
import { instalarNoShell, removerDoShell } from '../completar/instalar.mjs'
import { gerarScript, IDS_DOS_SHELLS, shellAtual, SHELLS } from '../completar/shells.mjs'
import { BINARIO } from '../constantes.mjs'
import { executar } from '../ambiente/executar.mjs'
import { ErroDeUso } from '../erros.mjs'
import { criarMensagens } from '../ui/mensagens.mjs'

const ACOES = ['instalar', 'remover']

/** @type {import('./tipos.mjs').Comando} */
export default {
  nome: 'completion',
  descricao: 'Liga o autocomplete (Tab) e a sugestão do próximo comando no terminal: PowerShell 7, zsh e bash',
  opcoes: ['--shell='],
  subcomandos: [...IDS_DOS_SHELLS, ...ACOES],
  banner: false,
  usaConfig: false,
  async executar({ argumentos: { posicionais, opcoes }, comandos, saida, estilo, env }) {
    const [acao] = posicionais
    const sugestoes = comandosParaSugerir(comandos)

    if (IDS_DOS_SHELLS.includes(acao)) {
      saida.write(gerarScript(SHELLS[acao], sugestoes))

      return 0
    }

    if (!ACOES.includes(acao)) {
      throw new ErroDeUso(
        acao ? `Não sei "${acao}".` : 'Diga o que fazer.',
        `Use: ${BINARIO} completion instalar | remover | ${IDS_DOS_SHELLS.join(' | ')}  (com --shell=<${IDS_DOS_SHELLS.join(',')}>)`,
      )
    }

    const mensagens = criarMensagens(saida, estilo)
    const ids = shellsPedidos(opcoes.shell, env)

    for (const id of ids) {
      if (acao === 'instalar') {
        const { perfil, script, alterado, backup } = await instalarNoShell(id, { env, executar, sugestoes })

        mensagens.ok(`${id}: script em ${script}`)
        mensagens.ok(`${id}: ${alterado ? 'perfil atualizado' : 'perfil já estava ligado'} (${perfil})${backup ? `; cópia do original em ${backup}` : ''}`)
      } else {
        const { perfil, removido } = await removerDoShell(id, { env, executar })

        mensagens.ok(`${id}: ${removido ? 'removido de' : 'nada para remover em'} ${perfil}`)
      }
    }

    mensagens.linha(estilo.suave(acao === 'instalar' ? '\n  Abra um novo terminal para valer.\n' : '\n  Pronto. Abra um novo terminal.\n'))

    return 0
  },
}

/** `--shell=zsh,bash` → ['zsh', 'bash']; sem a opção, o shell em que o dev está. */
function shellsPedidos(valor, env) {
  if (typeof valor !== 'string') {
    return [shellAtual(env)]
  }

  const ids = valor.split(',').map(id => (id === 'pwsh' ? 'powershell' : id.trim())).filter(Boolean)
  const invalidos = ids.filter(id => !IDS_DOS_SHELLS.includes(id))

  if (invalidos.length || ids.length === 0) {
    throw new ErroDeUso(`Shell desconhecido: ${invalidos.join(', ') || '(vazio)'}.`, `Os shells são: ${IDS_DOS_SHELLS.join(', ')}.`)
  }

  return ids
}
