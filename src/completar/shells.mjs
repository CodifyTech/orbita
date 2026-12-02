// Os shells que o Órbita sabe integrar: o script de cada um (src/completar/shells/codify.*), o
// perfil onde a linha de carga entra e como descobrir se ele existe na máquina.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { casaDoUsuario } from './sugestao.mjs'

/**
 * @typedef {object} Shell
 * @property {string} id               o que se digita em `--shell=`
 * @property {string} rotulo
 * @property {string} modelo           arquivo em src/completar/shells/
 * @property {string} extensao         do script instalado em ~/.codify/completion.<extensao>
 * @property {(trecho: string) => string[]} carga  linhas do bloco do perfil; recebe o nome do script
 */

/** @type {Record<string, Shell>} */
export const SHELLS = {
  powershell: {
    id: 'powershell',
    rotulo: 'PowerShell 7 (pwsh)',
    modelo: 'codify.ps1',
    extensao: 'ps1',
    carga: script => [
      '# Autocomplete do codify (Tab e sugestão do próximo comando). Remova com `codify completion remover`.',
      `$__codifyScript = Join-Path ($env:CODIFY_ESTADO ?? (Join-Path $HOME '.codify')) '${script}'`,
      'if (Test-Path $__codifyScript) { . $__codifyScript }',
    ],
  },
  zsh: {
    id: 'zsh',
    rotulo: 'zsh',
    modelo: 'codify.zsh',
    extensao: 'zsh',
    carga: script => [
      '# Autocomplete do codify (Tab e sugestão do próximo comando). Remova com `codify completion remover`.',
      `[[ -r "\${CODIFY_ESTADO:-$HOME/.codify}/${script}" ]] && source "\${CODIFY_ESTADO:-$HOME/.codify}/${script}"`,
    ],
  },
  bash: {
    id: 'bash',
    rotulo: 'bash (Git Bash)',
    modelo: 'codify.bash',
    extensao: 'bash',
    carga: script => [
      '# Autocomplete do codify (Tab e sugestão do próximo comando). Remova com `codify completion remover`.',
      `[[ -r "\${CODIFY_ESTADO:-$HOME/.codify}/${script}" ]] && source "\${CODIFY_ESTADO:-$HOME/.codify}/${script}"`,
    ],
  },
}

export const IDS_DOS_SHELLS = Object.keys(SHELLS)

/** Nome do script instalado, ex.: "completion.zsh". */
export const nomeDoScript = shell => `completion.${shell.extensao}`

/**
 * O script do shell, com a lista de comandos do Órbita no lugar dos marcadores.
 *
 * @param {Shell} shell
 * @param {string[]} sugestoes ex.: ['codify dev', 'codify parar']
 * @returns {string} sempre com fim de linha LF (o zsh e o bash não aceitam CRLF)
 */
export function gerarScript(shell, sugestoes) {
  const modelo = readFileSync(new URL(`./shells/${shell.modelo}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n')

  return modelo
    .replace('@COMANDOS_CS@', sugestoes.map(texto => `"${texto}"`).join(', '))
    .replace('@COMANDOS_ZSH@', sugestoes.map(texto => `'${texto}'`).join(' '))
}

/** Qual shell o dev está usando agora (só um palpite: o dev confirma ou muda no setup). */
export function shellAtual(env, plataforma = process.platform) {
  if (env.MSYSTEM) {
    return 'bash'
  }
  if (/zsh$/.test(env.SHELL ?? '')) {
    return 'zsh'
  }
  if (/bash$/.test(env.SHELL ?? '')) {
    return 'bash'
  }

  return plataforma === 'win32' ? 'powershell' : 'bash'
}

/**
 * Perfil onde o bloco entra. O do PowerShell só o próprio pwsh sabe dizer (a pasta Documentos pode
 * estar no OneDrive), por isso `perfilDoPowershell` vem de fora; sem ele, o caminho padrão.
 */
export function arquivoDoPerfil(id, { env, plataforma = process.platform, perfilDoPowershell = null }) {
  const casa = casaDoUsuario(env, plataforma) ?? ''

  if (id === 'powershell') {
    return perfilDoPowershell || (plataforma === 'win32'
      ? join(casa, 'Documents', 'PowerShell', 'Microsoft.PowerShell_profile.ps1')
      : join(env.XDG_CONFIG_HOME ?? join(casa, '.config'), 'powershell', 'Microsoft.PowerShell_profile.ps1'))
  }

  return id === 'zsh' ? join(env.ZDOTDIR ?? casa, '.zshrc') : join(casa, '.bashrc')
}
