// Família "expo": app React Native com Expo. Sobe o Metro (`expo start`, pelo script `dev` ou
// `start` do app) e cuida do que o mobile tem a mais que um frontend web:
//   - a URL da API: localhost no celular é o próprio celular. No USB e no emulador, o `adb reverse`
//     (feito ao subir) faz o localhost do aparelho chegar a esta máquina; no Wi-Fi, o doctor ensina
//     a usar o IP da rede local;
//   - o dev client: confere se está instalado no aparelho e oferece instalar (`expo run:android`);
//   - ações do painel: recarregar, menu de dev, abrir o app, refazer o `adb reverse`, gerar e
//     instalar o APK de teste (apk.mjs).
// Instalar pacotes, o .env e a variável da API são os mesmos dos apps Node (node.mjs).
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { listarDispositivos, localizarAdb, pacoteInstalado, reverter } from '../../ambiente/android.mjs'
import { executarVisivel, linhaDeComando, precisaDeShell } from '../../ambiente/executar.mjs'
import { ipDaRedeLocal } from '../../ambiente/rede.mjs'
import { apiLocal, apontaParaEstaMaquina, comOrigem, envDoFrontend, urlDaApiDoApp } from '../../projeto/urls.mjs'
import { acoesDoAab } from '../aab.mjs'
import { acoesDoApk } from '../apk.mjs'
import { comandoDoScript, diagnosticarApp, familiaNode, planoDoApp, scriptsDaPasta } from '../node.mjs'
import { PADROES_EXPO } from '../padroes.mjs'
import { SCRIPT_DE_ACAO } from './acao.mjs'
import { comandoDoExpo, lerAppExpo } from './app.mjs'

/** @type {(import('../tipos.mjs').Preset & { variavelDaApi: string })[]} */
export const PRESETS_EXPO = [
  {
    nome: 'expo',
    familia: 'expo',
    descricao: 'App Expo · Metro',
    cor: [140, 120, 255],
    porta: 8081,
    // O Metro responde "packager-status:running" aqui (é o que o app nativo consulta).
    health: '/status',
    protocolo: 'http',
    padroes: PADROES_EXPO,
    metrica: 'bundles',
    variavelDaApi: 'EXPO_PUBLIC_API_URL',
    // Sem CI=1: ele desliga o watcher do Metro. Sem TTY, o Expo já roda sem QR e sem teclas.
    comando: (servico, { projeto }) =>
      comandoDoScript(projeto.config.gerenciador, scriptsDaPasta(servico.cwd).dev ? 'dev' : 'start', ['--port', String(servico.porta)]),
    descrever: servico => {
      const sdk = servico.grupo?.info?.app?.sdk

      return sdk ? `App Expo SDK ${sdk.split('.')[0]} · Metro` : 'App Expo · Metro'
    },
  },
]

/** @type {import('../tipos.mjs').Familia} */
export const familiaExpo = {
  nome: 'expo',
  frontend: true,
  ferramentas: familiaNode.ferramentas,
  instalacao: familiaNode.instalacao,

  async consultar(grupo, contexto) {
    const { executar } = contexto
    const app = await lerAppExpo(grupo.cwd, { executar, gerenciador: contexto.projeto.config.gerenciador })
    const adb = await localizarAdb({ executar, env: contexto.env })
    const dispositivos = adb ? await listarDispositivos(adb, { executar }) : []
    const instalado = {}

    if (adb && app.devClient && app.pacote) {
      for (const aparelho of dispositivos.filter(autorizado)) {
        instalado[aparelho.serial] = await pacoteInstalado(adb, aparelho.serial, app.pacote, { executar })
      }
    }

    grupo.info = { app, adb, dispositivos, instalado, ip: ipDaRedeLocal() }
  },

  async diagnosticar(grupo, contexto) {
    const ip = grupo.info?.ip
    const itens = await diagnosticarApp(grupo, contexto, { hostsExtras: ip ? [ip] : [] })

    if (itens.some(item => item.estado === 'erro')) {
      return itens
    }

    const doEnv = diagnosticarEnv(grupo)
    // Sem .env, o aviso dele já diz o que fazer; o da variável da API vazia seria repetido.
    const semEnv = !existsSync(join(grupo.cwd, '.env')) && doEnv.length
    const doApp = semEnv ? itens.filter(item => item.item !== grupo.servicos[0].preset?.variavelDaApi) : itens

    return [...doApp, ...doEnv, ...diagnosticarAndroid(grupo, contexto)]
  },

  async reparar(item, contexto) {
    if (item.reparo?.tipo !== 'devClient') {
      return false
    }

    const [comando, args] = comandoDoExpo(contexto.projeto.config.gerenciador, ['run:android'])
    const pergunta = `Instalar o dev client no aparelho agora (${linhaDeComando(comando, args)})? O primeiro build compila o app nativo e pode levar vários minutos.`
    if (!(await contexto.perguntas.confirmar(pergunta))) {
      return false
    }

    return (await executarVisivel(comando, args, { cwd: item.grupo.cwd, shell: precisaDeShell() })) === 0
  },

  async aoSubir(grupo, contexto) {
    const { adb, dispositivos = [] } = grupo.info ?? {}
    if (!adb) {
      return []
    }

    const portas = portasDoReverse(grupo, contexto)
    const feitos = []

    for (const aparelho of dispositivos.filter(autorizado)) {
      const ok = (await Promise.all(portas.map(porta => reverter(adb, aparelho.serial, porta, { executar: contexto.executar })))).every(Boolean)
      feitos.push(
        ok
          ? `Android (${nomeDo(aparelho)}): adb reverse ${portas.join(' e ')}, o localhost do aparelho chega aqui.`
          : `Android (${nomeDo(aparelho)}): o adb reverse falhou; use a ação "Reconectar o Android" no painel.`,
      )
    }

    return feitos
  },

  paraOPlano(grupo, contexto) {
    const base = planoDoApp(grupo, contexto)
    const { app = {}, adb = null, dispositivos = [], ip = null } = grupo.info ?? {}
    const porta = grupo.servicos[0].porta
    const acao = (...args) => linhaDeComando(process.execPath, [SCRIPT_DE_ACAO, ...args.map(String)])
    const [comandoDoBuild, argsDoBuild] = comandoDoExpo(contexto.projeto.config.gerenciador, ['run:android'])
    const aparelhos = dispositivos.filter(autorizado)

    const acoes = [
      { titulo: 'Recarregar o app', detalhe: 'como a tecla r do expo start', comando: acao('recarregar', porta), cwd: grupo.cwd },
      { titulo: 'Abrir o menu de dev no app', detalhe: 'como a tecla m do expo start', comando: acao('menu', porta), cwd: grupo.cwd },
      ...(adb
        ? [
            { titulo: 'Reconectar o Android (adb reverse)', detalhe: `depois de religar o cabo: portas ${portasDoReverse(grupo, contexto).join(' e ')}`, comando: acao('reverse', ...portasDoReverse(grupo, contexto)), cwd: grupo.cwd },
            ...(app.pacote ? [{ titulo: 'Abrir o app no Android', detalhe: app.esquema ? `${app.esquema} → Metro :${porta}` : app.pacote, comando: acao('abrir', app.pacote, app.esquema ?? '-', porta), cwd: grupo.cwd }] : []),
          ]
        : []),
      ...(app.devClient ? [{ titulo: 'Instalar o dev client no Android', detalhe: linhaDeComando(comandoDoBuild, argsDoBuild), comando: linhaDeComando(comandoDoBuild, argsDoBuild), cwd: grupo.cwd }] : []),
      ...acoesDoApk('expo', grupo, contexto, { instalar: Boolean(adb) }),
      ...acoesDoAab('expo', grupo, contexto),
      ...base.acoes,
    ]

    return {
      acoes,
      alvos: base.alvos,
      ambiente: [
        ...(app.sdk ? [{ rotulo: 'expo', valor: `SDK ${app.sdk}${app.reactNative ? ` · RN ${app.reactNative}` : ''}` }] : []),
        { rotulo: 'android', valor: aparelhos.length ? aparelhos.map(nomeDo).join(', ') : adb ? 'nenhum aparelho' : 'sem adb' },
        ...(ip ? [{ rotulo: 'celular', valor: `http://${ip}:${porta}` }] : []),
      ],
    }
  },
}

const autorizado = aparelho => aparelho.estado === 'device'

const nomeDo = aparelho => aparelho.modelo ?? aparelho.serial

/** O Metro e a API local: as portas que o aparelho precisa enxergar como localhost. */
function portasDoReverse(grupo, contexto) {
  const api = apiLocal(contexto.servicos)

  return [...new Set([grupo.servicos[0].porta, api?.servico.porta].filter(Boolean))]
}

/** .env ausente ou EXPO_PUBLIC_* vazias (a da API o diagnóstico do app já confere). */
function diagnosticarEnv(grupo) {
  const variavelDaApi = grupo.servicos[0].preset?.variavelDaApi
  const arquivo = join(grupo.cwd, '.env')

  if (!existsSync(arquivo) && existsSync(join(grupo.cwd, '.env.example'))) {
    return [{ estado: 'aviso', item: `${grupo.pasta}/.env`, detalhe: 'não existe — rode `codify setup` (copia o .env.example e aponta para a API local)', reparo: null }]
  }

  const vazias = Object.entries(envDoFrontend(grupo.cwd))
    .filter(([chave, valor]) => chave.startsWith('EXPO_PUBLIC_') && chave !== variavelDaApi && valor === '')
    .map(([chave]) => chave)

  return vazias.length
    ? [{ estado: 'aviso', item: 'EXPO_PUBLIC_*', detalhe: `vazias em ${grupo.pasta}/.env: ${vazias.join(', ')} (o que depende delas não funciona no app)`, reparo: null }]
    : []
}

/** Aparelhos, depuração USB e dev client. Tudo aviso: o app ainda abre pelo Wi-Fi. */
function diagnosticarAndroid(grupo, contexto) {
  const { app = {}, adb = null, dispositivos = [], instalado = {}, ip = null } = grupo.info ?? {}
  const aviso = (item, detalhe, reparo = null) => ({ estado: 'aviso', item, detalhe, reparo, grupo })

  if (!adb) {
    return [aviso('Android', 'adb não encontrado — instale o Android SDK Platform-Tools (vem com o Android Studio) ou defina ANDROID_HOME. Sem ele, só pelo Wi-Fi.')]
  }

  const itens = []
  for (const aparelho of dispositivos.filter(aparelho => !autorizado(aparelho))) {
    itens.push(
      aviso(
        `Android ${aparelho.serial}`,
        aparelho.estado === 'unauthorized' ? 'aceite a depuração USB no aparelho (aparece um aviso na tela)' : `${aparelho.estado} — reconecte o cabo ou rode \`adb kill-server\``,
      ),
    )
  }

  const aparelhos = dispositivos.filter(autorizado)
  if (!aparelhos.length) {
    itens.push(aviso('Android', `nenhum aparelho conectado — conecte por USB com a depuração ativada ou abra um emulador.${dicaDoWifi(grupo, contexto, ip)}`))

    return itens
  }

  itens.push({ estado: 'ok', item: 'Android', detalhe: `${aparelhos.map(nomeDo).join(', ')} · adb reverse ao subir`, reparo: null })

  if (app.devClient && app.pacote) {
    const [comando, args] = comandoDoExpo(contexto.projeto.config.gerenciador, ['run:android'])

    for (const aparelho of aparelhos) {
      itens.push(
        instalado[aparelho.serial]
          ? { estado: 'ok', item: `Dev client (${nomeDo(aparelho)})`, detalhe: app.pacote, reparo: null }
          : aviso(`Dev client (${nomeDo(aparelho)})`, `${app.pacote} não está instalado — instale com \`${linhaDeComando(comando, args)}\` (o primeiro build demora)`, {
              tipo: 'devClient',
              serial: aparelho.serial,
            }),
      )
    }
  }

  return itens
}

/** Sem aparelho no USB, o celular no Wi-Fi não alcança 127.0.0.1: como apontar para o IP da rede. */
function dicaDoWifi(grupo, contexto, ip) {
  const api = apiLocal(contexto.servicos)
  const variavel = grupo.servicos[0].preset?.variavelDaApi
  const valor = variavel ? (envDoFrontend(grupo.cwd)[variavel] ?? '') : ''

  if (!api || !ip || !variavel || !apontaParaEstaMaquina(valor || api.url)) {
    return ''
  }

  const urlNaRede = comOrigem(valor || urlDaApiDoApp(api, grupo.cwd, variavel), `http://${ip}:${api.servico.porta}`)

  return ` Pelo Wi-Fi, o celular não alcança 127.0.0.1: ponha DEV_SERVER_HOST=0.0.0.0 no .env da API e ${variavel}=${urlNaRede} no ${grupo.pasta}/.env.local.`
}
