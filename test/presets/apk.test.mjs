import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { candidatosDoAndroidStudio, comandoDoAndroidStudio, instalarApk } from '../../src/ambiente/android.mjs'
import { acoesDoApk, avisosDaApi, caminhoDoApk, etapasDoApk, rodarApk, usaCapacitor } from '../../src/presets/apk.mjs'
import { montarPlano } from '../../src/plano/montar.mjs'
import { criarProjetoTemporario } from '../_ajudantes/saida-falsa.mjs'
import { contextoFalso } from '../_ajudantes/projeto-falso.mjs'

const linha = etapa => [etapa.comando, ...etapa.args].join(' ')

describe('etapas do APK', () => {
  it('Expo: prebuild só sem android/ e depois o Gradle release', () => {
    const sem = etapasDoApk({ tipo: 'expo', gerenciador: 'bun', scripts: {}, temAndroid: false, plataforma: 'linux' })
    const com = etapasDoApk({ tipo: 'expo', gerenciador: 'bun', scripts: {}, temAndroid: true, plataforma: 'win32' })

    assert.deepEqual(sem.map(linha), ['bunx expo prebuild --platform android --no-install', './gradlew assembleRelease'])
    assert.equal(sem[1].subpasta, 'android')
    assert.deepEqual(com.map(linha), ['gradlew.bat assembleRelease'])
  })

  it('Capacitor: build web, cap add só sem android/, cap sync e o Gradle debug', () => {
    const sem = etapasDoApk({ tipo: 'capacitor', gerenciador: 'pnpm', scripts: { build: 'vite build' }, temAndroid: false, plataforma: 'linux' })
    const com = etapasDoApk({ tipo: 'capacitor', gerenciador: 'npm', scripts: {}, temAndroid: true, plataforma: 'linux' })

    assert.deepEqual(sem.map(linha), ['pnpm run build', 'pnpm exec cap add android', 'pnpm exec cap sync android', './gradlew assembleDebug'])
    assert.deepEqual(com.map(linha), ['npx cap sync android', './gradlew assembleDebug'])
  })

  it('o APK sai em release no Expo e em debug no Capacitor', () => {
    assert.match(caminhoDoApk('expo'), /apk[\\/]release[\\/]app-release\.apk$/)
    assert.match(caminhoDoApk('capacitor'), /apk[\\/]debug[\\/]app-debug\.apk$/)
  })
})

describe('avisos da API embutida no APK', () => {
  it('localhost no celular é o próprio aparelho: sugere o IP da rede com a mesma porta e caminho', () => {
    const [local, http] = avisosDaApi({ tipo: 'expo', variavel: 'EXPO_PUBLIC_API_URL', valor: 'http://127.0.0.1:8000/api', ip: '192.168.0.10' })

    assert.match(local, /próprio aparelho/)
    assert.match(local, /EXPO_PUBLIC_API_URL=http:\/\/192\.168\.0\.10:8000\/api/)
    assert.match(http, /usesCleartextTraffic/)
  })

  it('https da homologação não avisa; http no Capacitor fala do WebView', () => {
    assert.deepEqual(avisosDaApi({ tipo: 'expo', variavel: 'EXPO_PUBLIC_API_URL', valor: 'https://hml.codify.tech/api', ip: null }), [])
    assert.match(avisosDaApi({ tipo: 'capacitor', variavel: 'VITE_API_URL', valor: 'http://10.0.0.5:8000', ip: null })[0], /androidScheme/)
    assert.deepEqual(avisosDaApi({ tipo: 'capacitor', variavel: null, valor: '', ip: null }), [])
  })
})

/** Executor falso: java e adb respondem; registra as chamadas. */
function executorFalso({ semJava = false, dispositivos = '', instalacao = 'Performing Streamed Install\nSuccess\n' } = {}) {
  const chamadas = []
  const executar = async (comando, args = []) => {
    chamadas.push([comando, ...args].join(' '))
    if (comando === 'java') {
      return semJava ? { ok: false, saida: '', erro: 'não encontrado' } : { ok: true, saida: '', erro: 'openjdk 17' }
    }
    if (args[0] === 'version') {
      return { ok: true, saida: 'Android Debug Bridge', erro: '' }
    }
    if (args.includes('devices')) {
      return { ok: true, saida: `List of devices attached\n${dispositivos}\n`, erro: '' }
    }
    if (args.includes('install')) {
      return { ok: true, saida: instalacao, erro: '' }
    }

    return { ok: true, saida: '', erro: '' }
  }

  return { executar, chamadas }
}

async function rodar(args, { arquivos = {}, falso = executorFalso(), env = { ANDROID_HOME: '/sdk' }, codigos = {}, existe, abriu = true } = {}) {
  const pasta = criarProjetoTemporario(arquivos)
  const linhas = []
  const visiveis = []
  const abertos = []
  const executarVisivel = async (comando, argumentos, opcoes) => {
    visiveis.push({ linha: [comando, ...argumentos].join(' '), ...opcoes })

    return codigos[argumentos.at(-1)] ?? 0
  }
  const codigo = await rodarApk(args, {
    pasta,
    executar: falso.executar,
    executarVisivel,
    env,
    plataforma: 'linux',
    ip: () => '192.168.0.10',
    escrever: texto => linhas.push(texto),
    abrir: async (comando, argumentos) => (abertos.push([comando, ...argumentos].join(' ')), abriu),
    ...(existe ? { existe } : {}),
  })

  return { codigo, texto: linhas.join('\n'), visiveis, abertos, pasta, chamadas: falso.chamadas }
}

const APK_EXPO = { 'android/app/build/outputs/apk/release/app-release.apk': 'apk' }

describe('gerar o APK (apk.mjs)', () => {
  it('Expo com android/: roda o Gradle na pasta android e mostra onde ficou o APK', async () => {
    const { codigo, texto, visiveis, pasta } = await rodar(['gerar', 'expo', 'bun', 'EXPO_PUBLIC_API_URL'], {
      arquivos: { 'package.json': '{}', '.env': 'EXPO_PUBLIC_API_URL=https://hml.codify.tech/api\n', ...APK_EXPO },
    })

    assert.equal(codigo, 0)
    assert.deepEqual(visiveis.map(v => v.linha), ['./gradlew assembleRelease'])
    assert.equal(visiveis[0].cwd, join(pasta, 'android'))
    assert.match(texto, /✔ APK de teste: .*app-release\.apk/)
    assert.match(texto, /chave de debug/)
    assert.doesNotMatch(texto, /⚠/)
  })

  it('a API em localhost vira aviso, lida do .env.production.local por cima do .env', async () => {
    const { codigo, texto } = await rodar(['gerar', 'expo', 'bun', 'EXPO_PUBLIC_API_URL'], {
      arquivos: { '.env': 'EXPO_PUBLIC_API_URL=https://hml.codify.tech\n', '.env.production.local': 'EXPO_PUBLIC_API_URL=http://localhost:8000/api\n', ...APK_EXPO },
    })

    assert.equal(codigo, 0)
    assert.match(texto, /⚠ O APK vai chamar a API em http:\/\/localhost:8000\/api/)
    assert.match(texto, /Releia os avisos/)
  })

  it('etapa que falha para o build e diz qual foi', async () => {
    const { codigo, texto, visiveis } = await rodar(['gerar', 'capacitor', 'npm', 'VITE_API_URL'], {
      arquivos: { 'package.json': JSON.stringify({ scripts: { build: 'vite build' } }), 'android/build.gradle': '' },
      codigos: { build: 1 },
    })

    assert.equal(codigo, 1)
    assert.deepEqual(visiveis.map(v => v.linha), ['npm run build'])
    assert.match(texto, /Build do app web falhou/)
  })

  it('Capacitor sem a plataforma Android instalada ensina a instalar', async () => {
    const { codigo, texto, visiveis } = await rodar(['gerar', 'capacitor', 'bun', '-'], { arquivos: { 'package.json': '{}' } })

    assert.equal(codigo, 1)
    assert.equal(visiveis.length, 0)
    assert.match(texto, /bun add @capacitor\/android/)
  })

  it('sem ANDROID_HOME usa o SDK padrão; sem java usa o JDK do Android Studio', async () => {
    const home = '/home/dev'
    const { codigo, texto, visiveis } = await rodar(['gerar', 'expo', 'npm', '-'], {
      arquivos: APK_EXPO,
      env: { HOME: home },
      falso: executorFalso({ semJava: true }),
      existe: caminho => ['/home/dev/Android/Sdk', '/opt/android-studio/jbr'].includes(caminho) || existsSync(caminho),
    })

    assert.equal(codigo, 0, texto)
    assert.deepEqual(visiveis[0].env, { ANDROID_HOME: '/home/dev/Android/Sdk', JAVA_HOME: '/opt/android-studio/jbr' })
    assert.match(texto, /ANDROID_HOME=\/home\/dev\/Android\/Sdk/)
  })

  it('sem SDK nem JDK explica o que instalar, sem rodar nada', async () => {
    const semSdk = await rodar(['gerar', 'expo', 'npm', '-'], { env: {}, existe: () => false })
    const semJdk = await rodar(['gerar', 'expo', 'npm', '-'], { falso: executorFalso({ semJava: true }), existe: () => false })

    assert.equal(semSdk.codigo, 1)
    assert.match(semSdk.texto, /Android SDK não encontrado/)
    assert.equal(semJdk.codigo, 1)
    assert.match(semJdk.texto, /JDK não encontrado/)
    assert.equal(semSdk.visiveis.length + semJdk.visiveis.length, 0)
  })

  it('subcomando ou tipo desconhecido é uso errado', async () => {
    assert.equal((await rodar(['gerar', 'cordova'])).codigo, 2)
  })
})

describe('instalar o APK (apk.mjs)', () => {
  const PIXEL = 'emulator-5554          device product:sdk model:Pixel_7 device:emu transport_id:1'

  it('instala em cada aparelho autorizado', async () => {
    const { codigo, texto, chamadas } = await rodar(['instalar', 'expo'], { arquivos: APK_EXPO, falso: executorFalso({ dispositivos: PIXEL }) })

    assert.equal(codigo, 0)
    assert.match(texto, /✔ Pixel 7: APK instalado/)
    assert.ok(chamadas.some(chamada => /-s emulator-5554 install -r .*app-release\.apk$/.test(chamada)))
  })

  it('sem APK manda gerar antes; assinatura diferente ensina a desinstalar', async () => {
    const semApk = await rodar(['instalar', 'capacitor'])
    const outraChave = await rodar(['instalar', 'expo'], {
      arquivos: APK_EXPO,
      falso: executorFalso({ dispositivos: PIXEL, instalacao: 'Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Package tech.codify.rango signatures do not match]' }),
    })

    assert.equal(semApk.codigo, 1)
    assert.match(semApk.texto, /Gerar APK de teste/)
    assert.equal(outraChave.codigo, 1)
    assert.match(outraChave.texto, /INSTALL_FAILED_UPDATE_INCOMPATIBLE.*desinstale/)
  })

  it('sem aparelho, explica como conectar', async () => {
    const { codigo, texto } = await rodar(['instalar', 'expo'], { arquivos: APK_EXPO })

    assert.equal(codigo, 1)
    assert.match(texto, /Nenhum aparelho Android autorizado/)
  })
})

describe('instalarApk (adb)', () => {
  it('só é ok com "Success" na saída; no erro devolve o código INSTALL_*', async () => {
    const responde = saida => async () => ({ ok: true, saida, erro: '' })

    assert.deepEqual(await instalarApk('adb', 'X', 'a.apk', { executar: responde('Success\n') }), { ok: true, erro: '' })
    assert.deepEqual(await instalarApk('adb', 'X', 'a.apk', { executar: responde('Failure [INSTALL_FAILED_INSUFFICIENT_STORAGE]') }), {
      ok: false,
      erro: 'INSTALL_FAILED_INSUFFICIENT_STORAGE',
    })
  })
})

describe('ações do APK no plano', () => {
  const IONIC = {
    'app/package.json': JSON.stringify({ scripts: { dev: 'vite', build: 'vite build' }, dependencies: { '@ionic/vue': '8', '@capacitor/core': '7' } }),
    'app/node_modules/.keep': '',
  }

  it('Ionic com Capacitor ganha gerar e instalar; sem Capacitor, nada', () => {
    const com = montarPlano(contextoFalso({ gerenciador: 'bun', servicos: { app: { preset: 'ionic', cwd: 'app' } } }, IONIC), { reiniciar: false })
    const sem = montarPlano(
      contextoFalso({ gerenciador: 'bun', servicos: { app: { preset: 'ionic', cwd: 'app' } } }, { 'app/package.json': JSON.stringify({ dependencies: { '@ionic/vue': '8' } }) }),
      { reiniciar: false },
    )
    const gerar = com.acoes.find(acao => acao.titulo === 'Gerar APK de teste (Android)')

    assert.match(gerar.comando, /apk\.mjs"? gerar capacitor bun VITE_API_URL$/)
    assert.ok(gerar.cwd.endsWith('app'))
    assert.ok(com.acoes.some(acao => acao.titulo === 'Instalar o APK de teste no Android'))
    assert.ok(!sem.acoes.some(acao => /APK/.test(acao.titulo)))
  })

  it('Vite comum não ganha APK, mesmo com Capacitor', () => {
    const plano = montarPlano(contextoFalso({ gerenciador: 'bun', servicos: { web: { preset: 'vite', cwd: 'app' } } }, IONIC), { reiniciar: false })

    assert.ok(!plano.acoes.some(acao => /APK/.test(acao.titulo)))
  })

  it('usaCapacitor olha as dependências do package.json', () => {
    const pasta = criarProjetoTemporario({ 'package.json': JSON.stringify({ devDependencies: { '@capacitor/cli': '7' } }) })

    assert.equal(usaCapacitor(pasta), true)
    assert.equal(usaCapacitor(join(pasta, 'nada')), false)
  })

  it('sem adb, o Expo não mostra o instalar; o Android Studio aparece sempre', () => {
    const contexto = contextoFalso({ gerenciador: 'npm', servicos: { mobile: { preset: 'expo', cwd: 'mobile' } } })
    const grupo = contexto.grupos[0]

    assert.deepEqual(acoesDoApk('expo', grupo, contexto, { instalar: false }).map(acao => acao.titulo), ['Gerar APK de teste (Android)', 'Abrir no Android Studio'])
    assert.match(acoesDoApk('expo', grupo, contexto).at(-1).comando, /apk\.mjs"? studio expo npm$/)
    assert.match(acoesDoApk('expo', grupo, contexto)[0].comando, /gerar expo npm EXPO_PUBLIC_API_URL$/)
  })
})

describe('abrir no Android Studio (apk.mjs)', () => {
  const STUDIO = '/opt/android-studio/bin/studio.sh'
  const comStudio = caminho => caminho === STUDIO || existsSync(caminho)

  it('com android/, só abre a pasta no Android Studio', async () => {
    const { codigo, texto, visiveis, abertos, pasta } = await rodar(['studio', 'expo', 'bun'], { arquivos: { 'android/build.gradle': '' }, existe: comStudio })

    assert.equal(codigo, 0, texto)
    assert.equal(visiveis.length, 0)
    assert.deepEqual(abertos, [`${STUDIO} ${join(pasta, 'android')}`])
  })

  it('Expo sem android/: roda o expo prebuild antes de abrir', async () => {
    const { codigo, visiveis, abertos } = await rodar(['studio', 'expo', 'bun'], { arquivos: { 'package.json': '{}' }, existe: comStudio })

    assert.equal(codigo, 0)
    assert.deepEqual(visiveis.map(v => v.linha), ['bunx expo prebuild --platform android --no-install'])
    assert.equal(abertos.length, 1)
  })

  it('Capacitor sem android/: build web e cap add, sem o sync nem o Gradle', async () => {
    const { codigo, visiveis } = await rodar(['studio', 'capacitor', 'npm'], {
      arquivos: { 'package.json': JSON.stringify({ scripts: { build: 'vite build' } }), 'node_modules/@capacitor/android/package.json': '{}' },
      existe: comStudio,
    })

    assert.equal(codigo, 0)
    assert.deepEqual(visiveis.map(v => v.linha), ['npm run build', 'npx cap add android'])
  })

  it('sem Android Studio explica onde baixar; etapa que falha não abre nada', async () => {
    const semStudio = await rodar(['studio', 'expo', 'npm'], { existe: () => false })
    const falha = await rodar(['studio', 'expo', 'npm'], { existe: comStudio, codigos: { '--no-install': 1 } })

    assert.equal(semStudio.codigo, 1)
    assert.match(semStudio.texto, /Android Studio não encontrado/)
    assert.equal(falha.codigo, 1)
    assert.equal(falha.abertos.length, 0)
  })
})

describe('Android Studio (ambiente)', () => {
  it('candidatos por sistema, com CAPACITOR_ANDROID_STUDIO_PATH primeiro', () => {
    assert.deepEqual(candidatosDoAndroidStudio({ env: { ProgramFiles: 'C:\\PF', LOCALAPPDATA: 'C:\\L' }, plataforma: 'win32' }), [
      'C:\\PF\\Android\\Android Studio\\bin\\studio64.exe',
      'C:\\L\\Programs\\Android Studio\\bin\\studio64.exe',
    ])
    assert.equal(candidatosDoAndroidStudio({ env: { CAPACITOR_ANDROID_STUDIO_PATH: '/x/studio' }, plataforma: 'linux' })[0], '/x/studio')
    assert.equal(candidatosDoAndroidStudio({ env: {}, plataforma: 'darwin' })[0], '/Applications/Android Studio.app')
  })

  it('no macOS abre o .app com open -a; nos outros, o executável com a pasta', () => {
    assert.deepEqual(comandoDoAndroidStudio('/Applications/Android Studio.app', '/app/android', 'darwin'), ['open', ['-a', '/Applications/Android Studio.app', '/app/android']])
    assert.deepEqual(comandoDoAndroidStudio('C:\\PF\\studio64.exe', 'C:\\app\\android', 'win32'), ['C:\\PF\\studio64.exe', ['C:\\app\\android']])
  })
})
