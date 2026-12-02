// Liga e desliga a integração com o shell: grava o script em ~/.codify/ e põe (ou tira) o bloco de
// carga no perfil do dev. Cada função aceita `executar` e `plataforma` para os testes.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { executar as executarPadrao } from '../ambiente/executar.mjs'
import { ErroDeUso } from '../erros.mjs'
import { aplicarBloco, removerBloco, temBloco } from './perfil.mjs'
import { arquivoDoPerfil, gerarScript, nomeDoScript, SHELLS } from './shells.mjs'
import { pastaDeEstado } from './sugestao.mjs'

/**
 * @typedef {object} Ambiente
 * @property {Record<string, string | undefined>} env
 * @property {NodeJS.Platform} [plataforma]
 * @property {import('../ambiente/executar.mjs').Executor} [executar]
 */

/** O PowerShell diz onde fica o $PROFILE dele (a pasta Documentos pode estar no OneDrive). null = não achou o pwsh. */
export async function perfilDoPowershell({ executar = executarPadrao } = {}) {
  const resultado = await executar('pwsh', ['-NoProfile', '-NonInteractive', '-Command', '$PROFILE.CurrentUserCurrentHost'], { timeout: 20_000 })
  const caminho = resultado.ok ? resultado.saida.trim().split(/\r?\n/).pop() : ''

  return caminho || null
}

async function perfilDe(id, { env, plataforma, executar }) {
  const doPwsh = id === 'powershell' ? await perfilDoPowershell({ executar }) : null

  return arquivoDoPerfil(id, { env, plataforma, perfilDoPowershell: doPwsh })
}

/**
 * O que o setup oferece: cada shell com o perfil que seria alterado e se já está instalado.
 *
 * @param {Ambiente} ambiente
 * @returns {Promise<{ id: string, rotulo: string, perfil: string, instalado: boolean, existe: boolean }[]>}
 */
export async function situacaoDosShells({ env, plataforma = process.platform, executar = executarPadrao }) {
  const situacao = []

  for (const shell of Object.values(SHELLS)) {
    const perfil = await perfilDe(shell.id, { env, plataforma, executar })
    const existe = existsSync(perfil)

    situacao.push({
      id: shell.id,
      rotulo: shell.rotulo,
      perfil,
      existe,
      instalado: existe && temBloco(readFileSync(perfil, 'utf8')),
    })
  }

  return situacao
}

/**
 * @param {string} id
 * @param {Ambiente & { sugestoes: string[] }} dados sugestoes = os comandos do Órbita (`codify dev`…)
 * @returns {Promise<{ perfil: string, script: string, alterado: boolean, backup: string | null }>}
 */
export async function instalarNoShell(id, { env, plataforma = process.platform, executar = executarPadrao, sugestoes }) {
  const shell = SHELLS[id]
  const pasta = pastaDeEstado(env, plataforma)

  if (!pasta) {
    throw new ErroDeUso('Não achei a sua pasta de usuário (HOME/USERPROFILE).', 'Defina CODIFY_ESTADO com a pasta onde o Órbita pode guardar o script.')
  }

  const script = join(pasta, nomeDoScript(shell))
  mkdirSync(pasta, { recursive: true })
  writeFileSync(script, gerarScript(shell, sugestoes))

  const perfil = await perfilDe(id, { env, plataforma, executar })
  const atual = existsSync(perfil) ? readFileSync(perfil, 'utf8') : ''
  const novo = aplicarBloco(atual, shell.carga(nomeDoScript(shell)))

  if (novo === atual) {
    return { perfil, script, alterado: false, backup: null }
  }

  mkdirSync(dirname(perfil), { recursive: true })
  const backup = existsSync(perfil) ? guardarBackup(perfil) : null
  writeFileSync(perfil, novo)

  return { perfil, script, alterado: true, backup }
}

/** Cópia do perfil como estava antes do Órbita (só a primeira vez: depois ela seria o perfil já alterado). */
function guardarBackup(perfil) {
  const backup = `${perfil}.codify.bak`

  if (!existsSync(backup)) {
    copyFileSync(perfil, backup)
  }

  return backup
}

/** Tira o bloco do perfil e apaga o script do shell. @returns {Promise<{ perfil: string, removido: boolean }>} */
export async function removerDoShell(id, { env, plataforma = process.platform, executar = executarPadrao }) {
  const shell = SHELLS[id]
  const perfil = await perfilDe(id, { env, plataforma, executar })
  const pasta = pastaDeEstado(env, plataforma)

  if (pasta) {
    rmSync(join(pasta, nomeDoScript(shell)), { force: true })
  }

  const atual = existsSync(perfil) ? readFileSync(perfil, 'utf8') : ''

  if (!temBloco(atual)) {
    return { perfil, removido: false }
  }

  writeFileSync(perfil, removerBloco(atual))

  return { perfil, removido: true }
}
