// O que o Órbita precisa saber de um app Expo: o pacote Android, o esquema do dev client e as
// versões. Lê o app.json (rápido); só pergunta ao próprio Expo (`expo config`) quando o app usa
// app.config.js/ts e o app.json não traz o que falta.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { precisaDeShell } from '../../ambiente/executar.mjs'

const lerJson = arquivo => {
  try {
    return JSON.parse(readFileSync(arquivo, 'utf8'))
  } catch {
    return null
  }
}

/**
 * @typedef {object} AppExpo
 * @property {string | null} nome
 * @property {string | null} slug
 * @property {string | null} pacote       android.package (ex.: tech.codify.horadorango)
 * @property {string | null} esquema      esquema do dev client (ex.: exp+hora-do-rango)
 * @property {boolean} devClient          usa expo-dev-client (precisa de build próprio no aparelho)
 * @property {string | null} sdk          versão do pacote expo instalado
 * @property {string | null} reactNative  versão do react-native instalado
 */

/** `npx expo`, `pnpm exec expo`… como [comando, args] para o gerenciador do projeto. */
export function comandoDoExpo(gerenciador, args) {
  const prefixo = { npm: ['npx', []], pnpm: ['pnpm', ['exec']], yarn: ['yarn', []], bun: ['bunx', []] }[gerenciador] ?? ['npx', []]

  return [prefixo[0], [...prefixo[1], 'expo', ...args]]
}

/**
 * O esquema `exp+…` que o build nativo registrou, quando a pasta android/ existe. Vale mais que o
 * slug do app.json, que pode ter mudado depois do último prebuild.
 *
 * @param {string} manifesto conteúdo do AndroidManifest.xml
 */
export function esquemaDoManifesto(manifesto) {
  return /android:scheme="(exp\+[^"]+)"/.exec(manifesto)?.[1] ?? null
}

/**
 * Junta o que se sabe do app: app.json (ou `expo config`), package.json, node_modules e o manifesto.
 *
 * @param {string} pasta
 * @param {{ executar: import('../../ambiente/executar.mjs').Executor, gerenciador: string }} dependencias
 * @returns {Promise<AppExpo>}
 */
export async function lerAppExpo(pasta, { executar, gerenciador }) {
  let expo = lerJson(join(pasta, 'app.json'))?.expo ?? {}
  const dinamico = ['app.config.js', 'app.config.ts', 'app.config.mjs', 'app.config.cjs'].some(arquivo => existsSync(join(pasta, arquivo)))

  if (dinamico && (!expo.slug || !expo.android?.package)) {
    const [comando, args] = comandoDoExpo(gerenciador, ['config', '--json', '--type', 'public'])
    const { ok, saida } = await executar(comando, args, { cwd: pasta, timeout: 60_000, shell: precisaDeShell() })
    const lido = ok ? lerJsonDoTexto(saida) : null
    expo = lido ? { ...expo, ...lido } : expo
  }

  const pacote = lerJson(join(pasta, 'package.json')) ?? {}
  const dependencias = { ...pacote.dependencies, ...pacote.devDependencies }
  const manifesto = join(pasta, 'android', 'app', 'src', 'main', 'AndroidManifest.xml')
  const doManifesto = existsSync(manifesto) ? esquemaDoManifesto(readFileSync(manifesto, 'utf8')) : null

  return {
    nome: expo.name ?? null,
    slug: expo.slug ?? null,
    pacote: expo.android?.package ?? null,
    esquema: doManifesto ?? (expo.slug ? `exp+${expo.slug}` : null),
    devClient: Boolean(dependencias['expo-dev-client']),
    sdk: lerJson(join(pasta, 'node_modules', 'expo', 'package.json'))?.version ?? null,
    reactNative: lerJson(join(pasta, 'node_modules', 'react-native', 'package.json'))?.version ?? null,
  }
}

/**
 * Link que abre o dev client já conectado ao Metro.
 *
 * @param {string} esquema  ex.: exp+hora-do-rango
 * @param {string} metro    ex.: http://127.0.0.1:8081
 */
export const linkDoDevClient = (esquema, metro) => `${esquema}://expo-development-client/?url=${encodeURIComponent(metro)}`

/** O `expo config --json` pode vir com avisos antes do JSON. */
function lerJsonDoTexto(texto) {
  const inicio = texto.indexOf('{')

  try {
    return inicio >= 0 ? JSON.parse(texto.slice(inicio)) : null
  } catch {
    return null
  }
}
