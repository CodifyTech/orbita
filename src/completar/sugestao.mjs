// A "sugestão pendente": o próximo comando que o Órbita recomenda ao dev (ex.: `codify dev` quando o
// `setup` termina). O Órbita grava, e a integração do shell (PowerShell, zsh, bash) lê e mostra no
// prompt: texto cinza no pwsh e no zsh, texto já digitado no bash.
//
// O arquivo fica em ~/.codify/proxima (ou CODIFY_ESTADO/proxima) e tem duas linhas:
//
//   1767312000        ← segundos desde 1970, para a sugestão vencer sozinha depois de um dia
//   codify dev        ← o comando
//
// O mesmo formato é lido pelos scripts de shell; mude os dois juntos.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BINARIO } from '../constantes.mjs'

export const VALIDADE_DA_SUGESTAO_S = 24 * 60 * 60
export const NOME_DO_ARQUIVO_DA_SUGESTAO = 'proxima'

/**
 * Pasta onde o Órbita guarda o que é desta máquina (a sugestão e os scripts de shell).
 *
 * @param {Record<string, string | undefined>} env
 * @param {NodeJS.Platform} [plataforma]
 * @returns {string | null} null quando nem a pasta do usuário se sabe (ex.: env vazio nos testes)
 */
export function pastaDeEstado(env, plataforma = process.platform) {
  if (env.CODIFY_ESTADO) {
    return env.CODIFY_ESTADO
  }

  const casa = casaDoUsuario(env, plataforma)

  return casa ? join(casa, '.codify') : null
}

/** Pasta do usuário (no Windows, a do perfil; o HOME do Git Bash aponta para a mesma). */
export function casaDoUsuario(env, plataforma = process.platform) {
  return plataforma === 'win32' ? (env.USERPROFILE ?? env.HOME) : env.HOME
}

const arquivoDaSugestao = (env, plataforma) => {
  const pasta = pastaDeEstado(env, plataforma)

  return pasta ? join(pasta, NOME_DO_ARQUIVO_DA_SUGESTAO) : null
}

/**
 * @param {string} comando ex.: "codify dev"
 * @param {{ env: Record<string, string | undefined>, agora?: number, plataforma?: NodeJS.Platform }} opcoes
 * @returns {boolean} false = não há onde gravar (nada acontece, o dev só não vê a sugestão)
 */
export function gravarSugestao(comando, { env, agora = Date.now(), plataforma }) {
  const arquivo = arquivoDaSugestao(env, plataforma)

  if (!arquivo) {
    return false
  }

  try {
    mkdirSync(pastaDeEstado(env, plataforma), { recursive: true })
    writeFileSync(arquivo, `${Math.floor(agora / 1000)}\n${comando}\n`)

    return true
  } catch {
    return false
  }
}

/**
 * Texto de um arquivo de sugestão → o comando, ou null se não é válido ou já venceu.
 *
 * @param {string} texto
 * @param {number} agora ms
 * @returns {string | null}
 */
export function interpretarSugestao(texto, agora) {
  const [instante, comando] = texto.split(/\r?\n/)
  const segundos = Number(instante)
  const idade = Math.floor(agora / 1000) - segundos

  if (!/^\d+$/.test(instante ?? '') || !comando?.trim() || idade < 0 || idade > VALIDADE_DA_SUGESTAO_S) {
    return null
  }

  return comando.trim()
}

/** @returns {string | null} o comando pendente, ou null */
export function lerSugestao({ env, agora = Date.now(), plataforma }) {
  const arquivo = arquivoDaSugestao(env, plataforma)

  try {
    return arquivo ? interpretarSugestao(readFileSync(arquivo, 'utf8'), agora) : null
  } catch {
    return null
  }
}

export function apagarSugestao({ env, plataforma }) {
  const arquivo = arquivoDaSugestao(env, plataforma)

  if (arquivo) {
    rmSync(arquivo, { force: true })
  }
}

/**
 * O dev rodou `codify <nome>`: se era isso que estava sugerido, a sugestão cumpriu o papel e sai.
 * Nunca lança (rodar um comando não pode falhar por causa disso).
 */
export function consumirSugestao(nome, { env, agora, plataforma }) {
  try {
    if (lerSugestao({ env, agora, plataforma }) === `${BINARIO} ${nome}`) {
      apagarSugestao({ env, plataforma })
    }
  } catch {
    // sem permissão na pasta, disco cheio…: a sugestão só vence sozinha depois
  }
}
