import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { executarCli } from '../../src/cli.mjs'
import { acharFechamento, acrescentarAoObjeto, atualizarTextoDaConfig, servicosNovos } from '../../src/init/atualizar.mjs'
import { detectarApps } from '../../src/init/detectar.mjs'
import { criarProjetoTemporario, criarSaidaFalsa } from '../_ajudantes/saida-falsa.mjs'

const LARAVEL = {
  'api/artisan': '',
  'api/composer.json': JSON.stringify({ require: { 'laravel/framework': '^13' } }),
}
const VITE = { 'admin/package.json': JSON.stringify({ scripts: { dev: 'vite' }, devDependencies: { vite: '^7' } }) }
const PYTHON = { 'ia/pyproject.toml': '[project]\ndependencies = ["fastapi", "langchain"]' }

const CONFIG = `// Gerado pelo \`codify init\`.
import { defineConfig } from '@codifytech/orbita'

export default defineConfig({
  nome: 'x',
  gerenciador: 'npm',
  servicos: {
    server: { preset: 'laravel', cwd: 'api', porta: 8010 }, // minha porta
    web: { preset: 'vite', cwd: 'admin' },
  },
  descricoes: {
    dev: 'Sobe tudo',
  },
})
`

describe('servicosNovos', () => {
  it('só traz apps de pastas sem serviço na config; respeita o que o dev tirou', () => {
    const raiz = criarProjetoTemporario({ ...LARAVEL, ...VITE, ...PYTHON })
    const { novos, apps, sumidos } = servicosNovos(detectarApps(raiz), { server: { cwd: 'api' }, web: { cwd: './admin' } }, raiz)

    assert.deepEqual(novos, { ia: { preset: 'python', cwd: 'ia' } })
    assert.deepEqual(apps.map(a => a.pasta), ['ia'])
    assert.deepEqual(sumidos, [])
  })

  it('nome já usado vira pasta-nome; pasta que sumiu é avisada', () => {
    const raiz = criarProjetoTemporario({ ...LARAVEL, ...VITE })
    const { novos, sumidos } = servicosNovos(detectarApps(raiz), { server: { cwd: 'velho' }, web: { cwd: 'velho' } }, raiz)

    assert.deepEqual(Object.keys(novos).sort(), ['admin-web', 'api-server', 'queue', 'schedule'])
    assert.deepEqual(sumidos, ['velho'])
  })
})

describe('edição do texto da config', () => {
  it('acharFechamento pula strings e comentários com chaves', () => {
    const texto = "{ a: '}', // }\n b: { c: 1 } /* } */ }"

    assert.equal(acharFechamento(texto, 0), texto.length - 1)
  })

  it('acrescenta serviço e descrição sem mexer no resto (comentário e porta ficam)', () => {
    const { texto } = atualizarTextoDaConfig(CONFIG, { ia: { preset: 'python', cwd: 'ia' } }, { 'dev:ia': "Sobe a IA d'Ana" })

    assert.match(texto, /server: \{ preset: 'laravel', cwd: 'api', porta: 8010 \}, \/\/ minha porta/)
    assert.match(texto, /web: \{ preset: 'vite', cwd: 'admin' \},\n    ia: \{ preset: 'python', cwd: 'ia' \},\n  \},/)
    assert.ok(texto.includes(String.raw`dev: 'Sobe tudo',
    'dev:ia': 'Sobe a IA d\'Ana',
  },`))
  })

  it('põe a vírgula que faltava e cria o bloco descricoes quando não existe', () => {
    const sem = "export default defineConfig({\n  servicos: {\n    web: { preset: 'vite', cwd: 'admin' }\n  }\n})\n"
    const { texto } = atualizarTextoDaConfig(sem, { ia: { preset: 'python', cwd: 'ia' } }, { dev: 'x' })

    assert.match(texto, /cwd: 'admin' \},\n    ia: /)
    assert.match(texto, /\n  \},\n  descricoes: \{\n    dev: 'x',\n  \},\n\}\)/)
  })

  it('servicos que não é objeto literal ou termina em comentário sem vírgula: devolve erro', () => {
    assert.ok('erro' in atualizarTextoDaConfig('export default defineConfig({ servicos })', { a: { preset: 'vite', cwd: 'a' } }, {}))
    assert.equal(acrescentarAoObjeto("{\n servicos: {\n  a: 1 // c\n }\n}", 'servicos', ['b: 2,']), null)
  })
})

describe('codify update (de ponta a ponta)', () => {
  const rodar = (raiz, argv) => {
    const stdout = criarSaidaFalsa()
    const stderr = criarSaidaFalsa()

    return executarCli(argv, { cwd: raiz, stdout, stderr, env: {} }).then(codigo => ({ codigo, stdout, stderr }))
  }
  const montar = extras => {
    const raiz = criarProjetoTemporario({ ...LARAVEL, ...VITE, 'package.json': JSON.stringify({ name: 'x', scripts: { 'dev:parar': 'codify parar' } }), ...extras })
    writeFileSync(join(raiz, 'orbita.config.mjs'), CONFIG.replace(/^import .*$/m, '').replace('defineConfig(', '('))

    return raiz
  }

  it('sem config manda rodar o init', async () => {
    const { codigo, stderr } = await rodar(criarProjetoTemporario(LARAVEL), ['update'])

    assert.equal(codigo, 1)
    assert.match(stderr.texto(), /codify init/)
  })

  it('em dia: não grava nada', async () => {
    const raiz = montar({})
    writeFileSync(join(raiz, 'package.json'), JSON.stringify({ name: 'x' }))
    const antes = readFileSync(join(raiz, 'orbita.config.mjs'), 'utf8')
    const { codigo, stdout } = await rodar(raiz, ['update', '--sem-scripts'])

    assert.equal(codigo, 0)
    assert.match(stdout.texto(), /em dia/)
    assert.equal(readFileSync(join(raiz, 'orbita.config.mjs'), 'utf8'), antes)
  })

  it('app novo entra na config; --simular não grava', async () => {
    const raiz = montar(PYTHON)
    const arquivo = join(raiz, 'orbita.config.mjs')
    const original = readFileSync(arquivo, 'utf8')

    assert.equal((await rodar(raiz, ['update', '--simular'])).codigo, 0)
    assert.equal(readFileSync(arquivo, 'utf8'), original)

    const { codigo, stdout } = await rodar(raiz, ['update'])
    const config = readFileSync(arquivo, 'utf8')
    const pacote = JSON.parse(readFileSync(join(raiz, 'package.json'), 'utf8'))

    assert.equal(codigo, 0, stdout.texto())
    assert.match(config, /ia: \{ preset: 'python', cwd: 'ia' \},/)
    assert.match(config, /porta: 8010 \}, \/\/ minha porta/)
    assert.equal(pacote.scripts['dev:parar'], 'codify parar')
    assert.equal(pacote.scripts.dev, 'codify dev')
    assert.match(config, /'dev:parar': 'Derruba/)
  })
})
