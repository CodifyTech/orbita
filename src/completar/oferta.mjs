// O que o `codify setup` faz pelo autocomplete ao terminar: guarda a sugestão do próximo comando
// e, com terminal interativo, oferece ligar o Tab e o texto cinza no shell do dev.
//
// Quem já aceitou antes não é perguntado de novo: o script é atualizado em silêncio (a lista de
// comandos pode ter mudado). Quem recusou fica registrado em ~/.codify/autocomplete-recusado.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BINARIO } from '../constantes.mjs'
import { criarMensagens } from '../ui/mensagens.mjs'
import { comandosParaSugerir } from './candidatos.mjs'
import { instalarNoShell, situacaoDosShells } from './instalar.mjs'
import { shellAtual } from './shells.mjs'
import { gravarSugestao, pastaDeEstado } from './sugestao.mjs'

const MARCA_DE_RECUSA = 'autocomplete-recusado'

/**
 * @param {import('../presets/tipos.mjs').Contexto & { comandos: import('../comandos/tipos.mjs').Comando[] }} contexto
 * @param {{ proximo: string, plataforma?: NodeJS.Platform }} opcoes proximo = o comando sugerido (ex.: "dev")
 * @returns {Promise<void>}
 */
export async function ofertarAutocomplete({ comandos, perguntas, saida, estilo, env, executar }, { proximo, plataforma = process.platform }) {
  const mensagens = criarMensagens(saida, estilo)
  const sugestoes = comandosParaSugerir(comandos)

  gravarSugestao(`${BINARIO} ${proximo}`, { env, plataforma })

  const situacao = await situacaoDosShells({ env, plataforma, executar })
  const instalados = situacao.filter(shell => shell.instalado)

  // Quem já usa o autocomplete só ganha o script novo.
  for (const shell of instalados) {
    await instalarNoShell(shell.id, { env, plataforma, executar, sugestoes })
  }

  const pasta = pastaDeEstado(env, plataforma)
  const recusou = pasta ? existsSync(join(pasta, MARCA_DE_RECUSA)) : false
  const faltam = situacao.filter(shell => !shell.instalado)

  if (!perguntas.interativo || !pasta || recusou || instalados.length > 0 || faltam.length === 0) {
    return
  }

  const palpite = shellAtual(env, plataforma)
  const escolhidos = await perguntas.marcar(
    'Ativar o autocomplete do codify no seu terminal? (Tab completa os comandos; depois do setup já aparece o `codify dev`)',
    faltam.map(shell => ({ valor: shell.id, rotulo: shell.rotulo, detalhe: shell.perfil, marcado: shell.id === palpite })),
    { dica: 'Escreve um bloco no perfil de cada shell marcado (com backup). Para desfazer: codify completion remover' },
  )

  if (escolhidos.length === 0) {
    mkdirSync(pasta, { recursive: true })
    writeFileSync(join(pasta, MARCA_DE_RECUSA), 'rodou `codify setup` e escolheu não ativar; apague este arquivo ou rode `codify completion instalar`\n')
    mensagens.linha(estilo.suave(`  Sem problema. Se mudar de ideia: ${BINARIO} completion instalar\n`))

    return
  }

  for (const id of escolhidos) {
    const { perfil, alterado } = await instalarNoShell(id, { env, plataforma, executar, sugestoes })
    mensagens.ok(`${id}: ${alterado ? 'perfil atualizado' : 'já estava ligado'} (${perfil})`)
  }
  mensagens.linha(estilo.suave('  Abra um novo terminal para valer.\n'))
}
