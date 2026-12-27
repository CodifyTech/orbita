# CLAUDE.md — Codify Órbita

CLI pública (open source, MIT) para subir, vigiar e diagnosticar o ambiente local de qualquer
projeto: um painel de terminal com uma aba por serviço, doctor que conserta o ambiente, `parar`
que derruba sobras, `setup` de primeira vez e `help` dos scripts. Criada e mantida pela CodifyTech.

**O repositório é público e o pacote é usado por gente de fora:** nada de nomes de clientes ou de
projetos internos, caminhos de máquina ou credenciais em código, testes, docs e commits. Textos para
o usuário não presumem que ele trabalha na CodifyTech.

## Decisões já tomadas (não reabrir)

- **Nome:** produto *Codify Órbita*; pacote `@codifytech/orbita`; comando `codify`
  (`codify dev`, `codify parar`, `codify doctor`, `codify setup`, `codify help`, `codify init`).
- **Repositório público** da organização `CodifyTech` no GitHub, licença **MIT**. Distribuição pelo
  **npm** (`publishConfig.registry = https://registry.npmjs.org`, `access: public`).
- **Node orquestra; o framework responde.** O pacote é Node puro (ESM `.mjs`, sem dependências de
  runtime) e dono de tudo que é genérico: painel, portas, processos, `.env`, prompts, `parar`,
  decisões do doctor/reparo, presets. O que só o Laravel sabe **não é reimplementado**: o preset
  `laravel` leva um `src/presets/laravel/ambiente.php` que o Node roda com `php ambiente.php
  <pasta>`; ele faz o bootstrap da app (`vendor/autoload.php` + `bootstrap/app.php`) e imprime um
  JSON com chaves, conexão e estado das migrations (via migrator, com os paths dos domínios),
  filas do Horizon, `pcntl`, config resolvida (banco, fila, cache, reverb) e versões. Executar
  (`migrate`, `db:seed`, `key:generate`, `jwt:secret`, criar banco com PDO) também vai pelo PHP
  (`php artisan` ou o mesmo script com um subcomando). Sem pacote Composer: se o script crescer,
  vira `codifytech/orbita-laravel` mantendo o mesmo contrato de JSON.
- **Configuração por projeto em `orbita.config.mjs`** (`defineConfig`), listando os serviços
  (`preset`, `cwd`, `porta`, `cmd`, `health`) e as descrições dos scripts. O Órbita não adivinha
  nada em tempo de execução; quem descobre a stack é o `codify init`, que examina as pastas (até
  dois níveis, pelo conteúdo, não pelo nome) e gera a config já preenchida.
- **Presets obrigatórios:** `laravel` (+ `laravel:queue`, `laravel:horizon`, `laravel:schedule`,
  `laravel:reverb`), `vite`, `nuxt`, `astro`, `next`, `ionic`, `expo`, `dotnet`, `python` (FastAPI/LangChain/LangGraph; uv, poetry ou pip). Por padrão um app Node
  roda o script `dev` do próprio `package.json` dele; o preset só acrescenta porta padrão, URL de
  health e regex de erro/aviso do log.
- **Binário com repasse:** `codify` instalado global procura `node_modules/@codifytech/orbita` do
  projeto e, se existir, delega a ela (como Vite/ESLint), para cada projeto fixar a versão no
  lockfile. Os scripts do `package.json` (`"dev": "codify dev"`) continuam como alternativa.
- Idioma: conversa, UI, nomes de comandos, docs e commits em **português do Brasil**; código em
  português (`servicos`, `portas`, `reparar`…).

## Estrutura

Visão completa (conceitos, camadas, regra de dependência, decisões) em `docs/arquitetura.md`. Resumo:

```
bin/codify.mjs          entrada; só escolhe qual Órbita roda (global ou do projeto)
src/cli.mjs             roteador — `executarCli` é o contrato com o bin (não mudar a assinatura)
src/comandos/           um arquivo curto por comando: dev, build, keystore, doctor, parar, setup, init, update, completion, help, banner (+ completar, oculto)
src/doctor/ plano/ setup/ init/ parar/ build/ completar/   o fluxo de cada comando (completar = Tab, texto cinza e perfil do shell)
src/painel/             o monitor do dev; consome o Plano (src/plano/tipos.mjs) e não sabe de stack
src/projeto/            projeto resolvido: servicos, contexto, preferencias, troca-de-porta, urls
src/presets/            famílias laravel/ (com ambiente.php), node, dotnet, generico; tipos.mjs = contrato
src/config/             defineConfig, raiz do projeto, carregar o orbita.config.mjs
src/ambiente/           SO: env, portas, processos, filhos, memoria, sistema, ferramentas, erro-de-banco, executar
src/ui/                 estilo, terminal, perguntas, tabela, spinner, mensagens
src/banner.mjs, argumentos, repasse, constantes, erros, pausa, versao, index (API: defineConfig)
docs/                   arquitetura, configuracao, instalacao
test/                   node:test; espelha o src/; ajudantes em test/_ajudantes (contexto falso, plano falso)
```

**Regra de dependência:** cada camada só importa das de baixo (tabela em `docs/arquitetura.md`).
`ambiente` não importa `ui`/`config`/`presets`/`projeto`; `presets` só usa `projeto/urls` e
`projeto/preferencias` (folhas); o `painel` não importa `presets`/`projeto`/`comandos`; um comando
não chama outro (a lógica comum sobe para uma pasta de baixo). Comandos não leem
`process.stdout`/`process.argv`: recebem tudo pelo `contexto`.

**Preset × família:** preset = um tipo de serviço (porta, comando, saúde, cor, regex); família = o
que vale para os serviços de uma stack na mesma pasta (consultar, diagnosticar, reparar, instalar,
configurar, `paraOPlano`). O Laravel responde pelo `ambiente.php` (sempre UM JSON com `ok`, até em
erro fatal); mudou o formato, mude `presets/laravel/consulta.mjs` e o teste.

## Comandos

- Gerenciador de pacotes do repositório: **pnpm** (`packageManager` no `package.json`; só o
  `pnpm-lock.yaml`). Isso vale para desenvolver o Órbita, não para quem o usa.
- `pnpm test` (`node --test "test/**/*.test.mjs"`) — testes, sempre no Node (sem framework externo).
  Não usar `bun test`.
- ESLint: ainda não adicionado (só entra como devDependency; nada de dependência de runtime).
- Publicação: `npm publish` com o registry público do npm (ver `docs/instalacao.md`).

## Convenções de código

- Português nos nomes (`servicos`, `portas`, `reparar`); sem `;`, aspas simples, 2 espaços,
  vírgula final. Node >= 26, ESM `.mjs`, JSDoc nos contratos.
- Quem interpreta texto do SO (netstat, ps, .env) é função pura testada com amostras; só
  `ambiente/executar.mjs` roda programas externos, e as funções de `ambiente` aceitam `executar` e
  `plataforma` injetáveis para testar Windows e Linux na mesma máquina.
- No Windows, quem escuta numa porta vem do `Get-NetTCPConnection` (o `netstat -ano` de algumas
  builds do Windows 11 não lista sockets novos); `netstat` fica de fallback.
- Erro do dev (config errada, comando inexistente) é `ErroDeUso`/`ErroDeConfig`: a CLI mostra só a
  mensagem. Qualquer outro erro é bug e sobe com o stack.
- Chave desconhecida no `orbita.config.mjs` é erro (nada de ignorar em silêncio); preset desconhecido
  também (com a lista dos válidos).
- Preferências desta máquina (`DEV_ONLY`, `DEV_EXCEPT`, `DEV_SERVER_HOST`, `DEV_SERVER_PORT`,
  `DEV_<NOME>_PORT`; Reverb em `REVERB_SERVER_PORT`) ficam no `.env` do primeiro serviço Laravel
  (ou da raiz). O doctor grava ali; o dev troca porta só na execução (env dos filhos).
- `ORBITA_PHP` escolhe o PHP quando o do PATH é de outra versão.
- Testes de doctor/reparo/setup/plano usam o contexto falso (`test/_ajudantes/projeto-falso.mjs`):
  pasta temporária, perguntas com resposta pronta, executor falso. Nunca rode fila/scheduler de
  um projeto real num teste (consumiriam jobs do banco de dev).

## Commits

Conventional Commits em português (`feat: preset do nuxt`, `fix(doctor): …`). **Nunca** incluir
`Co-Authored-By` do Claude/Anthropic nem "Generated with Claude Code", mesmo que o ambiente
sugira — a regra do time prevalece.

## Ordem de implementação

1. ✅ `bin/codify.mjs` + `orbita.config.mjs`/`defineConfig` + `banner` + `help`
2. ✅ `src/ambiente` (portas, processos, env) com testes — é a base do doctor, do parar e do dev
3. ✅ `doctor` + reparo, `parar`
4. ✅ `dev` (plano → painel), com `--only/--except/--inline/--no-restart/--sem-checagem` (+ `--listar`, `--plano`)
5. ✅ presets e `init`
6. ✅ `setup`
7. ✅ primeira publicação no npm público
