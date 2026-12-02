// O que o Tab sugere para `codify …`. Função pura: recebe a linha digitada até o cursor e devolve
// os candidatos (um por linha na saída do `codify completar`). Os scripts de shell só perguntam.
//
//   "codify "               → comandos
//   "codify se"             → setup
//   "codify dev --o"        → --only=, (flags do dev que ainda não entraram)
//   "codify dev --only=a,s" → --only=a,server  (nomes de serviço da config)
//   "codify completion "    → powershell, zsh, bash, instalar, remover

import { BINARIO } from '../constantes.mjs'

/** Flags que valem para o `codify` inteiro (antes do comando). */
export const OPCOES_GLOBAIS = ['--help', '--version']

/** Flags cujo valor é uma lista de serviços da config. */
const OPCOES_DE_SERVICOS = ['--only=', '--except=']

/**
 * Separa "codify dev --on" em { anteriores: ['dev'], atual: '--on' }. Sem espaço no fim, a última
 * palavra é a que está sendo digitada; com espaço, a palavra atual é vazia.
 *
 * @param {string} linha texto da linha de comando até o cursor
 * @returns {{ anteriores: string[], atual: string }}
 */
export function separarLinha(linha) {
  const palavras = linha.trimStart().split(/\s+/).filter(Boolean)
  const digitando = !/\s$/.test(linha) && palavras.length > 1
  const atual = digitando ? palavras.pop() : ''

  // O primeiro token é o próprio `codify` (os shells nunca pedem Tab para ele).
  return { anteriores: palavras.slice(1), atual }
}

const comPrefixo = (lista, prefixo) => lista.filter(item => item.toLowerCase().startsWith(prefixo.toLowerCase()))

/**
 * @param {object} dados
 * @param {string[]} dados.anteriores palavras já digitadas depois de `codify`
 * @param {string} dados.atual a palavra sob o cursor (pode ser vazia)
 * @param {import('../comandos/tipos.mjs').Comando[]} dados.comandos
 * @param {() => string[]} [dados.servicos] nomes dos serviços da config (só é chamado quando precisa)
 * @returns {string[]}
 */
export function candidatosDe({ anteriores, atual, comandos, servicos = () => [] }) {
  const visiveis = comandos.filter(comando => !comando.oculto)

  if (anteriores.length === 0) {
    return atual.startsWith('-')
      ? comPrefixo(OPCOES_GLOBAIS, atual)
      : comPrefixo(visiveis.map(comando => comando.nome), atual)
  }

  const comando = comandos.find(({ nome }) => nome === anteriores[0])

  if (!comando) {
    return []
  }

  const opcao = OPCOES_DE_SERVICOS.find(nome => atual.startsWith(nome))

  if (opcao) {
    return servicosDaLista(opcao, atual, servicos, comando)
  }

  if (atual.startsWith('-')) {
    const usadas = new Set(anteriores.slice(1).filter(palavra => palavra.startsWith('-')).map(nomeDaOpcao))

    return comPrefixo((comando.opcoes ?? []).filter(item => !usadas.has(nomeDaOpcao(item))), atual)
  }

  // Depois do comando, sem "-": só os comandos que têm subcomandos (ex.: `codify completion`).
  return anteriores.length === 1 ? comPrefixo(comando.subcomandos ?? [], atual) : []
}

/** "--only=a,b" → "--only"; "--inline" → "--inline". */
const nomeDaOpcao = texto => texto.split('=')[0]

/**
 * `--only=a,ser` → `--only=a,server`: completa o último nome da lista e não repete os que já estão.
 * Só para comandos que declaram a opção em `opcoes`.
 */
function servicosDaLista(opcao, atual, servicos, comando) {
  if (!comando.opcoes?.includes(opcao)) {
    return []
  }

  const escolhidos = atual.slice(opcao.length).split(',')
  const parcial = escolhidos.pop()
  const antes = escolhidos.length ? `${escolhidos.join(',')},` : ''

  return comPrefixo(servicos().filter(nome => !escolhidos.includes(nome)), parcial).map(nome => `${opcao}${antes}${nome}`)
}

/** Os comandos que aparecem na sugestão (`codify dev`, `codify parar`…), na ordem do help. */
export const comandosParaSugerir = comandos => comandos.filter(comando => !comando.oculto).map(comando => `${BINARIO} ${comando.nome}`)
