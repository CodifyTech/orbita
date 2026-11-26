// Números tirados da saída de cada processo para o cartão: req/min, jobs, HMR… O plano diz o que
// contar em cada serviço (`metrica`); o formato das linhas é o que a ferramenta daquela stack escreve
// (`php artisan serve`, `queue:work`, Vite, Metro do `expo start`). Serviço sem `metrica` só mostra quantas
// linhas tem.

/** Limite das requisições guardadas para a média (as de mais de 1 min já não entram na conta). */
export const MAX_REQUISICOES = 400

const RE_CTRL_C = /Press Ctrl\+C to (?:stop|quit)/i
/**
 * `GET 200 /rota ~ 12.50ms #a1b2c3` do roteador do preset laravel, ou `/rota ........ ~ 12.5ms` de um
 * `php artisan serve` num `cmd` próprio (o carimbo de data já saiu antes daqui).
 */
const RE_REQUISICAO = /^\s*(?:\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\s+)?(?:([A-Z]+) (\d{3}) )?(\/\S*).*?~\s*([\d.]+)\s*(ms|s)(?:\s+#([0-9a-f]+))?\s*$/
/** O que o `php -S` escreve a cada conexão: não diz nada que a linha do request já não conte. */
const RE_RUIDO_DO_PHP_S = /^(?:\[\d+\] )?\[[^\]]+\] \S+:\d+ (?:Accepted|Closing|Closed without sending|\[\d{3}\]: [A-Z]+ )|Failed to poll event/
/** `App\Jobs\EnviarEmail ........ RUNNING | DONE | FAIL` do worker de filas do Laravel. */
const RE_JOB = /^\s*(?:\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\s+)?(\S+).*\b(RUNNING|DONE|FAIL)\s*$/
/** `Android Bundled 1234ms index.js (1532 modules)` do Metro (também iOS e Web; o tempo pode ter decimais). */
const RE_BUNDLE = /\b(Android|iOS|Web)\s+Bundled\s+([\d.]+)\s*ms/i
/** `Android Bundling failed 812ms index.js (1532 modules)`: a plataforma pode faltar. */
const RE_BUNDLE_FALHOU = /(?:\b(Android|iOS|Web)\s+)?Bundling failed/i
/** `Waiting on http://localhost:8081`: o Metro está de pé e espera o app pedir o bundle. */
const RE_METRO_PRONTO = /Waiting on\s+https?:\/\/\S+/i
const PLATAFORMAS = { android: 'Android', ios: 'iOS', web: 'Web' }

const escapar = texto => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const linhasDeSaude = new WeakMap()

/** Regex que reconhece, no log do servidor, as requisições que o próprio painel faz à URL de saúde. */
function reDaSaude(s) {
  if (!linhasDeSaude.has(s)) {
    let re = null
    if (s.saude?.tipo === 'http' && s.saude.url) {
      try {
        re = new RegExp(`(?:^|\\s)${escapar(new URL(s.saude.url).pathname)}(?=[\\s?]|$)`)
      } catch {}
    }
    linhasDeSaude.set(s, re)
  }

  return linhasDeSaude.get(s)
}

/**
 * A linha é um request do servidor? Verbo e status só vêm na linha do nosso roteador.
 *
 * @param {string} texto linha já limpa
 * @returns {{ caminho: string, ms: number, metodo?: string, status?: number, id?: string } | null}
 */
export function lerRequisicao(texto) {
  const r = RE_REQUISICAO.exec(texto)
  if (!r) {
    return null
  }
  const [, metodo, status, caminho, valor, unidade, id] = r

  return {
    caminho,
    ms: unidade === 's' ? Number(valor) * 1000 : Number(valor),
    ...(metodo ? { metodo, status: Number(status) } : {}),
    ...(id ? { id } : {}),
  }
}

/** Cada tipo de métrica: lê a linha, atualiza `s.metricas` e devolve false para descartar a linha. */
const ANALISADORES = {
  requisicoes(s, texto, agora) {
    if (RE_RUIDO_DO_PHP_S.test(texto)) {
      return false
    }
    // O painel bate na URL de saúde a cada 5 s: essas linhas só poluiriam o log e a média.
    if (/~/.test(texto) && reDaSaude(s)?.test(texto)) {
      return false
    }
    const r = lerRequisicao(texto)
    if (r) {
      const m = s.metricas
      m.reqs ??= []
      m.reqs.push({ t: agora, ms: r.ms })
      if (m.reqs.length > MAX_REQUISICOES) {
        m.reqs.splice(0, 100)
      }
      m.total = (m.total ?? 0) + 1
    }
  },

  jobs(s, texto) {
    const r = RE_JOB.exec(texto)
    if (!r) {
      return
    }
    const m = s.metricas
    if (r[2] === 'RUNNING') {
      m.rodando = r[1].split('\\').pop()
    } else {
      m.rodando = null
      r[2] === 'DONE' ? (m.feitos = (m.feitos ?? 0) + 1) : (m.falhas = (m.falhas ?? 0) + 1)
    }
  },

  /** Agendador: cada tarefa terminada (DONE/FAIL) conta uma execução. */
  execucoes(s, texto) {
    if (/\b(?:DONE|FAIL)\s*$/.test(texto)) {
      s.metricas.execucoes = (s.metricas.execucoes ?? 0) + 1
    }
  },

  /** Servidor de desenvolvimento do front (Vite e afins): recargas e tempo de partida. */
  hmr(s, texto) {
    const m = s.metricas
    if (/hmr update|page reload/i.test(texto)) {
      m.hmr = (m.hmr ?? 0) + 1
    }
    const pronto = /ready in\s*([\d.]+)\s*ms/i.exec(texto)
    if (pronto) {
      m.pronto = Number(pronto[1])
    }
  },

  /** Metro do Expo: bundles entregues ao aparelho (o tempo e a plataforma do último) e os que falharam. */
  bundles(s, texto) {
    const m = s.metricas
    const bundle = RE_BUNDLE.exec(texto)
    if (bundle) {
      m.bundles = (m.bundles ?? 0) + 1
      m.ultimo = Number(bundle[2])
      m.plataforma = PLATAFORMAS[bundle[1].toLowerCase()]

      return
    }
    const falhou = RE_BUNDLE_FALHOU.exec(texto)
    if (falhou) {
      m.falhas = (m.falhas ?? 0) + 1
      if (falhou[1]) {
        m.plataformaDaFalha = PLATAFORMAS[falhou[1].toLowerCase()]
      }

      return
    }
    if (RE_METRO_PRONTO.test(texto)) {
      m.pronto = true
    }
  },
}

/** Tipos de métrica que o painel sabe contar. */
export const TIPOS_DE_METRICA = Object.keys(ANALISADORES)

/**
 * Atualiza as métricas do serviço com a linha.
 *
 * @param {import('./estado.mjs').Servico & Record<string, any>} s
 * @param {string} texto linha já limpa
 * @returns {boolean} false = a linha não deve aparecer no log
 */
export function analisar(s, texto, agora = Date.now()) {
  if (RE_CTRL_C.test(texto)) {
    return false
  }

  return ANALISADORES[s.metrica]?.(s, texto, agora) !== false
}

/**
 * Requisições do último minuto e a média de tempo delas (null sem nenhuma).
 *
 * @param {Record<string, any>} metricas
 * @returns {{ porMinuto: number, media: number | null }}
 */
export function resumoDeRequisicoes(metricas, agora = Date.now()) {
  const recentes = (metricas.reqs ?? []).filter(r => agora - r.t < 60_000)

  return {
    porMinuto: recentes.length,
    media: recentes.length ? recentes.reduce((soma, r) => soma + r.ms, 0) / recentes.length : null,
  }
}
