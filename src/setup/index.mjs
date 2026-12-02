// O `codify setup`: prepara o projeto pela primeira vez, explicando cada passo.
//
//   [0/N] ferramentas da máquina (o que os presets precisam: php, composer, bun, dotnet…)
//   [n/N] pacotes de cada pasta (composer install, bun install, dotnet restore) com spinner
//   [n/N] configuração de cada backend (.env, chaves, banco) — ex.: a do Laravel
//   [n/N] .env dos frontends apontando para a API local
//   [n/N] check-up final (o doctor)
//
// Antes de começar, mostra a lista das etapas (menos ferramentas e check-up) com tudo marcado; o dev
// desmarca o que não quer agora. `--tudo` (ou sem terminal interativo) roda tudo sem perguntar.
// Com 2+ instalações de pacotes, pergunta se rodam em sequência ou em paralelo (`--paralelo`/`--sequencial`).
//
// Porta do `setup.mjs` + `SetupCommand.php` do FoodOS. Pode rodar de novo: continua de onde parou.
import { ofertarAutocomplete } from '../completar/oferta.mjs'
import { rodarDoctor } from '../doctor/index.mjs'
import { precisaDeShell } from '../ambiente/executar.mjs'
import { versaoDe } from '../ambiente/ferramentas.mjs'
import { processoDoPlano } from '../plano/montar.mjs'
import { consultarFamilias } from '../projeto/contexto.mjs'
import { prepararEnvDoFrontend } from '../presets/node.mjs'
import { CORES } from '../ui/estilo.mjs'
import { criarMensagens } from '../ui/mensagens.mjs'
import { comProgressoParalelo } from '../ui/progresso-paralelo.mjs'
import { comSpinner, formatarTempo } from '../ui/spinner.mjs'
import { larguraDoTerminal, linhaDeDetalhe } from '../ui/tabela.mjs'
import { boasVindas } from './boas-vindas.mjs'

const RODAPE = 'Depois rode `codify setup` de novo.'

/**
 * @typedef {object} EtapaDoSetup uma linha da lista "o que vou fazer" (e um [n/N] na execução)
 * @property {string} titulo
 * @property {string} porque
 * @property {string} [detalhe]                    aparece ao lado na lista (ex.: "já instalado")
 * @property {() => Promise<boolean>} executar     false = parou (já explicou o motivo)
 */

/**
 * @param {import('../presets/tipos.mjs').Contexto} contexto  com todos os serviços (filtrar: false)
 * @param {{ tudo?: boolean, paralelo?: boolean, sequencial?: boolean, comandos?: import('../comandos/tipos.mjs').Comando[] }} [opcoes]
 *   tudo = não pergunta o que rodar (roda todas as etapas); paralelo/sequencial = não pergunta como instalar;
 *   comandos = os comandos do Órbita; com eles, o fim do setup sugere o `codify dev` e oferece o autocomplete
 * @returns {Promise<number>} código de saída
 */
export async function rodarSetup(contexto, opcoes = {}) {
  const inicio = Date.now()
  const { saida, estilo, grupos } = contexto
  const mensagens = criarMensagens(saida, estilo)

  await boasVindas(contexto)

  const escolhidas = await escolherEtapas(montarEtapas(contexto), contexto, opcoes)
  const etapas = await escolherModoDeInstalacao(escolhidas, contexto, opcoes)
  const total = etapas.length + 1
  let numero = 0
  const cabecalho = (titulo, porque) => {
    numero++
    saida.write(`${estilo.rgb(CORES.LARANJA, `[${numero}/${total}]`)} ${estilo.negrito(titulo)}\n      ${estilo.suave(porque)}\n`)
  }

  if (!(await conferirFerramentas(contexto, total))) {
    return 1
  }

  for (const etapa of etapas) {
    cabecalho(etapa.titulo, etapa.porque)
    if (!(await etapa.executar())) {
      return 1
    }
  }

  cabecalho('Check-up final', 'Conferindo se chaves, banco, portas e variáveis estão prontos para o `codify dev`.')
  // consultarFamilias (e não só consultar) aplica o ajuste das famílias: sem pcntl ou sem fila redis
  // o Horizon sai, e com ele a exigência do Redis. É o mesmo caminho do `codify doctor` e do `dev`.
  for (const { nome, motivo } of await consultarFamilias(contexto)) {
    mensagens.linha(estilo.suave(`  ${nome} fica de fora: ${motivo}.`))
  }

  if (!(await rodarDoctor(contexto, { perguntar: contexto.perguntas.interativo })).ok) {
    mensagens.linha(`  Os itens com ${estilo.vermelho('✗')} acima impedem o \`codify dev\`. Corrija-os e rode ${estilo.verde('codify setup')} de novo.\n`)

    return 1
  }

  if (opcoes.comandos) {
    // Guarda `codify dev` como a próxima sugestão do terminal e oferece ligar o autocomplete.
    await ofertarAutocomplete({ ...contexto, comandos: opcoes.comandos }, { proximo: 'dev' })
  }

  proximosPassos(contexto)

  saida.write(`  ${estilo.degrade('━'.repeat(60), CORES.LARANJA, CORES.MAGENTA)}\n`)
  saida.write(`  ${estilo.verde('✔')} ${estilo.negrito('Tudo pronto!')} Ambiente do ${contexto.projeto.config.nome} configurado em ${formatarTempo(Date.now() - inicio)}.\n`)
  saida.write(`  Agora é só rodar ${estilo.verde('codify dev')} e abrir o navegador. Bom código! 🚀  ${estilo.suave('— equipe CodifyTech')}\n\n`)

  return 0
}

/**
 * Tudo o que o setup pode fazer, na ordem: pacotes de cada pasta, configuração de cada backend
 * (só as que têm o que fazer) e o .env dos frontends. O check-up final fica fora: sempre roda.
 *
 * @returns {EtapaDoSetup[]}
 */
export function montarEtapas(contexto) {
  const { saida, estilo, grupos } = contexto
  const mensagens = criarMensagens(saida, estilo)
  const frontends = grupos.filter(grupo => grupo.familia.frontend)

  const instalacoes = grupos.flatMap(grupo => {
    const etapa = grupo.familia.instalacao(grupo, contexto)

    return etapa
      ? [{
          titulo: etapa.titulo,
          porque: etapa.porque,
          detalhe: etapa.jaInstalado?.() ? 'já instalado' : '',
          instalacao: { etapa, cwd: grupo.cwd },
          executar: () => instalar(etapa, grupo.cwd, contexto),
        }]
      : []
  })

  const configuracoes = grupos
    .flatMap(grupo => grupo.familia.configuracao?.(grupo, contexto) ?? [])
    .filter(etapa => !etapa.pular?.())
    .map(etapa => ({
      titulo: etapa.titulo,
      porque: etapa.porque,
      async executar() {
        const ok = await etapa.executar(contexto)
        if (ok) {
          saida.write('\n')
        }

        return ok
      },
    }))

  const frontend = {
    titulo: 'Frontend',
    porque: 'Configurando o .env dos apps para conversarem com a API local (e com o tempo real, se houver).',
    async executar() {
      for (const app of frontends) {
        const extras = Object.assign({}, ...grupos.map(grupo => grupo.familia.extrasDoFrontend?.(app.servicos[0], grupo, contexto) ?? {}))
        const feito = prepararEnvDoFrontend(app, contexto, extras)
        ;(feito.length ? feito : [`${app.pasta}/.env já estava configurado.`]).forEach(texto => mensagens.ok(texto))
      }
      saida.write('\n')

      return true
    },
  }

  return [...instalacoes, ...configuracoes, ...(frontends.length ? [frontend] : [])]
}

/**
 * Mostra a lista com tudo marcado e deixa o dev desmarcar o que não quer agora (ex.: pacotes que
 * acabou de instalar). Sem terminal interativo, ou com `--tudo`, roda todas sem perguntar.
 *
 * @param {EtapaDoSetup[]} etapas
 * @returns {Promise<EtapaDoSetup[]>}
 */
async function escolherEtapas(etapas, contexto, { tudo = false } = {}) {
  const { perguntas, saida, estilo } = contexto

  if (tudo || !perguntas.interativo || etapas.length === 0) {
    return etapas
  }

  const escolhidas = await perguntas.marcar(
    'O que você quer que eu faça agora?',
    etapas.map(({ titulo, detalhe }, i) => ({ valor: String(i), rotulo: titulo, detalhe: detalhe ? `(${detalhe})` : '' })),
    { dica: 'Tudo vem marcado. Desmarque o que já está pronto para ganhar tempo; o check-up final sempre roda.' },
  )
  saida.write('\n')

  const lista = etapas.filter((_, i) => escolhidas.includes(String(i)))
  if (lista.length < etapas.length) {
    saida.write(`  ${estilo.suave(`Pulando: ${etapas.filter(etapa => !lista.includes(etapa)).map(({ titulo }) => titulo).join(', ')}.`)}\n\n`)
  }

  return lista
}

/**
 * Com 2 ou mais instalações de pacotes, pergunta se rodam em sequência ou em paralelo. Em paralelo,
 * elas viram UMA etapa (no lugar da primeira) com um bloco ao vivo, uma linha por instalação. A
 * configuração (chaves, migrate) continua depois e em ordem: depende dos pacotes já instalados.
 * Sem terminal interativo, ou com `--tudo`, o padrão é sequencial; `--paralelo`/`--sequencial` decidem sem perguntar.
 *
 * @param {EtapaDoSetup[]} etapas
 * @returns {Promise<EtapaDoSetup[]>}
 */
async function escolherModoDeInstalacao(etapas, contexto, { tudo = false, paralelo = false, sequencial = false } = {}) {
  const instalacoes = etapas.filter(etapa => etapa.instalacao)
  if (instalacoes.length < 2 || sequencial) {
    return etapas
  }

  const { perguntas, saida } = contexto
  let emParalelo = paralelo
  if (!paralelo && !tudo && perguntas.interativo) {
    emParalelo =
      (await perguntas.escolher(
        `Como instalar os pacotes dos ${instalacoes.length} apps?`,
        [
          { valor: 'sequencial', rotulo: 'Em sequência', detalhe: '(um de cada vez; saída mais simples)' },
          { valor: 'paralelo', rotulo: 'Em paralelo', detalhe: '(todos ao mesmo tempo; mais rápido, com o andamento de cada um na tela)' },
        ],
        { padrao: 'paralelo', dica: 'Em paralelo a internet e o disco são divididos, mas o total costuma ser bem menor.' },
      )) === 'paralelo'
    saida.write('\n')
  }

  if (!emParalelo) {
    return etapas
  }

  const nomes = instalacoes.map(({ titulo }) => titulo)
  const grupo = {
    titulo: 'Pacotes dos apps (em paralelo)',
    porque: `Instalando ao mesmo tempo: ${nomes.join(', ')}.`,
    executar: () => instalarEmParalelo(instalacoes.map(({ instalacao }) => instalacao), contexto),
  }
  const primeira = etapas.indexOf(instalacoes[0])
  const resto = etapas.filter(etapa => !etapa.instalacao)

  return [...resto.slice(0, primeira), grupo, ...resto.slice(primeira)]
}

/** [0/N]: o que cada família precisa no PATH, com a versão encontrada. Falta algo → para aqui. */
async function conferirFerramentas(contexto, total) {
  const { saida, estilo, grupos } = contexto
  const porComando = new Map()

  for (const grupo of grupos) {
    for (const ferramenta of grupo.familia.ferramentas(grupo, contexto)) {
      porComando.set(ferramenta.comando, ferramenta)
    }
  }

  const ferramentas = [...porComando.values()]
  const versoes = await Promise.all(ferramentas.map(({ comando, args }) => versaoDe(comando, args, contexto)))
  const faltando = ferramentas.filter((_, i) => !versoes[i])

  saida.write(`${estilo.rgb(CORES.LARANJA, `[0/${total}]`)} ${estilo.negrito('Conferindo as ferramentas da sua máquina')}\n`)
  saida.write(`      ${estilo.suave(`O projeto precisa de: ${ferramentas.map(({ nome }) => nome).join(', ') || 'nada além do Node'}.`)}\n`)

  for (const [i, { nome }] of ferramentas.entries()) {
    saida.write(versoes[i] ? `      ${estilo.verde('✔')} ${nome.padEnd(10)}${estilo.suave(versoes[i])}\n` : `      ${estilo.vermelho('✖')} ${nome.padEnd(10)}${estilo.vermelho('não encontrado')}\n`)
  }
  saida.write('\n')

  if (faltando.length) {
    saida.write(`      ${estilo.amarelo('Faltam ferramentas:')}\n`)
    faltando.forEach(({ dica }, i) => saida.write(`        ${i + 1}. ${dica}\n`))
    saida.write(`\n      Instale e rode ${estilo.verde('codify setup')} de novo.\n\n`)

    return false
  }

  return true
}

const rodarInstalacao = (etapa, cwd, contexto, aoSaida) =>
  contexto.executar(etapa.comando, etapa.args, { cwd, shell: precisaDeShell(), timeout: 0, env: { NO_COLOR: '1' }, aoSaida })

/** Roda a instalação com spinner; a saída só aparece (as 15 últimas linhas) se falhar. */
async function instalar(etapa, cwd, contexto) {
  const { saida, estilo, terminal } = contexto
  const { resultado, tempo } = await comSpinner(etapa.texto, () => rodarInstalacao(etapa, cwd, contexto), { saida, terminal, estilo })

  if (resultado.ok) {
    saida.write(`      ${estilo.verde('✔')} Pronto. ${estilo.suave(`(${tempo})`)}\n\n`)

    return true
  }

  relatarFalha(etapa, resultado, contexto)
  saida.write(`      ${RODAPE}\n\n`)

  return false
}

/**
 * Todas as instalações ao mesmo tempo, com o andamento de cada uma na tela. Uma falha não derruba as
 * outras: espera todas terminarem e então mostra o erro de cada que falhou.
 *
 * @param {Array<{ etapa: import('../presets/tipos.mjs').Instalacao, cwd: string }>} instalacoes
 */
async function instalarEmParalelo(instalacoes, contexto) {
  const { saida, estilo, terminal } = contexto
  const resultados = await comProgressoParalelo(
    instalacoes.map(({ etapa, cwd }) => ({ texto: etapa.titulo, executar: aoSaida => rodarInstalacao(etapa, cwd, contexto, aoSaida) })),
    { saida, terminal, estilo },
  )
  saida.write('\n')

  const falhas = resultados.flatMap(({ resultado }, i) => (resultado.ok ? [] : [{ etapa: instalacoes[i].etapa, resultado }]))
  if (!falhas.length) {
    saida.write(`      ${estilo.verde('✔')} Pacotes de ${instalacoes.length} apps instalados.\n\n`)

    return true
  }

  falhas.forEach(({ etapa, resultado }) => relatarFalha(etapa, resultado, contexto))
  saida.write(`      ${RODAPE}\n\n`)

  return false
}

/** O comando que falhou, as 15 últimas linhas da saída e o "Como resolver" da instalação. */
function relatarFalha(etapa, resultado, { saida, estilo }) {
  const ultimas = `${resultado.saida}\n${resultado.erro}`.trim().split('\n').slice(-15)
  saida.write(`      ${estilo.vermelho('✖')} ${estilo.negrito(`${etapa.titulo}: ${etapa.comando} ${etapa.args.join(' ')} falhou.`)}\n\n`)
  if (ultimas[0]) {
    saida.write(`${estilo.suave(ultimas.map(linha => `        │ ${linha}`).join('\n'))}\n\n`)
  }
  saida.write(`      ${estilo.amarelo('Como resolver:')}\n`)
  etapa.passosSeFalhar.forEach((passo, i) => saida.write(`        ${i + 1}. ${passo}\n`))
  saida.write('\n')
}

function proximosPassos(contexto) {
  const { saida, estilo, servicos } = contexto
  const largura = larguraDoTerminal(saida)
  const linha = (esquerda, direita) => saida.write(`${linhaDeDetalhe(esquerda, direita, { largura, estilo })}\n`)

  saida.write(`\n  ${estilo.negrito('Próximos passos')} (na raiz do projeto):\n\n`)
  linha(estilo.verde('codify dev'), 'sobe todos os serviços num painel (q para sair)')
  linha(estilo.verde('codify doctor'), 'confere o ambiente de novo')
  linha(estilo.verde('codify parar'), 'derruba o que ficou rodando')
  linha(estilo.verde('codify help'), 'todos os comandos e scripts do projeto')
  saida.write('\n')

  for (const servico of servicos.filter(({ porta }) => porta)) {
    linha(servico.nome, processoDoPlano(servico, contexto).url)
  }
  saida.write('\n')
}
