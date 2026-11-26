import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { executarCli } from '../../src/cli.mjs'
import { detectarApps, detectarGerenciador, servicosDosApps, slug } from '../../src/init/detectar.mjs'
import { acrescentarScripts, scriptsSugeridos, textoDaConfig } from '../../src/init/gerar.mjs'
import { criarProjetoTemporario, criarSaidaFalsa } from '../_ajudantes/saida-falsa.mjs'

const LARAVEL = {
  'backend/artisan': '',
  'backend/composer.json': JSON.stringify({ require: { 'laravel/framework': '^13', 'laravel/horizon': '^5', 'laravel/reverb': '^1' } }),
  // O Laravel tem package.json com Vite (a welcome page): não pode virar um app Vite.
  'backend/package.json': JSON.stringify({ scripts: { dev: 'vite' }, devDependencies: { vite: '^7' } }),
}
const VITE = { 'frontend/package.json': JSON.stringify({ scripts: { dev: 'vite' }, devDependencies: { vite: '^7', vue: '^3' } }) }
const pacoteExpo = scripts => JSON.stringify({ scripts, dependencies: { expo: '~54', 'react-native': '0.81', 'react-native-web': '0.21' }, devDependencies: { vite: '^7' } })

describe('detectarApps', () => {
  it('acha Laravel e Vite pelo conteúdo, sem descer dentro de um app', () => {
    const raiz = criarProjetoTemporario({ ...LARAVEL, ...VITE, 'frontend/src/package.json': JSON.stringify({ scripts: { dev: 'x' }, dependencies: { vite: '1' } }) })

    assert.deepEqual(detectarApps(raiz), [
      { tipo: 'laravel', pacotes: ['laravel/framework', 'laravel/horizon', 'laravel/reverb'], pasta: 'backend' },
      { tipo: 'node', preset: 'vite', pasta: 'frontend' },
    ])
  })

  it('reconhece Nuxt, Next, Astro e Ionic antes do Vite, e .NET Web', () => {
    const raiz = criarProjetoTemporario({
      'apps/loja/package.json': JSON.stringify({ scripts: { dev: 'nuxt dev' }, dependencies: { nuxt: '3', vite: '5' } }),
      'apps/app/package.json': JSON.stringify({ scripts: { dev: 'vite' }, dependencies: { '@ionic/vue': '8', vite: '5' } }),
      'api/Api.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web"></Project>',
      'lib/Lib.csproj': '<Project Sdk="Microsoft.NET.Sdk"></Project>',
    })
    const porPasta = Object.fromEntries(detectarApps(raiz).map(app => [app.pasta, app.preset ?? app.tipo]))

    assert.deepEqual(porPasta, { api: 'dotnet', 'apps/app': 'ionic', 'apps/loja': 'nuxt' })
  })

  it('para no segundo nível e ignora node_modules', () => {
    const raiz = criarProjetoTemporario({
      'a/b/c/package.json': JSON.stringify({ scripts: { dev: 'vite' }, dependencies: { vite: '1' } }),
      'node_modules/x/package.json': JSON.stringify({ scripts: { dev: 'vite' }, dependencies: { vite: '1' } }),
    })

    assert.deepEqual(detectarApps(raiz), [])
  })

  it('package.json sem script dev não é app', () => {
    assert.deepEqual(detectarApps(criarProjetoTemporario({ 'web/package.json': JSON.stringify({ dependencies: { vite: '1' } }) })), [])
  })

  it('Expo vem antes do Vite e aceita só o script start', () => {
    const raiz = criarProjetoTemporario({
      'apps/mobile/package.json': pacoteExpo({ start: 'expo start' }),
      'apps/outro/package.json': pacoteExpo({ dev: 'expo start' }),
    })

    assert.deepEqual(detectarApps(raiz), [
      { tipo: 'node', preset: 'expo', pasta: 'apps/mobile' },
      { tipo: 'node', preset: 'expo', pasta: 'apps/outro' },
    ])
  })

  it('app com expo sem dev nem start não é app; start não vale para os outros presets', () => {
    const raiz = criarProjetoTemporario({
      'mobile/package.json': pacoteExpo({ build: 'expo export' }),
      'web/package.json': JSON.stringify({ scripts: { start: 'vite' }, dependencies: { vite: '1' } }),
    })

    assert.deepEqual(detectarApps(raiz), [])
  })
})

describe('servicosDosApps', () => {
  it('Laravel vira API, fila, Horizon/Reverb conforme o composer, e o Vite vira "web"', () => {
    const raiz = criarProjetoTemporario({ ...LARAVEL, ...VITE })

    assert.deepEqual(servicosDosApps(detectarApps(raiz)), {
      server: { preset: 'laravel', cwd: 'backend' },
      queue: { preset: 'laravel:queue', cwd: 'backend' },
      horizon: { preset: 'laravel:horizon', cwd: 'backend' },
      schedule: { preset: 'laravel:schedule', cwd: 'backend' },
      reverb: { preset: 'laravel:reverb', cwd: 'backend' },
      web: { preset: 'vite', cwd: 'frontend' },
    })
  })

  it('vários apps do mesmo tipo ganham o nome da pasta', () => {
    const servicos = servicosDosApps([
      { tipo: 'node', preset: 'vite', pasta: 'apps/painel' },
      { tipo: 'node', preset: 'nuxt', pasta: 'apps/site' },
    ])

    assert.deepEqual(Object.keys(servicos), ['painel', 'site'])
  })

  it('API Laravel, web Vite e app Expo: o Expo vira "mobile"', () => {
    const raiz = criarProjetoTemporario({
      'apps/api/artisan': '',
      'apps/api/composer.json': JSON.stringify({ require: { 'laravel/framework': '^13' } }),
      'apps/web/package.json': JSON.stringify({ scripts: { dev: 'vite' }, devDependencies: { vite: '^7' } }),
      'apps/mobile/package.json': pacoteExpo({ start: 'expo start' }),
    })
    const servicos = servicosDosApps(detectarApps(raiz))

    assert.deepEqual(servicos.mobile, { preset: 'expo', cwd: 'apps/mobile' })
    assert.deepEqual(servicos.web, { preset: 'vite', cwd: 'apps/web' })
    assert.deepEqual(servicos.server, { preset: 'laravel', cwd: 'apps/api' })
  })

  it('um único app node Expo vira "mobile"; entre vários node, o nome da pasta', () => {
    assert.deepEqual(servicosDosApps([{ tipo: 'node', preset: 'expo', pasta: 'app' }]), { mobile: { preset: 'expo', cwd: 'app' } })
    assert.deepEqual(
      Object.keys(servicosDosApps([
        { tipo: 'node', preset: 'vite', pasta: 'apps/painel' },
        { tipo: 'node', preset: 'expo', pasta: 'apps/cliente' },
      ])),
      ['painel', 'cliente'],
    )
  })

  it('slug gera nome de serviço válido', () => {
    assert.equal(slug('Área do Cliente'), 'area-do-cliente')
    assert.equal(slug('2024'), 'app-2024')
  })
})

describe('detectarGerenciador', () => {
  it('pelo lockfile da raiz; senão, pelo dos apps; senão npm', () => {
    assert.equal(detectarGerenciador(criarProjetoTemporario({ 'bun.lock': '' })), 'bun')
    assert.equal(detectarGerenciador(criarProjetoTemporario({ 'web/pnpm-lock.yaml': '' }), [{ tipo: 'node', pasta: 'web' }]), 'pnpm')
    assert.equal(detectarGerenciador(criarProjetoTemporario()), 'npm')
  })

  it('o packageManager da raiz vence os lockfiles', () => {
    const raiz = criarProjetoTemporario({ 'package.json': JSON.stringify({ packageManager: 'pnpm@11.3.0' }), 'bun.lock': '', 'pnpm-lock.yaml': '' })

    assert.equal(detectarGerenciador(raiz), 'pnpm')
    assert.equal(detectarGerenciador(criarProjetoTemporario({ 'package.json': JSON.stringify({ packageManager: 'yarn@4.1.0' }) })), 'yarn')
  })

  it('packageManager desconhecido, de tipo errado ou JSON inválido cai nos lockfiles', () => {
    assert.equal(detectarGerenciador(criarProjetoTemporario({ 'package.json': JSON.stringify({ packageManager: 'deno@2' }), 'bun.lock': '' })), 'bun')
    assert.equal(detectarGerenciador(criarProjetoTemporario({ 'package.json': JSON.stringify({ packageManager: 7 }), 'yarn.lock': '' })), 'yarn')
    assert.equal(detectarGerenciador(criarProjetoTemporario({ 'package.json': '{ inválido', 'pnpm-lock.yaml': '' })), 'pnpm')
  })
})

describe('gerar', () => {
  it('textoDaConfig é uma config válida que importa o defineConfig', async () => {
    const texto = textoDaConfig({ nome: "Loja d'Ana", gerenciador: 'bun', servicos: { web: { preset: 'vite', cwd: 'frontend' } }, descricoes: { 'dev:backend': 'x' } })

    assert.match(texto, /import \{ defineConfig \} from '@codifytech\/orbita'/)
    assert.match(texto, /nome: 'Loja d\\'Ana'/)
    assert.match(texto, /'dev:backend': 'x'/)
  })

  it('dev:backend só com backend e frontend', () => {
    assert.equal(scriptsSugeridos({ server: { preset: 'laravel' }, web: { preset: 'vite' } })['dev:backend'].comando, 'codify dev --except=web')
    assert.equal(scriptsSugeridos({ web: { preset: 'vite' } })['dev:backend'], undefined)
  })

  it('dev:backend também deixa o app Expo de fora', () => {
    const sugeridos = scriptsSugeridos({ server: { preset: 'laravel' }, web: { preset: 'vite' }, mobile: { preset: 'expo' } })

    assert.equal(sugeridos['dev:backend'].comando, 'codify dev --except=web,mobile')
    assert.equal(scriptsSugeridos({ server: { preset: 'laravel' }, mobile: { preset: 'expo' } })['dev:backend'].comando, 'codify dev --except=mobile')
  })

  it('acrescentarScripts nunca troca script existente e mantém a indentação', () => {
    const { texto, adicionados } = acrescentarScripts('{\n    "name": "x",\n    "scripts": { "dev": "vite" }\n}\n', { dev: 'codify dev', setup: 'codify setup' }, 'x')

    assert.deepEqual(adicionados, ['setup'])
    assert.equal(JSON.parse(texto).scripts.dev, 'vite')
    assert.match(texto, /^ {4}"name"/m)
  })

  it('sem package.json, cria um', () => {
    assert.deepEqual(JSON.parse(acrescentarScripts(null, { dev: 'codify dev' }, 'loja').texto), { name: 'loja', private: true, scripts: { dev: 'codify dev' } })
  })
})

describe('codify init (de ponta a ponta)', () => {
  it('gera a config e os scripts; a segunda vez recusa sem --force', async () => {
    const raiz = criarProjetoTemporario({ ...LARAVEL, ...VITE, 'package.json': JSON.stringify({ name: 'loja', scripts: { lint: 'eslint .' } }), 'bun.lock': '' })
    const stderr = criarSaidaFalsa()
    const rodar = argv => executarCli(argv, { cwd: raiz, stdout: criarSaidaFalsa(), stderr, env: {} })

    assert.equal(await rodar(['init']), 0)

    const config = readFileSync(join(raiz, 'orbita.config.mjs'), 'utf8')
    const pacote = JSON.parse(readFileSync(join(raiz, 'package.json'), 'utf8'))

    assert.match(config, /gerenciador: 'bun'/)
    assert.match(config, /server: \{ preset: 'laravel', cwd: 'backend' \}/)
    assert.equal(pacote.scripts.lint, 'eslint .')
    assert.equal(pacote.scripts.dev, 'codify dev')
    assert.equal(pacote.scripts['dev:backend'], 'codify dev --except=web')

    assert.equal(await rodar(['init']), 1)
    assert.match(stderr.texto(), /Já existe orbita\.config\.mjs/)
  })
})
