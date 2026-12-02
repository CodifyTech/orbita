// Família "python": serviços Python, em especial APIs com LangChain/LangGraph (FastAPI + Uvicorn).
// O preset descobre sozinho o gerenciador (uv, poetry ou pip) e, quando o `cmd` não vem na config,
// como subir: `langgraph dev` se há langgraph.json; senão `uvicorn <módulo>:<app> --reload` para o
// `app = FastAPI(...)` que achar. Sem nenhum dos dois, pede o `cmd` (o Órbita não adivinha).
import { copyFileSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { lerEnv } from '../ambiente/env.mjs'
import { versaoDe } from '../ambiente/ferramentas.mjs'
import { ErroDeUso } from '../erros.mjs'
import { PADROES_PYTHON } from './padroes.mjs'

const DICAS = {
  uv: 'Instale o uv (https://docs.astral.sh/uv/getting-started/installation).',
  poetry: 'Instale o Poetry (https://python-poetry.org/docs/#installation).',
  pip: 'Instale o Python 3 (https://www.python.org/downloads) e confira o `python --version`.',
}

const IGNORADAS = new Set(['.venv', 'venv', 'node_modules', '__pycache__', 'tests', 'test', 'migrations', '.git', 'dist', 'build'])

/** Chaves de provedores de LLM que as bibliotecas do LangChain leem direto do ambiente. */
const CHAVES_DE_LLM = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GOOGLE_API_KEY', 'GROQ_API_KEY', 'MISTRAL_API_KEY', 'COHERE_API_KEY', 'AZURE_OPENAI_API_KEY']

/**
 * O que o pyproject.toml da pasta diz (leitura por texto, sem parser de TOML): quem gerencia as
 * dependências e quais bibliotecas o app usa.
 *
 * @param {string} cwd
 * @returns {{ existe: boolean, gerenciador: 'uv' | 'poetry' | 'pip', langchain: boolean, langgraph: boolean, fastapi: boolean, pytest: boolean }}
 */
export function lerProjetoPython(cwd) {
  const texto = lerTexto(join(cwd, 'pyproject.toml')) ?? ''
  const requisitos = lerTexto(join(cwd, 'requirements.txt')) ?? ''
  const tudo = `${texto}\n${requisitos}`.toLowerCase()
  const usa = nome => new RegExp(`(^|[^\\w-])${nome}(?![\\w-])`).test(tudo)

  return {
    existe: texto !== '' || requisitos !== '',
    gerenciador: existsSync(join(cwd, 'uv.lock')) || /^\[tool\.uv[\].]/m.test(texto) ? 'uv' : existsSync(join(cwd, 'poetry.lock')) || /^\[tool\.poetry[\].]/m.test(texto) ? 'poetry' : 'pip',
    langchain: /(^|[^\w-])lang(chain|graph)/.test(tudo),
    langgraph: usa('langgraph'),
    fastapi: usa('fastapi'),
    pytest: usa('pytest'),
  }
}

/** Prefixo que roda um programa do ambiente virtual do projeto: `uv run`, `poetry run` ou `python -m`. */
export const prefixoDe = gerenciador => ({ uv: 'uv run', poetry: 'poetry run', pip: 'python -m' })[gerenciador]

/**
 * Onde está o `app = FastAPI(...)`: "pacote.modulo:app", procurando até 4 níveis (src/ primeiro).
 * main.py e app.py ganham dos demais.
 *
 * @param {string} cwd
 * @returns {string | null}
 */
export function acharAppFastApi(cwd) {
  const candidatos = []
  const visitar = (pasta, nivel) => {
    for (const entrada of listar(pasta)) {
      const caminho = join(pasta, entrada.name)

      if (entrada.isDirectory() && nivel < 4 && !IGNORADAS.has(entrada.name) && !entrada.name.startsWith('.')) {
        visitar(caminho, nivel + 1)
      } else if (entrada.isFile() && entrada.name.endsWith('.py')) {
        const variavel = /^(\w+)\s*(?::[^=\n]+)?=\s*FastAPI\(/m.exec(lerTexto(caminho) ?? '')?.[1]
        if (variavel) {
          candidatos.push({ caminho, variavel, principal: ['main.py', 'app.py'].includes(entrada.name) })
        }
      }
    }
  }

  visitar(cwd, 0)
  candidatos.sort((a, b) => Number(b.principal) - Number(a.principal) || a.caminho.length - b.caminho.length)

  const achado = candidatos[0]
  if (!achado) {
    return null
  }

  const partes = relative(cwd, achado.caminho).replaceAll('\\', '/').replace(/\.py$/, '').split('/')
  if (partes[0] === 'src') {
    partes.shift()
  }
  if (partes.at(-1) === '__init__') {
    partes.pop()
  }

  return `${partes.join('.')}:${achado.variavel}`
}

/**
 * Linha de comando que sobe o serviço.
 *
 * @param {{ cwd: string, pasta: string, porta: number | null }} servico
 * @returns {string}
 */
export function comandoDoPython(servico) {
  const projeto = lerProjetoPython(servico.cwd)
  const prefixo = prefixoDe(projeto.gerenciador)

  if (existsSync(join(servico.cwd, 'langgraph.json'))) {
    return `${prefixo} langgraph dev --host 127.0.0.1 --port ${servico.porta} --no-browser`
  }

  const app = acharAppFastApi(servico.cwd)
  if (app) {
    return `${prefixo} uvicorn ${app} --reload --host 127.0.0.1 --port ${servico.porta}`
  }

  throw new ErroDeUso(
    `Não achei como subir o serviço Python de ${servico.pasta}/ (sem langgraph.json e sem \`app = FastAPI(...)\`).`,
    `Informe o comando na config, ex.: { preset: 'python', cwd: '${servico.pasta}', porta: 8001, cmd: '${prefixo} meu-script --porta 8001' }`,
  )
}

/** @type {import('./tipos.mjs').Preset[]} */
export const PRESETS_PYTHON = [
  {
    nome: 'python',
    familia: 'python',
    descricao: 'API Python · FastAPI/LangChain',
    cor: [250, 204, 21],
    // 8000 é do Laravel; 8001 evita o choque quando os dois moram no mesmo projeto.
    porta: 8001,
    health: null,
    protocolo: 'http',
    padroes: PADROES_PYTHON,
    metrica: null,
    comando: servico => comandoDoPython(servico),
    descrever(servico) {
      const projeto = lerProjetoPython(servico.cwd)
      const usa = [projeto.langgraph ? 'LangGraph' : projeto.langchain ? 'LangChain' : null, projeto.fastapi ? 'FastAPI' : null].filter(Boolean)

      return `API Python${usa.length ? ` · ${usa.join(' + ')}` : ''}`
    },
  },
]

/** @type {import('./tipos.mjs').Familia} */
export const familiaPython = {
  nome: 'python',

  ferramentas(grupo) {
    const { gerenciador } = lerProjetoPython(grupo.cwd)

    return [gerenciador === 'pip' ? { nome: 'Python', comando: 'python', dica: DICAS.pip } : { nome: gerenciador, comando: gerenciador, dica: DICAS[gerenciador] }]
  },

  async diagnosticar(grupo, contexto) {
    if (!existsSync(grupo.cwd)) {
      return [{ estado: 'erro', item: `App ${grupo.pasta}`, detalhe: `pasta não encontrada: ${grupo.pasta}`, reparo: null }]
    }

    const projeto = lerProjetoPython(grupo.cwd)
    if (!projeto.existe) {
      return [{ estado: 'erro', item: `App ${grupo.pasta}`, detalhe: 'sem pyproject.toml nem requirements.txt', reparo: null }]
    }

    const programa = projeto.gerenciador === 'pip' ? 'python' : projeto.gerenciador
    const itens = []

    contexto.cacheDeVersoes ??= {}
    contexto.cacheDeVersoes[programa] ??= await versaoDe(programa, ['--version'], contexto)
    itens.push(
      contexto.cacheDeVersoes[programa]
        ? { estado: 'ok', item: programa === 'python' ? 'Python' : programa, detalhe: contexto.cacheDeVersoes[programa], reparo: null }
        : { estado: 'erro', item: programa, detalhe: `não está no PATH — ${DICAS[projeto.gerenciador]}`, reparo: null },
    )

    if (!existsSync(join(grupo.cwd, '.venv'))) {
      itens.push({ estado: 'erro', item: `App ${grupo.pasta}`, detalhe: 'sem .venv — rode `codify setup`', reparo: null })

      return itens
    }

    return [...itens, ...diagnosticarEnv(grupo, projeto)]
  },

  instalacao(grupo) {
    const { gerenciador } = lerProjetoPython(grupo.cwd)
    const [comando, args] = {
      uv: ['uv', ['sync']],
      poetry: ['poetry', ['install']],
      pip: ['python', ['-m', 'venv', '.venv']],
    }[gerenciador]

    return {
      titulo: `Pacotes do Python (${grupo.pasta})`,
      porque: `O ${gerenciador === 'pip' ? 'Python' : gerenciador} cria o ambiente virtual (.venv) e baixa as bibliotecas que o app de ${grupo.pasta}/ usa.`,
      comando,
      args,
      texto: `Instalando os pacotes do Python em ${grupo.pasta}/`,
      passosSeFalhar: [
        `Confira sua conexão com a internet e se o \`${comando} --version\` funciona.`,
        `Confira se a versão do Python bate com o \`requires-python\` do pyproject.toml de ${grupo.pasta}/.`,
        `Rode \`${[comando, ...args].join(' ')}\` dentro de ${grupo.pasta}/ para ver a saída completa.`,
      ],
      jaInstalado: () => existsSync(join(grupo.cwd, '.venv')),
    }
  },

  configuracao: grupo => [
    {
      titulo: `Arquivo .env (${grupo.pasta})`,
      porque: 'O serviço lê banco, chaves dos modelos e segredos do .env; ele nasce do .env.example e você preenche as chaves.',
      pular: () => existsSync(join(grupo.cwd, '.env')) || !existsSync(join(grupo.cwd, '.env.example')),
      async executar({ saida }) {
        copyFileSync(join(grupo.cwd, '.env.example'), join(grupo.cwd, '.env'))
        saida.write(`${grupo.pasta}/.env criado a partir do .env.example. Preencha as chaves (ex.: ANTHROPIC_API_KEY).\n`)

        return true
      },
    },
  ],

  paraOPlano(grupo, contexto) {
    const projeto = lerProjetoPython(grupo.cwd)
    const prefixo = prefixoDe(projeto.gerenciador)
    const instalar = familiaPython.instalacao(grupo)

    return {
      acoes: [
        { titulo: `Instalar pacotes (${grupo.pasta})`, detalhe: [instalar.comando, ...instalar.args].join(' '), comando: [instalar.comando, ...instalar.args].join(' '), cwd: grupo.cwd },
        ...(projeto.pytest ? [{ titulo: `Testes (${grupo.pasta})`, detalhe: `${prefixo} pytest`, comando: `${prefixo} pytest`, cwd: grupo.cwd }] : []),
      ],
      alvos: [
        {
          nome: grupo.pasta,
          cwd: grupo.cwd,
          cor: [250, 204, 21],
          exemplo: `ex.: ${prefixo} pytest -q`,
          atalho: null,
          servicos: grupo.servicos.map(servico => servico.nome),
        },
      ],
    }
  },
}

/** .env existe? As chaves de LLM que o .env.example traz estão preenchidas? */
function diagnosticarEnv(grupo, projeto) {
  const arquivo = join(grupo.cwd, '.env')
  const exemplo = join(grupo.cwd, '.env.example')

  if (!existsSync(arquivo)) {
    return existsSync(exemplo) ? [{ estado: 'aviso', item: `${grupo.pasta}/.env`, detalhe: 'não existe — rode `codify setup` (cria a partir do .env.example)', reparo: null }] : []
  }
  if (!projeto.langchain) {
    return []
  }

  const env = lerEnv(arquivo)
  const chaves = CHAVES_DE_LLM.filter(chave => chave in lerEnv(exemplo) || chave in env)

  if (!chaves.length || chaves.some(chave => (env[chave] ?? process.env[chave] ?? '').trim() !== '')) {
    return []
  }

  return [{ estado: 'aviso', item: 'Chave do modelo', detalhe: `${chaves.join(', ')} vazia(s) em ${grupo.pasta}/.env — a conversa com o modelo vai falhar`, reparo: null }]
}

const lerTexto = arquivo => {
  try {
    return readFileSync(arquivo, 'utf8')
  } catch {
    return null
  }
}

const listar = pasta => {
  try {
    return readdirSync(pasta, { withFileTypes: true })
  } catch {
    return []
  }
}
