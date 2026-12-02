// Várias tarefas demoradas ao mesmo tempo (composer install, bun install, uv sync…) num bloco que
// se redesenha: uma linha por tarefa, com spinner, tempo e a última linha que o programa escreveu.
// Sem animação (CI, pipe), escreve só "texto…" ao começar e uma linha ao terminar cada uma.
import { CORES } from './estilo.mjs'
import { larguraDoTerminal, semAnsi } from './tabela.mjs'
import { formatarTempo } from './spinner.mjs'

const QUADROS = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']

/** A última linha com texto de um pedaço de saída (o progresso do composer/bun usa \r). */
export function ultimaLinhaDe(texto) {
  const linhas = semAnsi(texto).split(/[\r\n]+/).map(linha => linha.trim()).filter(Boolean)

  return linhas.at(-1) ?? ''
}

/** Corta com reticências para caber em `limite` colunas. */
const caber = (texto, limite) => (limite <= 0 ? '' : texto.length > limite ? `${texto.slice(0, Math.max(0, limite - 1))}…` : texto)

/**
 * @typedef {object} TarefaParalela
 * @property {string} texto
 * @property {(aoSaida: (texto: string) => void) => Promise<{ ok: boolean }>} executar
 */

/**
 * Roda todas as tarefas ao mesmo tempo e espera as últimas terminarem (uma falha não interrompe as outras).
 *
 * @template {{ ok: boolean }} R
 * @param {Array<{ texto: string, executar: (aoSaida: (texto: string) => void) => Promise<R> }>} tarefas
 * @param {object} opcoes
 * @param {{ write(texto: string): unknown, columns?: number }} opcoes.saida
 * @param {{ animar: boolean }} opcoes.terminal
 * @param {ReturnType<typeof import('./estilo.mjs').criarEstilo>} opcoes.estilo
 * @param {string} [opcoes.recuo]
 * @returns {Promise<Array<{ resultado: R, tempo: string }>>} na ordem das tarefas
 */
export async function comProgressoParalelo(tarefas, { saida, terminal, estilo, recuo = '      ' }) {
  const inicio = Date.now()
  const estados = tarefas.map(() => ({ fim: null, ok: null, ultima: '' }))
  const largura = larguraDoTerminal(saida)
  const larguraDoNome = Math.max(...tarefas.map(({ texto }) => texto.length))
  let desenhado = false
  let quadro = 0
  let timer = null

  const linha = (tarefa, estado) => {
    const tempo = formatarTempo((estado.fim ?? Date.now()) - inicio)
    const icone = estado.ok === null ? estilo.rgb(CORES.AZUL, QUADROS[quadro % QUADROS.length]) : estado.ok ? estilo.verde('✔') : estilo.vermelho('✖')
    const folga = largura - recuo.length - 2 - larguraDoNome - 1 - tempo.length - 4

    return `${recuo}${icone} ${tarefa.texto.padEnd(larguraDoNome)} ${estilo.suave(tempo.padStart(6))}  ${estilo.suave(caber(estado.ultima, folga))}`
  }

  const desenhar = () => {
    const bloco = tarefas.map((tarefa, i) => `\r\x1b[2K${linha(tarefa, estados[i])}\n`).join('')
    saida.write(`${desenhado ? `\x1b[${tarefas.length}A` : ''}${bloco}`)
    desenhado = true
  }

  if (terminal.animar) {
    saida.write('\x1b[?25l')
    desenhar()
    timer = setInterval(() => {
      quadro++
      desenhar()
    }, 80)
  } else {
    tarefas.forEach(({ texto }) => saida.write(`${recuo}${texto}…\n`))
  }

  try {
    return await Promise.all(
      tarefas.map(async (tarefa, i) => {
        const estado = estados[i]
        const resultado = await tarefa.executar(texto => {
          estado.ultima = ultimaLinhaDe(texto) || estado.ultima
        })

        estado.fim = Date.now()
        estado.ok = resultado.ok
        if (!terminal.animar) {
          saida.write(`${recuo}${resultado.ok ? estilo.verde('✔') : estilo.vermelho('✖')} ${tarefa.texto} ${estilo.suave(`(${formatarTempo(estado.fim - inicio)})`)}\n`)
        }

        return { resultado, tempo: formatarTempo(estado.fim - inicio) }
      }),
    )
  } finally {
    if (timer) {
      clearInterval(timer)
      estados.forEach(estado => {
        estado.ultima = ''
      })
      desenhar()
      saida.write('\x1b[?25h')
    }
  }
}
