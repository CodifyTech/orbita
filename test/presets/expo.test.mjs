import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { rodarAcao } from '../../src/presets/expo/acao.mjs'
import { comandoDoExpo, esquemaDoManifesto, lerAppExpo, linkDoDevClient } from '../../src/presets/expo/app.mjs'
import { contarApps, enviarAoMetro, lerQuadro, quadroDeTexto } from '../../src/presets/expo/metro.mjs'
import { buscarPreset, NOMES_DOS_PRESETS } from '../../src/presets/index.mjs'
import { prepararEnvDoFrontend } from '../../src/presets/node.mjs'
import { montarPlano } from '../../src/plano/montar.mjs'
import { comOrigem, urlDaApiDoApp } from '../../src/projeto/urls.mjs'
import { contextoFalso, perguntasProntas } from '../_ajudantes/projeto-falso.mjs'

const API_E_MOBILE = {
  gerenciador: 'pnpm',
  servicos: { server: { preset: 'laravel', cwd: 'api' }, mobile: { preset: 'expo', cwd: 'mobile' } },
}

const APP_JSON = JSON.stringify({ expo: { name: 'Rango', slug: 'rango', scheme: 'rango', android: { package: 'tech.codify.rango' } } })

const MOBILE = {
  'mobile/package.json': JSON.stringify({ scripts: { dev: 'expo start', typecheck: 'tsc --noEmit' }, dependencies: { expo: '~58.0.0', 'expo-dev-client': '~58.0.0' } }),
  'mobile/app.json': APP_JSON,
  'mobile/node_modules/expo/package.json': JSON.stringify({ version: '58.0.23' }),
  'mobile/node_modules/react-native/package.json': JSON.stringify({ version: '0.88.1' }),
  'mobile/.env.example': 'EXPO_PUBLIC_API_URL=http://localhost:8000/api\nEXPO_PUBLIC_MAPBOX_TOKEN=\n',
}

const PIXEL = 'emulator-5554          device product:sdk model:Pixel_7 device:emu transport_id:1'

/** Executor falso que responde como o gerenciador e o adb; registra as linhas de comando. */
function executorFalso({ dispositivos = '', pacotes = '', semAdb = false } = {}) {
  const chamadas = []
  const executar = async (comando, args = []) => {
    chamadas.push([comando, ...args].join(' '))
    if (args[0] === '--version') {
      return { ok: true, saida: '10.0.0', erro: '' }
    }
    if (args[0] === 'version') {
      return semAdb ? { ok: false, saida: '', erro: 'não encontrado' } : { ok: true, saida: 'Android Debug Bridge version 1.0.41', erro: '' }
    }
    if (args.includes('devices')) {
      return { ok: true, saida: `List of devices attached\n${dispositivos}\n`, erro: '' }
    }
    if (args.includes('pm')) {
      return { ok: true, saida: pacotes, erro: '' }
    }

    return { ok: true, saida: '', erro: '' }
  }

  return { executar, chamadas }
}

async function grupoMobile(arquivos, falso = executorFalso(), extras = {}) {
  const contexto = contextoFalso(API_E_MOBILE, { ...MOBILE, ...arquivos }, { executar: falso.executar, ...extras })
  const grupo = contexto.grupos.find(g => g.familia.nome === 'expo')
  await grupo.familia.consultar(grupo, contexto)

  return { contexto, grupo, chamadas: falso.chamadas }
}

describe('preset expo', () => {
  it('está registrado, sobe o Metro na 8081 e confere a saúde no /status', () => {
    const preset = buscarPreset('expo')

    assert.ok(NOMES_DOS_PRESETS.includes('expo'))
    assert.equal(preset.porta, 8081)
    assert.equal(preset.health, '/status')
    assert.equal(preset.metrica, 'bundles')
    assert.equal(preset.variavelDaApi, 'EXPO_PUBLIC_API_URL')
  })

  it('roda o script dev do app ou, sem ele, o start', () => {
    const contexto = contextoFalso(API_E_MOBILE, {
      ...MOBILE,
      'so-start/package.json': JSON.stringify({ scripts: { start: 'expo start' } }),
    })
    const comando = pasta => buscarPreset('expo').comando({ porta: 8081, cwd: join(contexto.projeto.raiz, pasta) }, contexto)

    assert.equal(comando('mobile'), 'pnpm run dev --port 8081')
    assert.equal(comando('so-start'), 'pnpm run start --port 8081')
  })

  it('é um frontend: no plano, URL e saúde em localhost', async () => {
    const { contexto } = await grupoMobile()
    const mobile = montarPlano(contexto, { reiniciar: false }).processos.find(p => p.nome === 'mobile')

    assert.equal(mobile.url, 'http://localhost:8081')
    assert.deepEqual(mobile.saude, { tipo: 'http', url: 'http://localhost:8081/status' })
    assert.equal(mobile.descricao, 'App Expo SDK 58 · Metro')
  })
})

describe('dados do app Expo', () => {
  it('o esquema do dev client vem do AndroidManifest quando existe; senão, exp+slug', async () => {
    const { executar } = executorFalso()
    const sem = await grupoMobile()
    assert.equal(sem.grupo.info.app.esquema, 'exp+rango')
    assert.equal(sem.grupo.info.app.pacote, 'tech.codify.rango')
    assert.equal(sem.grupo.info.app.devClient, true)

    const { projeto } = contextoFalso(API_E_MOBILE, {
      ...MOBILE,
      'mobile/android/app/src/main/AndroidManifest.xml': '<data android:scheme="rango"/>\n<data android:scheme="exp+hora-do-rango"/>',
    })
    const app = await lerAppExpo(join(projeto.raiz, 'mobile'), { executar, gerenciador: 'pnpm' })
    assert.equal(app.esquema, 'exp+hora-do-rango')
    assert.equal(esquemaDoManifesto('<data android:scheme="https"/>'), null)
  })

  it('com app.config.js e sem o pacote no app.json, pergunta ao expo config', async () => {
    const chamadas = []
    const executar = async (comando, args) => {
      chamadas.push([comando, ...args].join(' '))

      return { ok: true, saida: 'aviso qualquer\n{"slug":"dinamico","android":{"package":"com.dinamico"}}', erro: '' }
    }
    const { projeto } = contextoFalso(API_E_MOBILE, { 'mobile/package.json': '{}', 'mobile/app.config.js': 'module.exports = {}' })
    const app = await lerAppExpo(join(projeto.raiz, 'mobile'), { executar, gerenciador: 'pnpm' })

    assert.deepEqual(chamadas, ['pnpm exec expo config --json --type public'])
    assert.equal(app.pacote, 'com.dinamico')
    assert.equal(app.esquema, 'exp+dinamico')
  })

  it('comandoDoExpo usa o executor de pacotes de cada gerenciador', () => {
    assert.deepEqual(comandoDoExpo('npm', ['run:android']), ['npx', ['expo', 'run:android']])
    assert.deepEqual(comandoDoExpo('pnpm', ['run:android']), ['pnpm', ['exec', 'expo', 'run:android']])
    assert.deepEqual(comandoDoExpo('bun', ['start']), ['bunx', ['expo', 'start']])
    assert.deepEqual(comandoDoExpo('yarn', ['start']), ['yarn', ['expo', 'start']])
  })

  it('o link do dev client leva a URL do Metro codificada', () => {
    assert.equal(linkDoDevClient('exp+rango', 'http://127.0.0.1:8081'), 'exp+rango://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081')
  })
})

describe('URL da API com caminho', () => {
  it('comOrigem mantém o caminho do modelo e troca a origem', () => {
    assert.equal(comOrigem('http://localhost:8000/api', 'http://127.0.0.1:8001'), 'http://127.0.0.1:8001/api')
    assert.equal(comOrigem('http://localhost:8000/api/', 'http://127.0.0.1:8000'), 'http://127.0.0.1:8000/api')
    assert.equal(comOrigem('http://localhost:8000', 'http://127.0.0.1:8000'), 'http://127.0.0.1:8000')
    assert.equal(comOrigem('', 'http://127.0.0.1:8000'), 'http://127.0.0.1:8000')
  })

  it('o setup cria o .env do app com a API local e o /api do .env.example', async () => {
    const { contexto, grupo } = await grupoMobile()
    const feito = prepararEnvDoFrontend(grupo, contexto)
    const env = readFileSync(join(grupo.cwd, '.env'), 'utf8')

    assert.match(feito[0], /\.env criado/)
    assert.match(env, /EXPO_PUBLIC_API_URL=http:\/\/127\.0\.0\.1:8000\/api/)
    assert.equal(urlDaApiDoApp({ url: 'http://127.0.0.1:8000' }, grupo.cwd, 'EXPO_PUBLIC_API_URL'), 'http://127.0.0.1:8000/api')
  })
})

describe('doctor do app Expo', () => {
  const itens = async (arquivos, falso) => {
    const { contexto, grupo } = await grupoMobile(arquivos, falso)

    return grupo.familia.diagnosticar(grupo, contexto)
  }
  const doItem = (lista, nome) => lista.find(item => item.item === nome)

  it('sem .env, manda rodar o setup', async () => {
    const lista = await itens({}, executorFalso({ semAdb: true }))

    assert.match(doItem(lista, 'mobile/.env').detalhe, /codify setup/)
  })

  it('avisa das EXPO_PUBLIC_* vazias (a da API tem item próprio)', async () => {
    const lista = await itens({ 'mobile/.env': 'EXPO_PUBLIC_API_URL=http://127.0.0.1:8000/api\nEXPO_PUBLIC_MAPBOX_TOKEN=\n' }, executorFalso({ semAdb: true }))

    assert.equal(doItem(lista, 'EXPO_PUBLIC_API_URL').estado, 'ok')
    assert.match(doItem(lista, 'EXPO_PUBLIC_*').detalhe, /EXPO_PUBLIC_MAPBOX_TOKEN/)
  })

  it('sem adb, avisa e não impede de subir', async () => {
    const lista = await itens({ 'mobile/.env': 'EXPO_PUBLIC_API_URL=http://127.0.0.1:8000/api\n' }, executorFalso({ semAdb: true }))
    const android = doItem(lista, 'Android')

    assert.equal(android.estado, 'aviso')
    assert.match(android.detalhe, /Platform-Tools/)
    assert.ok(lista.every(item => item.estado !== 'erro'))
  })

  it('aparelho sem autorização pede para aceitar a depuração USB', async () => {
    const lista = await itens({ 'mobile/.env': '' }, executorFalso({ dispositivos: 'R58M12ABCDE            unauthorized usb:1-1 transport_id:2' }))

    assert.match(doItem(lista, 'Android R58M12ABCDE').detalhe, /depuração USB/)
    assert.match(doItem(lista, 'Android').detalhe, /nenhum aparelho/)
  })

  it('dev client ausente vira aviso com reparo; o reparo confirma e roda o expo run:android', async () => {
    const lista = await itens({ 'mobile/.env': '' }, executorFalso({ dispositivos: PIXEL, pacotes: 'package:tech.codify.rango.dev\n' }))
    const devClient = doItem(lista, 'Dev client (Pixel 7)')

    assert.equal(doItem(lista, 'Android').estado, 'ok')
    assert.equal(devClient.estado, 'aviso')
    assert.deepEqual(devClient.reparo, { tipo: 'devClient', serial: 'emulator-5554' })
    assert.equal(devClient.grupo.familia.nome, 'expo')

    const { contexto } = await grupoMobile({}, executorFalso(), { perguntas: perguntasProntas([false]) })
    assert.equal(await devClient.grupo.familia.reparar(devClient, contexto), false)
  })

  it('dev client instalado fica ok', async () => {
    const lista = await itens({ 'mobile/.env': '' }, executorFalso({ dispositivos: PIXEL, pacotes: 'package:tech.codify.rango\n' }))

    assert.equal(doItem(lista, 'Dev client (Pixel 7)').estado, 'ok')
  })
})

describe('subida e plano do app Expo', () => {
  it('ao subir, faz o adb reverse do Metro e da API em cada aparelho autorizado', async () => {
    const falso = executorFalso({ dispositivos: `${PIXEL}\nR58M12ABCDE            unauthorized usb:1-1` })
    const { contexto, grupo, chamadas } = await grupoMobile({}, falso)
    const feitos = await grupo.familia.aoSubir(grupo, contexto)

    assert.ok(chamadas.includes('adb -s emulator-5554 reverse tcp:8081 tcp:8081'))
    assert.ok(chamadas.includes('adb -s emulator-5554 reverse tcp:8000 tcp:8000'))
    assert.ok(!chamadas.some(linha => linha.includes('R58M12ABCDE reverse')))
    assert.deepEqual(feitos, ['Android (Pixel 7): adb reverse 8081 e 8000, o localhost do aparelho chega aqui.'])
  })

  it('sem adb, a subida não faz nada', async () => {
    const { contexto, grupo } = await grupoMobile({}, executorFalso({ semAdb: true }))

    assert.deepEqual(await grupo.familia.aoSubir(grupo, contexto), [])
  })

  it('o plano traz as ações do app e o quadro de ambiente', async () => {
    const { contexto } = await grupoMobile({}, executorFalso({ dispositivos: PIXEL }))
    const plano = montarPlano(contexto, { reiniciar: false })
    const titulos = plano.acoes.map(acao => acao.titulo)

    for (const titulo of ['Recarregar o app', 'Abrir o menu de dev no app', 'Reconectar o Android (adb reverse)', 'Abrir o app no Android', 'Instalar o dev client no Android', 'Gerar APK de teste (Android)', 'Instalar o APK de teste no Android', 'Abrir no Android Studio', 'typecheck (mobile)']) {
      assert.ok(titulos.includes(titulo), titulo)
    }
    assert.match(plano.acoes.find(acao => acao.titulo === 'Recarregar o app').comando, /acao\.mjs"? recarregar 8081$/)
    assert.match(plano.acoes.find(acao => acao.titulo === 'Abrir o app no Android').comando, /abrir tech\.codify\.rango exp\+rango 8081$/)
    assert.deepEqual(plano.ambiente.find(linha => linha.rotulo === 'expo'), { rotulo: 'expo', valor: 'SDK 58.0.23 · RN 0.88.1' })
    assert.deepEqual(plano.ambiente.find(linha => linha.rotulo === 'android'), { rotulo: 'android', valor: 'Pixel 7' })
  })
})

describe('ações do app Expo (acao.mjs)', () => {
  const rodar = async (args, dependencias) => {
    const linhas = []
    const codigo = await rodarAcao(args, { env: {}, escrever: texto => linhas.push(texto), ...dependencias })

    return { codigo, texto: linhas.join('\n') }
  }

  it('recarregar avisa quando nenhum app está conectado', async () => {
    const vazio = await rodar(['recarregar', '8081'], { metro: async () => ({ ok: false, apps: 0 }) })
    const com = await rodar(['recarregar', '8081'], { metro: async (_porta, metodo) => ({ ok: metodo === 'reload', apps: 2 }) })
    const fora = await rodar(['menu', '8081'], { metro: async () => ({ ok: false, apps: 0, erro: 'ECONNREFUSED' }) })

    assert.equal(vazio.codigo, 1)
    assert.match(vazio.texto, /Nenhum app conectado/)
    assert.equal(com.codigo, 0)
    assert.match(com.texto, /Recarregado em 2 apps/)
    assert.match(fora.texto, /Não consegui falar com o Metro/)
  })

  it('reverse refaz as portas em cada aparelho autorizado', async () => {
    const falso = executorFalso({ dispositivos: PIXEL })
    const { codigo, texto } = await rodar(['reverse', '8081', '8000'], { executar: falso.executar })

    assert.equal(codigo, 0)
    assert.match(texto, /✔ Pixel 7: adb reverse 8081 e 8000/)
    assert.ok(falso.chamadas.includes('adb -s emulator-5554 reverse tcp:8000 tcp:8000'))
  })

  it('sem aparelho ou sem adb, explica o que fazer', async () => {
    assert.match((await rodar(['abrir', 'tech.codify.rango', 'exp+rango', '8081'], { executar: executorFalso().executar })).texto, /Nenhum aparelho/)
    assert.match((await rodar(['reverse', '8081'], { executar: executorFalso({ semAdb: true }).executar })).texto, /adb não encontrado/)
    assert.equal((await rodar(['nada'], {})).codigo, 2)
  })
})

describe('WebSocket do Metro', () => {
  it('quadro de texto mascarado volta ao texto original', () => {
    const mascara = Buffer.from([1, 2, 3, 4])
    const quadro = quadroDeTexto('{"method":"reload"}', mascara)
    const corpo = quadro.subarray(6).map((byte, i) => byte ^ mascara[i % 4])

    assert.equal(quadro[0], 0x81)
    assert.equal(quadro[1], 0x80 | 19)
    assert.equal(Buffer.from(corpo).toString(), '{"method":"reload"}')
  })

  it('lerQuadro espera o quadro inteiro e devolve o resto', () => {
    const quadro = Buffer.concat([Buffer.from([0x81, 2]), Buffer.from('ok'), Buffer.from([0x81])])

    assert.equal(lerQuadro(quadro.subarray(0, 3)), null)
    assert.deepEqual({ ...lerQuadro(quadro), resto: [...lerQuadro(quadro).resto] }, { texto: 'ok', resto: [0x81] })
    assert.equal(contarApps('{"id":1,"result":{"2":"","3":"x"}}'), 2)
    assert.equal(contarApps('lixo'), 0)
  })

  it('conversa com um Metro de mentira: getpeers e depois reload', async () => {
    const recebidas = []
    const servidor = createServer()
    servidor.on('upgrade', (_pedido, socket) => {
      socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n')
      let buffer = Buffer.alloc(0)
      socket.on('data', pedaco => {
        buffer = Buffer.concat([buffer, pedaco])
        while (buffer.length >= 6) {
          const n = buffer[1] & 0x7f
          if (buffer.length < 6 + n) {
            break
          }
          const mascara = buffer.subarray(2, 6)
          const texto = Buffer.from(buffer.subarray(6, 6 + n).map((byte, i) => byte ^ mascara[i % 4])).toString()
          const opcode = buffer[0] & 0x0f
          buffer = buffer.subarray(6 + n)
          if (opcode !== 1) {
            continue
          }
          recebidas.push(JSON.parse(texto))
          if (JSON.parse(texto).method === 'getpeers') {
            const resposta = Buffer.from(JSON.stringify({ id: 1, result: { 7: '' } }))
            socket.write(Buffer.concat([Buffer.from([0x81, resposta.length]), resposta]))
          }
        }
      })
      socket.on('error', () => {})
    })
    await new Promise(resolve => servidor.listen(0, '127.0.0.1', resolve))

    try {
      const resultado = await enviarAoMetro(servidor.address().port, 'reload')
      await new Promise(resolve => setTimeout(resolve, 50))

      assert.deepEqual(resultado, { ok: true, apps: 1 })
      assert.deepEqual(recebidas.map(mensagem => mensagem.method), ['getpeers', 'reload'])
      assert.equal(recebidas[1].version, 2)
    } finally {
      servidor.close()
    }
  })

  it('sem Metro, devolve o erro em vez de lançar', async () => {
    const resultado = await enviarAoMetro(1, 'reload', { timeout: 1000 })

    assert.equal(resultado.ok, false)
    assert.ok(resultado.erro)
  })
})
