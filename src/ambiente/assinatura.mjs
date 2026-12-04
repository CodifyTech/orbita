// Certificado digital (keystore) para assinar o app Android: onde ele fica, como ler e gravar o
// `keystore.properties`, como o `keytool` o cria e o script de init do Gradle que assina o release.
// Funções puras testadas com amostras; só `localizarKeytool` roda programa (via `executar` injetável).
//
// O certificado e o `keystore.properties` ficam na pasta do app (fora de `android/`, que o
// `expo prebuild --clean` apaga) e entram no .gitignore. As senhas nunca vão na linha de comando:
// o keytool e o Gradle as recebem por variáveis de ambiente.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { candidatosDoJava } from './android.mjs'
import { executar as executarPadrao } from './executar.mjs'

export const ARQUIVO_DE_ASSINATURA = 'keystore.properties'
export const PASTA_DE_CREDENCIAIS = 'credenciais'
export const KEYSTORE_PADRAO = `${PASTA_DE_CREDENCIAIS}/release.keystore`

/** Variáveis que o keytool e o init script do Gradle leem. */
export const VARIAVEIS_DA_ASSINATURA = {
  arquivo: 'ORBITA_KEYSTORE_FILE',
  senha: 'ORBITA_KEYSTORE_PASSWORD',
  alias: 'ORBITA_KEY_ALIAS',
  senhaDaChave: 'ORBITA_KEY_PASSWORD',
}

/**
 * Lê um `.properties` simples (chave=valor, # comentário).
 *
 * @param {string} texto
 * @returns {Record<string, string>}
 */
export function lerProperties(texto) {
  const valores = {}

  for (const linha of texto.split(/\r?\n/)) {
    const bruta = linha.trim()
    const igual = bruta.indexOf('=')
    if (!bruta || bruta.startsWith('#') || igual < 1) {
      continue
    }
    valores[bruta.slice(0, igual).trim()] = bruta.slice(igual + 1).trim()
  }

  return valores
}

/** @param {{ arquivo: string, senha: string, alias: string, senhaDaChave?: string }} dados */
export const textoDasProperties = ({ arquivo, senha, alias, senhaDaChave = senha }) =>
  `# Gerado pelo codify keystore. NÃO versione este arquivo (ele está no .gitignore).\nstoreFile=${arquivo}\nstorePassword=${senha}\nkeyAlias=${alias}\nkeyPassword=${senhaDaChave}\n`

/**
 * @typedef {object} Assinatura
 * @property {string} arquivo       caminho absoluto do keystore
 * @property {string} senha
 * @property {string} alias
 * @property {string} senhaDaChave
 * @property {string} origem        de onde veio (para mostrar ao dev)
 */

/**
 * A assinatura configurada: variáveis ORBITA_* (CI) ganham do `keystore.properties` da pasta do app.
 * Null se não há nada configurado ou se falta algum campo.
 *
 * @param {string} pasta
 * @param {{ env?: Record<string, string | undefined>, ler?: (caminho: string) => string | null }} [opcoes]
 * @returns {Assinatura | null}
 */
export function lerAssinatura(pasta, { env = process.env, ler = lerSeExiste } = {}) {
  const v = VARIAVEIS_DA_ASSINATURA
  const doEnv = { storeFile: env[v.arquivo], storePassword: env[v.senha], keyAlias: env[v.alias], keyPassword: env[v.senhaDaChave] }
  const texto = ler(path.join(pasta, ARQUIVO_DE_ASSINATURA))
  const doArquivo = texto === null ? {} : lerProperties(texto)
  const pega = chave => doEnv[chave] || doArquivo[chave] || ''

  const arquivo = pega('storeFile')
  const senha = pega('storePassword')
  const alias = pega('keyAlias')
  if (!arquivo || !senha || !alias) {
    return null
  }

  return {
    arquivo: path.resolve(pasta, arquivo),
    senha,
    alias,
    senhaDaChave: pega('keyPassword') || senha,
    origem: doEnv.storeFile ? `variáveis ${v.arquivo}…` : ARQUIVO_DE_ASSINATURA,
  }
}

/** Variáveis de ambiente que levam a assinatura ao keytool/Gradle (sem passar senha na linha de comando). */
export const envDaAssinatura = assinatura => ({
  [VARIAVEIS_DA_ASSINATURA.arquivo]: assinatura.arquivo,
  [VARIAVEIS_DA_ASSINATURA.senha]: assinatura.senha,
  [VARIAVEIS_DA_ASSINATURA.alias]: assinatura.alias,
  [VARIAVEIS_DA_ASSINATURA.senhaDaChave]: assinatura.senhaDaChave,
})

/**
 * Argumentos do `keytool -genkeypair` (PKCS12: a senha da chave é a do keystore). A senha vai por
 * `:env`, lida de ORBITA_KEYSTORE_PASSWORD.
 *
 * @param {{ arquivo: string, alias: string, nome: string, organizacao?: string, validadeEmDias?: number }} dados
 * @returns {string[]}
 */
export function argsDoKeytool({ arquivo, alias, nome, organizacao = '', validadeEmDias = 10_000 }) {
  const limpar = texto => texto.replace(/[,=+<>#;"\\]/g, ' ').trim()
  const dname = [`CN=${limpar(nome) || 'Unknown'}`, organizacao && `O=${limpar(organizacao)}`, 'C=BR'].filter(Boolean).join(', ')

  return [
    '-genkeypair',
    '-v',
    '-storetype',
    'PKCS12',
    '-keystore',
    arquivo,
    '-alias',
    alias,
    '-keyalg',
    'RSA',
    '-keysize',
    '2048',
    '-validity',
    String(validadeEmDias),
    '-dname',
    dname,
    `-storepass:env`,
    VARIAVEIS_DA_ASSINATURA.senha,
    `-keypass:env`,
    VARIAVEIS_DA_ASSINATURA.senha,
  ]
}

/**
 * Acha o `keytool`: JAVA_HOME, PATH e o JDK do Android Studio. Devolve o comando (ou caminho) ou null.
 *
 * @returns {Promise<string | null>}
 */
export async function localizarKeytool({ executar = executarPadrao, env = process.env, plataforma = process.platform, existe = existsSync } = {}) {
  const caminho = plataforma === 'win32' ? path.win32 : path.posix
  const exe = plataforma === 'win32' ? 'keytool.exe' : 'keytool'
  const jdks = [env.JAVA_HOME, ...candidatosDoJava({ env, plataforma })].filter(Boolean)

  for (const jdk of jdks) {
    const candidato = caminho.join(jdk, 'bin', exe)
    if (existe(candidato)) {
      return candidato
    }
  }

  return (await executar('keytool', ['-help'], { timeout: 10_000 })).ok ? 'keytool' : null
}

/**
 * Init script do Gradle (`--init-script`): troca a assinatura do `release` pela do keystore, lida das
 * variáveis ORBITA_*. Roda no `afterEvaluate` para vencer o `signingConfigs.debug` do template do Expo.
 * Assim o projeto gerado pelo `expo prebuild` não precisa de nenhuma edição.
 */
export const INIT_SCRIPT_DE_ASSINATURA = `allprojects { project ->
  project.plugins.withId('com.android.application') {
    project.afterEvaluate {
      def arquivo = System.getenv('${VARIAVEIS_DA_ASSINATURA.arquivo}')
      def assinatura = project.android.signingConfigs.create('orbitaRelease')
      assinatura.storeFile = new File(arquivo)
      assinatura.storePassword = System.getenv('${VARIAVEIS_DA_ASSINATURA.senha}')
      assinatura.keyAlias = System.getenv('${VARIAVEIS_DA_ASSINATURA.alias}')
      assinatura.keyPassword = System.getenv('${VARIAVEIS_DA_ASSINATURA.senhaDaChave}')
      project.android.buildTypes.release.signingConfig = assinatura
    }
  }
}
`

function lerSeExiste(caminho) {
  try {
    return existsSync(caminho) ? readFileSync(caminho, 'utf8') : null
  } catch {
    return null
  }
}
