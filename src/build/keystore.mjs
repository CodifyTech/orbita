// Fluxo do `codify keystore`: pergunta os dados, roda o keytool com a saída à vista, grava o
// `keystore.properties` e protege os dois no .gitignore. Usado também pelo `codify build`.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import {
  ARQUIVO_DE_ASSINATURA,
  argsDoKeytool,
  envDaAssinatura,
  KEYSTORE_PADRAO,
  localizarKeytool,
  PASTA_DE_CREDENCIAIS,
  textoDasProperties,
} from '../ambiente/assinatura.mjs'
import { executarVisivel as executarVisivelPadrao, linhaDeComando, precisaDeShell } from '../ambiente/executar.mjs'
import { ErroDeUso } from '../erros.mjs'
import { criarMensagens } from '../ui/mensagens.mjs'

/** Garante as linhas no .gitignore da pasta do app (cria o arquivo se falta). Devolve as que entraram. */
export function protegerNoGitignore(pasta, linhas) {
  const arquivo = join(pasta, '.gitignore')
  const atual = existsSync(arquivo) ? readFileSync(arquivo, 'utf8') : ''
  const presentes = new Set(atual.split(/\r?\n/).map(linha => linha.trim()))
  const faltam = linhas.filter(linha => !presentes.has(linha))

  if (faltam.length) {
    writeFileSync(arquivo, `${atual}${atual && !atual.endsWith('\n') ? '\n' : ''}# Certificado de assinatura (Órbita)\n${faltam.join('\n')}\n`)
  }

  return faltam
}

/**
 * @param {object} dados
 * @param {string} dados.pasta  pasta do app
 * @returns {Promise<boolean>} true se criou
 */
export async function criarKeystore({
  pasta,
  perguntas,
  saida,
  estilo,
  env = process.env,
  plataforma = process.platform,
  executarVisivel = executarVisivelPadrao,
  executar,
}) {
  const mensagens = criarMensagens(saida, estilo)
  if (!perguntas.interativo) {
    throw new ErroDeUso('O `codify keystore` pergunta os dados do certificado e precisa de um terminal interativo.')
  }

  const keytool = await localizarKeytool({ env, plataforma, ...(executar ? { executar } : {}) })
  if (!keytool) {
    throw new ErroDeUso('keytool não encontrado.', 'Instale o Android Studio (ele traz o JDK) ou defina JAVA_HOME com um JDK 17 ou mais novo.')
  }

  const arquivo = join(pasta, KEYSTORE_PADRAO)
  if (existsSync(arquivo)) {
    mensagens.aviso(`Já existe um certificado em ${arquivo}.`)
    mensagens.linha('    Sobrescrevê-lo faz o Google Play recusar atualizações assinadas pelo antigo.')
    if (!(await perguntas.confirmar('Criar outro mesmo assim (o atual é apagado)?', false))) {
      return false
    }
  }

  mensagens.linha(`\n  ${estilo.negrito('Certificado digital do app')} — vai em ${estilo.ciano(relative(process.cwd(), arquivo) || arquivo)}`)
  const nome = await perguntas.texto('Seu nome ou o do app (CN)', { obrigatorio: true })
  const organizacao = await perguntas.texto('Empresa (O)', { padrao: 'CodifyTech' })
  const alias = await perguntas.texto('Alias da chave', { padrao: 'upload' })
  const senha = await perguntas.senha('Senha do certificado (mín. 6 caracteres)')
  if (senha.length < 6) {
    throw new ErroDeUso('A senha precisa ter ao menos 6 caracteres (exigência do keytool).')
  }
  if ((await perguntas.senha('Repita a senha')) !== senha) {
    throw new ErroDeUso('As senhas não conferem.')
  }

  mkdirSync(dirname(arquivo), { recursive: true })
  const args = argsDoKeytool({ arquivo, alias, nome, organizacao })
  mensagens.linha(`\n  ${estilo.suave(`▶ ${linhaDeComando(keytool, args)}`)}`)
  const codigo = await executarVisivel(keytool, args, { env: envDaAssinatura({ arquivo, senha, alias, senhaDaChave: senha }), shell: precisaDeShell(plataforma) })
  if (codigo !== 0 || !existsSync(arquivo)) {
    throw new ErroDeUso(`O keytool falhou (código ${codigo}). A saída acima diz o motivo.`)
  }

  writeFileSync(join(pasta, ARQUIVO_DE_ASSINATURA), textoDasProperties({ arquivo: KEYSTORE_PADRAO, senha, alias }))
  const protegidos = protegerNoGitignore(pasta, [`${PASTA_DE_CREDENCIAIS}/`, ARQUIVO_DE_ASSINATURA])

  mensagens.ok(`Certificado criado: ${arquivo}`)
  mensagens.ok(`${ARQUIVO_DE_ASSINATURA} gravado (storeFile, alias e senhas)`)
  mensagens.ok(protegidos.length ? `.gitignore atualizado (${protegidos.join(', ')})` : '.gitignore já protegia os dois arquivos')
  mensagens.aviso('Faça backup do keystore e da senha em local seguro (cofre de senhas): perdê-los impede de atualizar o app na loja.')
  mensagens.linha(`\n  Próximo passo: ${estilo.verde('codify build')}\n`)

  return true
}
