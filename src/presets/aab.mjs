// AAB de produção (Play Store) do app Expo ou Ionic (Capacitor), com ou sem certificado digital. É o que o dev fazia à mão:
//   npx expo prebuild --platform android --clean --no-install
//   cd android && .\gradlew.bat bundleRelease
// Capacitor: `npm run build` + `cap add android` (se falta) + `cap sync android` + `gradlew bundleRelease`;
// a pasta android/ é do dev (versionada), então nunca é apagada.
// Roda como tarefa do menu `a` (`node aab.mjs gerar <expo|capacitor> <gerenciador> <assinado|debug> [variavelDaApi]`,
// com a pasta do app como cwd) e também pelo `codify build`. Mostra cada passo na tela.
//
// Assinado: o Gradle recebe um init script (--init-script) que troca a assinatura do release pelo
// keystore do `keystore.properties` (criado por `codify keystore`); as senhas vão por variável de ambiente.
// Debug: sai com a chave de debug do template; serve para testar o fluxo, a Play Store recusa.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { envDaAssinatura, INIT_SCRIPT_DE_ASSINATURA, lerAssinatura } from '../ambiente/assinatura.mjs'
import { lerEnvs } from '../ambiente/env.mjs'
import { executar as executarPadrao, executarVisivel as executarVisivelPadrao, linhaDeComando } from '../ambiente/executar.mjs'
import { ipDaRedeLocal } from '../ambiente/rede.mjs'
import { ambienteDoGradle, avisosDaApi, faltaPlataformaAndroid, rodarEtapas, scriptsDe, tamanho } from './apk.mjs'
import { comandoDoBinario } from './binario.mjs'

export const SCRIPT_DO_AAB = fileURLToPath(import.meta.url)

/** @typedef {'assinado' | 'debug'} ModoDoAab */
/** @typedef {import('./apk.mjs').TipoDeApk} TipoDeApk */

/** Onde o Gradle deixa o AAB, relativo à pasta do app. */
export const caminhoDoAab = join('android', 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab')

const ARQUIVOS_ENV_DO_BUILD = ['.env', '.env.local', '.env.production', '.env.production.local']

/**
 * As ações do menu `a` do app Expo ou Ionic.
 *
 * @param {TipoDeApk} tipo
 * @param {import('./tipos.mjs').Grupo} grupo
 * @param {import('./tipos.mjs').Contexto} contexto
 * @returns {import('../plano/tipos.mjs').AcaoDoPlano[]}
 */
export function acoesDoAab(tipo, grupo, { projeto }) {
  const variavel = grupo.servicos[0].preset?.variavelDaApi ?? '-'
  const acao = modo => linhaDeComando(process.execPath, [SCRIPT_DO_AAB, 'gerar', tipo, projeto.config.gerenciador, modo, variavel])

  return [
    { titulo: 'Gerar AAB de produção — assinado (Play Store)', detalhe: `${tipo === 'expo' ? 'prebuild --clean' : 'build web + cap sync'} + bundleRelease com o certificado (codify keystore cria)`, comando: acao('assinado'), cwd: grupo.cwd },
    { titulo: 'Gerar AAB — sem certificado (chave de debug)', detalhe: `${tipo === 'expo' ? 'prebuild --clean' : 'build web + cap sync'} + bundleRelease, só para testar: a loja recusa`, comando: acao('debug'), cwd: grupo.cwd },
  ]
}

/**
 * As etapas do build, na ordem.
 *
 * @param {object} dados
 * @param {TipoDeApk} [dados.tipo]
 * @param {string} dados.gerenciador
 * @param {Record<string, string>} [dados.scripts]  scripts do package.json (Capacitor: `build`)
 * @param {boolean} [dados.temAndroid]
 * @param {string | null} [dados.initScript]  caminho do init script de assinatura (modo assinado)
 * @param {NodeJS.Platform} [dados.plataforma]
 * @returns {import('./apk.mjs').Etapa[]}
 */
export function etapasDoAab({ tipo = 'expo', gerenciador, scripts = {}, temAndroid = true, initScript = null, plataforma = process.platform }) {
  const binario = (titulo, nome, args) => {
    const [comando, argumentos] = comandoDoBinario(gerenciador, nome, args)

    return { titulo, comando, args: argumentos }
  }
  const preparo =
    tipo === 'expo'
      ? [binario('Recriando o projeto nativo (expo prebuild --clean)', 'expo', ['prebuild', '--platform', 'android', '--clean', '--no-install'])]
      : [
          ...(scripts.build ? [{ titulo: 'Build do app web', comando: gerenciador, args: ['run', 'build'] }] : []),
          ...(temAndroid ? [] : [binario('Criando o projeto Android (cap add android)', 'cap', ['add', 'android'])]),
          binario('Copiando o app web para o Android (cap sync)', 'cap', ['sync', 'android']),
        ]

  return [
    ...preparo,
    {
      titulo: initScript ? 'Compilando o AAB assinado (Gradle bundleRelease)' : 'Compilando o AAB (Gradle bundleRelease)',
      comando: plataforma === 'win32' ? 'gradlew.bat' : './gradlew',
      args: ['bundleRelease', ...(initScript ? ['--init-script', initScript] : [])],
      subpasta: 'android',
    },
  ]
}

/** versão e versionCode do app.json, para o dev conferir antes de subir na loja. */
function versaoDoApp(pasta) {
  try {
    const { expo = {} } = JSON.parse(readFileSync(join(pasta, 'app.json'), 'utf8'))

    return { versao: expo.version ?? null, codigo: expo.android?.versionCode ?? null }
  } catch {
    return { versao: null, codigo: null }
  }
}

/**
 * @param {string[]} args  gerar <gerenciador> <assinado|debug> [variavelDaApi]
 * @param {object} [dependencias]
 * @returns {Promise<number>} código de saída
 */
export async function rodarAab(
  [subcomando, tipo, gerenciador = 'npm', modo = 'assinado', variavel = '-'],
  {
    pasta = process.cwd(),
    executar = executarPadrao,
    executarVisivel = executarVisivelPadrao,
    env = process.env,
    plataforma = process.platform,
    existe = existsSync,
    ip = ipDaRedeLocal,
    escrever = texto => process.stdout.write(`${texto}\n`),
    escreverInit = (caminho, conteudo) => writeFileSync(caminho, conteudo),
    pastaTemporaria = tmpdir(),
  } = {},
) {
  if (subcomando !== 'gerar' || !['expo', 'capacitor'].includes(tipo) || !['assinado', 'debug'].includes(modo)) {
    escrever(`Uso: aab.mjs gerar expo|capacitor <gerenciador> assinado|debug [variavelDaApi] (recebi ${[subcomando, tipo, modo].filter(Boolean).join(' ')}).`)

    return 2
  }
  const assinado = modo === 'assinado'

  escrever(`▶ AAB de produção ${assinado ? 'assinado' : 'sem certificado (chave de debug)'} — ${pasta}`)
  const { versao, codigo } = tipo === 'expo' ? versaoDoApp(pasta) : {}
  if (versao || codigo) {
    escrever(`  App: versão ${versao ?? '?'} · versionCode ${codigo ?? '(automático)'} — a Play Store só aceita um versionCode maior que o último enviado.`)
  }

  const temAndroid = existe(join(pasta, 'android'))
  if (faltaPlataformaAndroid(tipo, gerenciador, { pasta, temAndroid, existe, escrever })) {
    return 1
  }

  // 1. Certificado
  let assinatura = null
  if (assinado) {
    assinatura = lerAssinatura(pasta, { env })
    if (!assinatura) {
      escrever('✖ Nenhum certificado digital configurado para este app.')
      escrever('  Crie um com `codify keystore` (ele gera o keystore e o keystore.properties) e rode de novo.')
      escrever('  Para testar sem certificado, use a ação "Gerar AAB — sem certificado".')

      return 1
    }
    if (!existe(assinatura.arquivo)) {
      escrever(`✖ O keystore não existe: ${assinatura.arquivo} (configurado em ${assinatura.origem}). Restaure o arquivo ou rode \`codify keystore\`.`)

      return 1
    }
    escrever(`✔ Certificado: ${assinatura.arquivo} (alias ${assinatura.alias}, de ${assinatura.origem}). As senhas não aparecem aqui.`)
  } else {
    escrever(`! Sem certificado: o AAB sai ${tipo === 'expo' ? 'assinado com a chave de debug' : 'sem assinatura'}. Serve para testar o build, mas a Play Store recusa. Para produção, use a ação "assinado".`)
  }

  // 2. Ambiente do Gradle
  const gradle = await ambienteDoGradle(pasta, { executar, env, plataforma, existe })
  if (gradle.erro) {
    escrever(`✖ ${gradle.erro}`)

    return 1
  }
  for (const [chave, valor] of Object.entries(gradle.env)) {
    escrever(`  ${chave}=${valor} (achei sozinho; defina no sistema para não depender disso)`)
  }

  // 3. API embutida no bundle
  const nomeDaVariavel = variavel === '-' ? null : variavel
  const valorDaApi = nomeDaVariavel ? (lerEnvs(ARQUIVOS_ENV_DO_BUILD.map(arquivo => join(pasta, arquivo)))[nomeDaVariavel] ?? '') : ''
  const avisos = avisosDaApi({ tipo, variavel: nomeDaVariavel, valor: valorDaApi, ip: ip() })
  if (nomeDaVariavel && valorDaApi) {
    escrever(`  API embutida no app: ${nomeDaVariavel}=${valorDaApi}`)
  }
  avisos.forEach(aviso => escrever(aviso))

  // 4. Build
  let initScript = null
  if (assinatura) {
    initScript = join(pastaTemporaria, 'orbita-assinatura.init.gradle')
    escreverInit(initScript, INIT_SCRIPT_DE_ASSINATURA)
  }
  const etapas = etapasDoAab({ tipo, gerenciador, scripts: scriptsDe(pasta), temAndroid, initScript, plataforma })
  escrever(`  Etapas: ${etapas.map((etapa, i) => `${i + 1}. ${etapa.titulo}`).join('  ')}`)
  escrever(tipo === 'expo' ? '  A pasta android/ será apagada e recriada a partir do app.json (qualquer edição manual nela se perde).' : '  A pasta android/ é mantida: só sincronizo o app web com ela (cap sync).')

  const env2 = { ...gradle.env, ...(assinatura ? envDaAssinatura(assinatura) : {}) }
  if (!(await rodarEtapas(etapas, { pasta, env: env2, executarVisivel, plataforma, escrever }))) {
    return 1
  }

  const aab = join(pasta, caminhoDoAab)
  if (!existe(aab)) {
    escrever(`✖ O Gradle terminou, mas não achei o AAB em ${aab}.`)

    return 1
  }

  escrever(`✔ AAB ${assinado ? 'assinado' : 'de teste'}: ${aab}${tamanho(aab)}`)
  escrever(assinado ? '  Pronto para enviar ao Google Play Console (Produção, Teste interno ou fechado).' : '  Sem a assinatura de produção: não serve para a Play Store.')
  if (avisos.length) {
    escrever('  Releia os avisos sobre a API acima antes de publicar.')
  }

  return 0
}

// Rodado direto (`node aab.mjs …`), e não importado.
if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === SCRIPT_DO_AAB.toLowerCase()) {
  process.exitCode = await rodarAab(process.argv.slice(2))
}
