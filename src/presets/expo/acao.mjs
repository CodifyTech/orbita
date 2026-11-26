// Ações do app Expo que o painel roda como tarefa (menu `a`), no mesmo espírito do ambiente.php do
// Laravel: o plano guarda só a linha de comando `node acao.mjs <subcomando> …`.
//
//   recarregar <porta>              recarrega os apps conectados ao Metro (a tecla `r` do expo start)
//   menu <porta>                    abre o menu de dev nos apps conectados (a tecla `m`)
//   reverse <porta> [porta…]        `adb reverse` das portas em todos os aparelhos Android autorizados
//   abrir <pacote> <esquema> <porta> abre o dev client já conectado ao Metro (ou só o app, se não der)
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { abrirNoAparelho, listarDispositivos, localizarAdb, reverter } from '../../ambiente/android.mjs'
import { executar as executarPadrao } from '../../ambiente/executar.mjs'
import { linkDoDevClient } from './app.mjs'
import { enviarAoMetro } from './metro.mjs'

export const SCRIPT_DE_ACAO = fileURLToPath(import.meta.url)

/**
 * @param {string[]} args
 * @param {{ executar?: import('../../ambiente/executar.mjs').Executor, env?: Record<string, string | undefined>, escrever?: (texto: string) => void, metro?: typeof enviarAoMetro }} [dependencias]
 * @returns {Promise<number>} código de saída
 */
export async function rodarAcao([subcomando, ...args], { executar = executarPadrao, env = process.env, escrever = texto => process.stdout.write(`${texto}\n`), metro = enviarAoMetro } = {}) {
  if (subcomando === 'recarregar' || subcomando === 'menu') {
    const porta = Number(args[0])
    const { ok, apps, erro } = await metro(porta, subcomando === 'menu' ? 'devMenu' : 'reload')

    if (erro) {
      escrever(`Não consegui falar com o Metro na porta ${porta}: ${erro}. Ele está no ar?`)

      return 1
    }
    if (!ok) {
      escrever('Nenhum app conectado ao Metro. Abra o app no celular ou no emulador (ação "Abrir o app no Android").')

      return 1
    }
    escrever(`${subcomando === 'menu' ? 'Menu de dev aberto' : 'Recarregado'} em ${apps} ${apps === 1 ? 'app conectado' : 'apps conectados'}.`)

    return 0
  }

  if (subcomando === 'reverse' || subcomando === 'abrir') {
    const adb = await localizarAdb({ executar, env })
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
      const ok =
        subcomando === 'reverse'
          ? (await Promise.all(args.filter(Boolean).map(porta => reverter(adb, aparelho.serial, Number(porta), { executar })))).every(Boolean)
          : await abrirNoAparelho(adb, aparelho.serial, { pacote: args[0], url: args[1] && args[1] !== '-' ? linkDoDevClient(args[1], `http://127.0.0.1:${args[2]}`) : null }, { executar })

      falhas += ok ? 0 : 1
      escrever(
        subcomando === 'reverse'
          ? `${ok ? '✔' : '✖'} ${nome}: adb reverse ${args.filter(Boolean).join(' e ')}`
          : `${ok ? '✔' : '✖'} ${nome}: ${ok ? 'app aberto' : `não consegui abrir ${args[0]} (o dev client está instalado?)`}`,
      )
    }

    return falhas ? 1 : 0
  }

  escrever(`Ação desconhecida: ${subcomando ?? '(nenhuma)'}. Use recarregar, menu, reverse ou abrir.`)

  return 2
}

// Rodado direto (`node acao.mjs …`), e não importado. No Windows a letra do disco pode vir em outra caixa.
if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === SCRIPT_DE_ACAO.toLowerCase()) {
  process.exitCode = await rodarAcao(process.argv.slice(2))
}
