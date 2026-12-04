// O lado Android nativo dos apps mobile (Expo/React Native e Ionic com Capacitor): APK de teste e
// Android Studio. O painel roda como tarefa (menu `a`), com a pasta do app como cwd, no mesmo
// espírito do expo/acao.mjs:
//
//   gerar <tipo> <gerenciador> [variavelDaApi]  monta o APK (tipo: expo | capacitor)
//   instalar <tipo>                              `adb install -r` em cada aparelho Android autorizado
//   studio <tipo> <gerenciador>                  abre a pasta android/ no Android Studio (cria antes, se falta)
//
// Expo: `expo prebuild` (se não há android/) + Gradle `assembleRelease`. O build release embute o JS
// (abre sem o Metro) e o template do Expo assina com a chave de debug: serve para teste, não para a loja.
// Capacitor: build web + `cap add android` (se não há android/) + `cap sync android` + Gradle
// `assembleDebug` (o debug do Capacitor já leva os arquivos web dentro).
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  candidatosDoJava,
  comandoDoAndroidStudio,
  instalarApk,
  listarDispositivos,
  localizarAdb,
  localizarAndroidStudio,
  localizarSdk,
} from '../ambiente/android.mjs'
import { lerEnvs } from '../ambiente/env.mjs'
import { executar as executarPadrao, executarVisivel as executarVisivelPadrao, linhaDeComando, precisaDeShell } from '../ambiente/executar.mjs'
import { ipDaRedeLocal } from '../ambiente/rede.mjs'
import { abrirPrograma } from '../ambiente/sistema.mjs'
import { apontaParaEstaMaquina, comOrigem } from '../projeto/urls.mjs'
import { comandoDoBinario } from './binario.mjs'

export const SCRIPT_DO_APK = fileURLToPath(import.meta.url)

/** @typedef {'expo' | 'capacitor'} TipoDeApk */

/** Arquivos que o build de produção (Expo e Vite) lê, do menos para o mais forte. */
const ARQUIVOS_ENV_DO_BUILD = ['.env', '.env.local', '.env.production', '.env.production.local']

/**
 * Onde o Gradle deixa o APK, relativo à pasta do app.
 *
 * @param {TipoDeApk} tipo
 */
export const caminhoDoApk = tipo =>
  tipo === 'expo' ? join('android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk') : join('android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk')

/**
 * O app Ionic usa Capacitor (tem como virar APK)? Pelas dependências do package.json.
 *
 * @param {string} pasta
 */
export function usaCapacitor(pasta) {
  try {
    const pacote = JSON.parse(readFileSync(join(pasta, 'package.json'), 'utf8'))
    const dependencias = { ...pacote.dependencies, ...pacote.devDependencies }

    return ['@capacitor/core', '@capacitor/cli', '@capacitor/android'].some(nome => nome in dependencias)
  } catch {
    return false
  }
}

/**
 * As ações do menu `a` para gerar e instalar o APK de teste.
 *
 * @param {TipoDeApk} tipo
 * @param {import('./tipos.mjs').Grupo} grupo
 * @param {import('./tipos.mjs').Contexto} contexto
 * @param {{ instalar?: boolean }} [opcoes]  instalar: mostra a ação de instalar (há adb)
 * @returns {import('../plano/tipos.mjs').AcaoDoPlano[]}
 */
export function acoesDoApk(tipo, grupo, { projeto }, { instalar = true } = {}) {
  const variavel = grupo.servicos[0].preset?.variavelDaApi ?? '-'
  const acao = (...args) => linhaDeComando(process.execPath, [SCRIPT_DO_APK, ...args])

  return [
    {
      titulo: 'Gerar APK de teste (Android)',
      detalhe: tipo === 'expo' ? 'build release com o JS embutido (abre sem o Metro)' : 'build web + cap sync + Gradle debug',
      comando: acao('gerar', tipo, projeto.config.gerenciador, variavel),
      cwd: grupo.cwd,
    },
    ...(instalar
      ? [
          {
            titulo: 'Instalar o APK de teste no Android',
            detalhe: tipo === 'expo' ? 'adb install -r (substitui o dev client no aparelho)' : 'adb install -r nos aparelhos conectados',
            comando: acao('instalar', tipo),
            cwd: grupo.cwd,
          },
        ]
      : []),
    {
      titulo: 'Abrir no Android Studio',
      detalhe: tipo === 'expo' ? 'pasta android/ (gera com expo prebuild se não existe)' : 'pasta android/ (cria com cap add android se não existe)',
      comando: acao('studio', tipo, projeto.config.gerenciador),
      cwd: grupo.cwd,
    },
  ]
}

/**
 * As etapas que criam a pasta android/ quando ela não existe (antes de abrir no Android Studio): as
 * de `etapasDoApk` sem o Gradle, e no Capacitor sem o `cap sync` (o `cap add` já copia o app web).
 *
 * @param {{ tipo: TipoDeApk, gerenciador: string, scripts: Record<string, string>, plataforma?: NodeJS.Platform }} dados
 * @returns {Etapa[]}
 */
export function etapasDoProjetoNativo(dados) {
  return etapasDoApk({ ...dados, temAndroid: false }).filter(etapa => !etapa.subpasta && !etapa.args.includes('sync'))
}

/**
 * @typedef {object} Etapa
 * @property {string} titulo
 * @property {string} comando
 * @property {string[]} args
 * @property {string} [subpasta]  relativa à pasta do app (o Gradle roda em android/)
 */

/**
 * As etapas do build, na ordem.
 *
 * @param {object} dados
 * @param {TipoDeApk} dados.tipo
 * @param {string} dados.gerenciador
 * @param {Record<string, string>} dados.scripts  scripts do package.json do app
 * @param {boolean} dados.temAndroid               a pasta android/ já existe
 * @param {NodeJS.Platform} [dados.plataforma]
 * @returns {Etapa[]}
 */
export function etapasDoApk({ tipo, gerenciador, scripts, temAndroid, plataforma = process.platform }) {
  const gradle = tarefa => ({
    titulo: `Compilando o APK (Gradle ${tarefa})`,
    comando: plataforma === 'win32' ? 'gradlew.bat' : './gradlew',
    args: [tarefa],
    subpasta: 'android',
  })
  const binario = (titulo, nome, args) => {
    const [comando, argumentos] = comandoDoBinario(gerenciador, nome, args)

    return { titulo, comando, args: argumentos }
  }

  if (tipo === 'expo') {
    return [
      ...(temAndroid ? [] : [binario('Gerando o projeto nativo (expo prebuild)', 'expo', ['prebuild', '--platform', 'android', '--no-install'])]),
      gradle('assembleRelease'),
    ]
  }

  return [
    ...(scripts.build ? [{ titulo: 'Build do app web', comando: gerenciador, args: ['run', 'build'] }] : []),
    ...(temAndroid ? [] : [binario('Criando o projeto Android (cap add android)', 'cap', ['add', 'android'])]),
    binario('Copiando o app web para o Android (cap sync)', 'cap', ['sync', 'android']),
    gradle('assembleDebug'),
  ]
}

/**
 * O que avisar sobre a URL da API que vai embutida no APK. Avisos, não erros: o dev pode querer
 * justamente testar pelo cabo.
 *
 * @param {object} dados
 * @param {TipoDeApk} dados.tipo
 * @param {string | null} dados.variavel  ex.: EXPO_PUBLIC_API_URL
 * @param {string} dados.valor            o valor que o build vai ler
 * @param {string | null} dados.ip        IP desta máquina na rede local
 * @returns {string[]}
 */
export function avisosDaApi({ tipo, variavel, valor, ip }) {
  if (!variavel || !valor) {
    return []
  }

  const avisos = []
  if (apontaParaEstaMaquina(valor)) {
    let sugestao = ''
    try {
      const porta = new URL(valor).port
      sugestao = ip ? ` (ex.: ${variavel}=${comOrigem(valor, `http://${ip}${porta ? `:${porta}` : ''}`)}, com DEV_SERVER_HOST=0.0.0.0 na API)` : ''
    } catch {}
    avisos.push(
      `⚠ O APK vai chamar a API em ${valor}: no celular, esse endereço é o próprio aparelho. Só funciona com o cabo e o adb reverse (ação "Reconectar o Android"). ` +
        `Para testar sem cabo, aponte ${variavel} para o IP da rede${sugestao} ou para a homologação no .env.production.local e gere de novo.`,
    )
  }
  if (valor.startsWith('http://')) {
    avisos.push(
      tipo === 'expo'
        ? '⚠ A API é http://: o Android bloqueia tráfego sem TLS no build release. Use https ou ponha o expo-build-properties com android.usesCleartextTraffic: true no app.json.'
        : '⚠ A API é http://: o WebView do Capacitor (https://localhost) bloqueia chamadas http://. Use https ou server.androidScheme: "http" no capacitor.config.',
    )
  }

  return avisos
}

/**
 * Variáveis que o Gradle precisa e ainda não tem: ANDROID_HOME (se não há local.properties) e
 * JAVA_HOME (se não há `java` no PATH, usa o JDK do Android Studio). Devolve o erro a mostrar
 * quando não acha.
 *
 * @returns {Promise<{ env: Record<string, string>, erro: string | null }>}
 */
export async function ambienteDoGradle(pasta, { executar, env, plataforma, existe }) {
  const extras = {}

  if (!env.ANDROID_HOME && !env.ANDROID_SDK_ROOT && !existe(join(pasta, 'android', 'local.properties'))) {
    const sdk = localizarSdk({ env, plataforma, existe })
    if (!sdk) {
      return { env: extras, erro: 'Android SDK não encontrado. Instale o Android Studio (ele baixa o SDK) ou defina ANDROID_HOME.' }
    }
    extras.ANDROID_HOME = sdk
  }

  if (!env.JAVA_HOME && !(await executar('java', ['-version'], { timeout: 10_000 })).ok) {
    const jdk = candidatosDoJava({ env, plataforma }).find(pasta => existe(pasta))
    if (!jdk) {
      return { env: extras, erro: 'JDK não encontrado. Instale o Android Studio (ele traz o JDK) ou defina JAVA_HOME (JDK 17 ou mais novo).' }
    }
    extras.JAVA_HOME = jdk
  }

  return { env: extras, erro: null }
}

/**
 * @param {string[]} args
 * @param {{
 *   pasta?: string,
 *   executar?: import('../ambiente/executar.mjs').Executor,
 *   executarVisivel?: typeof executarVisivelPadrao,
 *   env?: Record<string, string | undefined>,
 *   plataforma?: NodeJS.Platform,
 *   existe?: (caminho: string) => boolean,
 *   ip?: () => string | null,
 *   abrir?: typeof abrirPrograma,
 *   escrever?: (texto: string) => void,
 * }} [dependencias]
 * @returns {Promise<number>} código de saída
 */
export async function rodarApk(
  [subcomando, tipo, ...args],
  {
    pasta = process.cwd(),
    executar = executarPadrao,
    executarVisivel = executarVisivelPadrao,
    env = process.env,
    plataforma = process.platform,
    existe = existsSync,
    ip = ipDaRedeLocal,
    abrir = abrirPrograma,
    escrever = texto => process.stdout.write(`${texto}\n`),
  } = {},
) {
  if (!['expo', 'capacitor'].includes(tipo) || !['gerar', 'instalar', 'studio'].includes(subcomando)) {
    escrever(`Uso: apk.mjs gerar|instalar|studio expo|capacitor … (recebi ${[subcomando, tipo].filter(Boolean).join(' ') || 'nada'}).`)

    return 2
  }

  if (subcomando === 'studio') {
    const [gerenciador = 'npm'] = args
    const android = join(pasta, 'android')
    const temAndroid = existe(android)
    const studio = localizarAndroidStudio({ env, plataforma, existe })

    if (!studio) {
      escrever('Android Studio não encontrado. Instale-o (https://developer.android.com/studio) ou defina CAPACITOR_ANDROID_STUDIO_PATH com o caminho do executável.')

      return 1
    }
    if (!temAndroid) {
      if (faltaPlataformaAndroid(tipo, gerenciador, { pasta, temAndroid, existe, escrever })) {
        return 1
      }
      escrever('Ainda não há a pasta android/: gerando o projeto nativo antes de abrir.')
      const etapas = etapasDoProjetoNativo({ tipo, gerenciador, scripts: scriptsDe(pasta), plataforma })
      if (!(await rodarEtapas(etapas, { pasta, env: {}, executarVisivel, plataforma, escrever }))) {
        return 1
      }
    }

    const [comando, argumentos] = comandoDoAndroidStudio(studio, android, plataforma)
    if (!(await abrir(comando, argumentos, { cwd: pasta }))) {
      escrever(`✖ Não consegui abrir o Android Studio (${linhaDeComando(comando, argumentos)}).`)

      return 1
    }
    escrever(`✔ Android Studio abrindo ${android}. A primeira abertura sincroniza o Gradle e pode demorar.`)
    if (temAndroid && tipo === 'capacitor') {
      escrever('  Para levar o app web atualizado ao Android, rode o build e o `cap sync android` (a ação "Gerar APK de teste" já faz isso).')
    }

    return 0
  }

  const apk = join(pasta, caminhoDoApk(tipo))

  if (subcomando === 'gerar') {
    const [gerenciador = 'npm', variavel = '-'] = args
    const temAndroid = existe(join(pasta, 'android'))

    if (faltaPlataformaAndroid(tipo, gerenciador, { pasta, temAndroid, existe, escrever })) {
      return 1
    }

    const gradle = await ambienteDoGradle(pasta, { executar, env, plataforma, existe })
    if (gradle.erro) {
      escrever(gradle.erro)

      return 1
    }
    for (const [chave, valor] of Object.entries(gradle.env)) {
      escrever(`${chave}=${valor} (achei sozinho; defina no sistema para não depender disso)`)
    }

    const nomeDaVariavel = variavel === '-' ? null : variavel
    const valor = nomeDaVariavel ? (lerEnvs(ARQUIVOS_ENV_DO_BUILD.map(arquivo => join(pasta, arquivo)))[nomeDaVariavel] ?? '') : ''
    const avisos = avisosDaApi({ tipo, variavel: nomeDaVariavel, valor, ip: ip() })
    avisos.forEach(aviso => escrever(aviso))

    const etapas = etapasDoApk({ tipo, gerenciador, scripts: scriptsDe(pasta), temAndroid, plataforma })
    if (!(await rodarEtapas(etapas, { pasta, env: gradle.env, executarVisivel, plataforma, escrever }))) {
      return 1
    }

    if (!existe(apk)) {
      escrever(`✖ O Gradle terminou, mas não achei o APK em ${apk}.`)

      return 1
    }

    escrever(`✔ APK de teste: ${apk}${tamanho(apk)}`)
    escrever('  Instale pelo cabo com a ação "Instalar o APK de teste no Android" ou mande o arquivo para o celular (permita instalar apps desta fonte).')
    if (tipo === 'expo') {
      escrever('  Assinado com a chave de debug: serve para teste, não para a Play Store.')
    }
    if (avisos.length) {
      escrever('  Releia os avisos sobre a API acima antes de testar.')
    }

    return 0
  }

  if (!existe(apk)) {
    escrever(`Ainda não há APK em ${apk}. Rode antes a ação "Gerar APK de teste (Android)".`)

    return 1
  }

  const adb = await localizarAdb({ executar, env, plataforma, existe })
  if (!adb) {
    escrever('adb não encontrado. Instale o Android SDK Platform-Tools (vem com o Android Studio) ou defina ANDROID_HOME.')

    return 1
  }

  const aparelhos = (await listarDispositivos(adb, { executar })).filter(aparelho => aparelho.estado === 'device')
  if (!aparelhos.length) {
    escrever('Nenhum aparelho Android autorizado. Conecte por USB com a depuração ativada (e aceite o aviso na tela) ou abra um emulador.')

    return 1
  }

  let falhas = 0
  for (const aparelho of aparelhos) {
    const nome = aparelho.modelo ?? aparelho.serial
    const { ok, erro } = await instalarApk(adb, aparelho.serial, apk, { executar })
    falhas += ok ? 0 : 1
    escrever(ok ? `✔ ${nome}: APK instalado` : `✖ ${nome}: ${erro}${dicaDaInstalacao(erro)}`)
  }

  return falhas ? 1 : 0
}

/** Roda as etapas em ordem, com a saída visível; para na primeira que falha. */
export async function rodarEtapas(etapas, { pasta, env, executarVisivel, plataforma, escrever }) {
  for (const [indice, etapa] of etapas.entries()) {
    escrever(`[${indice + 1}/${etapas.length}] ${etapa.titulo} — ${linhaDeComando(etapa.comando, etapa.args)}`)
    const inicio = Date.now()
    const codigo = await executarVisivel(etapa.comando, etapa.args, {
      cwd: etapa.subpasta ? join(pasta, etapa.subpasta) : pasta,
      env,
      shell: precisaDeShell(plataforma),
    })
    if (codigo !== 0) {
      escrever(`✖ ${etapa.titulo} falhou (código ${codigo}). A saída acima diz o motivo.`)

      return false
    }
    escrever(`✔ ${etapa.titulo} (${Math.round((Date.now() - inicio) / 1000)}s)`)
  }

  return true
}

/** Capacitor sem android/ e sem o pacote @capacitor/android: ensina a instalar. */
export function faltaPlataformaAndroid(tipo, gerenciador, { pasta, temAndroid, existe, escrever }) {
  if (tipo !== 'capacitor' || temAndroid || existe(join(pasta, 'node_modules', '@capacitor', 'android'))) {
    return false
  }

  const [comando, argumentos] = gerenciador === 'npm' ? ['npm', ['install', '@capacitor/android']] : [gerenciador, ['add', '@capacitor/android']]
  escrever(`O app não tem a plataforma Android do Capacitor. Instale com \`${linhaDeComando(comando, argumentos)}\` e tente de novo.`)

  return true
}

/** O que fazer com os erros comuns do `adb install`. */
function dicaDaInstalacao(erro) {
  if (/UPDATE_INCOMPATIBLE|SIGNATURES/.test(erro)) {
    return ' — o aparelho tem esse app assinado com outra chave: desinstale-o do aparelho e instale de novo.'
  }
  if (/INSUFFICIENT_STORAGE/.test(erro)) {
    return ' — falta espaço no aparelho.'
  }
  if (/VERSION_DOWNGRADE/.test(erro)) {
    return ' — o aparelho tem uma versão mais nova: desinstale-a antes.'
  }

  return ''
}

export function scriptsDe(pasta) {
  try {
    return JSON.parse(readFileSync(join(pasta, 'package.json'), 'utf8')).scripts ?? {}
  } catch {
    return {}
  }
}

export function tamanho(arquivo) {
  try {
    return ` (${(statSync(arquivo).size / 1024 / 1024).toFixed(1)} MB)`
  } catch {
    return ''
  }
}

// Rodado direto (`node apk.mjs …`), e não importado. No Windows a letra do disco pode vir em outra caixa.
if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === SCRIPT_DO_APK.toLowerCase()) {
  process.exitCode = await rodarApk(process.argv.slice(2))
}
