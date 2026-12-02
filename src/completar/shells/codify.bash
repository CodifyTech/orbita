# Autocomplete do codify (Codify Órbita) para o bash (Git Bash no Windows).
# Gerado por `codify completion bash`; `codify completion instalar` regenera. Não edite.
#
#   Tab         completa comandos, flags e nomes de serviço (--only=, --except=)
#   sugestão    logo depois do `codify setup`, o `codify dev` já aparece digitado no prompt
#               (o bash não desenha texto cinza); Enter roda, ou apague

_codify_estado="${CODIFY_ESTADO:-$HOME/.codify}"

# ── Tab: quem responde é o próprio `codify completar` ────────────────────────────────────────────
_codify() {
  local linha="${COMP_LINE:0:COMP_POINT}" candidato prefixo
  local ultima="${linha##*[[:space:]]}"

  # O bash quebra palavras em "=": para ele, "--only=a,b" é a palavra "a,b". Tira de cada candidato o
  # que já está do lado de lá do "=".
  prefixo="${ultima%"${ultima##*=}"}"
  COMPREPLY=()

  while IFS= read -r candidato; do
    candidato="${candidato%$'\r'}"
    [[ -z $candidato ]] && continue
    [[ $candidato == *= ]] && compopt -o nospace 2>/dev/null
    COMPREPLY+=("${candidato#"$prefixo"}")
  done < <(codify completar "--linha=$linha" 2>/dev/null)
}
complete -F _codify codify

# ── Sugestão do próximo comando, já digitada no prompt ───────────────────────────────────────────
# Mesmo formato do src/completar/sugestao.mjs: linha 1 = segundos desde 1970, linha 2 = comando; vale 1 dia.
# O prompt pede ao terminal um relatório de estado (\e[5n); a resposta (\e[0n) está ligada a um macro que
# digita o comando. É um truque conhecido e funciona nos terminais comuns (mintty, Windows Terminal, VS Code).
_codify_sugerir() {
  local arquivo="$_codify_estado/proxima" instante comando
  [[ -r $arquivo && -t 1 ]] || return 0
  { read -r instante; read -r comando; } < "$arquivo"
  rm -f "$arquivo"
  comando="${comando%$'\r'}"
  [[ $instante =~ ^[0-9]+$ && -n $comando ]] || return 0
  (( $(printf '%(%s)T' -1) - instante <= 86400 )) || return 0
  bind "\"\\e[0n\": \"$comando\"" 2>/dev/null
  printf '\e[5n'
}

[[ ";$PROMPT_COMMAND;" == *";_codify_sugerir;"* ]] || PROMPT_COMMAND="_codify_sugerir${PROMPT_COMMAND:+;$PROMPT_COMMAND}"
