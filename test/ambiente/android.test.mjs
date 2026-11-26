import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  abrirNoAparelho,
  candidatosDoAdb,
  candidatosDoJava,
  lerDispositivos,
  lerPacotes,
  listarDispositivos,
  localizarAdb,
  localizarSdk,
  pacoteInstalado,
  reverter,
} from '../../src/ambiente/android.mjs'

/**
 * Executor falso: registra as chamadas e responde com `responder(comando, args)` (ou ok vazio).
 *
 * @param {(comando: string, args: string[]) => Partial<{ ok: boolean, saida: string, erro: string }> | undefined} [responder]
 */
function executorFalso(responder = () => undefined) {
  const chamadas = []
  const executar = async (comando, args = [], opcoes = {}) => {
    chamadas.push({ comando, args, opcoes })

    return { ok: true, saida: '', erro: '', ...responder(comando, args) }
  }

  return { executar, chamadas }
}

const DISPOSITIVOS = [
  'List of devices attached',
  'emulator-5554          device product:sdk_gphone64_x86_64 model:sdk_gphone64_x86_64 device:emu64xa transport_id:1',
  'R58M12ABCDE            unauthorized usb:1-1 transport_id:2',
  '192.168.0.20:5555      device product:panther model:Pixel_7 device:panther transport_id:3',
  '',
  '',
].join('\r\n')

describe('candidatosDoAdb', () => {
  it('win32: ANDROID_HOME (com barra no fim), ANDROID_SDK_ROOT e o SDK padrão, sem duplicados', () => {
    const env = {
      ANDROID_HOME: 'C:\\Users\\x\\AppData\\Local\\Android\\Sdk\\',
      ANDROID_SDK_ROOT: 'D:\\Android\\sdk',
      LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local',
    }

    assert.deepEqual(candidatosDoAdb({ env, plataforma: 'win32' }), [
      'C:\\Users\\x\\AppData\\Local\\Android\\Sdk\\platform-tools\\adb.exe',
      'D:\\Android\\sdk\\platform-tools\\adb.exe',
    ])
  })

  it('win32: sem LOCALAPPDATA, usa o USERPROFILE; env vazia é ignorada', () => {
    const env = { ANDROID_HOME: '', ANDROID_SDK_ROOT: '  ', USERPROFILE: 'C:\\Users\\x' }

    assert.deepEqual(candidatosDoAdb({ env, plataforma: 'win32' }), [
      'C:\\Users\\x\\AppData\\Local\\Android\\Sdk\\platform-tools\\adb.exe',
    ])
  })

  it('linux: ~/Android/Sdk, sem .exe', () => {
    const env = { ANDROID_HOME: '/opt/android-sdk/', HOME: '/home/dev', LOCALAPPDATA: 'C:\\nao-usar' }

    assert.deepEqual(candidatosDoAdb({ env, plataforma: 'linux' }), [
      '/opt/android-sdk/platform-tools/adb',
      '/home/dev/Android/Sdk/platform-tools/adb',
    ])
  })

  it('darwin: ~/Library/Android/sdk', () => {
    assert.deepEqual(candidatosDoAdb({ env: { HOME: '/Users/dev' }, plataforma: 'darwin' }), [
      '/Users/dev/Library/Android/sdk/platform-tools/adb',
    ])
  })

  it('sem nada no env, lista vazia', () => {
    assert.deepEqual(candidatosDoAdb({ env: {}, plataforma: 'linux' }), [])
    assert.deepEqual(candidatosDoAdb({ env: {}, plataforma: 'win32' }), [])
  })
})

describe('localizarAdb', () => {
  const env = { HOME: '/home/dev', ANDROID_HOME: '/opt/sdk' }

  it('adb no PATH: "adb"', async () => {
    const { executar, chamadas } = executorFalso()

    assert.equal(await localizarAdb({ executar, env, plataforma: 'linux', existe: () => false }), 'adb')
    assert.deepEqual(chamadas.map(c => [c.comando, c.args, c.opcoes.timeout]), [['adb', ['version'], 5000]])
  })

  it('fora do PATH: o primeiro candidato que existe e responde', async () => {
    const { executar, chamadas } = executorFalso(comando => ({ ok: comando !== 'adb' }))
    const existe = caminho => caminho === '/home/dev/Android/Sdk/platform-tools/adb'

    assert.equal(
      await localizarAdb({ executar, env, plataforma: 'linux', existe }),
      '/home/dev/Android/Sdk/platform-tools/adb',
    )
    assert.deepEqual(chamadas.map(c => c.comando), ['adb', '/home/dev/Android/Sdk/platform-tools/adb'])
  })

  it('candidato que existe mas não responde é pulado', async () => {
    const { executar } = executorFalso(comando => ({ ok: comando === '/home/dev/Android/Sdk/platform-tools/adb' }))

    assert.equal(
      await localizarAdb({ executar, env, plataforma: 'linux', existe: () => true }),
      '/home/dev/Android/Sdk/platform-tools/adb',
    )
  })

  it('nenhum: null', async () => {
    const { executar } = executorFalso(() => ({ ok: false, erro: 'não encontrado' }))

    assert.equal(await localizarAdb({ executar, env, plataforma: 'win32', existe: () => true }), null)
  })
})

describe('lerDispositivos', () => {
  it('lê o adb devices -l (com \\r\\n)', () => {
    assert.deepEqual(lerDispositivos(DISPOSITIVOS), [
      { serial: 'emulator-5554', estado: 'device', emulador: true, modelo: 'sdk gphone64 x86 64' },
      { serial: 'R58M12ABCDE', estado: 'unauthorized', emulador: false, modelo: null },
      { serial: '192.168.0.20:5555', estado: 'device', emulador: false, modelo: 'Pixel 7' },
    ])
  })

  it('ignora os avisos do daemon e normaliza "no permissions"', () => {
    const saida = [
      '* daemon not running; starting now at tcp:5037',
      '* daemon started successfully',
      'List of devices attached',
      'ZY22ABC offline transport_id:4',
      '0123456789ABCDEF       no permissions (user in plugdev group; are your udev rules wrong?); see [http://developer.android.com/tools/device.html] usb:1-2 transport_id:5',
    ].join('\n')

    assert.deepEqual(lerDispositivos(saida), [
      { serial: 'ZY22ABC', estado: 'offline', emulador: false, modelo: null },
      { serial: '0123456789ABCDEF', estado: 'sem-permissao', emulador: false, modelo: null },
    ])
  })

  it('sem aparelhos, lista vazia', () => {
    assert.deepEqual(lerDispositivos('List of devices attached\r\n\r\n'), [])
    assert.deepEqual(lerDispositivos(''), [])
  })
})

describe('listarDispositivos', () => {
  it('roda adb devices -l com timeout folgado', async () => {
    const { executar, chamadas } = executorFalso(() => ({ saida: DISPOSITIVOS }))

    const dispositivos = await listarDispositivos('adb', { executar })

    assert.equal(dispositivos.length, 3)
    assert.deepEqual(chamadas[0].args, ['devices', '-l'])
    assert.equal(chamadas[0].opcoes.timeout, 10_000)
  })

  it('falha: lista vazia', async () => {
    const { executar } = executorFalso(() => ({ ok: false, saida: DISPOSITIVOS }))

    assert.deepEqual(await listarDispositivos('adb', { executar }), [])
  })
})

describe('reverter', () => {
  it('adb -s <serial> reverse tcp:<porta> tcp:<porta>', async () => {
    const { executar, chamadas } = executorFalso()

    assert.equal(await reverter('adb', 'emulator-5554', 8081, { executar }), true)
    assert.deepEqual(chamadas[0].args, ['-s', 'emulator-5554', 'reverse', 'tcp:8081', 'tcp:8081'])
  })

  it('falha: false', async () => {
    const { executar } = executorFalso(() => ({ ok: false, erro: "error: device 'x' not found" }))

    assert.equal(await reverter('adb', 'x', 8081, { executar }), false)
  })
})

describe('lerPacotes', () => {
  it('pega os nomes das linhas package:', () => {
    assert.deepEqual(lerPacotes('package:tech.codify.app\r\npackage:tech.codify.app.dev\r\n\r\n'), [
      'tech.codify.app',
      'tech.codify.app.dev',
    ])
    assert.deepEqual(lerPacotes(''), [])
  })
})

describe('pacoteInstalado', () => {
  it('só o nome exato conta (o pm busca por substring)', async () => {
    const { executar, chamadas } = executorFalso(() => ({ saida: 'package:tech.codify.horadorango.dev\n' }))

    assert.equal(await pacoteInstalado('adb', 'S1', 'tech.codify.horadorango', { executar }), false)
    assert.deepEqual(chamadas[0].args, ['-s', 'S1', 'shell', 'pm', 'list', 'packages', 'tech.codify.horadorango'])
    assert.equal(await pacoteInstalado('adb', 'S1', 'tech.codify.horadorango.dev', { executar }), true)
  })

  it('falha do adb: false', async () => {
    const { executar } = executorFalso(() => ({ ok: false, saida: 'package:tech.codify.app\n' }))

    assert.equal(await pacoteInstalado('adb', 'S1', 'tech.codify.app', { executar }), false)
  })
})

describe('abrirNoAparelho', () => {
  const url = 'exp+app://expo-development-client/?url=http%3A%2F%2F10.0.2.2%3A8081&disableOnboarding=1'
  const pacote = 'tech.codify.app'

  it('am start com a url entre aspas simples para o sh do aparelho', async () => {
    const { executar, chamadas } = executorFalso(() => ({ saida: 'Starting: Intent { act=android.intent.action.VIEW dat=exp+app://... }\n' }))

    assert.equal(await abrirNoAparelho('adb', 'S1', { url, pacote }, { executar }), true)
    assert.equal(chamadas.length, 1)
    assert.deepEqual(chamadas[0].args, [
      '-s', 'S1', 'shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', `'${url}'`, pacote,
    ])
  })

  it('aspa simples dentro da url é escapada', async () => {
    const { executar, chamadas } = executorFalso()

    await abrirNoAparelho('adb', 'S1', { url: "app://x?n=d'agua", pacote }, { executar })

    assert.equal(chamadas[0].args[8], "'app://x?n=d'\\''agua'")
  })

  it('am start "ok" com Error na saída: cai no monkey', async () => {
    const { executar, chamadas } = executorFalso((_, args) =>
      args.includes('am')
        ? { saida: 'Starting: Intent { ... }\nError: Activity not started, unable to resolve Intent { ... }\n' }
        : { saida: 'Events injected: 1\n' },
    )

    assert.equal(await abrirNoAparelho('adb', 'S1', { url, pacote }, { executar }), true)
    assert.deepEqual(chamadas[1].args, [
      '-s', 'S1', 'shell', 'monkey', '-p', pacote, '-c', 'android.intent.category.LAUNCHER', '1',
    ])
  })

  it('"does not exist" também é falha; monkey abortado devolve false', async () => {
    const { executar, chamadas } = executorFalso((_, args) =>
      args.includes('am')
        ? { erro: 'Error type 3\nError: Activity class {tech.codify.app/.MainActivity} does not exist.\n' }
        : { saida: '** No activities found to run, monkey aborted.\n' },
    )

    assert.equal(await abrirNoAparelho('adb', 'S1', { url, pacote }, { executar }), false)
    assert.equal(chamadas.length, 2)
  })

  it('monkey com falha do adb devolve false', async () => {
    const { executar } = executorFalso(() => ({ ok: false, erro: 'error: no devices/emulators found' }))

    assert.equal(await abrirNoAparelho('adb', 'S1', { url, pacote }, { executar }), false)
  })

  it('sem url vai direto ao monkey', async () => {
    const { executar, chamadas } = executorFalso(() => ({ saida: 'Events injected: 1\n' }))

    assert.equal(await abrirNoAparelho('adb', 'S1', { pacote }, { executar }), true)
    assert.equal(chamadas.length, 1)
    assert.equal(chamadas[0].args[3], 'monkey')
  })
})

describe('localizarSdk e candidatosDoJava', () => {
  it('o SDK é a primeira pasta candidata que existe', () => {
    const env = { ANDROID_HOME: '/nao/existe', HOME: '/home/dev' }

    assert.equal(localizarSdk({ env, plataforma: 'linux', existe: pasta => pasta === '/home/dev/Android/Sdk' }), '/home/dev/Android/Sdk')
    assert.equal(localizarSdk({ env, plataforma: 'linux', existe: () => false }), null)
  })

  it('o JDK do Android Studio em cada sistema', () => {
    assert.deepEqual(candidatosDoJava({ env: { ProgramFiles: 'D:\\Programas' }, plataforma: 'win32' }), ['D:\\Programas\\Android\\Android Studio\\jbr'])
    assert.deepEqual(candidatosDoJava({ env: {}, plataforma: 'darwin' }), ['/Applications/Android Studio.app/Contents/jbr/Contents/Home'])
    assert.deepEqual(candidatosDoJava({ env: { HOME: '/home/dev' }, plataforma: 'linux' }), ['/opt/android-studio/jbr', '/home/dev/android-studio/jbr'])
  })
})
