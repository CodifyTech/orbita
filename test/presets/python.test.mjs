import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { ErroDeUso } from '../../src/erros.mjs'
import { buscarPreset } from '../../src/presets/index.mjs'
import { acharAppFastApi, comandoDoPython, lerProjetoPython } from '../../src/presets/python.mjs'
import { detectarApps, servicosDosApps } from '../../src/init/detectar.mjs'
import { contextoFalso } from '../_ajudantes/projeto-falso.mjs'
import { criarProjetoTemporario } from '../_ajudantes/saida-falsa.mjs'

const PYPROJECT = ['[project]', 'dependencies = [', '  "fastapi",', '  "langchain>=1.4",', '  "langgraph>=1.2",', ']', '[dependency-groups]', 'dev = ["pytest"]'].join('\n')
const APP = 'from fastapi import FastAPI\n\napp = FastAPI(title="x")\n'
const CONFIG = { servicos: { ia: { preset: 'python', cwd: 'ia' } } }

describe('lerProjetoPython', () => {
  it('descobre gerenciador e bibliotecas pelo texto do pyproject', () => {
    const cwd = criarProjetoTemporario({ 'pyproject.toml': PYPROJECT, 'uv.lock': '' })

    assert.deepEqual(lerProjetoPython(cwd), { existe: true, gerenciador: 'uv', langchain: true, langgraph: true, fastapi: true, pytest: true })
  })

  it('poetry pelo lock e pip como padrão; langchain-core sozinho conta como LangChain', () => {
    const poetry = criarProjetoTemporario({ 'pyproject.toml': '[tool.poetry]\nname="x"', 'poetry.lock': '' })
    const pip = criarProjetoTemporario({ 'requirements.txt': 'langchain-core==1.0\nuvicorn\n' })

    assert.equal(lerProjetoPython(poetry).gerenciador, 'poetry')
    assert.deepEqual(lerProjetoPython(pip), { existe: true, gerenciador: 'pip', langchain: true, langgraph: false, fastapi: false, pytest: false })
    assert.equal(lerProjetoPython(criarProjetoTemporario()).existe, false)
  })
})

describe('comando do preset python', () => {
  it('uvicorn no app FastAPI achado (src/ vira raiz do módulo), com a porta do Órbita', () => {
    const cwd = criarProjetoTemporario({ 'pyproject.toml': PYPROJECT, 'uv.lock': '', 'src/meu_app/servidor/app.py': APP, 'tests/test_x.py': APP.replace('app', 'outro') })

    assert.equal(acharAppFastApi(cwd), 'meu_app.servidor.app:app')
    assert.equal(comandoDoPython({ cwd, pasta: 'ia', porta: 8001 }), 'uv run uvicorn meu_app.servidor.app:app --reload --host 127.0.0.1 --port 8001')
  })

  it('langgraph.json sobe o `langgraph dev`; poetry e pip mudam o prefixo', () => {
    const lg = criarProjetoTemporario({ 'pyproject.toml': PYPROJECT, 'uv.lock': '', 'langgraph.json': '{}' })
    const pip = criarProjetoTemporario({ 'requirements.txt': 'fastapi\n', 'main.py': APP })

    assert.equal(comandoDoPython({ cwd: lg, pasta: 'ia', porta: 2024 }), 'uv run langgraph dev --host 127.0.0.1 --port 2024 --no-browser')
    assert.equal(comandoDoPython({ cwd: pip, pasta: 'ia', porta: 8001 }), 'python -m uvicorn main:app --reload --host 127.0.0.1 --port 8001')
  })

  it('sem FastAPI nem langgraph.json pede o `cmd`', () => {
    const cwd = criarProjetoTemporario({ 'pyproject.toml': PYPROJECT })

    assert.throws(() => comandoDoPython({ cwd, pasta: 'ia', porta: 8001 }), ErroDeUso)
  })

  it('está registrado e o `cmd` da config vence', () => {
    assert.equal(buscarPreset('python').porta, 8001)
    assert.equal(buscarPreset('python').descrever({ cwd: criarProjetoTemporario({ 'pyproject.toml': PYPROJECT }) }), 'API Python · LangGraph + FastAPI')
  })
})

describe('família python', () => {
  const grupoDe = (arquivos, executar = async () => ({ ok: true, saida: 'uv 0.13.1', erro: '' })) => {
    const contexto = { ...contextoFalso(CONFIG, arquivos), executar }
    const grupo = contexto.grupos.find(g => g.familia.nome === 'python')

    return { grupo, contexto, diagnosticar: () => grupo.familia.diagnosticar(grupo, contexto) }
  }

  it('sem .venv manda rodar o setup', async () => {
    const { diagnosticar } = grupoDe({ 'ia/pyproject.toml': PYPROJECT, 'ia/uv.lock': '' })
    const itens = await diagnosticar()

    assert.deepEqual(itens.map(i => i.estado), ['ok', 'erro'])
    assert.match(itens[1].detalhe, /codify setup/)
  })

  it('uv fora do PATH é erro com a dica de instalação', async () => {
    const { diagnosticar } = grupoDe({ 'ia/pyproject.toml': PYPROJECT, 'ia/uv.lock': '', 'ia/.venv/x': '' }, async () => ({ ok: false, saida: '', erro: '' }))
    const itens = await diagnosticar()

    assert.equal(itens[0].estado, 'erro')
    assert.match(itens[0].detalhe, /astral\.sh/)
  })

  it('avisa quando todas as chaves de LLM do .env estão vazias', async () => {
    const arquivos = { 'ia/pyproject.toml': PYPROJECT, 'ia/uv.lock': '', 'ia/.venv/x': '', 'ia/.env.example': 'ANTHROPIC_API_KEY=\nOPENAI_API_KEY=\n', 'ia/.env': 'ANTHROPIC_API_KEY=\nOPENAI_API_KEY=\n' }
    const vazias = await grupoDe(arquivos).diagnosticar()
    const preenchida = await grupoDe({ ...arquivos, 'ia/.env': 'ANTHROPIC_API_KEY=sk-x\nOPENAI_API_KEY=\n' }).diagnosticar()

    assert.equal(vazias.at(-1).estado, 'aviso')
    assert.match(vazias.at(-1).detalhe, /ANTHROPIC_API_KEY, OPENAI_API_KEY/)
    assert.deepEqual(preenchida.map(i => i.estado), ['ok'])
  })

  it('instalação e plano seguem o gerenciador; o setup cria o .env', async () => {
    const { grupo, contexto } = grupoDe({ 'ia/pyproject.toml': PYPROJECT, 'ia/uv.lock': '', 'ia/.env.example': 'A=1\n' })
    const instalacao = grupo.familia.instalacao(grupo, contexto)
    const plano = grupo.familia.paraOPlano(grupo, contexto)
    const [etapa] = grupo.familia.configuracao(grupo, contexto)

    assert.deepEqual([instalacao.comando, instalacao.args], ['uv', ['sync']])
    assert.deepEqual(plano.acoes.map(a => a.comando), ['uv sync', 'uv run pytest'])
    assert.equal(etapa.pular(), false)
    assert.equal(await etapa.executar({ saida: { write() {} } }), true)
    assert.ok(existsSync(join(grupo.cwd, '.env')))
    assert.equal(etapa.pular(), true)
  })
})

describe('init reconhece o app Python', () => {
  it('FastAPI/LangChain vira preset python ("ia" ao lado do Laravel)', () => {
    const raiz = criarProjetoTemporario({
      'apps/api/artisan': '',
      'apps/api/composer.json': JSON.stringify({ require: { 'laravel/framework': '^13' } }),
      'apps/ia/pyproject.toml': PYPROJECT,
      'apps/ia/.venv/lib/pyproject.toml': PYPROJECT,
      'lib/pyproject.toml': '[project]\nname = "x"\ndependencies = ["requests"]',
    })
    const apps = detectarApps(raiz)

    assert.deepEqual(apps.map(a => [a.pasta, a.tipo]), [['apps/api', 'laravel'], ['apps/ia', 'python']])
    assert.deepEqual(servicosDosApps(apps).ia, { preset: 'python', cwd: 'apps/ia' })
  })
})
