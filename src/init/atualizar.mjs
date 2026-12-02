// O que o `codify update` faz: compara os apps que existem hoje nas pastas com os serviços da
// config e acrescenta ao orbita.config.mjs só o que é novo, editando o TEXTO do arquivo (o que o
// dev escreveu — portas, `cmd`, comentários, ordem — fica como está).
import { basename, relative, resolve } from 'node:path'
import { servicosDosApps, slug } from './detectar.mjs'

/**
 * Serviços dos apps cuja pasta ainda não tem NENHUM serviço na config. Pasta que já tem serviço é
 * respeitada inteira: quem tirou o `laravel:pail` de propósito não o vê voltar.
 *
 * @param {import('./detectar.mjs').App[]} apps
 * @param {Record<string, { cwd: string }>} servicosDaConfig
 * @param {string} raiz
 * @returns {{ novos: Record<string, { preset: string, cwd: string }>, apps: import('./detectar.mjs').App[], sumidos: string[] }}
 */
export function servicosNovos(apps, servicosDaConfig, raiz) {
  const pasta = cwd => relative(raiz, resolve(raiz, cwd)).replaceAll('\\', '/') || '.'
  const conhecidas = new Set(Object.values(servicosDaConfig).map(({ cwd }) => pasta(cwd)))
  const appsNovos = apps.filter(app => !conhecidas.has(app.pasta))
  // Os nomes saem da lista COMPLETA (o prefixo depende de quantos apps há); o filtro é depois.
  const todos = servicosDosApps(apps)
  const novos = {}

  for (const [nome, servico] of Object.entries(todos)) {
    if (appsNovos.some(app => app.pasta === pasta(servico.cwd))) {
      novos[nomeLivre(nome, servico.cwd, { ...servicosDaConfig, ...novos })] = servico
    }
  }

  const existentes = new Set(apps.map(app => app.pasta))

  return { novos, apps: appsNovos, sumidos: [...conhecidas].filter(cwd => !existentes.has(cwd)) }
}

/** Se o nome já é de outro serviço da config: prefixa com a pasta, depois numera. */
function nomeLivre(nome, cwd, ocupados) {
  if (!ocupados[nome]) {
    return nome
  }

  const base = `${slug(basename(cwd))}-${nome}`
  let candidato = base

  for (let i = 2; ocupados[candidato]; i++) {
    candidato = `${base}-${i}`
  }

  return candidato
}

/**
 * Acrescenta linhas ao fim do objeto `chave: { … }` do texto da config, na indentação do que já
 * existe. Devolve null se não achar a chave como objeto literal (ex.: `servicos` vindo de variável)
 * ou se a última linha termina em comentário sem vírgula.
 *
 * @param {string} texto
 * @param {string} chave
 * @param {string[]} linhas  já sem indentação e com a vírgula final
 * @returns {string | null}
 */
export function acrescentarAoObjeto(texto, chave, linhas) {
  const inicio = new RegExp(String.raw`^([ \t]*)['"]?${chave}['"]?[ \t]*:[ \t]*\{`, 'm').exec(texto)
  const fecha = inicio ? acharFechamento(texto, inicio.index + inicio[0].length - 1) : -1

  if (!inicio || fecha === -1) {
    return null
  }

  const antes = texto.slice(0, fecha).trimEnd()
  const ultimo = antes.at(-1)
  const precisaDeVirgula = ultimo !== '{' && ultimo !== ','

  // A vírgula de uma última propriedade que termina em comentário iria para dentro dele.
  if (precisaDeVirgula && antes.split('\n').at(-1).includes('//')) {
    return null
  }

  const corpo = linhas.map(linha => `${inicio[1]}  ${linha}`).join('\n')

  return `${antes}${precisaDeVirgula ? ',' : ''}\n${corpo}\n${inicio[1]}${texto.slice(fecha)}`
}

/** Índice do `}` que fecha o `{` em `abre`, pulando textos e comentários. -1 se não fecha. */
export function acharFechamento(texto, abre) {
  let nivel = 0

  for (let i = abre; i < texto.length; i++) {
    const c = texto[i]

    if (c === '/' && texto[i + 1] === '/') {
      i = texto.indexOf('\n', i)
      if (i === -1) {
        return -1
      }
    } else if (c === '/' && texto[i + 1] === '*') {
      i = texto.indexOf('*/', i + 2)
      if (i === -1) {
        return -1
      }
      i++
    } else if (c === "'" || c === '"' || c === '`') {
      for (i++; i < texto.length && texto[i] !== c; i++) {
        if (texto[i] === '\\') {
          i++
        }
      }
    } else if (c === '{') {
      nivel++
    } else if (c === '}' && --nivel === 0) {
      return i
    }
  }

  return -1
}

const aspas = valor => `'${String(valor).replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`
const chaveDe = nome => (/^[A-Za-z_$][\w$]*$/.test(nome) ? nome : aspas(nome))

/** Linha de serviço no mesmo formato que o `init` gera. */
export const linhaDoServico = (nome, { preset, cwd }) => `${chaveDe(nome)}: { preset: ${aspas(preset)}, cwd: ${aspas(cwd)} },`

/** Linha de descrição de script. */
export const linhaDaDescricao = (script, descricao) => `${chaveDe(script)}: ${aspas(descricao)},`

/**
 * Edita o texto da config: serviços novos e descrições que faltam.
 *
 * @param {string} texto
 * @param {Record<string, { preset: string, cwd: string }>} novos
 * @param {Record<string, string>} descricoes  só as que faltam
 * @returns {{ texto: string } | { erro: string }}
 */
export function atualizarTextoDaConfig(texto, novos, descricoes) {
  let resultado = texto

  if (Object.keys(novos).length) {
    resultado = acrescentarAoObjeto(resultado, 'servicos', Object.entries(novos).map(([nome, servico]) => linhaDoServico(nome, servico)))
    if (resultado === null) {
      return { erro: 'não achei o bloco `servicos: { … }` (ou a última linha dele termina em comentário)' }
    }
  }

  const linhas = Object.entries(descricoes).map(([script, descricao]) => linhaDaDescricao(script, descricao))
  if (linhas.length) {
    resultado = acrescentarAoObjeto(resultado, 'descricoes', linhas) ?? criarBloco(resultado, 'descricoes', linhas)
    if (resultado === null) {
      return { erro: 'não achei onde colocar o bloco `descricoes`' }
    }
  }

  return { texto: resultado }
}

/** Sem `descricoes` na config: abre o bloco logo depois do `servicos`. */
function criarBloco(texto, chave, linhas) {
  const inicio = new RegExp(String.raw`^([ \t]*)['"]?servicos['"]?[ \t]*:[ \t]*\{`, 'm').exec(texto)
  const fecha = inicio ? acharFechamento(texto, inicio.index + inicio[0].length - 1) : -1

  if (!inicio || fecha === -1) {
    return null
  }

  const fimDaLinha = texto.indexOf('\n', fecha)
  const aposFecha = texto.slice(fecha + 1, fimDaLinha === -1 ? undefined : fimDaLinha)
  const virgula = aposFecha.trimStart().startsWith(',') ? '' : ','
  const bloco = [`${inicio[1]}${chave}: {`, ...linhas.map(linha => `${inicio[1]}  ${linha}`), `${inicio[1]}},`].join('\n')

  return `${texto.slice(0, fecha + 1)}${virgula}${aposFecha}\n${bloco}${fimDaLinha === -1 ? '' : texto.slice(fimDaLinha)}`
}
