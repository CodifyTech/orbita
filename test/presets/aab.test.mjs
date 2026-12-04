import assert from 'node:assert/strict'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { argsDoKeytool, lerAssinatura, lerProperties, textoDasProperties } from '../../src/ambiente/assinatura.mjs'
import { acoesDoAab, etapasDoAab, rodarAab } from '../../src/presets/aab.mjs'
import { criarProjetoTemporario } from '../_ajudantes/saida-falsa.mjs'

const linha = etapa => [etapa.comando, ...etapa.args].join(' ')

describe('assinatura', () => {
  it('lê o keystore.properties e deixa as variáveis ORBITA_* ganharem', () => {
    const pasta = criarProjetoTemporario({ 'keystore.properties': textoDasProperties({ arquivo: 'credenciais/release.keystore', senha: 'abc123', alias: 'upload' }) })

    const doArquivo = lerAssinatura(pasta, { env: {} })
    assert.equal(doArquivo.alias, 'upload')
    assert.equal(doArquivo.arquivo, join(pasta, 'credenciais', 'release.keystore'))
    assert.equal(lerAssinatura(pasta, { env: { ORBITA_KEY_ALIAS: 'ci' } }).alias, 'ci')
    assert.equal(lerAssinatura(criarProjetoTemporario({}), { env: {} }), null)
    assert.deepEqual(lerProperties('# c\na=1\n\nb = x=y'), { a: '1', b: 'x=y' })
  })

  it('o keytool recebe a senha por variável de ambiente, nunca o valor', () => {
    const args = argsDoKeytool({ arquivo: 'k.keystore', alias: 'upload', nome: 'Ana, "Dev"', organizacao: 'Codify' })

    assert.ok(args.includes('-storepass:env') && args.includes('ORBITA_KEYSTORE_PASSWORD'))
    assert.ok(args.some(a => /^CN=Ana\s+Dev, O=Codify, C=BR$/.test(a)))
  })
})

describe('AAB', () => {
  it('prebuild --clean e bundleRelease; assinado leva o init script', () => {
    assert.deepEqual(etapasDoAab({ gerenciador: 'npm', plataforma: 'win32' }).map(linha), [
      'npx expo prebuild --platform android --clean --no-install',
      'gradlew.bat bundleRelease',
    ])
    assert.match(linha(etapasDoAab({ gerenciador: 'bun', initScript: '/t/i.gradle', plataforma: 'linux' })[1]), /^\.\/gradlew bundleRelease --init-script \/t\/i\.gradle$/)
  })

  async function rodar(modo, arquivos, env = { ANDROID_HOME: '/sdk', JAVA_HOME: '/jdk' }, tipo = 'expo') {
    const pasta = criarProjetoTemporario(arquivos)
    const linhas = []
    const visiveis = []
    const codigo = await rodarAab(['gerar', tipo, 'npm', modo, '-'], {
      pasta,
      env,
      plataforma: 'linux',
      executar: async () => ({ ok: true, saida: '', erro: '' }),
      executarVisivel: async (comando, args, opcoes) => (visiveis.push({ linha: [comando, ...args].join(' '), env: opcoes.env }), 0),
      ip: () => null,
      escrever: texto => linhas.push(texto),
      escreverInit: () => {},
    })

    return { codigo, texto: linhas.join('\n'), visiveis }
  }

  const AAB = { 'android/app/build/outputs/bundle/release/app-release.aab': 'x' }

  it('sem certificado (debug): roda as duas etapas e mostra onde ficou o AAB', async () => {
    const { codigo, texto, visiveis } = await rodar('debug', { 'package.json': '{}', ...AAB })

    assert.equal(codigo, 0)
    assert.equal(visiveis.length, 2)
    assert.match(texto, /chave de debug/)
    assert.match(texto, /✔ AAB de teste/)
  })

  it('assinado sem certificado configurado: explica o `codify keystore` e não roda nada', async () => {
    const { codigo, texto, visiveis } = await rodar('assinado', { 'package.json': '{}' })

    assert.equal(codigo, 1)
    assert.match(texto, /codify keystore/)
    assert.equal(visiveis.length, 0)
  })

  it('assinado: leva a assinatura ao Gradle por env, sem mostrar a senha na tela', async () => {
    const { codigo, texto, visiveis } = await rodar('assinado', {
      'package.json': '{}',
      'keystore.properties': textoDasProperties({ arquivo: 'credenciais/release.keystore', senha: 'segredo123', alias: 'upload' }),
      'credenciais/release.keystore': 'k',
      ...AAB,
    })

    assert.equal(codigo, 0)
    assert.equal(visiveis[1].env.ORBITA_KEYSTORE_PASSWORD, 'segredo123')
    assert.doesNotMatch(texto + visiveis.map(v => v.linha).join('\n'), /segredo123/)
    assert.match(texto, /AAB assinado/)
  })

  it('Capacitor: build web, cap add só sem android/, cap sync e bundleRelease sem apagar o android/', () => {
    const sem = etapasDoAab({ tipo: 'capacitor', gerenciador: 'pnpm', scripts: { build: 'vite build' }, temAndroid: false, plataforma: 'linux' })
    const com = etapasDoAab({ tipo: 'capacitor', gerenciador: 'npm', scripts: {}, temAndroid: true, initScript: '/t/i.gradle', plataforma: 'linux' })

    assert.deepEqual(sem.map(linha), ['pnpm run build', 'pnpm exec cap add android', 'pnpm exec cap sync android', './gradlew bundleRelease'])
    assert.deepEqual(com.map(linha), ['npx cap sync android', './gradlew bundleRelease --init-script /t/i.gradle'])
  })

  it('Capacitor sem certificado: roda o sync e o Gradle e avisa que o AAB sai sem assinatura', async () => {
    const { codigo, texto, visiveis } = await rodar('debug', { 'package.json': '{"scripts":{"build":"vite build"}}', ...AAB }, undefined, 'capacitor')

    assert.equal(codigo, 0)
    assert.deepEqual(visiveis.map(v => v.linha), ['npm run build', 'npx cap sync android', './gradlew bundleRelease'])
    assert.match(texto, /sem assinatura/)
    assert.match(texto, /android\/ é mantida/)
  })

  it('Capacitor assinado: leva a assinatura por env ao Gradle', async () => {
    const { codigo, visiveis } = await rodar(
      'assinado',
      { 'package.json': '{}', 'keystore.properties': textoDasProperties({ arquivo: 'credenciais/release.keystore', senha: 'segredo123', alias: 'upload' }), 'credenciais/release.keystore': 'k', ...AAB },
      undefined,
      'capacitor',
    )

    assert.equal(codigo, 0)
    assert.equal(visiveis.at(-1).env.ORBITA_KEY_ALIAS, 'upload')
    assert.match(visiveis.at(-1).linha, /--init-script/)
  })

  it('as ações do menu dizem o tipo do app no comando', () => {
    const grupo = { cwd: '/app', servicos: [{ preset: { variavelDaApi: 'VITE_API_URL' } }] }
    const acoes = acoesDoAab('capacitor', grupo, { projeto: { config: { gerenciador: 'npm' } } })

    assert.equal(acoes.length, 2)
    assert.match(acoes[0].comando, /aab\.mjs"? gerar capacitor npm assinado VITE_API_URL$/)
  })
})
