// `codify update`: como o `init`, mas para um projeto que já tem orbita.config.mjs. Examina as pastas,
// acha os apps que entraram depois (pasta sem nenhum serviço na config) e acrescenta os serviços
// novos ao arquivo, sem tocar no que já está lá. Também completa os scripts e as descrições que
// faltam. --simular só mostra; --sem-scripts não mexe no package.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ARQUIVO_DE_CONFIG } from '../constantes.mjs'
import { ErroDeUso } from '../erros.mjs'
import { atualizarTextoDaConfig, linhaDaDescricao, linhaDoServico, servicosNovos } from '../init/atualizar.mjs'
import { detectarApps } from '../init/detectar.mjs'
import { acrescentarScripts, scriptsSugeridos } from '../init/gerar.mjs'
import { criarMensagens } from '../ui/mensagens.mjs'

/** @type {import('./tipos.mjs').Comando} */
export default {
  nome: 'update',
  opcoes: ['--simular', '--sem-scripts'],
  descricao: 'Acrescenta ao orbita.config.mjs os apps que entraram no projeto depois do init (e os scripts que faltam)',
  async executar({ argumentos: { opcoes }, projeto, saida, estilo }) {
    const mensagens = criarMensagens(saida, estilo)
    const { raiz, arquivoDeConfig, config } = projeto

    if (!arquivoDeConfig) {
      throw new ErroDeUso(`Não achei ${ARQUIVO_DE_CONFIG} em ${raiz}.`, 'Rode `codify init` para criá-lo.')
    }

    const { novos, apps, sumidos } = servicosNovos(detectarApps(raiz), config.servicos, raiz)

    for (const pasta of sumidos) {
      mensagens.aviso(`${pasta}: a config tem serviço nessa pasta, mas ela não tem mais um app conhecido (confira se ainda existe).`)
    }

    // Scripts e descrições valem para o conjunto final de serviços (os antigos + os novos).
    const servicos = { ...config.servicos, ...novos }
    const sugeridos = scriptsSugeridos(servicos)
    const arquivoDoPacote = join(raiz, 'package.json')
    const pacote = existsSync(arquivoDoPacote) ? readFileSync(arquivoDoPacote, 'utf8') : null
    const comandos = Object.fromEntries(Object.entries(sugeridos).map(([script, { comando }]) => [script, comando]))
    const { texto: pacoteNovo, adicionados } = opcoes['sem-scripts'] ? { texto: pacote, adicionados: [] } : acrescentarScripts(pacote, comandos, config.nome)
    const existentes = new Set([...Object.keys(projeto.scripts), ...adicionados])
    const descricoes = Object.fromEntries(
      Object.entries(sugeridos)
        .filter(([script]) => existentes.has(script) && !projeto.descricoes[script])
        .map(([script, { descricao }]) => [script, descricao]),
    )

    if (!apps.length && !adicionados.length && !Object.keys(descricoes).length) {
      mensagens.linha(`\n  ${estilo.verde('✔')} ${ARQUIVO_DE_CONFIG} já está em dia: nenhum app novo nas pastas.\n`)

      return
    }

    for (const app of apps) {
      mensagens.ok(`${app.pasta}: ${app.tipo === 'node' ? app.preset : app.tipo} (novo)`)
    }

    const atualizado = atualizarTextoDaConfig(readFileSync(arquivoDeConfig, 'utf8'), novos, descricoes)

    if ('erro' in atualizado) {
      throw new ErroDeUso(
        `Não consegui editar o ${ARQUIVO_DE_CONFIG}: ${atualizado.erro}.`,
        `Acrescente à mão:\n${[...Object.entries(novos).map(([nome, servico]) => `  servicos: ${linhaDoServico(nome, servico)}`), ...Object.entries(descricoes).map(([script, descricao]) => `  descricoes: ${linhaDaDescricao(script, descricao)}`)].join('\n')}`,
      )
    }

    if (opcoes.simular) {
      mensagens.linha(`\n  ${estilo.amarelo('Simulação:')} nada foi gravado. Entraria no ${ARQUIVO_DE_CONFIG}:`)
      for (const [nome, servico] of Object.entries(novos)) {
        mensagens.linha(`    servicos    ${linhaDoServico(nome, servico)}`)
      }
      for (const [script, descricao] of Object.entries(descricoes)) {
        mensagens.linha(`    descricoes  ${linhaDaDescricao(script, descricao)}`)
      }
      mensagens.linha('')

      return
    }

    writeFileSync(arquivoDeConfig, atualizado.texto)
    if (Object.keys(novos).length) {
      mensagens.linha(`\n  ${estilo.verde('✔')} ${ARQUIVO_DE_CONFIG}: serviços acrescentados: ${Object.keys(novos).join(', ')}.`)
    }
    if (Object.keys(descricoes).length) {
      mensagens.linha(`  ${estilo.verde('✔')} ${ARQUIVO_DE_CONFIG}: descrições acrescentadas: ${Object.keys(descricoes).join(', ')}.`)
    }
    if (adicionados.length) {
      writeFileSync(arquivoDoPacote, pacoteNovo)
      mensagens.linha(`  ${estilo.verde('✔')} package.json: scripts ${adicionados.join(', ')} adicionados.`)
    }
    mensagens.linha(`\n  ${estilo.negrito('Próximo passo:')} rode ${estilo.verde('codify setup')} para preparar os apps novos.\n`)
  },
}
