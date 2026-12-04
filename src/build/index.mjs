// Fluxo do `codify build`: acha o app Expo ou Ionic, decide com ou sem certificado e roda o AAB (presets/aab.mjs).
import { lerAssinatura } from '../ambiente/assinatura.mjs'
import { ErroDeUso } from '../erros.mjs'
import { rodarAab } from '../presets/aab.mjs'
import { usaCapacitor } from '../presets/apk.mjs'
import { criarMensagens } from '../ui/mensagens.mjs'
import { criarKeystore } from './keystore.mjs'

/** Os apps mobile do projeto (um grupo por pasta): Expo e Ionic com Capacitor. */
export const appsMobile = contexto => contexto.grupos.filter(grupo => tipoDoApp(grupo) !== null)

/** @returns {import('../presets/apk.mjs').TipoDeApk | null} */
export const tipoDoApp = grupo =>
  grupo.familia.nome === 'expo' ? 'expo' : grupo.servicos.some(servico => servico.preset?.nome === 'ionic') && usaCapacitor(grupo.cwd) ? 'capacitor' : null

/**
 * Escolhe o app: o único, o dado em `--app=<pasta>` ou, com vários, pergunta.
 *
 * @returns {Promise<import('../presets/tipos.mjs').Grupo>}
 */
export async function escolherApp(contexto, { app, perguntas }) {
  const apps = appsMobile(contexto)
  if (!apps.length) {
    throw new ErroDeUso('Nenhum app Expo ou Ionic (Capacitor) no orbita.config.mjs.', 'Rode `codify init` para detectar os apps ou declare um serviço com preset "expo" ou "ionic".')
  }
  if (typeof app === 'string') {
    const achado = apps.find(grupo => grupo.pasta === app || grupo.servicos.some(servico => servico.nome === app))
    if (!achado) {
      throw new ErroDeUso(`App "${app}" não encontrado.`, `Os apps mobile são: ${apps.map(grupo => grupo.pasta).join(', ')}.`)
    }

    return achado
  }
  if (apps.length === 1) {
    return apps[0]
  }
  if (!perguntas.interativo) {
    throw new ErroDeUso('Há mais de um app mobile: informe --app=<pasta>.', apps.map(grupo => grupo.pasta).join(', '))
  }
  const pasta = await perguntas.escolher('Qual app?', apps.map(grupo => ({ valor: grupo.pasta, rotulo: grupo.pasta })))

  return apps.find(grupo => grupo.pasta === pasta)
}

/**
 * @param {import('../presets/tipos.mjs').Contexto} contexto
 * @param {{ app?: string | true, assinado?: boolean, semAssinatura?: boolean }} opcoes
 * @returns {Promise<number>}
 */
export async function construirAab(contexto, { app, assinado, semAssinatura }) {
  const { perguntas, saida, estilo, env } = contexto
  const mensagens = criarMensagens(saida, estilo)
  if (assinado && semAssinatura) {
    throw new ErroDeUso('Use --assinado ou --sem-assinatura, não os dois.')
  }

  const grupo = await escolherApp(contexto, { app, perguntas })
  const temCertificado = Boolean(lerAssinatura(grupo.cwd, { env }))
  let modo = semAssinatura ? 'debug' : assinado ? 'assinado' : null

  if (!modo) {
    if (!perguntas.interativo) {
      modo = temCertificado ? 'assinado' : null
      if (!modo) {
        throw new ErroDeUso('Sem certificado configurado: rode `codify keystore` ou use --sem-assinatura.')
      }
    } else {
      modo = await perguntas.escolher(
        `Gerar o AAB de ${grupo.pasta}`,
        [
          { valor: 'assinado', rotulo: `Com certificado digital (Play Store)${temCertificado ? '' : ' — ainda não há certificado, posso criar'}` },
          { valor: 'debug', rotulo: 'Sem certificado (chave de debug, só para testar)' },
        ],
        { padrao: temCertificado ? 'assinado' : 'debug' },
      )
    }
  }

  if (modo === 'assinado' && !temCertificado) {
    mensagens.aviso('Este app ainda não tem certificado digital.')
    if (!perguntas.interativo || !(await perguntas.confirmar('Criar o certificado agora?', true))) {
      throw new ErroDeUso('Sem certificado não dá para assinar.', 'Rode `codify keystore` ou use --sem-assinatura.')
    }
    if (!(await criarKeystore({ pasta: grupo.cwd, perguntas, saida, estilo, env }))) {
      return 1
    }
  }

  const variavel = grupo.servicos[0].preset?.variavelDaApi ?? '-'

  return rodarAab(['gerar', tipoDoApp(grupo), contexto.projeto.config.gerenciador, modo, variavel], {
    pasta: grupo.cwd,
    env,
    escrever: texto => saida.write(`${texto}\n`),
  })
}
