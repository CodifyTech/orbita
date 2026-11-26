// Android pelo adb: achar o adb, listar aparelhos, `adb reverse`, ver se o app está instalado e abri-lo.
// Quem interpreta a saída do adb (lerDispositivos, lerPacotes) é função pura; o resto usa o
// `executar` recebido e nunca lança.
import { existsSync } from 'node:fs'
import path from 'node:path'
import { executar as executarPadrao } from './executar.mjs'

/**
 * @typedef {object} Dispositivo
 * @property {string} serial          ex.: "emulator-5554", "R58M12ABCDE", "192.168.0.20:5555"
 * @property {string} estado          "device" (pronto), "unauthorized", "offline", "sem-permissao"…
 * @property {boolean} emulador       o serial começa com "emulator-"
 * @property {string | null} modelo   do `model:` (com "_" → espaço), ou null
 */

/**
 * Caminhos absolutos possíveis do adb, na ordem em que vale tentar: `ANDROID_HOME`,
 * `ANDROID_SDK_ROOT` e a pasta padrão do SDK do Android Studio em cada sistema
 * (win32 `%LOCALAPPDATA%\Android\Sdk`, darwin `~/Library/Android/sdk`, linux `~/Android/Sdk`).
 * Lê só o `env` recebido (não o do processo). Sem duplicados; variáveis vazias são ignoradas.
 *
 * @param {{ env?: Record<string, string | undefined>, plataforma?: NodeJS.Platform }} [opcoes]
 * @returns {string[]}
 */
export function candidatosDoAdb({ env = process.env, plataforma = process.platform } = {}) {
  const windows = plataforma === 'win32'
  const caminho = windows ? path.win32 : path.posix
  const adb = windows ? 'adb.exe' : 'adb'
  const valor = nome => (env[nome] ?? '').trim() || null

  const sdks = [valor('ANDROID_HOME'), valor('ANDROID_SDK_ROOT')]

  if (windows) {
    const local = valor('LOCALAPPDATA') ?? (valor('USERPROFILE') && caminho.join(valor('USERPROFILE'), 'AppData', 'Local'))
    sdks.push(local && caminho.join(local, 'Android', 'Sdk'))
  } else {
    const casa = valor('HOME')
    sdks.push(casa && (plataforma === 'darwin' ? caminho.join(casa, 'Library', 'Android', 'sdk') : caminho.join(casa, 'Android', 'Sdk')))
  }

  const candidatos = sdks.filter(Boolean).map(sdk => caminho.join(sdk, 'platform-tools', adb))

  return [...new Set(candidatos)]
}

/**
 * Acha um adb que responde: o do PATH (devolve "adb"), senão o primeiro candidato de
 * `candidatosDoAdb` que existe e responde ao `adb version`. Null se não há nenhum.
 *
 * @param {{
 *   executar?: import('./executar.mjs').Executor,
 *   env?: Record<string, string | undefined>,
 *   plataforma?: NodeJS.Platform,
 *   existe?: (caminho: string) => boolean,
 * }} [opcoes]
 * @returns {Promise<string | null>}
 */
export async function localizarAdb({
  executar = executarPadrao,
  env = process.env,
  plataforma = process.platform,
  existe = existsSync,
} = {}) {
  if ((await executar('adb', ['version'], { timeout: 5000 })).ok) {
    return 'adb'
  }

  for (const caminho of candidatosDoAdb({ env, plataforma })) {
    if (existe(caminho) && (await executar(caminho, ['version'], { timeout: 5000 })).ok) {
      return caminho
    }
  }

  return null
}

/**
 * Interpreta a saída do `adb devices -l`. Ignora o cabeçalho, linhas vazias e os avisos do
 * daemon (`* daemon not running…`). Aceita fim de linha do Windows.
 *
 * @param {string} saida
 * @returns {Dispositivo[]}
 */
export function lerDispositivos(saida) {
  const dispositivos = []

  for (const bruta of String(saida ?? '').split(/\r?\n/)) {
    const linha = bruta.trim()

    if (!linha || linha.startsWith('*') || /^List of devices attached/i.test(linha)) {
      continue
    }

    const [serial, ...resto] = linha.split(/\s+/)
    const depois = resto.join(' ')

    if (!depois) {
      continue
    }

    dispositivos.push({
      serial,
      estado: /^no permissions/i.test(depois) ? 'sem-permissao' : resto[0],
      emulador: serial.startsWith('emulator-'),
      modelo: /(?:^|\s)model:(\S+)/.exec(depois)?.[1].replace(/_/g, ' ') ?? null,
    })
  }

  return dispositivos
}

/**
 * Aparelhos conectados (`adb devices -l`). Timeout folgado: o daemon pode demorar a subir.
 * Falha → lista vazia.
 *
 * @param {string} adb
 * @param {{ executar?: import('./executar.mjs').Executor }} [opcoes]
 * @returns {Promise<Dispositivo[]>}
 */
export async function listarDispositivos(adb, { executar = executarPadrao } = {}) {
  const { ok, saida } = await executar(adb, ['devices', '-l'], { timeout: 10_000 })

  return ok ? lerDispositivos(saida) : []
}

/**
 * `adb reverse tcp:<porta> tcp:<porta>`: a porta do aparelho passa a chegar no computador
 * (o app acessa `localhost:<porta>` pelo cabo, sem depender do Wi-Fi).
 *
 * @param {string} adb
 * @param {string} serial
 * @param {number} porta
 * @param {{ executar?: import('./executar.mjs').Executor }} [opcoes]
 * @returns {Promise<boolean>}
 */
export async function reverter(adb, serial, porta, { executar = executarPadrao } = {}) {
  const { ok } = await executar(adb, ['-s', serial, 'reverse', `tcp:${porta}`, `tcp:${porta}`])

  return ok
}

/**
 * Nomes dos pacotes da saída do `pm list packages` (linhas `package:<nome>`).
 *
 * @param {string} saida
 * @returns {string[]}
 */
export function lerPacotes(saida) {
  return String(saida ?? '')
    .split(/\r?\n/)
    .map(linha => /^\s*package:(\S+)/.exec(linha)?.[1])
    .filter(Boolean)
}

/**
 * O pacote está instalado no aparelho? O `pm list packages <filtro>` busca por substring, então só
 * conta o nome EXATO (`tech.codify.app.dev` não serve para `tech.codify.app`).
 *
 * @param {string} adb
 * @param {string} serial
 * @param {string} pacote
 * @param {{ executar?: import('./executar.mjs').Executor }} [opcoes]
 * @returns {Promise<boolean>}
 */
export async function pacoteInstalado(adb, serial, pacote, { executar = executarPadrao } = {}) {
  const { ok, saida } = await executar(adb, ['-s', serial, 'shell', 'pm', 'list', 'packages', pacote])

  return ok && lerPacotes(saida).includes(pacote)
}

/** Põe o texto entre aspas simples para o sh do aparelho (a aspa simples de dentro vira `'\''`). */
const aspasDoShell = texto => `'${texto.replace(/'/g, `'\\''`)}'`

/**
 * Abre o app no aparelho. Com `url` (ex.: o deep link do dev client), tenta
 * `am start -a android.intent.action.VIEW -d <url> <pacote>`; se falhar, ou sem `url`, lança o app
 * pelo launcher (`monkey -p <pacote> -c android.intent.category.LAUNCHER 1`).
 *
 * - O `adb shell` junta os argumentos numa linha e quem interpreta é o sh do Android: a url (que
 *   tem `?` e `&`) vai entre aspas simples dentro do argumento, senão o `&` cortaria o comando.
 * - O `am start` sai com 0 mesmo quando falha: é falha se a saída ou o erro contém `Error` ou
 *   `does not exist`. O `monkey` sem atividade lançável avisa `monkey aborted`.
 *
 * @param {string} adb
 * @param {string} serial
 * @param {{ url?: string, pacote: string }} alvo
 * @param {{ executar?: import('./executar.mjs').Executor }} [opcoes]
 * @returns {Promise<boolean>}
 */
export async function abrirNoAparelho(adb, serial, { url, pacote }, { executar = executarPadrao } = {}) {
  if (url) {
    const args = ['-s', serial, 'shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', aspasDoShell(url)]
    const { ok, saida, erro } = await executar(adb, pacote ? [...args, pacote] : args)

    if (ok && !/Error|does not exist/.test(`${saida}\n${erro}`)) {
      return true
    }
  }

  if (!pacote) {
    return false
  }

  const { ok, saida, erro } = await executar(adb, [
    '-s', serial, 'shell', 'monkey', '-p', pacote, '-c', 'android.intent.category.LAUNCHER', '1',
  ])

  return ok && !/monkey aborted|No activities found/i.test(`${saida}\n${erro}`)
}
